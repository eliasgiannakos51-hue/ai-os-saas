import { NextResponse } from "next/server";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { logApiError } from "@/lib/log-error";
import { logAdminAction } from "@/lib/admin/audit-log";
import { getPlan } from "@/lib/billing/plans";
import { isFeatureOn } from "@/lib/flags/flags";
import { matchesSearch } from "@/lib/text/search-match";
import { isSuspended } from "@/lib/auth/suspension";

export const dynamic = "force-dynamic";

const SEARCH_PAGE_SIZE = 1000;
const SEARCH_MAX_PAGES = 20; // 20,000 accounts searched; past that, narrow the words

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  if (!isAdminEmail(user.email)) return NextResponse.json({ ok: false }, { status: 404 });

  const on = await isFeatureOn("admin-dashboard", user);
  if (!on) return NextResponse.json({ ok: false }, { status: 404 });

  const url = new URL(request.url);
  // NOT lower-cased here: matchesSearch does its own folding, and
  // pre-lowering is what defeats it — `.toLowerCase()` leaves the accent on,
  // so "καφές" never matches "ΚΑΦΕΣ" (accent-search.test.mjs §4).
  const search = url.searchParams.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
  const perPage = 25;

  const admin = createAdminClient();

  try {
    // auth.users is only accessible through admin.auth.admin — not through
    // the PostgREST client. listUsers returns paginated results.
    // A SEARCH LOOKS AT EVERY ACCOUNT, not only this page's 25 (2026-12-29:
    // it filtered one page, so a customer on page 2 was "not found").
    // Through the shared helper, so Greek with or without accents, or
    // Greeklish, finds the row. With no search, one page is read as before.
    type Listed = User[];
    let filtered: Listed;
    let total: number;
    if (search) {
      const everyone: Listed = [];
      for (let p = 1; p <= SEARCH_MAX_PAGES; p++) {
        const { data, error } = await admin.auth.admin.listUsers({ page: p, perPage: SEARCH_PAGE_SIZE });
        if (error) throw error;
        everyone.push(...(data?.users ?? []));
        if ((data?.users ?? []).length < SEARCH_PAGE_SIZE) break;
      }
      const matched = everyone.filter(
        (u) =>
          matchesSearch(u.email, search) ||
          matchesSearch(u.user_metadata?.full_name as string | undefined, search),
      );
      total = matched.length;
      filtered = matched.slice((page - 1) * perPage, page * perPage);
    } else {
      const { data: usersPage, error: listError } = await admin.auth.admin.listUsers({ page, perPage });
      if (listError) throw listError;
      filtered = usersPage?.users ?? [];
      total = (usersPage as { total?: number } | null)?.total ?? filtered.length;
    }

    // Fetch credit balances for all users on this page.
    const userIds = filtered.map((u) => u.id);
    let creditsMap = new Map<string, { remaining: number; total: number; planTier: string }>();

    if (userIds.length > 0) {
      const { data: creditsRows } = await admin
        .from("user_credits")
        .select("user_id, credits_remaining, credits_total, plan_tier")
        .in("user_id", userIds);

      for (const row of (creditsRows ?? []) as Record<string, unknown>[]) {
        creditsMap.set(String(row.user_id), {
          remaining: Number(row.credits_remaining ?? 0),
          total: Number(row.credits_total ?? 0),
          planTier: String(row.plan_tier ?? "free"),
        });
      }
    }

    // Fetch 30-day cost per user from ai_cost_log.
    let costMap = new Map<string, { costEur: number; calls: number }>();
    if (userIds.length > 0) {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const { data: costRows } = await admin
        .from("ai_cost_log")
        .select("user_id, real_cost_eur")
        .in("user_id", userIds)
        .gte("created_at", thirtyDaysAgo);

      for (const row of (costRows ?? []) as Record<string, unknown>[]) {
        const uid = String(row.user_id);
        const existing = costMap.get(uid) ?? { costEur: 0, calls: 0 };
        existing.costEur += Number(row.real_cost_eur ?? 0);
        existing.calls += 1;
        costMap.set(uid, existing);
      }
    }

    // WHAT scripts/db/customers.mjs ANSWERS, here on the page (the owner,
    // 2026-12-29): pages opened and the last one (nav_events), credits
    // spent and bought (credit_transactions), months and euros billed
    // (subscriber_months). A read that fails leaves its column null, drawn
    // as «—», and the rest of the table still loads.
    const visits = new Map<string, { pages: number; lastPage: string | null }>();
    await Promise.all(
      userIds.map(async (id) => {
        const { data, count, error } = await admin
          .from("nav_events")
          .select("created_at", { count: "exact" })
          .eq("user_id", id)
          .order("created_at", { ascending: false })
          .limit(1);
        if (!error) visits.set(id, { pages: count ?? 0, lastPage: (data?.[0]?.created_at as string | undefined) ?? null });
      }),
    );
    const spending = new Map<string, { spent: number; bought: number }>();
    if (userIds.length > 0) {
      const { data: txRows, error: txError } = await admin
        .from("credit_transactions")
        .select("user_id, amount, action_type")
        .in("user_id", userIds)
        .limit(100_000);
      if (!txError) {
        for (const id of userIds) spending.set(id, { spent: 0, bought: 0 });
        for (const row of (txRows ?? []) as Record<string, unknown>[]) {
          const entry = spending.get(String(row.user_id));
          const amount = Number(row.amount ?? 0);
          if (!entry) continue;
          if (amount < 0) entry.spent -= amount;
          else if (row.action_type === "purchase") entry.bought += amount;
        }
      }
    }
    const billing = new Map<string, { months: number; eur: number }>();
    if (userIds.length > 0) {
      const { data: monthRows, error: monthError } = await admin
        .from("subscriber_months")
        .select("user_id, mrr_eur")
        .in("user_id", userIds);
      if (!monthError) {
        for (const id of userIds) billing.set(id, { months: 0, eur: 0 });
        for (const row of (monthRows ?? []) as Record<string, unknown>[]) {
          const entry = billing.get(String(row.user_id));
          const eur = Number(row.mrr_eur ?? 0);
          if (entry && eur > 0) {
            entry.months += 1;
            entry.eur += eur;
          }
        }
      }
    }

    const users = filtered.map((u) => {
      const meta = u.user_metadata ?? {};
      const credits = creditsMap.get(u.id);
      const planSlug = credits?.planTier ?? String(meta.plan_tier ?? "free");
      const plan = getPlan(planSlug) ?? getPlan("free")!;
      const cost = costMap.get(u.id);
      const monthlyPrice = typeof plan.price === "number" ? plan.price : 0;
      const costEur = cost?.costEur ?? 0;

      return {
        id: u.id,
        email: u.email ?? "",
        fullName: (meta.full_name as string) ?? "",
        plan: planSlug,
        planName: plan.name ?? planSlug,
        creditsRemaining: credits?.remaining ?? 0,
        creditsTotal: credits?.total ?? 0,
        monthlyPrice,
        costEur30d: Math.round(costEur * 100) / 100,
        calls30d: cost?.calls ?? 0,
        margin: costEur > 0 ? Math.round((monthlyPrice / costEur) * 100) / 100 : null,
        createdAt: u.created_at,
        lastSignIn: u.last_sign_in_at ?? null,
        suspended: isSuspended(u),
        pages: visits.get(u.id)?.pages ?? null,
        lastPage: visits.get(u.id)?.lastPage ?? null,
        creditsSpent: spending.get(u.id)?.spent ?? null,
        creditsBought: spending.get(u.id)?.bought ?? null,
        monthsBilled: billing.get(u.id)?.months ?? null,
        eurBilled: billing.has(u.id) ? Math.round(billing.get(u.id)!.eur * 100) / 100 : null,
      };
    });

    await logAdminAction(user.email!, "view_users", { search, page });

    return NextResponse.json({
      ok: true,
      users,
      page,
      total,
    });
  } catch (err) {
    logApiError("/api/admin/users", err);
    return NextResponse.json({ ok: false, code: "load_failed" }, { status: 500 });
  }
}
