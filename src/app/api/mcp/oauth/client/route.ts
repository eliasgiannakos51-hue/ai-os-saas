import { NextResponse } from "next/server";
import { clientDocument } from "@/lib/mcp/oauth";
import { getClientIp } from "@/lib/get-client-ip";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * WHO IONEXA IS, for an app that reads it instead of taking a registration (an
 * OAuth Client ID Metadata Document; lib/mcp/oauth.ts). Public, and nothing in
 * it is anybody's: its address is the client's name, so it says it of itself.
 */
export async function GET(request: Request) {
  const { allowed } = await checkRateLimit({ scope: "mcp_oauth_client", identifier: getClientIp(request), maxAttempts: 240, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const site = getSiteUrl().replace(/\/+$/, "");
  return NextResponse.json({ client_id: `${site}/api/mcp/oauth/client`, ...clientDocument(site) }, { headers: { "Cache-Control": "public, max-age=3600" } });
}
