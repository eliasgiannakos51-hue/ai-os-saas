import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { MAX_MEDIA, emptyCut, readCut, type Media } from "@/lib/editing/cut-plan";
import { MAX_CUT_SAID, MAX_FRAMES, MAX_FRAME_CHARS } from "@/lib/editing/cut-words";
import { writeCut, type CutFrame } from "@/lib/editing/cut-write";
import { refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

const ID = /^[a-z0-9]{1,16}$/;
function readMediaList(raw: unknown): Media[] {
  const n = (v: unknown, most: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(most, v) : 0);
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_MEDIA).flatMap((x): Media[] => {
    const m = x as Partial<Media> | null;
    return m && typeof m === "object" && typeof m.id === "string" && ID.test(m.id) && (m.kind === "video" || m.kind === "photo" || m.kind === "audio")
      ? [{ id: m.id, name: typeof m.name === "string" ? m.name.replace(/\s+/g, " ").slice(0, 80) : "", kind: m.kind, seconds: n(m.seconds, 6 * 3600), width: n(m.width, 16_384), height: n(m.height, 16_384), sound: m.sound === true }]
      : [];
  });
}

/**
 * «CHANGE THIS…» OVER A MONTAGE (docs/design/approved/17-Editing.png). The page sends what
 * its files are, a few small pictures of them, the words said in them and the list as it
 * is; the answer is the list as it becomes. The files never come here, and nothing of it
 * is kept: the montage is on the person's device (lib/editing/cut-store.ts).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("edit-stage", user))) return refuse("not_enabled", 404);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const said = typeof body?.said === "string" ? body.said.trim() : "";
  if (!body || said.length < 2) return refuse("too_short", 400);
  if (said.length > MAX_CUT_SAID) return refuse("too_long", 400, { limit: MAX_CUT_SAID });
  const media = readMediaList(body.media);
  if (media.length === 0) return refuse("no_media", 400);
  const cut = readCut(body.cut, media) ?? emptyCut();
  const frames = (Array.isArray(body.frames) ? body.frames : []).slice(0, MAX_FRAMES).filter((f): f is CutFrame => {
    const x = f as Partial<CutFrame> | null;
    return Boolean(x) && typeof x!.media === "string" && media.some((m) => m.id === x!.media) && typeof x!.at === "number" && Number.isFinite(x!.at) && typeof x!.data === "string" && x!.data.startsWith("/9j/") && x!.data.length <= MAX_FRAME_CHARS && /^[A-Za-z0-9+/=]+$/.test(x!.data);
  });
  const only = typeof body.only === "string" && [...cut.shots, ...cut.titles, ...cut.subs, ...cut.sounds].some((x) => x.id === body.only) ? body.only : null;
  if (typeof body.only === "string" && !only) return refuse("not_found", 404);
  const { allowed } = await checkRateLimit({ scope: "edit_cut", identifier: user.id, maxAttempts: 200, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const work = await workSignal(request, user);
  try {
    const ui = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";
    const step = await writeCut({ user, said, language: resolveLanguage(said, ui), cut, media, frames, only, now: typeof body.now === "number" && Number.isFinite(body.now) ? body.now : null, signal: work });
    if (!step.ok) return step.response;
    if (!step.value.ok) return refuse("declined", 422, { why: step.value.refused, creditsCharged: step.creditsCharged });
    const { cut: next, reply, shorts, changed } = step.value;
    return NextResponse.json({ ok: true, cut: next, reply, shorts, changed, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/editing/cut", err);
    return refuse("failed", 500);
  }
}
