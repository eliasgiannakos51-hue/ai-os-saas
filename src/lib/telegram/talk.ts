import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isFeatureOn } from "@/lib/flags/flags";
import { emailTranslator, type EmailTranslator } from "@/lib/email/email-locale";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { getOrInitCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { extractText } from "@/lib/files/extract";
import { kindFromExtension } from "@/lib/files/file-types";
import { truncate } from "@/lib/text/truncate";
import { decideApproval, listPendingApprovals } from "@/lib/agents/agent-approval";
import { isPaused } from "@/lib/billing/problems";
import { startJob } from "@/lib/jobs/start-job";
import { chatIdFingerprint, sealChatId } from "@/lib/telegram/identity";
import { isTelegramPairingExpired, normalisePairingCode, parseTelegramName, parseTelegramUsername } from "@/lib/telegram/pairing";
import { MAX_TELEGRAM_FILE, answerPress, fetchTelegramFile, retell, tell, typing, type Keys } from "@/lib/telegram/bot-api";
import { answerInTelegram, type TelegramAsk } from "@/lib/telegram/answer";
import { CURRENCY_SAID, MAX_QUICK_CHARS, readMoneySentence } from "@/lib/finance/quick-entry";
import { hearVoice } from "@/lib/telegram/voice";
import { toTelegram } from "@/lib/telegram/format";
import { escapeTelegramHtml as safe } from "@/lib/html-escape";
import { readCommand, type TelegramCommand, type TelegramMessage, type TelegramUpdate } from "@/lib/telegram/update";

/**
 * WHAT THE BOT ANSWERS (the owner's «24. IONEXA ΣΤΟ TELEGRAM», parts 2 to 9). One person, one
 * private chat, and the account that its owner connected in IONEXA.
 *
 * A chat that is not connected can do one thing: show the code it was given. That links nothing
 * (api/telegram/link, «confirm», does, in the signed-in page). A connected one talks as in Chat;
 * runs an agent after a press that says what it will cost; approves what an agent asks for; and of
 * IOWork it sees and stops what is running, and starts nothing. It spends at most what its person
 * allowed for the day.
 */
type Link = { user_id: string; conversation_id: string | null; daily_credits: number; spent_on: string | null; spent_credits: number };
type Ctx = { chatId: string; user: User; link: Link; t: EmailTranslator; locale: string; origin: string };
const ASK_HOURS = 24, MAX_AGENTS = 8;
const todayInAthens = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Athens" }).format(new Date());
const spentToday = (link: Link) => (link.spent_on === todayInAthens() ? link.spent_credits : 0);

/** The language chosen in IONEXA, or the one their Telegram is in when none was. */
function languageOf(user: User, telegram: string): string {
  const chosen = String(user.user_metadata?.preferred_locale ?? "").split("-")[0].toLowerCase(), known = (l: string) => (SUPPORTED_LOCALES as readonly string[]).includes(l);
  return known(chosen) ? chosen : known(telegram) ? telegram : "en";
}

/** True the first time only. Null when the table for it is not there yet: then nothing is answered. */
async function firstTime(id: string): Promise<boolean | null> {
  const admin = createAdminClient(), { error } = await admin.from("telegram_seen").insert({ id });
  if (!error) return true;
  if (error.code === "23505") return false;
  logApiError("telegram:seen", error, {});
  return null;
}

export async function answerUpdate(update: TelegramUpdate, origin: string): Promise<void> {
  if ((await firstTime(`u:${update.id}`)) !== true) return;
  const guest = emailTranslator((SUPPORTED_LOCALES as readonly string[]).includes(update.from.language) ? update.from.language : "en");
  // A group is told once an hour that it is not answered, and nothing in it is read.
  if (!update.isPrivate) {
    const { allowed } = await checkRateLimit({ scope: "telegram_group", identifier: chatIdFingerprint(update.chatId), maxAttempts: 1, windowMinutes: 60 });
    if (allowed && update.message && readCommand(update.message.text)) await tell(update.chatId, safe(guest("telegramBot.privateOnly")));
    return;
  }
  const admin = createAdminClient(), { data, error } = await admin.from("telegram_links").select("user_id, conversation_id, daily_credits, spent_on, spent_credits").eq("chat_id_fingerprint", chatIdFingerprint(update.chatId)).maybeSingle();
  if (error) { logApiError("telegram:link", error, {}); return; }
  if (!data) return stranger(update, guest, origin);
  const link = data as Link, { data: account } = await admin.auth.admin.getUserById(link.user_id);
  if (!account?.user || !(await isFeatureOn("telegram-bot", account.user))) return;
  const locale = languageOf(account.user, update.from.language), ctx: Ctx = { chatId: update.chatId, user: account.user, link, t: emailTranslator(locale), locale, origin };
  // What runs by itself stops with the account (lib/billing/problems.ts); this says so and where to pay.
  if (await isPaused(admin, link.user_id)) { if (update.button) await answerPress(update.button.id); await tell(ctx.chatId, safe(ctx.t("billingProblem.pausedTitle")), [[open(ctx, "/dashboard/settings#billing")]]); return; }
  if (update.button) return press(ctx, update.button);
  if (!update.message) return;
  const { allowed } = await checkRateLimit({ scope: "telegram_message", identifier: link.user_id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) { await tell(ctx.chatId, safe(ctx.t("telegramBot.slow"))); return; }
  const command = update.message.forwarded ? null : readCommand(update.message.text);
  return command ? obey(ctx, command.command, command.rest) : talk(ctx, update.message);
}

/** A chat nobody connected: it may show a code, and is told how to get one. */
async function stranger(update: TelegramUpdate, t: EmailTranslator, origin: string): Promise<void> {
  if (!update.message) { if (update.button) await answerPress(update.button.id); return; }
  const mark = chatIdFingerprint(update.chatId);
  // Ten tries an hour: a code has forty bits and lives ten minutes.
  const { allowed } = await checkRateLimit({ scope: "telegram_stranger", identifier: mark, maxAttempts: 10, windowMinutes: 60 });
  if (!allowed) return;
  const command = readCommand(update.message.text), code = normalisePairingCode(command?.command === "start" ? command.rest : update.message.text);
  const how = async () => { await tell(update.chatId, safe(t("telegramBot.connectFirst")), [[{ text: t("telegramBot.openConnect"), url: `${origin}/dashboard/integrations` }]]); };
  if (!code || update.message.forwarded) return how();
  const admin = createAdminClient(), { data: pairing } = await admin.from("telegram_pairings").select("id, user_id, created_at, presented_at").eq("code", code).is("confirmed_at", null).maybeSingle();
  if (!pairing || isTelegramPairingExpired(String(pairing.created_at))) { await tell(update.chatId, safe(t("telegramBot.codeUnknown")), [[{ text: t("telegramBot.openConnect"), url: `${origin}/dashboard/integrations` }]]); return; }
  // The first chat to show it is the one that is asked about; a second one is as a wrong code.
  const { data: mine } = await admin.from("telegram_pairings").update({
    chat_id_fingerprint: mark, chat_id_encrypted: sealChatId(update.chatId, String(pairing.user_id)),
    telegram_username: parseTelegramUsername(update.from.username), telegram_name: parseTelegramName(update.from.name), presented_at: new Date().toISOString(),
  }).eq("id", pairing.id).is("presented_at", null).is("confirmed_at", null).select("id");
  await tell(update.chatId, safe(t((mine ?? []).length > 0 ? "telegramBot.codeShown" : "telegramBot.codeUnknown")), [[{ text: t("telegramBot.openConnect"), url: `${origin}/dashboard/integrations` }]]);
}

const open = (ctx: Ctx, path: string) => ({ text: ctx.t("telegramBot.open"), url: `${ctx.origin}${path}` });
async function spend(ctx: Ctx, credits: number): Promise<void> {
  const { error } = await createAdminClient().rpc("telegram_spend", { p_user_id: ctx.user.id, p_credits: credits });
  if (error) logApiError("telegram:spend", error, { userId: ctx.user.id });
}
/** Said, and nothing is spent, when the day's allowance is used. */
async function overTheDay(ctx: Ctx, more = 0): Promise<boolean> {
  const left = ctx.link.daily_credits - spentToday(ctx.link);
  if (left > 0 && more <= left) return false;
  await tell(ctx.chatId, safe(ctx.t("telegramBot.dayOver", { limit: ctx.link.daily_credits, left: Math.max(0, left) })), [[{ text: ctx.t("telegramBot.openConnect"), url: `${ctx.origin}/dashboard/integrations` }]]);
  return true;
}

async function talk(ctx: Ctx, m: TelegramMessage): Promise<void> {
  const { t, chatId } = ctx;
  if (m.other && !m.text && !m.voice && !m.photo && !m.document) { await tell(chatId, safe(t("telegramBot.cannotRead"))); return; }
  // «Πλήρωσα 50 ευρώ ρεύμα» is written down by rules and costs nothing, so the day's allowance is not asked.
  if (!m.forwarded && !m.voice && !m.photo && !m.document && !m.replyTo && (await wroteMoney(ctx, m.text))) return;
  if (await overTheDay(ctx)) return;
  if (m.album && (await firstTime(`g:${m.album}`)) !== true) { await tell(chatId, safe(t("telegramBot.onePhoto")), undefined, m.id); return; }
  await typing(chatId);
  // «Γράφει…» is shown for five seconds at a time.
  const still = setInterval(() => void typing(chatId), 4_500);
  try {
    const ask: TelegramAsk = { text: m.forwarded ? "" : m.text, given: m.forwarded && m.text ? [{ what: t("telegramBot.forwarded"), text: m.text }] : [], replyTo: m.replyTo, images: [] };
    let credits = 0;
    if (m.voice) {
      if (m.voice.size > MAX_TELEGRAM_FILE) { await tell(chatId, safe(t("telegramBot.fileLarge")), undefined, m.id); return; }
      const bytes = await fetchTelegramFile(m.voice.fileId), heard = bytes ? await hearVoice(ctx.user, { bytes, mime: m.voice.mime, seconds: m.voice.seconds }) : null;
      if (!heard?.ok) { await tell(chatId, safe(t(heard?.code === "too_long" ? "telegramBot.voiceLong" : heard?.code === "no_minutes" ? "telegramBot.voiceMinutes" : heard?.code === "insufficient_credits" ? "telegramBot.noCredits" : "telegramBot.voiceUnheard")), undefined, m.id); return; }
      credits += heard.credits;
      // What was heard is said, so a wrong word is seen before the answer that came of it.
      await tell(chatId, `<i>“${safe(heard.text.slice(0, 3_500))}”</i>`, undefined, m.id);
      if (m.forwarded) ask.given.push({ what: t("telegramBot.forwarded"), text: heard.text }); else ask.text = [ask.text, heard.text].filter(Boolean).join("\n");
      if (!m.forwarded && !m.text && (await wroteMoney(ctx, heard.text))) { await spend(ctx, credits); return; }
    }
    if (m.photo || (m.document && /^image\/(jpeg|png|webp)$/.test(m.document.mime))) {
      const file = m.photo ?? m.document!, bytes = file.size <= 5 * 1024 * 1024 ? await fetchTelegramFile(file.fileId) : null;
      if (!bytes) { await tell(chatId, safe(t("telegramBot.fileLarge")), undefined, m.id); return; }
      ask.images.push({ mediaType: bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? "image/png" : bytes.subarray(0, 4).toString("latin1") === "RIFF" ? "image/webp" : "image/jpeg", base64: bytes.toString("base64") });
    } else if (m.document) {
      const read = await readDocument(m.document.name, m.document.size, m.document.fileId);
      if ("refused" in read) { await tell(chatId, safe(t(`telegramBot.${read.refused}`)), undefined, m.id); return; }
      ask.given.push({ what: m.document.name, text: read.text });
    }
    if (!ask.text && ask.given.length === 0 && ask.images.length === 0) { await tell(chatId, safe(t("telegramBot.cannotRead"))); return; }
    const answer = await answerInTelegram(ctx.user, { conversationId: ctx.link.conversation_id }, ask);
    if (answer.ok) credits += answer.credits;
    await spend(ctx, credits);
    if (!answer.ok) { await tell(chatId, safe(t(answer.code === "insufficient_credits" ? "telegramBot.noCredits" : answer.code === "rate_limited" ? "telegramBot.slow" : "telegramBot.failed")), answer.code === "insufficient_credits" ? [[open(ctx, "/dashboard/billing")]] : undefined, m.id); return; }
    const messages = toTelegram(answer.text), keys: Keys | undefined = answer.conversationId ? [[open(ctx, `/dashboard/chat?c=${answer.conversationId}`)]] : undefined;
    for (let i = 0; i < messages.length; i++) await tell(chatId, messages[i], i === messages.length - 1 ? keys : undefined);
  } catch (err) {
    logApiError("telegram:talk", err, { userId: ctx.user.id });
    await tell(chatId, safe(t("telegramBot.failed")), undefined, m.id);
  } finally {
    clearInterval(still);
  }
}
/**
 * MONEY SAID IN A SENTENCE (the owner's AT2, «Γράψε ένα έξοδο από το Telegram»): the amount and the way
 * it went are read by lib/finance/quick-entry.ts and by no model, exactly as Finances reads them, and
 * only when both are certain. A question is a question, and words somebody else wrote are never money
 * of this person's. Written at once, because one press takes it out again.
 */
async function wroteMoney(ctx: Ctx, text: string): Promise<boolean> {
  const said = text.trim();
  if (!said || said.length > MAX_QUICK_CHARS || /[?;;؟？]/.test(said)) return false;
  const read = readMoneySentence(said);
  if (!read.ok || !CURRENCY_SAID.test(said) || !(await isFeatureOn("finance-sales", ctx.user))) return false;
  const { data, error } = await createAdminClient().from("finance_entries").insert({ user_id: ctx.user.id, description: read.entry.description, type: read.entry.type, amount: read.entry.amount, occurred_at: new Date().toISOString() }).select("id").single();
  if (error || !data) { logApiError("telegram:money", error ?? new Error("no row"), { userId: ctx.user.id }); return false; }
  const amount = new Intl.NumberFormat(ctx.locale, { style: "currency", currency: /\$|usd|dollar|δολ/i.test(said) ? "USD" : /£|gbp|pound/i.test(said) ? "GBP" : "EUR" }).format(read.entry.amount);
  await tell(ctx.chatId, safe(ctx.t(read.entry.type === "expense" ? "telegramBot.moneyOut" : "telegramBot.moneyIn", { amount, what: read.entry.description })), [[{ text: ctx.t("telegramBot.moneyUndo"), data: `d:${data.id}` }, open(ctx, "/dashboard/finance")]]);
  return true;
}
async function readDocument(name: string, size: number, fileId: string): Promise<{ text: string } | { refused: "fileLarge" | "fileKind" | "fileUnread" }> {
  const kind = kindFromExtension(name);
  if (!kind || kind === "other") return { refused: "fileKind" };
  if (size > MAX_TELEGRAM_FILE) return { refused: "fileLarge" };
  const bytes = await fetchTelegramFile(fileId);
  if (!bytes) return { refused: "fileLarge" };
  try { const text = extractText(bytes, kind).pages.map((p) => p.text).join("\n\n").trim(); return text ? { text } : { refused: "fileUnread" }; } catch { return { refused: "fileUnread" }; }
}

/** A question with two buttons. What it does is in the table, and the button carries its number alone. */
async function question(ctx: Ctx, kind: "agent_run" | "agent_approval" | "disconnect", target: string | null, credits: number, html: string, yes: string): Promise<void> {
  const { data, error } = await createAdminClient().from("telegram_asks").insert({ user_id: ctx.user.id, kind, target_id: target, credits }).select("id").single();
  if (error) { logApiError("telegram:ask", error, { kind }); await tell(ctx.chatId, safe(ctx.t("telegramBot.failed"))); return; }
  await tell(ctx.chatId, html, [[{ text: yes, data: `y:${data.id}` }, { text: ctx.t("telegramBot.no"), data: `n:${data.id}` }]]);
}

async function obey(ctx: Ctx, command: TelegramCommand, rest: string): Promise<void> {
  const { t, chatId, user, link } = ctx, admin = createAdminClient(), userId = user.id;
  if (command === "start" || command === "help") {
    await tell(chatId, `<b>${safe(t("telegramBot.hello"))}</b>\n${safe(t("telegramBot.what"))}\n\n${["new", "agents", "credits", "limit", "status", "stop", "disconnect"].map((c) => `/${c} · ${safe(t(`telegramBot.commands.${c}`))}`).join("\n")}`);
    return;
  }
  if (command === "new") { await admin.from("telegram_links").update({ conversation_id: null }).eq("user_id", userId); await tell(chatId, safe(t("telegramBot.fresh"))); return; }
  if (command === "credits") {
    const plan = await resolveEffectivePlan(user), left = (await getOrInitCredits(userId, plan)).credits_remaining;
    await tell(chatId, safe(t("telegramBot.credits", { left, today: spentToday(link), limit: link.daily_credits })), [[open(ctx, "/dashboard/billing")]]);
    return;
  }
  if (command === "limit") {
    const n = /^\d{1,4}$/.test(rest) ? Number(rest) : NaN;
    // From here it only goes down: whoever holds the phone cannot give themselves more.
    if (Number.isFinite(n) && n <= link.daily_credits) { await admin.from("telegram_links").update({ daily_credits: n }).eq("user_id", userId); await tell(chatId, safe(t("telegramBot.limitSet", { limit: n }))); return; }
    await tell(chatId, safe(t(Number.isFinite(n) ? "telegramBot.limitUp" : "telegramBot.limitNow", { limit: link.daily_credits })), [[{ text: t("telegramBot.openConnect"), url: `${ctx.origin}/dashboard/integrations` }]]);
    return;
  }
  if (command === "disconnect") return question(ctx, "disconnect", null, 0, safe(t("telegramBot.disconnectSure")), t("telegramBot.disconnectYes"));
  if (command === "agents") return agents(ctx, rest);

  // IOWork and the rest: what is running, and its stop. Nothing is started on a computer from here.
  const [{ data: jobs }, { data: tasks }] = await Promise.all([
    admin.from("ai_jobs").select("id, kind, step_label, created_at").eq("user_id", userId).in("status", ["queued", "running"]).order("created_at", { ascending: false }).limit(8),
    admin.from("iowork_commands").select("id, summary, status").eq("user_id", userId).in("status", ["pending", "delivered", "awaiting_approval"]).order("created_at", { ascending: false }).limit(8),
  ]);
  if (command === "stop") {
    const { data: stopped } = await admin.from("iowork_commands").update({ status: "cancelled", finished_at: new Date().toISOString(), result: { reason: "stopped from Telegram" } }).eq("user_id", userId).in("status", ["pending", "delivered", "awaiting_approval"]).select("id");
    await tell(chatId, safe(t((stopped ?? []).length > 0 ? "telegramBot.stopped" : "telegramBot.nothingToStop", { count: (stopped ?? []).length })));
    return;
  }
  const lines = [...(tasks ?? []).map((x) => `• IOWork: ${safe(truncate(x.summary, 160) || "…")}${x.status === "awaiting_approval" ? ` (${safe(t("telegramBot.waitsForYou"))})` : ""}`), ...(jobs ?? []).map((x) => `• ${safe(t(x.kind === "agent_run" ? "telegramBot.jobAgent" : "telegramBot.jobOther"))}${x.step_label ? `: ${safe(truncate(x.step_label, 100))}` : ""}`)];
  const waiting = await listPendingApprovals(admin, userId).catch(() => []);
  await tell(chatId, lines.length > 0 ? `<b>${safe(t("telegramBot.running"))}</b>\n${lines.join("\n")}` : safe(t("telegramBot.nothingRuns")));
  for (const a of waiting.slice(0, 5)) await question(ctx, "agent_approval", a.id, 0, `<b>${safe(t("telegramBot.agentAsks"))}</b>\n${safe(a.action_description.slice(0, 1_500))}`, t("telegramBot.allow"));
}

async function agents(ctx: Ctx, rest: string): Promise<void> {
  const { t, chatId } = ctx, { data } = await createAdminClient().from("user_agents").select("id, name").eq("user_id", ctx.user.id).order("created_at", { ascending: false }).limit(50);
  const all = (data ?? []) as { id: string; name: string }[], want = rest.toLocaleLowerCase("el").trim(), list = want ? all.filter((a) => a.name.toLocaleLowerCase("el").includes(want)) : all;
  if (list.length === 0) { await tell(chatId, safe(t("telegramBot.noAgents")), [[open(ctx, "/dashboard/agents")]]); return; }
  await tell(chatId, `<b>${safe(t("telegramBot.agents"))}</b>\n${safe(t("telegramBot.agentsHow"))}`, list.slice(0, MAX_AGENTS).map((a) => [{ text: a.name.slice(0, 60), data: `a:${a.id}` }]));
}

async function press(ctx: Ctx, button: { id: string; data: string; messageId: number }): Promise<void> {
  const { t, chatId, user } = ctx, admin = createAdminClient(), m = /^([ynad]):([0-9a-f-]{36})$/.exec(button.data);
  if (!m) { await answerPress(button.id); return; }
  if (m[1] === "d") {
    const { data: gone } = await admin.from("finance_entries").delete().eq("id", m[2]).eq("user_id", user.id).gt("created_at", new Date(Date.now() - ASK_HOURS * 3_600_000).toISOString()).select("id");
    await answerPress(button.id, gone?.length ? undefined : t("telegramBot.gone"));
    if (gone?.length) await retell(chatId, button.messageId, safe(t("telegramBot.moneyGone")));
    return;
  }
  if (m[1] === "a") {
    const { data: agent } = await admin.from("user_agents").select("id, name").eq("id", m[2]).eq("user_id", user.id).maybeSingle();
    await answerPress(button.id);
    if (!agent) { await tell(chatId, safe(t("telegramBot.gone"))); return; }
    const credits = await costOfAgent(user.id, String(agent.id));
    return question(ctx, "agent_run", String(agent.id), credits, `<b>${safe(String(agent.name))}</b>\n${safe(t("telegramBot.runAsk", { credits }))}`, t("telegramBot.run"));
  }
  // Answered once: of two presses, one finds it waiting.
  const { data: ask } = await admin.from("telegram_asks").update({ status: m[1] === "y" ? "done" : "refused", decided_at: new Date().toISOString() }).eq("id", m[2]).eq("user_id", user.id).eq("status", "waiting").gt("created_at", new Date(Date.now() - ASK_HOURS * 3_600_000).toISOString()).select("kind, target_id, credits").maybeSingle();
  if (!ask) { await answerPress(button.id, t("telegramBot.gone")); return; }
  await answerPress(button.id);
  const end = (html: string, keys?: Keys) => retell(chatId, button.messageId, html, keys);
  const kind = String(ask.kind), target = ask.target_id ? String(ask.target_id) : "";
  if (kind === "agent_approval") {
    const done = await decideApproval(user.id, target, m[1] === "y" ? "approved" : "denied");
    await end(safe(t(!done.ok ? "telegramBot.gone" : m[1] === "y" ? "telegramBot.allowed" : "telegramBot.denied")));
    return;
  }
  if (m[1] === "n") { await end(safe(t("telegramBot.left"))); return; }
  if (kind === "disconnect") { await admin.from("telegram_links").delete().eq("user_id", user.id); await end(safe(t("telegramBot.disconnected"))); return; }
  if (await overTheDay(ctx, Number(ask.credits))) { await end(safe(t("telegramBot.left"))); return; }
  const started = await startJob({ userId: user.id, kind: "agent_run", reserve: 0, input: { agentId: target } });
  if (!started.ok) { await end(safe(t(started.reason === "insufficient" ? "telegramBot.noCredits" : "telegramBot.failed"))); return; }
  await spend(ctx, Number(ask.credits));
  await end(safe(t("telegramBot.started")));
  return result(ctx, started.jobId, target);
}
/** What it cost the last time it ran, or the least a run costs: said before the press, and counted for the day. */
async function costOfAgent(userId: string, agentId: string): Promise<number> {
  const { data } = await createAdminClient().from("agent_runs").select("credits_charged").eq("user_id", userId).eq("agent_id", agentId).gt("credits_charged", 0).order("started_at", { ascending: false }).limit(5);
  const costs = (data ?? []).map((r) => Number(r.credits_charged)).filter((n) => n > 0);
  return costs.length > 0 ? Math.max(...costs) : 5;
}
/** What an agent made, here, when it is done within four minutes; after that its own way of telling says it. */
async function result(ctx: Ctx, jobId: string, agentId: string): Promise<void> {
  const admin = createAdminClient(), until = Date.now() + 240_000;
  while (Date.now() < until) {
    await new Promise((done) => setTimeout(done, 4_000));
    const { data: job } = await admin.from("ai_jobs").select("status").eq("id", jobId).maybeSingle();
    if (!job || (job.status !== "done" && job.status !== "failed")) continue;
    const { data: run } = await admin.from("agent_runs").select("status, output").eq("user_id", ctx.user.id).eq("agent_id", agentId).order("started_at", { ascending: false }).limit(1).maybeSingle();
    const text = String(run?.output ?? "").trim(), keys = [[open(ctx, `/dashboard/agents?agent=${agentId}`)]];
    if (job.status === "failed" || !text) { await tell(ctx.chatId, safe(ctx.t(job.status === "failed" ? "telegramBot.agentFailed" : "telegramBot.agentDone")), keys); return; }
    const messages = toTelegram(text).slice(0, 3);
    for (let i = 0; i < messages.length; i++) await tell(ctx.chatId, messages[i], i === messages.length - 1 ? keys : undefined);
    return;
  }
  await tell(ctx.chatId, safe(ctx.t("telegramBot.agentLater")), [[open(ctx, `/dashboard/agents?agent=${agentId}`)]]);
}
