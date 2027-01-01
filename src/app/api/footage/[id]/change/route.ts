import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { ask, carry, footageGate, pictureCredits, planOf, round, show, type ProjectRow } from "@/lib/footage/make";
import { sameFrame } from "@/lib/footage/plan";
import { MAX_SAID } from "@/lib/footage/words";
import { changeFootage } from "@/lib/footage/write";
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
 * «CHANGE THIS…»: one scene, or whichever ones what was said touches. The others stay
 * exactly as they are, their pictures and clips with them. One scene that was chosen is
 * drawn again at once (the price beside the field counts it); when it was everything,
 * the ones that changed wait for a press that says how many and how much.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const { data } = await supabase.from("footage_projects").select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  const project = data as ProjectRow | null;
  const plan = project ? planOf(project) : null;
  if (!project || !plan) return refuse("not_found", 404);
  if (!(await isFeatureOn(project.kind === "film" ? "film-stage" : "video-stage", user))) return refuse("not_enabled", 404);
  const body = (await request.json().catch(() => null)) as { said?: unknown; scene?: unknown; locale?: unknown } | null;
  const said = typeof body?.said === "string" ? body.said.trim() : "";
  if (said.length < 2) return refuse("too_short", 400);
  if (said.length > MAX_SAID) return refuse("too_long", 400, { limit: MAX_SAID });
  const only = typeof body?.scene === "string" ? (plan.scenes.find((s) => s.id === body.scene) ?? null) : null;
  if (typeof body?.scene === "string" && !only) return refuse("not_found", 404);
  const { allowed } = await checkRateLimit({ scope: "footage_change", identifier: user.id, maxAttempts: 200, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return gate;
  // What is not made is said before anything is held or paid (lib/safety/content-check.ts).
  const no = await notAllowed(user, gate.plan, project.kind === "film" ? "film" : "video", said, request.signal);
  if (no) return no;
  const work = await workSignal(request, user);
  try {
    const ui = typeof body?.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";
    const step = await changeFootage({ user, plan, said, only, language: resolveLanguage(said, ui), signal: work });
    if (!step.ok) return step.response;
    if (!step.value.ok) return refuse("declined", 422, { why: step.value.refused, creditsCharged: step.creditsCharged });
    const { changed, reply } = step.value;
    const { data: saved, error } = await supabase.from("footage_projects").update({ plan: step.value.plan }).eq("id", id).eq("user_id", user.id).select("*").maybeSingle();
    if (error || !saved) throw error ?? new Error("no row");
    const now = saved as ProjectRow;
    await carry(now, plan, step.value.plan);
    const scene = only ? step.value.plan.scenes.find((s) => s.id === only.id) : undefined;
    if (scene && only && changed.length > 0 && !sameFrame(only, scene) && (project.kind === "video" || plan.step !== "script") && pictureCredits(gate) !== null) {
      await ask(now, step.value.plan, gate, [{ scene: scene.id, rev: scene.rev, kind: "picture", seconds: 0 }], []);
      await round(user, now, { pictures: true });
    }
    return NextResponse.json({ ok: true, project: await show(now), changed, reply, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/footage/[id]/change", err);
    return refuse("failed", 500);
  }
}
