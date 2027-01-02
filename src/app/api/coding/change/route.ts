import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { loadChatContextForCoding } from "@/lib/ai/cross-module-store";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { chargedStep } from "@/lib/billing/charged-step";
import { resolveEffectivePlan } from "@/lib/billing/credits";
import { changeFiles } from "@/lib/coding/change-call";
import { MAX_ASK_CHARS, pickFiles, projectMessage, projectSystem, type Applied } from "@/lib/coding/project";
import { isPowerLevel, modelForPower } from "@/lib/coding/power";
import { MAX_TALK, asSource, readStored, readTalk, toStored, withChanges, type Step, type Talk } from "@/lib/coding/stage";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { memoryActiveFor } from "@/lib/memory/memory-policy";
import { memoryPromptFor } from "@/lib/memory/store";
import { memoryWindowFor } from "@/lib/memory/memory-window";
import { languageNameFor } from "@/lib/text/language-name";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { keepVersion } from "@/lib/work/versions";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refuse = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });

/**
 * ONE REQUEST ABOUT A PROJECT'S FILES (the owner's «13. CODING: ΤΕΛΙΚΗ ΟΘΟΝΗ»),
 * behind the switch "coding-stage". The browser sends the files as they stand on
 * its screen, because some of them were typed over there; the ones the request
 * is about go to the model (lib/coding/project.ts pickFiles), and the pieces it
 * names are replaced here. What was there is a restore point before anything is
 * written (lib/work/versions.ts).
 *
 * Nothing here runs code, and nothing reaches GitHub: that is
 * api/github/commit's, on a branch of its own, after a press.
 */
export async function POST(request: Request) {
  if (!anyProviderConfigured(process.env)) return refuse("not_configured", 503);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("coding-stage", user))) return refuse("not_enabled", 404);
  const work = await workSignal(request, user);

  const body = (await request.json().catch(() => null)) as { id?: unknown; ask?: unknown; label?: unknown; files?: unknown; talk?: unknown; open?: unknown; power?: unknown; language?: unknown; title?: unknown } | null;
  const ask = typeof body?.ask === "string" ? body.ask.trim() : "";
  if (!ask) return refuse("empty", 400);
  if (ask.length > MAX_ASK_CHARS) return refuse("too_long", 400);
  // What the conversation says was asked, when the words sent are the app's own (a test that failed).
  const said = typeof body?.label === "string" && body.label.trim() ? body.label.trim().slice(0, 200) : ask;
  const files = readStored(body?.files ?? []);
  if (!files) return refuse("bad_files", 400);
  const id = typeof body?.id === "string" && UUID.test(body.id) ? body.id : null;
  const talk = readTalk(body?.talk);
  const model = modelForPower(isPowerLevel(body?.power) ? body.power : "normal");

  try {
    if (id) {
      const { data: mine, error } = await supabase.from("code_sessions").select("id").eq("id", id).eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!mine) return refuse("not_found", 404);
    }
    const { sent, left } = pickFiles(asSource(files), ask, typeof body?.open === "string" ? body.open : null);
    const message = projectMessage(sent, ask, left);

    // What they said elsewhere about it, and how they like their code: the same
    // two things every coding turn has read (api/coding/run).
    const isAdmin = isAdminEmail(user.email);
    const plan = await resolveEffectivePlan(user);
    const memories = memoryWindowFor(plan?.capabilities.chatMemoryLimit ?? 0, isAdmin);
    const [chat, memory] = await Promise.all([
      loadChatContextForCoding(supabase, ask),
      memoryActiveFor({ surface: "coding", user, planLimit: memories }) ? memoryPromptFor(supabase, user.id, memories, { user, surface: "coding" }) : Promise.resolve(""),
    ]);
    const system = [projectSystem(languageNameFor(resolveLanguage(ask, typeof body?.language === "string" ? body.language : "en"))), memory, chat.text].filter((part) => part.trim() !== "");

    const step = await chargedStep<Applied>({
      user,
      action: "codeChange",
      feature: "code_assist",
      model,
      inputChars: system.reduce((n, s) => n + s.length, 0) + message.length,
      fingerprint: `${id ?? "new"}:${ask}:${files.length}`,
      route: "/api/coding/change",
      metadata: { sessionId: id, files: sent.length },
      run: (costs) => changeFiles({ model, system, message, files: sent, costs, userId: user.id, signal: work }),
    });
    if (!step.ok) return step.response;

    const { say, foundIn, changed, refused } = step.value;
    const next = withChanges(files, changed);
    const steps: Step[] = [
      ...(sent.length > 0 ? [{ kind: "read" as const, count: sent.length }] : []),
      ...(foundIn ? [{ kind: "found" as const, path: foundIn }] : []),
      ...(changed.length > 0 ? [{ kind: "changed" as const, count: changed.length }] : []),
      ...refused.slice(0, 4).map((r) => ({ kind: "refused" as const, path: r.path, why: r.why })),
    ];
    const nextTalk: Talk[] = [...talk, { role: "user" as const, text: said }, { role: "tool" as const, text: say, steps }].slice(-MAX_TALK);
    const title = (typeof body?.title === "string" && body.title.trim() ? body.title.trim() : said.replace(/\s+/g, " ")).slice(0, 80);

    // The server's write: an account may change its sessions and not add one.
    const admin = createAdminClient();
    if (id && changed.length > 0) await keepVersion(supabase, { userId: user.id, tool: "coding", itemId: id, title, content: toStored(files), note: said });
    const row = { files: toStored(next), talk: nextTalk, output: changed[0]?.content ?? say, status: "done" };
    const write = id
      ? await admin.from("code_sessions").update(row).eq("id", id).eq("user_id", user.id).select("id").maybeSingle()
      : await admin.from("code_sessions").insert({ ...row, user_id: user.id, operation: "generate", title, input: ask, credits_charged: step.creditsCharged }).select("id").maybeSingle();
    // Before 20270102020000_code_project.sql is run there is nowhere to keep the
    // files: the work is on the screen, and the screen says it is not kept.
    if (write.error) logApiError("/api/coding/change", write.error, { stage: "save" });
    const saved = write.error ? null : ((write.data?.id as string | undefined) ?? id);
    if (saved && !id && changed.length > 0 && files.length > 0) await keepVersion(supabase, { userId: user.id, tool: "coding", itemId: saved, title, content: toStored(files), note: said });
    return NextResponse.json({ ok: true, id: saved, title, files: toStored(next), talk: nextTalk, changed: changed.map((c) => c.path), left, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/coding/change", err);
    return refuse("failed", 500);
  }
}
