import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { LOOKS, MAX_OWN_PHOTOS, MAX_VIDEO_LENGTH, MIN_SCENE_SECONDS, RATIOS, FILM_MINUTES, sceneLengths, stateOf, type Look, type Ratio } from "@/lib/footage/plan";
import { TAKE_COLUMNS, ask, footageFolder, footageGate, pictureCredits, planOf, round, show, signed, type ProjectRow, type TakeRow } from "@/lib/footage/make";
import { MAX_SAID } from "@/lib/footage/words";
import { writeFootage } from "@/lib/footage/write";
import { refuse, removePictures, storePicture } from "@/lib/images/image-access";
import { readReferences } from "@/lib/images/make-picture";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { workSignal } from "@/lib/work/stop";
import { notAllowed } from "@/lib/safety/content-check";

export const dynamic = "force-dynamic";
// The writing, and then the drafts: a few pictures at a time.
export const maxDuration = 300; // @function-limit 300

const LISTED = 30;

/** The person's videos, or films, newest first, each with what its first scene opens on. */
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const kind = new URL(request.url).searchParams.get("kind") === "film" ? "film" : "video";
  if (!(await isFeatureOn(kind === "film" ? "film-stage" : "video-stage", user))) return refuse("not_enabled", 404);
  try {
    const { data, error } = await supabase.from("footage_projects").select("*").eq("user_id", user.id).eq("kind", kind).order("updated_at", { ascending: false }).limit(LISTED);
    if (error) throw error;
    const rows = (data ?? []) as ProjectRow[];
    const { data: takes } = rows.length === 0 ? { data: [] } : await supabase.from("footage_takes").select(TAKE_COLUMNS).eq("user_id", user.id).eq("status", "ready").eq("kind", "picture").in("project_id", rows.map((r) => r.id)).order("created_at", { ascending: false }).limit(1000);
    const covers = rows.map((r) => {
      const first = planOf(r)?.scenes[0];
      const mine = ((takes ?? []) as TakeRow[]).filter((x) => x.project_id === r.id);
      const at = first ? stateOf(first, mine.map((x) => ({ ...x, url: null, createdAt: x.created_at }))).picture : null;
      return mine.find((x) => x.id === at?.id)?.path ?? null;
    });
    const urls = await signed(covers.filter((c): c is string => c !== null));
    return NextResponse.json({ ok: true, list: rows.map((r, i) => ({ id: r.id, title: r.title, updatedAt: r.updated_at, cover: covers[i] ? (urls.get(covers[i]!) ?? null) : null })) });
  } catch (err) {
    logApiError("/api/footage", err, { stage: "list" });
    return refuse("failed", 500);
  }
}

/**
 * A NEW VIDEO OR FILM (docs/design/approved/15-Video.png, 16-Films.png): what was said
 * becomes scenes, and a video's are drawn at once, as drafts, for the price the button
 * said. A film stops at its script, for the person to read.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const film = body?.kind === "film";
  if (!(await isFeatureOn(film ? "film-stage" : "video-stage", user))) return refuse("not_enabled", 404);
  const said = typeof body?.said === "string" ? body.said.trim() : "";
  if (!body || !RATIOS.includes(body.ratio as Ratio) || !LOOKS.includes(body.look as Look)) return refuse("invalid_body", 400);
  if (said.length < 3) return refuse("too_short", 400);
  if (said.length > MAX_SAID) return refuse("too_long", 400, { limit: MAX_SAID });
  const seconds = film ? 60 * Number(body.minutes) : Number(body.seconds);
  if (film ? !(FILM_MINUTES as readonly number[]).includes(Number(body.minutes)) : !Number.isInteger(seconds) || seconds < MIN_SCENE_SECONDS || seconds > MAX_VIDEO_LENGTH) return refuse("invalid_body", 400);
  const { allowed } = await checkRateLimit({ scope: "footage_new", identifier: user.id, maxAttempts: 40, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return gate;
  // What is not made is said before anything is held or paid (lib/safety/content-check.ts).
  const no = await notAllowed(user, gate.plan, film ? "film" : "video", said, request.signal);
  if (no) return no;
  if (pictureCredits(gate) === null) return refuse("not_configured", 503);
  const photos = film ? [] : await readReferences(body.photos, MAX_OWN_PHOTOS);
  if (photos === null) return refuse("unreadable_picture", 400);
  const work = await workSignal(request, user);
  const kept: string[] = [];
  try {
    // ASKED FIRST: without the table there is nowhere to keep it, and nothing is charged for what would be lost.
    const { error: absent } = await supabase.from("footage_projects").select("id").eq("user_id", user.id).limit(1);
    if (absent) return refuse("not_configured", 503);
    const ui = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";
    const step = await writeFootage({ user, kind: film ? "film" : "video", said, language: resolveLanguage(said, ui), ratio: body.ratio as Ratio, look: body.look as Look, lengths: sceneLengths(seconds, film ? 12 : 7.5), photos, signal: work });
    if (!step.ok) return step.response;
    if (!step.value.ok) return refuse("declined", 422, { why: step.value.refused, creditsCharged: step.creditsCharged });
    const { title, reply, people } = step.value;
    const id = crypto.randomUUID();
    for (const [i, photo] of photos.entries()) {
      const path = `${footageFolder(user.id, id)}/own-${i}.${photo.mime === "image/png" ? "png" : "jpg"}`;
      if (!(await storePicture(path, photo.data, photo.mime))) throw new Error("a photo could not be kept");
      kept.push(path);
    }
    const plan = { ...step.value.plan, photos: kept };
    const { data: row, error } = await supabase.from("footage_projects").insert({ id, user_id: user.id, kind: plan.kind, title, plan }).select("*").single();
    if (error || !row) throw error ?? new Error("no row");
    const project = row as ProjectRow;
    if (!film) {
      await ask(project, plan, gate, plan.scenes.map((s) => ({ scene: s.id, rev: s.rev, kind: "picture", seconds: 0 })), []);
      await round(user, project, { pictures: true });
    }
    return NextResponse.json({ ok: true, project: await show(project), reply, people: people.length, creditsCharged: step.creditsCharged });
  } catch (err) {
    await removePictures(kept);
    logApiError("/api/footage", err);
    return refuse("failed", 500);
  }
}
