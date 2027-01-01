import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { guardedExchange, McpError, type RawReply } from "@/lib/mcp/client";
import { parseMcpUrl } from "@/lib/mcp/ssrf";
import { MCP_LIMITS } from "@/lib/mcp/types";

/**
 * SIGNING IN TO AN APP THAT SPEAKS MCP (the protocol's own authorization:
 * OAuth 2.1 with PKCE), so that Notion or Linear is connected with its own
 * sign-in page and no token is copied from anywhere.
 *
 * NOTHING HAS TO BE SET UP WITH EACH COMPANY. The app says where its sign-in
 * is (RFC 9728, RFC 8414) and lets a client introduce itself (RFC 7591), or read
 * who it is from an address of its own (a Client ID Metadata Document,
 * /api/mcp/oauth/client). One that offers neither cannot be connected this
 * way, and the screen does not offer it.
 *
 * EVERYTHING THE APP SAYS ABOUT ITS SIGN-IN IS CHECKED BEFORE IT IS USED. Every
 * address in it passes the guard the connection itself passes
 * (lib/mcp/ssrf.ts), and the metadata must be the metadata of the issuer that was asked
 * for: otherwise an app could send the person, or their code, to
 * somebody else's door.
 *
 * `exchange` is a parameter so that scripts/tests/mcp-oauth.test.mjs answers as
 * such a server does.
 */
export type Exchange = (method: "GET" | "POST", url: URL, headers: Record<string, string>, body: string, deadline: number) => Promise<RawReply>;

export type SignInPlan = {
  issuer: string;
  authorizeEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint: string | null;
  registrationEndpoint: string | null;
  /** Reads who the client is from an address instead of a registration. */
  readsClientDocument: boolean;
  /** What the access is for: sent with every request for one (RFC 8707). */
  resource: string;
  scope: string | null;
};

/** What keeps a signed-in connection alive; stored encrypted (lib/mcp/store.ts). */
export type OAuthKeep = {
  clientId: string;
  clientSecret: string | null;
  tokenEndpoint: string;
  revocationEndpoint: string | null;
  resource: string;
  refreshToken: string | null;
  /** When the access runs out, in ms; null when the app does not say. */
  expiresAt: number | null;
};

const JSON_HEADERS = { Accept: "application/json", "User-Agent": "Ionexa-MCP/1" };

function read(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** An address the app gave, usable only if the guard would let it be opened. */
function door(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const parsed = parseMcpUrl(v);
  return parsed.ok ? parsed.url.toString() : null;
}

const bare = (s: string) => s.replace(/\/+$/, "");

/** `name="value"` out of a WWW-Authenticate header. */
export function challengeParam(header: string, name: string): string | null {
  return header.match(new RegExp(`(?:^|[\\s,])${name}="([^"]*)"`, "i"))?.[1] ?? null;
}

/** Where a document may be, for an address with or without a path of its own. */
function wellKnown(base: URL, name: string): URL[] {
  const path = bare(base.pathname);
  const list = [`${base.origin}/.well-known/${name}${path}`, ...(path ? [`${base.origin}/.well-known/${name}`] : [])];
  return list.map((u) => new URL(u));
}

async function firstDocument(urls: URL[], exchange: Exchange, deadline: number): Promise<Record<string, unknown> | null> {
  for (const url of urls) {
    const reply = await exchange("GET", url, JSON_HEADERS, "", deadline).catch((err) => {
      if (err instanceof McpError && err.kind === "blocked_address") throw err;
      return null;
    });
    if (reply?.status !== 200) continue;
    const doc = read(reply.text);
    if (doc) return doc;
  }
  return null;
}

/** How one signs in to this app, or null when it asks for no sign-in of this kind. */
export async function discoverSignIn(rawUrl: string, exchange: Exchange = guardedExchange): Promise<SignInPlan | null> {
  const parsed = parseMcpUrl(rawUrl);
  if (!parsed.ok) throw new McpError("bad_url", parsed.reason);
  const url = parsed.url;
  const deadline = Date.now() + MCP_LIMITS.totalTimeoutMs;

  const knock = await exchange("POST", url, { ...JSON_HEADERS, Accept: "application/json, text/event-stream", "Content-Type": "application/json" }, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ionexa", version: "1" } } }), deadline);
  if (knock.status !== 401) return null;
  const challenge = String(knock.headers["www-authenticate"] ?? "");

  const told = door(challengeParam(challenge, "resource_metadata"));
  const resourceDoc = await firstDocument([...(told ? [new URL(told)] : []), ...wellKnown(url, "oauth-protected-resource")], exchange, deadline);
  const servers = Array.isArray(resourceDoc?.authorization_servers) ? resourceDoc.authorization_servers : [];
  const issuer = door(servers[0]) ?? url.origin;
  // Another app's resource is another app's access: the one named here has to be this address, or the site it is on.
  const named = door(resourceDoc?.resource);
  const resource = named && new URL(named).origin === url.origin ? String(resourceDoc!.resource) : bare(url.toString());

  const at = new URL(issuer);
  const meta = await firstDocument([...wellKnown(at, "oauth-authorization-server"), ...wellKnown(at, "openid-configuration"), new URL(`${bare(at.toString())}/.well-known/openid-configuration`)], exchange, deadline);
  if (!meta || typeof meta.issuer !== "string" || bare(meta.issuer) !== bare(issuer)) return null;
  const authorizeEndpoint = door(meta.authorization_endpoint);
  const tokenEndpoint = door(meta.token_endpoint);
  if (!authorizeEndpoint || !tokenEndpoint) return null;
  // No PKCE, no sign-in: without it a code that is overheard is a connection.
  const methods = meta.code_challenge_methods_supported;
  if (!Array.isArray(methods) || !methods.includes("S256")) return null;
  const registrationEndpoint = door(meta.registration_endpoint);
  const readsClientDocument = meta.client_id_metadata_document_supported === true;
  if (!registrationEndpoint && !readsClientDocument) return null;
  const scopes = challengeParam(challenge, "scope") ?? (Array.isArray(resourceDoc?.scopes_supported) ? resourceDoc.scopes_supported.filter((s) => typeof s === "string").join(" ") : "");
  return {
    issuer: meta.issuer,
    authorizeEndpoint,
    tokenEndpoint,
    revocationEndpoint: door(meta.revocation_endpoint),
    registrationEndpoint,
    readsClientDocument,
    resource,
    scope: scopes.trim().slice(0, 1000) || null,
  };
}

/** Who is asking, as it is told to the app or read by it. */
export function clientDocument(site: string): Record<string, unknown> & { redirect_uris: string[] } {
  return {
    client_name: "Ionexa",
    client_uri: site,
    redirect_uris: [`${site}/api/mcp/oauth/callback`],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}

/** The name this app knows us by: told once at its registration, or read from our own address. */
export async function introduce(plan: SignInPlan, site: string, exchange: Exchange = guardedExchange): Promise<{ clientId: string; clientSecret: string | null }> {
  if (!plan.registrationEndpoint) return { clientId: `${site}/api/mcp/oauth/client`, clientSecret: null };
  const reply = await exchange("POST", new URL(plan.registrationEndpoint), { ...JSON_HEADERS, "Content-Type": "application/json" }, JSON.stringify(clientDocument(site)), Date.now() + MCP_LIMITS.totalTimeoutMs);
  const doc = reply.status === 200 || reply.status === 201 ? read(reply.text) : null;
  if (typeof doc?.client_id !== "string" || !doc.client_id) {
    if (plan.readsClientDocument) return { clientId: `${site}/api/mcp/oauth/client`, clientSecret: null };
    throw new McpError("unauthorized", "The app did not accept the registration.");
  }
  return { clientId: doc.client_id, clientSecret: typeof doc.client_secret === "string" ? doc.client_secret : null };
}

export function newProof(): { state: string; verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  return { state: randomBytes(24).toString("base64url"), verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function authorizeAddress(plan: SignInPlan, o: { clientId: string; site: string; state: string; challenge: string }): string {
  const url = new URL(plan.authorizeEndpoint);
  const p = url.searchParams;
  p.set("response_type", "code");
  p.set("client_id", o.clientId);
  p.set("redirect_uri", `${o.site}/api/mcp/oauth/callback`);
  p.set("state", o.state);
  p.set("code_challenge", o.challenge);
  p.set("code_challenge_method", "S256");
  p.set("resource", plan.resource);
  if (plan.scope) p.set("scope", plan.scope);
  return url.toString();
}

export type Access = { accessToken: string; refreshToken: string | null; expiresAt: number | null };

async function askForAccess(at: { tokenEndpoint: string; clientId: string; clientSecret: string | null }, fields: Record<string, string>, exchange: Exchange): Promise<Access> {
  const form = new URLSearchParams({ ...fields, client_id: at.clientId, ...(at.clientSecret ? { client_secret: at.clientSecret } : {}) });
  const reply = await exchange("POST", new URL(at.tokenEndpoint), { ...JSON_HEADERS, "Content-Type": "application/x-www-form-urlencoded" }, form.toString(), Date.now() + MCP_LIMITS.totalTimeoutMs);
  const doc = reply.status === 200 ? read(reply.text) : null;
  if (typeof doc?.access_token !== "string" || !doc.access_token || doc.access_token.length > MCP_LIMITS.maxTokenChars) throw new McpError("unauthorized", "The app gave no access.");
  const seconds = typeof doc.expires_in === "number" && doc.expires_in > 0 ? doc.expires_in : null;
  return { accessToken: doc.access_token, refreshToken: typeof doc.refresh_token === "string" ? doc.refresh_token : null, expiresAt: seconds === null ? null : Date.now() + seconds * 1000 };
}

export function exchangeCode(at: { tokenEndpoint: string; clientId: string; clientSecret: string | null; resource: string }, o: { code: string; verifier: string; site: string }, exchange: Exchange = guardedExchange): Promise<Access> {
  return askForAccess(at, { grant_type: "authorization_code", code: o.code, code_verifier: o.verifier, redirect_uri: `${o.site}/api/mcp/oauth/callback`, resource: at.resource }, exchange);
}

/** New access for a connection whose own ran out. An app that gives no new refresh token keeps the old one. */
export async function renewAccess(keep: OAuthKeep, exchange: Exchange = guardedExchange): Promise<Access> {
  if (!keep.refreshToken) throw new McpError("unauthorized", "The sign-in ran out.");
  const next = await askForAccess(keep, { grant_type: "refresh_token", refresh_token: keep.refreshToken, resource: keep.resource }, exchange);
  return { ...next, refreshToken: next.refreshToken ?? keep.refreshToken };
}

/** Told to the app that the connection is over. What it answers changes nothing here: our own copy goes either way. */
export async function revokeAccess(keep: OAuthKeep, accessToken: string | null, exchange: Exchange = guardedExchange): Promise<boolean> {
  if (!keep.revocationEndpoint) return false;
  const token = keep.refreshToken ?? accessToken;
  if (!token) return false;
  const form = new URLSearchParams({ token, token_type_hint: keep.refreshToken ? "refresh_token" : "access_token", client_id: keep.clientId, ...(keep.clientSecret ? { client_secret: keep.clientSecret } : {}) });
  const reply = await exchange("POST", new URL(keep.revocationEndpoint), { ...JSON_HEADERS, "Content-Type": "application/x-www-form-urlencoded" }, form.toString(), Date.now() + MCP_LIMITS.requestTimeoutMs).catch(() => null);
  return reply?.status === 200;
}
