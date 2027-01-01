import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { encryptSecret, decryptSecret, tokenContext, safeErrorDetail } from "@/lib/integrations/crypto";
import { renewAccess, revokeAccess, type OAuthKeep } from "@/lib/mcp/oauth";
import type { McpServerSummary, McpToolSummary, McpUse } from "@/lib/mcp/types";

/**
 * Apps connected by address, as the server keeps them. Every read and write
 * here names the caller's user id; no function takes a row id alone, so one
 * person can never reach another's app through this file. The token is
 * encrypted with the person's own binding (tokenContext) and is decrypted
 * only by getMcpServerForUse, for the one call that is about to send it.
 */

const ROW_CAP = 100;

type Row = {
  id: string;
  user_id: string;
  name: string;
  url: string;
  auth_token_encrypted: string | null;
  tools: unknown;
  tools_checked_at: string | null;
  status: "connected" | "error";
  created_at: string;
  // 20270102010000_mcp_sign_in.sql: not there until it is run.
  oauth_encrypted?: string | null;
  activity?: unknown;
};

const KEPT_USES = 20;

function readUses(raw: unknown): McpUse[] {
  return (Array.isArray(raw) ? raw : []).flatMap((u) => {
    const r = u as Partial<McpUse> | null;
    return r && typeof r.at === "string" && typeof r.tool === "string" ? [{ at: r.at, tool: r.tool, ok: r.ok === true, pressed: r.pressed === true }] : [];
  }).slice(0, KEPT_USES);
}

function summarise(row: Row): McpServerSummary {
  let host = "";
  try {
    host = new URL(row.url).host;
  } catch {
    host = "";
  }
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    host,
    tools: Array.isArray(row.tools) ? (row.tools as McpToolSummary[]) : [],
    toolsCheckedAt: row.tools_checked_at,
    status: row.status,
    hasToken: Boolean(row.auth_token_encrypted),
    createdAt: row.created_at,
    signedIn: Boolean(row.oauth_encrypted),
    activity: readUses(row.activity),
  };
}

export async function listMcpServers(userId: string): Promise<McpServerSummary[]> {
  const { data, error } = await createAdminClient()
    .from("mcp_servers")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(ROW_CAP);
  if (error) {
    logApiError("mcp:list", error, { userId });
    return [];
  }
  return ((data ?? []) as Row[]).map(summarise);
}

export async function countMcpServers(userId: string): Promise<number> {
  const { count, error } = await createAdminClient().from("mcp_servers").select("id", { count: "exact", head: true }).eq("user_id", userId);
  if (error) {
    logApiError("mcp:count", error, { userId });
    return 0;
  }
  return count ?? 0;
}

export async function addMcpServer(params: {
  userId: string;
  name: string;
  url: string;
  token: string | null;
  tools: McpToolSummary[];
  /** With a sign-in: what keeps it alive. */
  oauth?: OAuthKeep;
}): Promise<{ ok: true; server: McpServerSummary } | { ok: false; reason: "duplicate" | "error" }> {
  const { data, error } = await createAdminClient()
    .from("mcp_servers")
    .insert({
      user_id: params.userId,
      name: params.name,
      url: params.url,
      auth_token_encrypted: params.token ? encryptSecret(params.token, tokenContext(params.userId, "mcp", "access")) : null,
      tools: params.tools,
      tools_checked_at: new Date().toISOString(),
      status: "connected",
      ...(params.oauth ? { oauth_encrypted: keepText(params.userId, params.oauth) } : {}),
    })
    .select("*")
    .single();
  if (error || !data) {
    if (error?.code === "23505") return { ok: false, reason: "duplicate" };
    logApiError("mcp:add", error ?? "no row", { userId: params.userId });
    return { ok: false, reason: "error" };
  }
  return { ok: true, server: summarise(data as Row) };
}

const keepText = (userId: string, keep: OAuthKeep) => encryptSecret(JSON.stringify(keep), tokenContext(userId, "mcp", "oauth"));

function readKeep(userId: string, text: string | null | undefined): OAuthKeep | null {
  if (!text) return null;
  const keep = JSON.parse(decryptSecret(text, tokenContext(userId, "mcp", "oauth"))) as OAuthKeep;
  return typeof keep?.clientId === "string" && typeof keep.tokenEndpoint === "string" ? keep : null;
}

/** Signed in to again: the same row, with the new access. */
export async function reconnectMcpServer(userId: string, url: string, access: { token: string; oauth: OAuthKeep; tools: McpToolSummary[] }): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("mcp_servers")
    .update({ auth_token_encrypted: encryptSecret(access.token, tokenContext(userId, "mcp", "access")), oauth_encrypted: keepText(userId, access.oauth), tools: access.tools, tools_checked_at: new Date().toISOString(), status: "connected" })
    .eq("user_id", userId)
    .eq("url", url)
    .select("id");
  if (error) logApiError("mcp:reconnect", error, { userId });
  return (data ?? []).length > 0;
}

/** One line for the person: what the app was asked. A write that fails is logged and stops nothing. */
export async function recordMcpUse(userId: string, id: string, use: McpUse): Promise<void> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("mcp_servers").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error || !data || !("activity" in data)) return;
  const { error: saveError } = await admin.from("mcp_servers").update({ activity: [use, ...readUses((data as Row).activity)].slice(0, KEPT_USES) }).eq("id", id).eq("user_id", userId);
  if (saveError) logApiError("mcp:activity", saveError, { userId });
}

export async function deleteMcpServer(userId: string, id: string): Promise<boolean> {
  // THE APP IS TOLD FIRST, while there is still something to tell it with. Our copy goes whatever it answers.
  const { data: row } = await createAdminClient().from("mcp_servers").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  try {
    const keep = readKeep(userId, (row as Row | null)?.oauth_encrypted);
    if (keep) await revokeAccess(keep, (row as Row).auth_token_encrypted ? decryptSecret((row as Row).auth_token_encrypted!, tokenContext(userId, "mcp", "access")) : null);
  } catch (err) {
    logApiError("mcp:revoke", safeErrorDetail(err), { userId });
  }
  const { data, error } = await createAdminClient().from("mcp_servers").delete().eq("id", id).eq("user_id", userId).select("id");
  if (error) {
    logApiError("mcp:delete", error, { userId });
    return false;
  }
  return (data ?? []).length > 0;
}

export async function saveMcpTools(userId: string, id: string, tools: McpToolSummary[], status: "connected" | "error"): Promise<void> {
  const { error } = await createAdminClient()
    .from("mcp_servers")
    .update({ tools, status, tools_checked_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) logApiError("mcp:save-tools", error, { userId });
}

/** The server as a call needs it: its address, its tools and its token in the clear. */
export async function getMcpServerForUse(
  userId: string,
  id: string
): Promise<{ ok: true; summary: McpServerSummary; token: string | null } | { ok: false; reason: "not_found" | "undecryptable" }> {
  const { data, error } = await createAdminClient().from("mcp_servers").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) {
    logApiError("mcp:get", error, { userId });
    return { ok: false, reason: "not_found" };
  }
  if (!data) return { ok: false, reason: "not_found" };
  const row = data as Row;
  let token: string | null = null;
  if (row.auth_token_encrypted) {
    try {
      token = decryptSecret(row.auth_token_encrypted, tokenContext(userId, "mcp", "access"));
    } catch (err) {
      logApiError("mcp:decrypt", safeErrorDetail(err), { userId });
      return { ok: false, reason: "undecryptable" };
    }
  }
  // ACCESS THAT IS RUNNING OUT IS RENEWED BEFORE IT IS USED. One the app will not
  // renew is left as it is: the call that follows is refused by the app itself,
  // and the screen asks for the sign-in again.
  try {
    const keep = readKeep(userId, row.oauth_encrypted);
    if (keep?.expiresAt && keep.expiresAt < Date.now() + 60_000 && keep.refreshToken) {
      const access = await renewAccess(keep);
      token = access.accessToken;
      const { error: saveError } = await createAdminClient()
        .from("mcp_servers")
        .update({ auth_token_encrypted: encryptSecret(access.accessToken, tokenContext(userId, "mcp", "access")), oauth_encrypted: keepText(userId, { ...keep, refreshToken: access.refreshToken, expiresAt: access.expiresAt }) })
        .eq("id", id)
        .eq("user_id", userId);
      if (saveError) logApiError("mcp:renew", saveError, { userId });
    }
  } catch (err) {
    logApiError("mcp:renew", safeErrorDetail(err), { userId });
  }
  return { ok: true, summary: summarise(row), token };
}
