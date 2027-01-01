import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { ask, clipsReady, footageGate, planOf, round, talkingCredits, TAKE_COLUMNS, type ProjectRow, type TakeRow } from "@/lib/footage/make";
import { clipRev, clipSeconds, readSpeech, spokenOf } from "@/lib/footage/speech";
import { showSpeech } from "@/lib/footage/speak";
import { UUID, refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * «MAKE VIDEO» (docs/design/approved/18-Avatars.png): every line that has been spoken and
 * is not a clip of this presenter yet, for what the button said. They are made one beside
 * the other, and go on with the page closed (lib/footage/make.ts).
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!UUID.test(id)) return refuse("not_found", 404);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("avatar-stage", user))) return refuse("not_enabled", 404);
  const { data } = await supabase.from("footage_projects").select("*").eq("id", id).eq("user_id", user.id).eq("kind", "avatar").maybeSingle();
  const project = data as ProjectRow | null;
  const speech = project ? readSpeech({ ...(project.plan as object), kind: "avatar" }) : null;
  const plan = project ? planOf(project) : null;
  if (!project || !speech?.avatar || !plan) return refuse("not_found", 404);
  const body = (await request.json().catch(() => null)) as { credits?: unknown } | null;
  if (!clipsReady()) return refuse("not_configured", 503);
  const { allowed } = await checkRateLimit({ scope: "avatar_film", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return gate;
  try {
    const { data: takes } = await supabase.from("footage_takes").select(TAKE_COLUMNS).eq("project_id", id).eq("user_id", user.id).order("created_at", { ascending: false }).limit(1000);
    const rows = (takes ?? []) as TakeRow[];
    const spoken = spokenOf(speech, rows.map((r) => ({ ...r, url: null, createdAt: r.created_at })));
    if (spoken.size < speech.lines.length) return refuse("not_spoken", 409);
    const avatar = speech.avatar;
    const wanted = speech.lines.filter((l) => !rows.some((r) => r.kind === "clip" && r.scene === l.id && r.rev === clipRev(l, avatar) && ["ready", "waiting", "working", "storing"].includes(r.status))).map((l) => ({ scene: l.id, rev: clipRev(l, avatar), kind: "clip" as const, seconds: clipSeconds(spoken.get(l.id)!.ms) }));
    const price = wanted.reduce((n, w) => n + talkingCredits(gate, avatar.mode, avatar.size, w.seconds), 0);
    if (typeof body?.credits === "number" && price > body.credits) return refuse("price_changed", 409, { credits: price });
    if (!(await ask(project, plan, gate, wanted, rows))) return refuse("failed", 500);
    await round(user, project, { pictures: false });
    return NextResponse.json({ ok: true, project: await showSpeech(project) });
  } catch (err) {
    logApiError("/api/speech/[id]/film", err);
    return refuse("failed", 500);
  }
}
