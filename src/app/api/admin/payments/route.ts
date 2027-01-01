import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { isFeatureOn } from "@/lib/flags/flags";
import { createStripeClient } from "@/lib/stripe/server";
import { compareWithStripe } from "@/lib/billing/reconcile";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * WHO HAS NOT PAID, and, when it is asked for, whether Stripe and our accounts agree (the owner's
 * «31», part 11). For the owner alone, and it changes nothing. Refunds are made by the owner in
 * Stripe's own page and nowhere here.
 */
export async function GET(request: Request) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  if (!isAdminEmail(user.email) || !(await isFeatureOn("admin-dashboard", user))) return NextResponse.json({ ok: false }, { status: 404 });
  try {
    if (new URL(request.url).searchParams.get("compare") === "1") {
      if (!process.env.STRIPE_SECRET_KEY) return NextResponse.json({ ok: false, code: "no_key" }, { status: 503 });
      return NextResponse.json({ ok: true, ...(await compareWithStripe(createStripeClient())) });
    }
    const admin = createAdminClient(), { data, error } = await admin.from("billing_problems").select("user_id, amount_cents, currency, tries, next_try_at, paused_at, needs_person, last4, first_failed_at").is("resolved_at", null).order("first_failed_at").limit(200);
    if (error) { if (error.code === "42P01" || error.code === "PGRST205") return NextResponse.json({ ok: true, open: [] }); throw error; }
    const open = await Promise.all((data ?? []).map(async (p) => ({ ...p, user_id: undefined, email: (await admin.auth.admin.getUserById(p.user_id)).data?.user?.email ?? "—" })));
    return NextResponse.json({ ok: true, open });
  } catch (err) {
    logApiError("/api/admin/payments", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
