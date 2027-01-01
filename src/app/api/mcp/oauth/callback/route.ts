import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { safeErrorDetail, secretsMatch } from "@/lib/integrations/crypto";
import { logApiError } from "@/lib/log-error";
import { listMcpTools } from "@/lib/mcp/client";
import { exchangeCode, revokeAccess, type OAuthKeep } from "@/lib/mcp/oauth";
import { PENDING_COOKIE, openPending } from "@/lib/mcp/pending";
import { addMcpServer, reconnectMcpServer } from "@/lib/mcp/store";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

/**
 * THE WAY BACK FROM AN APP'S OWN SIGN-IN (lib/mcp/oauth.ts). Nothing is stored
 * unless the sealed cookie opens for the account that is signed in here, its
 * `state` is the one that came back, and the answer is from the app that was
 * asked (lib/mcp/pending.ts). The access is then tried — the app lists its
 * tools — before it is called connected; one that cannot be stored is given back.
 */
export async function GET(request: Request) {
  const back = (status: string, id?: string) => {
    const response = NextResponse.redirect(`${getSiteUrl().replace(/\/+$/, "")}/dashboard/integrations?status=${status}${id ? `&app=${encodeURIComponent(id)}` : ""}`);
    response.cookies.set({ name: PENDING_COOKIE, value: "", path: "/api/mcp/oauth", maxAge: 0 });
    return response;
  };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("connect-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });

  const q = new URL(request.url).searchParams;
  const pending = openPending(user.id, (await cookies()).get(PENDING_COOKIE)?.value);
  const state = q.get("state");
  if (!pending || !state || !secretsMatch(state, pending.state)) return back("invalid_state");
  // An answer that says who it is from has to be from the one that was asked (RFC 9207).
  const from = q.get("iss");
  if (from && from.replace(/\/+$/, "") !== pending.issuer.replace(/\/+$/, "")) return back("invalid_state");
  if (q.get("error")) return back(q.get("error") === "access_denied" ? "cancelled" : "provider_error");
  const code = q.get("code");
  if (!code) return back("invalid_response");

  let keep: OAuthKeep | null = null;
  let token: string | null = null;
  try {
    const access = await exchangeCode(pending, { code, verifier: pending.verifier, site: getSiteUrl().replace(/\/+$/, "") });
    token = access.accessToken;
    keep = { clientId: pending.clientId, clientSecret: pending.clientSecret, tokenEndpoint: pending.tokenEndpoint, revocationEndpoint: pending.revocationEndpoint, resource: pending.resource, refreshToken: access.refreshToken, expiresAt: access.expiresAt };
  } catch (err) {
    logApiError("/api/mcp/oauth/callback", safeErrorDetail(err), { stage: "exchange" });
    return back("exchange_failed");
  }
  const giveBack = async (status: string) => {
    await revokeAccess(keep!, token);
    return back(status);
  };
  try {
    const tools = await listMcpTools(pending.url, token);
    if (tools.length === 0) return giveBack("no_tools");
    const saved = await addMcpServer({ userId: user.id, name: pending.name, url: pending.url, token, tools, oauth: keep });
    if (saved.ok) return back("connected", saved.server.id);
    if (saved.reason === "duplicate" && (await reconnectMcpServer(user.id, pending.url, { token, oauth: keep, tools }))) return back("connected");
    return giveBack("save_failed");
  } catch (err) {
    logApiError("/api/mcp/oauth/callback", safeErrorDetail(err), { stage: "tools" });
    return giveBack("error");
  }
}
