import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { listen, listenUsd, type Heard } from "@/lib/editing/cut-listen";
import { voicesReady } from "@/lib/footage/voices";
import { footageGate } from "@/lib/footage/make";
import { refuse } from "@/lib/images/image-access";
import { paidPicture } from "@/lib/images/paid-picture";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

/** What a request may carry here; ten minutes of speech as the page packs it are under half of it. */
const MAX_BYTES = 4_200_000;
const MAX_SECONDS = 620;

/**
 * WHAT IS SAID IN A PIECE OF THE PERSON'S SOUND, word by word with its seconds, for
 * subtitles (docs/design/approved/17-Editing.png). The page sends only the sound, ten
 * minutes at a time (lib/editing/cut-media.ts); it is forwarded and gone. The price is of
 * its seconds, and the words with no sound cost the seconds that were listened to.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("edit-stage", user))) return refuse("not_enabled", 404);
  if (!voicesReady()) return refuse("not_configured", 503);
  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio"), seconds = Number(form?.get("seconds"));
  if (!(audio instanceof Blob) || audio.size < 200 || !/^audio\/(ogg|wav)/.test(audio.type) || !(seconds > 0) || seconds > MAX_SECONDS) return refuse("invalid_body", 400);
  if (audio.size > MAX_BYTES) return refuse("too_large", 413);
  const { allowed } = await checkRateLimit({ scope: "subtitles", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  const gate = await footageGate(user);
  if (gate instanceof NextResponse) return gate;
  const work = await workSignal(request, user);
  try {
    const heard = await paidPicture<Extract<Heard, { ok: true }>>({
      user, gate, endpoint: "subtitles", feature: "subtitles", usd: listenUsd(seconds), route: "/api/editing/subtitles",
      fingerprint: `${audio.size}:${seconds}:${String(form?.get("name") ?? "").slice(0, 80)}`, metadata: { seconds: Math.round(seconds) },
      run: async (costs) => {
        const out = await listen(audio, seconds, work);
        if (!out.ok) return out;
        costs.recordExternal("transcribe", { provider: "elevenlabs", usdCost: listenUsd(Math.min(out.seconds, MAX_SECONDS)), units: Math.ceil(out.seconds), unit: "second" });
        return { ok: true, value: out };
      },
    });
    if (!heard.ok) return heard.response;
    return NextResponse.json({ ok: true, words: heard.value.words, language: heard.value.language, creditsCharged: heard.creditsCharged });
  } catch (err) {
    logApiError("/api/editing/subtitles", err);
    return refuse("failed", 500);
  }
}
