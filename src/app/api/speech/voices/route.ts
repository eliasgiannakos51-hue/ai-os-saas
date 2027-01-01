import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { listVoices } from "@/lib/footage/voices";
import { refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** The ready-made voices that can be used today (lib/footage/voices.ts), for the picker of Audio and of Avatars. */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const open = await Promise.all([isFeatureOn("audio-stage", user), isFeatureOn("avatar-stage", user)]);
  if (!open.some(Boolean)) return refuse("not_enabled", 404);
  const { allowed } = await checkRateLimit({ scope: "speech_voices", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  try {
    return NextResponse.json({ ok: true, voices: await listVoices() });
  } catch (err) {
    logApiError("/api/speech/voices", err);
    return refuse("failed", 500);
  }
}
