import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashRecovery, newRecoveryCodes, readRecovery } from "@/lib/auth/recovery-codes";
import { levelOf, readCode, secondFactor } from "@/lib/auth/second-step";
import { isFeatureOn } from "@/lib/flags/flags";
import { SCHEMA_MISSING } from "@/lib/health/classify";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { requireJsonBody } from "@/lib/security/cross-site";

// The admin client: recovery codes are readable by nobody (20270127000000_second_step.sql), and a factor is taken off an account that
// lost its phone by the admin API alone. Every query names the account of the session.
export const dynamic = "force-dynamic";

/**
 * A SECOND CODE AT THE SIGN-IN (docs/QUEUE.md SA3; lib/auth/second-step.ts). GET: whether it is on and how many recovery codes are left.
 *
 *   begin    a new secret for the app, as a picture and as letters (the switch "second-step" says who may)
 *   confirm  the app's first six digits: it is on from here, and ten recovery codes are shown, once
 *   enter    the six digits at a sign-in
 *   recover  a recovery code instead of them: it is used up, the second code is turned OFF, and its person is in
 *   codes    ten new recovery codes, with the six digits
 *   off      it is turned off, with the six digits
 *
 * NO CODE AND NO SECRET IS EVER WRITTEN TO A LOG.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
type Session = Awaited<ReturnType<typeof createClient>>;
const missing = (err: unknown): boolean => SCHEMA_MISSING.has(String((err as { code?: unknown } | null)?.code));

async function freshCodes(user: User): Promise<string[]> {
  const admin = createAdminClient(), codes = newRecoveryCodes();
  const gone = await admin.from("recovery_codes").delete().eq("user_id", user.id);
  if (gone.error) throw gone.error;
  const kept = await admin.from("recovery_codes").insert(codes.map((c) => ({ user_id: user.id, hash: hashRecovery(user.id, c) })));
  if (kept.error) throw kept.error;
  return codes;
}
/** The six digits, asked of Supabase. A right one raises this session, and its cookies with it. */
async function right(supabase: Session, factorId: string, code: string): Promise<boolean> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  return !error;
}

export async function GET() {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  const { count, error } = await createAdminClient().from("recovery_codes").select("hash", { count: "exact", head: true }).eq("user_id", user.id).is("used_at", null);
  if (error && !missing(error)) { logApiError("/api/account/second-step", error, { userId: user.id, stage: "read" }); return no("failed", 500); }
  return NextResponse.json({ ok: true, on: secondFactor(user) !== null, left: count ?? 0, ready: !error });
}

export async function POST(request: Request) {
  if (requireJsonBody(request)) return no("unsupported_media_type", 415);
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  const body = (await request.json().catch(() => null)) as { do?: unknown; code?: unknown; factorId?: unknown } | null, what = body?.do;
  const { allowed } = await checkRateLimit({ scope: "second_step", identifier: user.id, maxAttempts: 20, windowMinutes: 15 });
  if (!allowed) return no("rate_limited", 429);
  // A recovery code opens without the phone, so its tries end sooner.
  if (what === "recover" && !(await checkRateLimit({ scope: "second_step_recover", identifier: user.id, maxAttempts: 10, windowMinutes: 15 })).allowed) return no("rate_limited", 429);
  const factor = secondFactor(user), { data: { session } } = await supabase.auth.getSession(), whole = levelOf(session?.access_token) === "aal2";
  try {
    if (what === "begin") {
      if (!(await isFeatureOn("second-step", user))) return no("not_enabled", 404);
      if (factor) return no("already", 409);
      const probe = await createAdminClient().from("recovery_codes").select("hash", { count: "exact", head: true }).eq("user_id", user.id);
      if (probe.error) { if (missing(probe.error)) return no("not_ready", 503); throw probe.error; }
      // One that was begun and never confirmed is nobody's: it goes, or Supabase refuses a second with the same name.
      for (const f of user.factors ?? []) if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "IONEXA", friendlyName: "IONEXA" });
      if (error || !data) throw error ?? new Error("no factor");
      return NextResponse.json({ ok: true, factorId: data.id, picture: data.totp.qr_code, secret: data.totp.secret });
    }
    if (what === "recover") {
      if (!factor) return no("off", 409);
      const code = readRecovery(body?.code), admin = createAdminClient();
      if (!code) return no("wrong", 400);
      const { data: used, error } = await admin.rpc("recovery_use", { p_user: user.id, p_hash: hashRecovery(user.id, code) });
      if (error) throw error;
      if (used !== true) return no("wrong", 400);
      for (const f of user.factors ?? []) { const gone = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: user.id }); if (gone.error) throw gone.error; }
      await admin.from("recovery_codes").delete().eq("user_id", user.id);
      await supabase.auth.refreshSession();
      return NextResponse.json({ ok: true, off: true });
    }
    const code = readCode(body?.code);
    if (!code) return no("wrong", 400);
    if (what === "confirm") {
      if (!(await isFeatureOn("second-step", user))) return no("not_enabled", 404);
      const id = typeof body?.factorId === "string" ? body.factorId : "";
      if (factor || !(user.factors ?? []).some((f) => f.id === id)) return no("wrong", 400);
      // The codes are kept first: it must never be on with no way back.
      const codes = await freshCodes(user);
      return (await right(supabase, id, code)) ? NextResponse.json({ ok: true, codes }) : no("wrong", 400);
    }
    if (!factor) return no("off", 409);
    if (what === "enter") return (await right(supabase, factor, code)) ? NextResponse.json({ ok: true }) : no("wrong", 400);
    // The two that change it, from a session that is whole and with the digits again.
    if ((what !== "codes" && what !== "off") || !whole) return no(whole ? "invalid" : "second_step_needed", whole ? 400 : 403);
    if (!(await right(supabase, factor, code))) return no("wrong", 400);
    if (what === "codes") return NextResponse.json({ ok: true, codes: await freshCodes(user) });
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor });
    if (error) throw error;
    await createAdminClient().from("recovery_codes").delete().eq("user_id", user.id);
    return NextResponse.json({ ok: true, off: true });
  } catch (err) {
    logApiError("/api/account/second-step", err, { userId: user.id, stage: typeof what === "string" ? what : "unknown" });
    return no("failed", 500);
  }
}
