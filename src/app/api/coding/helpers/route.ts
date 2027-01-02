import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { chargedStep } from "@/lib/billing/charged-step";
import { resolveEffectivePlan } from "@/lib/billing/credits";
import { changeFiles } from "@/lib/coding/change-call";
import { ownOnly, pieceAsk, pieceWords, planJobSystem, readJob, reviewMessage, reviewSystem } from "@/lib/coding/job";
import { planJob, reviewJob } from "@/lib/coding/job-call";
import { isPowerLevel, modelForPower } from "@/lib/coding/power";
import { MAX_ASK_CHARS, pickFiles, projectMessage, projectSystem } from "@/lib/coding/project";
import { MAX_TALK, asSource, readStored, readTalk, toStored, type Talk } from "@/lib/coding/stage";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { memoryActiveFor } from "@/lib/memory/memory-policy";
import { memoryPromptFor } from "@/lib/memory/store";
import { memoryWindowFor } from "@/lib/memory/memory-window";
import { isUuid } from "@/lib/projects/project";
import { languageNameFor } from "@/lib/text/language-name";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

const refuse = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });

/**
 * A BIG JOB WITH HELPERS (docs/QUEUE.md CD52; lib/coding/job.ts), behind "coding-helpers" and on the screen of "coding-stage".
 * POST { act, files, power, language, … }:
 *
 *   plan     { id, ask, title, talk } — the pieces, kept with the conversation; nothing is changed;
 *   piece    { id, job, at }          — one helper's own piece: what it changed in its own files, and nothing is kept here,
 *                                       because others are bringing theirs at the same moment: the page puts them together;
 *   review   { id, ask }              — somebody who wrote none of it reads the changes.
 *
 * Each is charged as spent, after its own hold. Nothing runs code here and nothing reaches GitHub.
 */
export async function POST(request: Request) {
  if (!anyProviderConfigured(process.env)) return refuse("not_configured", 503);
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("coding-stage", user)) || !(await isFeatureOn("coding-helpers", user))) return refuse("not_enabled", 404);
  const signal = await workSignal(request, user), body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>, files = readStored(body.files ?? []);
  if (!files) return refuse("bad_files", 400);
  const id = isUuid(body.id) ? body.id : null, power = isPowerLevel(body.power) ? body.power : "normal", ask = typeof body.ask === "string" ? body.ask.trim() : "", source = asSource(files);
  const language = (words: string) => languageNameFor(resolveLanguage(words, typeof body.language === "string" ? body.language : "en"));
  const common = { user, action: "codeChange" as const, feature: "code_assist", route: "/api/coding/helpers" };
  try {
    if (id) {
      const { data: mine, error } = await supabase.from("code_sessions").select("id").eq("id", id).eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!mine) return refuse("not_found", 404);
    }
    if (body.act === "plan") {
      if (!ask) return refuse("empty", 400);
      if (ask.length > MAX_ASK_CHARS) return refuse("too_long", 400);
      const { sent, left } = pickFiles(source, ask, null), message = projectMessage(sent, ask, left), system = planJobSystem(language(ask)), model = modelForPower(power);
      const step = await chargedStep({ ...common, model, inputChars: system.length + message.length, fingerprint: `plan:${id ?? "new"}:${ask}:${files.length}`, metadata: { sessionId: id, helpers: "plan" }, run: (costs) => planJob({ model, system, message, costs, userId: user.id, signal }) });
      if (!step.ok) return step.response;
      const title = (typeof body.title === "string" && body.title.trim() ? body.title.trim() : ask.replace(/\s+/g, " ")).slice(0, 80);
      const talk: Talk[] = [...readTalk(body.talk), { role: "user" as const, text: ask }, { role: "tool" as const, text: step.value.say, job: { ask, say: step.value.say, pieces: step.value.pieces, limit: 0 } }].slice(-MAX_TALK);
      // The server's write: an account may change its sessions and not add one.
      const admin = createAdminClient(), row = { files: toStored(files), talk, output: step.value.say, status: "done" };
      const write = id ? await admin.from("code_sessions").update(row).eq("id", id).eq("user_id", user.id).select("id").maybeSingle() : await admin.from("code_sessions").insert({ ...row, user_id: user.id, operation: "generate", title, input: ask, credits_charged: step.creditsCharged }).select("id").maybeSingle();
      if (write.error) logApiError("/api/coding/helpers", write.error, { stage: "save" });
      return NextResponse.json({ ok: true, id: write.error ? null : ((write.data?.id as string | undefined) ?? id), title, talk, creditsCharged: step.creditsCharged });
    }
    if (body.act === "piece") {
      const job = readJob(body.job), at = typeof body.at === "number" && Number.isInteger(body.at) ? body.at : -1, piece = job?.pieces[at];
      if (!job || !piece) return refuse("bad_job", 400);
      const { sent, left } = pickFiles(source, pieceWords(piece), piece.files[0]), message = projectMessage(sent, pieceAsk(job, at), left), model = modelForPower(power);
      const isAdmin = isAdminEmail(user.email), plan = await resolveEffectivePlan(user), memories = memoryWindowFor(plan?.capabilities.chatMemoryLimit ?? 0, isAdmin);
      // How they like their code goes to every helper, as it goes to every change (api/coding/change).
      const memory = memoryActiveFor({ surface: "coding", user, planLimit: memories }) ? await memoryPromptFor(supabase, user.id, memories, { user, surface: "coding" }) : "", system = [projectSystem(language(job.ask)), memory].filter((part) => part.trim() !== "");
      const step = await chargedStep({ ...common, model, inputChars: system.reduce((n, s) => n + s.length, 0) + message.length, fingerprint: `piece:${id ?? "new"}:${at}:${piece.what}:${source.reduce((n, f) => n + f.content.length, 0)}`, metadata: { sessionId: id, helpers: "piece", piece: at }, run: (costs) => changeFiles({ model, system, message, files: sent, costs, userId: user.id, signal }) });
      if (!step.ok) return step.response;
      const own = ownOnly(step.value, piece.files);
      return NextResponse.json({ ok: true, say: own.say, changed: own.changed, refused: own.refused, creditsCharged: step.creditsCharged });
    }
    if (body.act === "review") {
      const { message, paths, left } = reviewMessage(files, ask);
      if (paths.length === 0) return refuse("nothing_changed", 400);
      // Whoever reads is never weaker than whoever wrote.
      const system = reviewSystem(language(ask)), model = modelForPower(power === "fast" ? "normal" : power);
      const step = await chargedStep({ ...common, model, inputChars: system.length + message.length, fingerprint: `review:${id ?? "new"}:${message.length}:${ask.length}`, metadata: { sessionId: id, helpers: "review" }, run: (costs) => reviewJob({ model, system, message, files: source.filter((f) => paths.includes(f.path)), costs, userId: user.id, signal }) });
      return step.ok ? NextResponse.json({ ok: true, findings: step.value, left, creditsCharged: step.creditsCharged }) : step.response;
    }
    return refuse("invalid", 400);
  } catch (err) {
    logApiError("/api/coding/helpers", err);
    return refuse("failed", 500);
  }
}
