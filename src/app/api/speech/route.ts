import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { footageGate, type ProjectRow } from "@/lib/footage/make";
import { AVATAR_SECONDS, MAX_SPEECH_CHARS, PODCAST_MINUTES, SPEECH_KINDS, SPEECH_STYLES, VOICE_SECONDS, lineLimit, linesOf, readSpeech, type SpeechKind, type SpeechPlan, type SpeechStyle } from "@/lib/footage/speech";
import { showSpeech, writeSpeech } from "@/lib/footage/speak";
import { listVoices, voicesReady } from "@/lib/footage/voices";
import { loadSource } from "@/lib/footage/source";
import type { SpeechSource } from "@/lib/footage/source-words";
import { MAX_SAID } from "@/lib/footage/words";
import { refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { workSignal } from "@/lib/work/stop";
import { notAllowed } from "@/lib/safety/content-check";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/**
 * A NEW VOICE-OVER OR PODCAST (docs/design/approved/19-Audio.png), or what a presenter
 * says (18-Avatars.png): written from what was
 * said, or the person's own text line by line with not a word changed (`exact`: free).
 * It is then on the screen to read; what it costs to speak is on the button.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = body?.kind as SpeechKind;
  if (!(await isFeatureOn(kind === "avatar" ? "avatar-stage" : "audio-stage", user))) return refuse("not_enabled", 404);
  const style = body?.style as SpeechStyle;
  const exact = body?.exact === true && kind !== "podcast";
  const said = typeof body?.said === "string" ? body.said.trim() : "";
  const seconds = Number(body?.seconds);
  if (!body || !SPEECH_KINDS.includes(kind) || !SPEECH_STYLES.includes(style)) return refuse("invalid_body", 400);
  if (!exact && !(kind === "podcast" ? PODCAST_MINUTES.map((m) => m * 60) : kind === "avatar" ? [...AVATAR_SECONDS] : [...VOICE_SECONDS]).includes(seconds)) return refuse("invalid_body", 400);
  if (said.length < 3) return refuse("too_short", 400);
  const most = exact ? MAX_SPEECH_CHARS : MAX_SAID;
  if (said.length > most) return refuse("too_long", 400, { limit: most });
  if (!voicesReady()) return refuse("not_configured", 503);
  const { allowed } = await checkRateLimit({ scope: "speech_new", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  // A document of theirs, said aloud in short (the switch "listen-doc"): read here, by its address and their number.
  let source: SpeechSource | null = null;
  if (body.from !== undefined) {
    if (exact || kind === "avatar" || !(await isFeatureOn("listen-doc", user))) return refuse("invalid_body", 400);
    try {
      source = await loadSource(supabase, user.id, body.from);
    } catch (err) {
      logApiError("/api/speech", err, { stage: "document" });
      return refuse("failed", 500);
    }
    if (!source) return refuse("no_document", 404);
  }
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return gate;
  const work = await workSignal(request, user);
  // What is not made is said before anything is held or paid (lib/safety/content-check.ts).
  const no = await notAllowed(user, gate.plan, kind === "avatar" ? "avatar" : "audio", said, work);
  if (no) return no;
  try {
    const { error: absent } = await supabase.from("footage_projects").select("id").eq("user_id", user.id).limit(1);
    if (absent) return refuse("not_configured", 503);
    // The voices that were picked, if they are among the ready-made ones; two different ones for a podcast.
    const ours = await listVoices();
    const asked = (Array.isArray(body.voices) ? body.voices : []).map((v) => ours.find((x) => x.id === v)).filter((v): v is NonNullable<typeof v> => v !== undefined);
    const first = asked[0] ?? ours[0];
    const second = asked.slice(1).find((v) => v.id !== first?.id) ?? ours.find((v) => v.id !== first?.id && v.gender !== first?.gender) ?? ours.find((v) => v.id !== first?.id);
    const voices = (kind === "podcast" ? [first, second] : [first]).filter((v): v is NonNullable<typeof v> => v !== undefined).map(({ id, name }) => ({ id, name }));
    if (voices.length < (kind === "podcast" ? 2 : 1)) return refuse("ai_unavailable", 503);
    const ui = typeof body.locale === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(body.locale) ? body.locale : "en";
    const language = resolveLanguage(said, ui);
    let plan: SpeechPlan, title: string, reply = "", creditsCharged = 0;
    if (exact) {
      const own = readSpeech({ kind, style, voices, lines: linesOf(said, language, lineLimit(kind)) });
      if (!own) return refuse("too_short", 400);
      plan = own;
      title = own.lines[0].text.slice(0, 60);
    } else {
      const step = await writeSpeech({ user, kind, said, language, seconds, style, voices, source, signal: work });
      if (!step.ok) return step.response;
      if (!step.value.ok) return refuse("declined", 422, { why: step.value.refused, creditsCharged: step.creditsCharged });
      ({ plan, title, reply } = step.value);
      creditsCharged = step.creditsCharged;
    }
    // Who says it and where, for a presenter: what it does not know becomes the first of each.
    if (kind === "avatar") plan = readSpeech({ ...plan, avatar: body.avatar }) ?? plan;
    const { data: row, error } = await supabase.from("footage_projects").insert({ user_id: user.id, kind, title, plan }).select("*").single();
    if (error || !row) throw error ?? new Error("no row");
    return NextResponse.json({ ok: true, project: await showSpeech(row as ProjectRow), reply, creditsCharged });
  } catch (err) {
    logApiError("/api/speech", err);
    return refuse("failed", 500);
  }
}
