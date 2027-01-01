import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { getOrInitCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { isUuid } from "@/lib/projects/project";
import { RETURN_MINUTES, RETURN_OFTEN, WORK_CHARGE, isReturnReason, returnCap } from "@/lib/billing/returns";

export const dynamic = "force-dynamic";

/** The newest charge that can still go back, for the message that says what was spent (components/credits/credits-context.tsx). */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("fair-credits", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { data, error } = await supabase.from("credit_transactions").select("id, amount, action_type, created_at").eq("user_id", user.id).eq("description", WORK_CHARGE).lt("amount", 0).gte("created_at", new Date(Date.now() - RETURN_MINUTES * 60_000).toISOString()).order("created_at", { ascending: false }).limit(1);
  if (error) {
    logApiError("/api/credits/returns", error, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  const c = data?.[0];
  return NextResponse.json({ ok: true, charge: c ? { id: c.id, credits: -c.amount, feature: c.action_type, at: c.created_at } : null });
}

/** «ΔΕΝ ΜΟΥ ΚΑΝΕΙ»: the credits of one charge go back (lib/billing/returns.ts). The limits are the database's to keep; here is only who asks and what their plan is. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("fair-credits", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "credit_return", identifier: user.id, maxAttempts: 30, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { id?: unknown; reason?: unknown; note?: unknown } | null;
  if (!isUuid(body?.id) || !isReturnReason(body?.reason)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    const plan = await resolveEffectivePlan(user);
    // A plan agreed by hand has no number of its own: the account's allowance is it.
    const monthly = typeof plan?.monthlyCredits === "number" ? plan.monthlyCredits : plan ? (await getOrInitCredits(user.id, plan)).credits_total : 0;
    const { data, error } = await createAdminClient().rpc("return_credits", {
      p_user_id: user.id, p_transaction_id: body!.id as string, p_month_cap: returnCap(monthly), p_minutes: RETURN_MINUTES, p_often: RETURN_OFTEN,
      p_reason: body!.reason as string, p_note: typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "",
    });
    if (error?.code === "PGRST202" || error?.code === "42883") return NextResponse.json({ ok: false, code: "not_ready" }, { status: 503 });
    if (error) throw error;
    const r = (Array.isArray(data) ? data[0] : data) as { outcome?: string; credits?: number; left_this_month?: number } | null;
    if (r?.outcome !== "returned") return NextResponse.json({ ok: false, code: r?.outcome ?? "failed", left: r?.left_this_month ?? 0 }, { status: 409 });
    return NextResponse.json({ ok: true, credits: r.credits, left: r.left_this_month });
  } catch (err) {
    logApiError("/api/credits/returns", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
