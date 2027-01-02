import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMissingTable } from "@/lib/assistant/missing-table";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isSuspended } from "@/lib/auth/suspension";
import { hasActiveBetaBypass } from "@/lib/beta";
import { accountHasCapability } from "@/lib/billing/capability-gate";
import { resolveEffectivePlan } from "@/lib/billing/credits";
import { isFeatureOn } from "@/lib/flags/flags";
import { getClientIp } from "@/lib/get-client-ip";
import { checkRateLimit, countRateLimitHits, recordRateLimitHit } from "@/lib/rate-limit";
import { MOST_KEYS, hashOf, keyIn, newKey } from "@/lib/api/key";

/** The keys of one account, and whose a key is (docs/QUEUE.md PAR-28). Every query names the account; the key itself is in none. */
export type KeyLine = { id: string; name: string; starts: string; madeAt: string; usedAt: string | null };
const COLUMNS = "id, name, starts, created_at, last_used_at";
const line = (r: Record<string, unknown>): KeyLine => ({ id: String(r.id), name: String(r.name), starts: String(r.starts), madeAt: String(r.created_at), usedAt: (r.last_used_at as string | null) ?? null });

/** For whoever the switch is open to and has a plan with it (lib/billing/plans.ts, publicApi: Professional and above). */
export async function mayHaveKeys(user: User): Promise<"yes" | "not_enabled" | "plan"> {
  if (!(await isFeatureOn("public-api", user))) return "not_enabled";
  if (isAdminEmail(user.email) || (await hasActiveBetaBypass(user))) return "yes";
  const plan = await resolveEffectivePlan(user);
  return accountHasCapability(plan?.slug, "publicApi", false) ? "yes" : "plan";
}

export async function keysOf(userId: string): Promise<KeyLine[] | "not_ready"> {
  const { data, error } = await createAdminClient().from("api_keys").select(COLUMNS).eq("user_id", userId).is("revoked_at", null).order("created_at", { ascending: false }).limit(MOST_KEYS);
  if (isMissingTable(error)) return "not_ready";
  if (error) throw error;
  return (data ?? []).map(line);
}
/** The one time that the key itself is seen. */
export async function makeKey(userId: string, name: string): Promise<{ key: string; line: KeyLine } | "full" | "not_ready"> {
  const there = await keysOf(userId);
  if (there === "not_ready") return there;
  if (there.length >= MOST_KEYS) return "full";
  const made = newKey(), { data, error } = await createAdminClient().from("api_keys").insert({ user_id: userId, name, starts: made.starts, hash: made.hash }).select(COLUMNS).single();
  if (error) throw error;
  return { key: made.key, line: line(data as Record<string, unknown>) };
}
export async function revokeKey(userId: string, id: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from("api_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId).is("revoked_at", null).select("id").maybeSingle();
  if (error) throw error;
  return data !== null;
}

export type Caller = { ok: true; user: User; keyId: string } | { ok: false; status: number; code: "invalid_key" | "too_many_requests" | "not_allowed" | "plan_required"; message: string };
const WRONG_KEYS = 30, WRONG_MINUTES = 10, PER_MINUTE = 60;
/** WHO IS ASKING, from the key in the header; asked on every request, so that a key that was taken back, an account that was suspended and a plan that ended all stop at once. */
export async function callerOf(request: Request): Promise<Caller> {
  const no = (status: number, code: Extract<Caller, { ok: false }>["code"], message: string): Caller => ({ ok: false, status, code, message });
  const key = keyIn(request.headers.get("authorization"));
  const admin = createAdminClient(), { data: row, error } = key ? await admin.from("api_keys").select("id, user_id, last_used_at").eq("hash", hashOf(key)).is("revoked_at", null).maybeSingle() : { data: null, error: null };
  if (error && !isMissingTable(error)) throw error;
  const user = row ? ((await admin.auth.admin.getUserById(String(row.user_id))).data?.user ?? null) : null;
  if (!row || !user) {
    // A right key is never refused for what others sent from the same address: many programs share one, and 2^256 keys are not guessed.
    const from = { scope: "api_wrong_key", identifier: getClientIp(request) };
    if ((await countRateLimitHits({ ...from, windowMinutes: WRONG_MINUTES })).count >= WRONG_KEYS) return no(429, "too_many_requests", "Too many requests with a wrong key. Wait ten minutes.");
    await recordRateLimitHit(from);
    return no(401, "invalid_key", 'Send your key as "Authorization: Bearer ion_...".');
  }
  const { allowed } = await checkRateLimit({ scope: "api_key", identifier: String(row.id), maxAttempts: PER_MINUTE, windowMinutes: 1 });
  if (!allowed) return no(429, "too_many_requests", `At most ${PER_MINUTE} requests a minute for each key.`);
  if (isSuspended(user) || !user.email_confirmed_at) return no(403, "not_allowed", "This account cannot use the API.");
  const may = await mayHaveKeys(user);
  if (may === "not_enabled") return no(403, "not_allowed", "The API is not open to this account.");
  if (may === "plan") return no(403, "plan_required", "The API is in the Professional plan and above.");
  if (!row.last_used_at || Date.now() - Date.parse(String(row.last_used_at)) > 60_000) await admin.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", row.id).eq("user_id", row.user_id);
  return { ok: true, user, keyId: String(row.id) };
}
