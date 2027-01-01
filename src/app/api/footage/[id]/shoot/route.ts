import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { stateOf } from "@/lib/footage/plan";
import { TAKE_COLUMNS, ask, clipCredits, clipsReady, footageGate, pictureCredits, planOf, round, show, type ProjectRow, type TakeRow, type Wanted } from "@/lib/footage/make";
import { UUID, refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * MAKE THESE: drafts («picture») of scenes, people or places, or finals («clip») of
 * scenes, in the quality and the size the plan says now. Each is a row that waits for its
 * turn (lib/footage/make.ts), so the page can be closed. `credits` is what the button
 * said: if the price is another by now, nothing starts, and the page is told the new one.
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
  const body = (await request.json().catch(() => null)) as { what?: unknown; scenes?: unknown; credits?: unknown } | null;
  const what = body?.what === "clip" ? "clip" : body?.what === "picture" ? "picture" : null;
  const ids = Array.isArray(body?.scenes) ? [...new Set(body.scenes.filter((x): x is string => typeof x === "string"))] : [];
  if (!what || ids.length === 0) return refuse("invalid_body", 400);
  const { allowed } = await checkRateLimit({ scope: "footage_shoot", identifier: user.id, maxAttempts: 200, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return gate;
  const perPicture = pictureCredits(gate);
  if (what === "clip" ? !clipsReady() : perPicture === null) return refuse("not_configured", 503);
  try {
    const { data: takes } = await supabase.from("footage_takes").select(TAKE_COLUMNS).eq("project_id", id).eq("user_id", user.id).order("created_at", { ascending: false }).limit(1000);
    const rows = (takes ?? []) as TakeRow[];
    const shown = rows.map((r) => ({ ...r, url: null, createdAt: r.created_at }));
    const wanted: Wanted[] = [];
    let price = 0;
    for (const target of what === "clip" ? plan.scenes : [...plan.people, ...plan.places, ...plan.scenes]) {
      if (!ids.includes(target.id)) continue;
      const scene = plan.scenes.find((s) => s.id === target.id);
      const now = stateOf(target, shown);
      // A clip begins as the picture that was approved: without one there is nothing to begin with.
      if (what === "clip" && !now.picture) return refuse("no_picture", 409);
      if (now.busy) continue;
      wanted.push({ scene: target.id, rev: target.rev, kind: what, seconds: scene?.seconds ?? 0 });
      price += what === "clip" ? clipCredits(gate, plan.mode, plan.size, scene!.seconds) : scene && scene.photo !== null ? 0 : perPicture!;
    }
    if (typeof body?.credits === "number" && price > body.credits) return refuse("price_changed", 409, { credits: price });
    if (!(await ask(project, plan, gate, wanted, rows))) return refuse("failed", 500);
    await round(user, project, { pictures: true });
    return NextResponse.json({ ok: true, project: await show(project) });
  } catch (err) {
    logApiError("/api/footage/[id]/shoot", err);
    return refuse("failed", 500);
  }
}
