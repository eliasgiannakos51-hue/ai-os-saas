import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { footageGate, type ProjectRow } from "@/lib/footage/make";
import { readSpeech } from "@/lib/footage/speech";
import { changeSpeech, showSpeech, speak } from "@/lib/footage/speak";
import { voicesReady } from "@/lib/footage/voices";
import { MAX_SAID } from "@/lib/footage/words";
import { UUID, refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { workSignal } from "@/lib/work/stop";
import { notAllowed } from "@/lib/safety/content-check";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * «CHANGE THIS…»: the line that is chosen, or whichever ones what was said touches. If the
 * line had been spoken, it is spoken again at once (`again`: the price in the field counts
 * it); everything else waits for a press that says how many lines, and how much.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!UUID.test(id)) return refuse("not_found", 404);
  const { data } = await supabase.from("footage_projects").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  const project = data as ProjectRow | null;
  const plan = project ? readSpeech({ ...(project.plan as object), kind: project.kind }) : null;
  if (!project || !plan) return refuse("not_found", 404);
  if (!(await isFeatureOn(project.kind === "avatar" ? "avatar-stage" : "audio-stage", user))) return refuse("not_enabled", 404);
  const body = (await request.json().catch(() => null)) as { said?: unknown; line?: unknown; again?: unknown; locale?: unknown } | null;
  const said = typeof body?.said === "string" ? body.said.trim() : "";
  if (said.length < 2) return refuse("too_short", 400);
  if (said.length > MAX_SAID) return refuse("too_long", 400, { limit: MAX_SAID });
  const only = typeof body?.line === "string" ? (plan.lines.find((l) => l.id === body.line) ?? null) : null;
  if (typeof body?.line === "string" && !only) return refuse("not_found", 404);
  const { allowed } = await checkRateLimit({ scope: "speech_change", identifier: user.id, maxAttempts: 300, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return gate;
  // What is not made is said before anything is held or paid (lib/safety/content-check.ts).
  const no = await notAllowed(user, gate.plan, project.kind === "avatar" ? "avatar" : "audio", said, request.signal);
  if (no) return no;
  const work = await workSignal(request, user);
  try {
    const ui = typeof body?.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";
    const step = await changeSpeech({ user, plan, said, only, language: resolveLanguage(plan.lines.map((l) => l.text).join(" ").slice(0, 500), ui), signal: work });
    if (!step.ok) return step.response;
    if (!step.value.ok) return refuse("declined", 422, { why: step.value.refused, creditsCharged: step.creditsCharged });
    const { data: saved, error } = await supabase.from("footage_projects").update({ plan: step.value.plan }).eq("id", id).eq("user_id", user.id).select("*").maybeSingle();
    if (error || !saved) throw error ?? new Error("no row");
    const now = saved as ProjectRow;
    const line = only && body?.again === true && step.value.changed.length > 0 && voicesReady() ? step.value.plan.lines.find((l) => l.id === only.id) : undefined;
    let unspoken: unknown = null;
    if (line) {
      const spoken = await speak({ user, gate, project: now, plan: step.value.plan, lines: [line], signal: work });
      // The line changed and was kept; that it was not spoken is said beside it.
      if (!spoken.ok) unspoken = ((await spoken.response.json().catch(() => null)) as { code?: unknown } | null)?.code ?? "failed";
    }
    return NextResponse.json({ ok: true, project: await showSpeech(now), changed: step.value.changed, reply: step.value.reply, unspoken, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/speech/[id]/change", err);
    return refuse("failed", 500);
  }
}
