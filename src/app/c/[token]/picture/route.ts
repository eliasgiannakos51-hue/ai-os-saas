import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/get-client-ip";
import { logApiError } from "@/lib/log-error";
import { PART_KEY } from "@/lib/client-link/rules";
import { linkAt, pictureOf } from "@/lib/client-link/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A picture of a customer's page, by its place in the result (lib/client-link/store.ts, pictureOf). Its address says nothing about the account, and stops answering with the link. */
export async function GET(request: Request, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params, part = new URL(request.url).searchParams.get("part") ?? "", none = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!PART_KEY.test(part)) return none();
  const { allowed } = await checkRateLimit({ scope: "client_picture", identifier: getClientIp(request), maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return new Response(null, { status: 429 });
  try {
    const admin = createAdminClient(), found = await linkAt(admin, token), picture = found && (await pictureOf(admin, found.link, part));
    if (!picture) return none();
    return new Response(new Uint8Array(picture.data), { headers: { "Content-Type": picture.mime, "Cache-Control": "private, max-age=120", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" } });
  } catch (err) {
    logApiError("/c/[token]/picture", err);
    return none();
  }
}
