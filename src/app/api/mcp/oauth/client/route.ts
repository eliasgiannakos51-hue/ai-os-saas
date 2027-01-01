import { NextResponse } from "next/server";
import { clientDocument } from "@/lib/mcp/oauth";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * WHO IONEXA IS, for an app that reads it instead of taking a registration (an
 * OAuth Client ID Metadata Document; lib/mcp/oauth.ts). Public, and nothing in
 * it is anybody's: its address is the client's name, so it says it of itself.
 */
export function GET() {
  const site = getSiteUrl().replace(/\/+$/, "");
  return NextResponse.json({ client_id: `${site}/api/mcp/oauth/client`, ...clientDocument(site) }, { headers: { "Cache-Control": "public, max-age=3600" } });
}
