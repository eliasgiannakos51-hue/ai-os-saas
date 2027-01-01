import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { pageTitle } from "@/lib/page-title";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { formatNumber } from "@/lib/format-number";
import { resolveEffectivePlan } from "@/lib/billing/credits";
import { RETURN_MINUTES, WORK_CHARGE, returnCap, spentByDay, spentByTool, toolOfFeature, type Charge } from "@/lib/billing/returns";
import { HelpTip } from "@/components/ui/help-tip";
import { RecentCharges } from "@/components/usage/recent-charges";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("credits.usage.title");
}

/** More than this many charges in a month are added up from the newest ones, and the page says so. */
const MOST_ROWS = 1_000;

/** WHERE THE CREDITS WENT (docs/MASTER.md, Part 18 §2.1: «σελίδα χρήσης που δείχνει πού πήγε κάθε credit»), behind the switch "fair-credits". Read from the ledger the balance itself is kept in, so the two cannot disagree. */
export default async function UsagePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isFeatureOn("fair-credits", user))) notFound();
  const supabase = await createClient(), now = new Date(), month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const [paid, back, free, held, plan, t, tTools, locale] = await Promise.all([
    supabase.from("credit_transactions").select("id, amount, action_type, created_at").eq("user_id", user.id).eq("description", WORK_CHARGE).lt("amount", 0).gte("created_at", month).order("created_at", { ascending: false }).limit(MOST_ROWS),
    supabase.from("credit_returns").select("transaction_id, credits").eq("user_id", user.id).gte("created_at", month),
    supabase.from("credit_reservations").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("status", "released").gte("created_at", month),
    supabase.from("user_credits").select("credits_remaining").eq("user_id", user.id).maybeSingle(),
    resolveEffectivePlan(user), getTranslations("credits.usage"), getTranslations("dashboard.tools.names"), getLocale(),
  ]);
  const charges: Charge[] = (paid.data ?? []).map((r) => ({ id: String(r.id), credits: -Number(r.amount), feature: String(r.action_type), at: String(r.created_at) }));
  const returned = Object.fromEntries((back.data ?? []).map((r) => [String(r.transaction_id), Number(r.credits)])), went = Object.values(returned).reduce((n, v) => n + v, 0);
  const total = charges.reduce((n, c) => n + c.credits, 0), tools = spentByTool(charges), days = spentByDay(charges, now, "Europe/Athens"), most = Math.max(1, ...days.map((d) => d.credits));
  const nameOf = (tool: string | null) => (tool === null ? t("other") : tool === "chat" ? "Chat" : tTools(tool as never)), n = (v: number) => formatNumber(v, locale), cap = returnCap(typeof plan?.monthlyCredits === "number" ? plan.monthlyCredits : 0);
  const figures = [[t("spent"), n(total)], ...(went ? [[t("back"), n(went)]] : []), ...(typeof held.data?.credits_remaining === "number" ? [[t("left"), n(held.data.credits_remaining)]] : [])];
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-8 sm:px-6">
      <h1 className="flex items-center gap-1 text-2xl font-semibold text-foreground">{t("title")}<HelpTip helpKey="help.usage" /></h1>
      <p className="mt-1.5 text-sm leading-relaxed text-muted">{t("why")}</p>
      <dl data-testid="usage-figures" className="mt-6 flex flex-wrap gap-x-10 gap-y-4">
        {figures.map(([label, value]) => <div key={label}><dt className="text-[13px] text-muted">{label}</dt><dd className="mt-0.5 text-3xl font-semibold tabular-nums text-foreground">{value}</dd></div>)}
      </dl>
      {charges.length === 0 ? <p data-testid="usage-empty" className="mt-8 text-sm text-muted">{t("empty")}</p> : (
        <>
          <section aria-labelledby="usage-tools" className="mt-10">
            <h2 id="usage-tools" className="text-base font-semibold text-foreground">{t("byTool")}</h2>
            <ul className="mt-3 grid gap-3">
              {tools.map((s) => (
                <li key={String(s.tool)} data-testid="usage-tool">
                  <p className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 truncate text-foreground">{nameOf(s.tool)} <span className="text-muted">{t("times", { count: s.times })}</span></span><span className="shrink-0 tabular-nums text-foreground">{n(s.credits)}</span></p>
                  <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-panel"><div className="h-full rounded-full bg-foreground" style={{ width: `${Math.max(1, (s.credits / total) * 100)}%` }} /></div>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="usage-days" className="mt-10">
            <h2 id="usage-days" className="text-base font-semibold text-foreground">{t("byDay")}</h2>
            <div role="img" aria-label={days.filter((d) => d.credits).map((d) => `${Number(d.day.slice(8))}: ${n(d.credits)}`).join(", ")} className="mt-4 flex h-28 items-end gap-1">
              {days.map((d) => <div key={d.day} title={`${Number(d.day.slice(8))}: ${n(d.credits)}`} className="flex-1 bg-foreground" style={{ height: d.credits ? `${Math.max(4, (d.credits / most) * 100)}%` : "2px", opacity: d.credits ? 1 : 0.25, maxWidth: 28 }} />)}
            </div>
            <p aria-hidden="true" className="mt-1.5 flex justify-between text-xs tabular-nums text-muted" style={{ maxWidth: days.length * 32 }}><span>1</span>{days.length > 1 && <span>{days.length}</span>}</p>
          </section>
          <section aria-labelledby="usage-list" className="mt-10">
            <h2 id="usage-list" className="text-base font-semibold text-foreground">{t("list")}</h2>
            <p className="mb-2 mt-1 text-[13px] leading-relaxed text-muted">{t("rule", { minutes: RETURN_MINUTES, credits: cap })}</p>
            <RecentCharges charges={charges.slice(0, 60)} names={Object.fromEntries(charges.slice(0, 60).map((c) => [c.id, nameOf(toolOfFeature(c.feature))]))} returned={returned} now={now.getTime()} />
            {charges.length === MOST_ROWS && <p className="mt-3 text-xs text-muted">{t("tooMany", { count: MOST_ROWS })}</p>}
          </section>
        </>
      )}
      <p className="mt-10 text-[13px] leading-relaxed text-muted">{t("failed", { count: free.count ?? 0 })} <Link href="/dashboard/settings#billing" className="inline-flex min-h-[44px] items-center text-body underline underline-offset-4 hover:text-foreground">{t("plan")}</Link></p>
    </div>
  );
}
