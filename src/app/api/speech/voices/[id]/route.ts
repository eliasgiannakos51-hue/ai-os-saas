import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { sampleOf } from "@/lib/footage/voices";
import { refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** How one voice sounds, in the language of `?lang=`: a few words, free. */
export async function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const open = await Promise.all([isFeatureOn("audio-stage", user), isFeatureOn("avatar-stage", user)]);
  if (!open.some(Boolean)) return refuse("not_enabled", 404);
  if (!/^[A-Za-z0-9]{10,40}$/.test(id)) return refuse("not_found", 404);
  const { allowed } = await checkRateLimit({ scope: "speech_sample", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  try {
    const data = await sampleOf(id, new URL(request.url).searchParams.get("lang") ?? "en");
    if (!data) return refuse("not_found", 404);
    return new NextResponse(new Uint8Array(data), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" } });
  } catch (err) {
    logApiError("/api/speech/voices/[id]", err);
    return refuse("failed", 500);
  }
}
