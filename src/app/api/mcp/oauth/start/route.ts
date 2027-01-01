import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { isFeatureOn } from "@/lib/flags/flags";
import { encryptionAvailable } from "@/lib/integrations/crypto";
import { logApiError } from "@/lib/log-error";
import { McpError } from "@/lib/mcp/client";
import { maxMcpServersForPlan } from "@/lib/mcp/limits";
import { authorizeAddress, discoverSignIn, introduce, newProof } from "@/lib/mcp/oauth";
import { PENDING_COOKIE, PENDING_SECONDS, sealPending } from "@/lib/mcp/pending";
import { parseMcpUrl } from "@/lib/mcp/ssrf";
import { listMcpServers } from "@/lib/mcp/store";
import { MCP_LIMITS } from "@/lib/mcp/types";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireJsonBody } from "@/lib/security/cross-site";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

/**
 * BEGIN SIGNING IN TO AN APP (lib/mcp/oauth.ts). POST { name, url }: the app is
 * asked where its sign-in is, told who is asking, and the answer is the address
 * of ITS page — the browser goes there, and nothing is stored but the sealed
 * cookie the way back needs. Whatever can be refused is refused before the
 * person is asked to approve anything over there.
 */
export async function POST(request: Request) {
  const refuse = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("connect-stage", user))) return refuse("not_enabled", 404);
  try {
    const limited = await checkRateLimit({ scope: "mcp_add", identifier: user.id, maxAttempts: 20, windowMinutes: 60 });
    if (!limited.allowed) return refuse("rate_limited", 429);
    if (requireJsonBody(request)) return refuse("bad_request", 415);
    const body = (await request.json().catch(() => null)) as { name?: unknown; url?: unknown } | null;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name || name.length > MCP_LIMITS.maxNameChars) return refuse("bad_name", 400);
    const parsed = parseMcpUrl(typeof body?.url === "string" ? body.url : "");
    if (!parsed.ok) return refuse(parsed.reason, 400);
    if (!encryptionAvailable()) return refuse("encryption_unavailable", 503);
    const url = parsed.url.toString();
    const mine = await listMcpServers(user.id);
    // Signing in again to one that is already here takes no new place.
    if (!isAdminEmail(user.email) && !mine.some((s) => s.url === url) && mine.length >= maxMcpServersForPlan(await resolveEffectivePlanSlug(user))) return refuse("limit", 403);

    const site = getSiteUrl().replace(/\/+$/, "");
    const plan = await discoverSignIn(url);
    if (!plan) return refuse("no_sign_in", 422);
    const client = await introduce(plan, site);
    const proof = newProof();
    const response = NextResponse.json({ ok: true, address: authorizeAddress(plan, { clientId: client.clientId, site, state: proof.state, challenge: proof.challenge }) });
    response.cookies.set({
      name: PENDING_COOKIE,
      value: sealPending(user.id, { state: proof.state, verifier: proof.verifier, at: Date.now(), name, url, issuer: plan.issuer, clientId: client.clientId, clientSecret: client.clientSecret, tokenEndpoint: plan.tokenEndpoint, revocationEndpoint: plan.revocationEndpoint, resource: plan.resource }),
      httpOnly: true,
      // `lax`: a strict cookie is not sent when the app sends the person back.
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/mcp/oauth",
      maxAge: PENDING_SECONDS,
    });
    return response;
  } catch (err) {
    if (err instanceof McpError) return refuse(err.kind, 422);
    logApiError("/api/mcp/oauth/start", err);
    return refuse("add_failed", 500);
  }
}
