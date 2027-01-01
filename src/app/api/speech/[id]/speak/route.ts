import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { footageGate, type ProjectRow } from "@/lib/footage/make";
import { readSpeech, spokenOf } from "@/lib/footage/speech";
import { showSpeech, speak, speechCredits } from "@/lib/footage/speak";
import { isOurs, voicesReady } from "@/lib/footage/voices";
import { UUID, refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
// Twenty minutes of speech, three lines at a time.
export const maxDuration = 300; // @function-limit 300

/** SAY IT: every line that has not been spoken as it stands now, for what the button said. If that is another price by now, nothing starts. */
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
  const body = (await request.json().catch(() => null)) as { credits?: unknown } | null;
  if (!voicesReady()) return refuse("not_configured", 503);
  const { allowed } = await checkRateLimit({ scope: "speech_speak", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return gate;
  const work = await workSignal(request, user);
  try {
    const shown = await showSpeech(project);
    const done = spokenOf(plan, shown?.takes ?? []);
    const lines = plan.lines.filter((l) => !done.has(l.id));
    if (lines.length === 0) return NextResponse.json({ ok: true, project: shown, creditsCharged: 0 });
    // A voice that the provider took away since is not asked for: another is picked first.
    if (!(await Promise.all(plan.voices.map((v) => isOurs(v.id)))).every(Boolean)) return refuse("voice_gone", 409);
    const price = speechCredits(gate, lines.reduce((n, l) => n + l.text.length, 0));
    if (typeof body?.credits === "number" && price > body.credits) return refuse("price_changed", 409, { credits: price });
    const spoken = await speak({ user, gate, project, plan, lines, signal: work });
    if (!spoken.ok) return spoken.response;
    return NextResponse.json({ ok: true, project: await showSpeech(project), made: spoken.value, asked: lines.length, creditsCharged: spoken.creditsCharged });
  } catch (err) {
    logApiError("/api/speech/[id]/speak", err);
    return refuse("failed", 500);
  }
}
