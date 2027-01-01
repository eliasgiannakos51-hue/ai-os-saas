import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { presenterView } from "@/lib/footage/presenters";
import { AVATAR_RATIOS, BACKDROP_IDS, PRESENTER_IDS, type Avatar, type Backdrop, type Presenter } from "@/lib/footage/speech";
import { refuse } from "@/lib/images/image-access";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
// The first time a presenter stands somewhere, the picture is drawn while this waits.
export const maxDuration = 120; // @function-limit 120

/** A ready-made presenter in a place (lib/footage/presenters.ts), as a picture for the screen: small by `?side=`. The same for everybody, and free. */
export async function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("avatar-stage", user))) return refuse("not_enabled", 404);
  const q = new URL(request.url).searchParams;
  const backdrop = (q.get("backdrop") ?? "plain") as Backdrop, ratio = (q.get("ratio") ?? "1:1") as Avatar["ratio"];
  if (!PRESENTER_IDS.includes(id as Presenter) || !BACKDROP_IDS.includes(backdrop) || !AVATAR_RATIOS.includes(ratio)) return refuse("not_found", 404);
  const { allowed } = await checkRateLimit({ scope: "presenter_view", identifier: user.id, maxAttempts: 400, windowMinutes: 60 });
  if (!allowed) return refuse("rate_limited", 429);
  try {
    const data = await presenterView(id as Presenter, backdrop, ratio, q.get("side") === "small" ? 320 : 1280);
    if (!data) return refuse("ai_unavailable", 503);
    return new NextResponse(new Uint8Array(data), { headers: { "Content-Type": data[0] === 0xff ? "image/jpeg" : "image/png", "Cache-Control": "private, max-age=604800" } });
  } catch (err) {
    logApiError("/api/speech/presenters/[id]", err);
    return refuse("failed", 500);
  }
}
