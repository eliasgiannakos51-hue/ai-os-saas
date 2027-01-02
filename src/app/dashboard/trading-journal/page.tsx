import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { pageTitle } from "@/lib/page-title";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/dashboard/page-header";
import { TradingDisclaimer } from "@/components/trading/trading-disclaimer";
import { BacktestCard } from "@/components/trading/backtest-card";
import { TradeLog } from "@/components/trading/trade-log";
import { toLog } from "@/lib/trading/habits";
import { isFeatureOn } from "@/lib/flags/flags";
import { JournalStats } from "@/components/trading/journal-stats";
import { RuleEditor } from "@/components/trading/rule-editor";
import { loadJournal } from "@/lib/trading/load";
import {
  computeStats,
  equityCurve,
  statsByInstrument,
  statsBySession,
  afterLossPattern,
} from "@/lib/trading/stats";
import { evaluate, summarise } from "@/lib/trading/guardian";
import { TRADING_WORKFLOW_ICON } from "@/lib/module-icons";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.trading.title");
}

export const dynamic = "force-dynamic";

/**
 * THE TRADING JOURNAL AND THE STRATEGY GUARDIAN (V4 #14).
 *
 * EVERYTHING ON THIS PAGE IS ARITHMETIC over trades the user recorded and
 * rules the user wrote. No model is called to produce any number here,
 * which is what makes "you broke this rule 8 times" checkable one trade
 * at a time.
 *
 * THE GUARDIAN RUNS ON EVERY LOAD rather than reading rule_violations.
 * Evaluation is deterministic and cheap (it is a loop over at most 2,000
 * trades), and computing it live means a rule edited a moment ago is
 * reflected immediately instead of after a background job somebody has to
 * remember to trigger. The table exists for history and for reports over
 * a window; the screen does not depend on it being fresh.
 *
 * THE DISCLAIMER IS MOUNTED FIRST and is not dismissible — rule 5, and
 * scripts/tests/trading-journal.test.mjs fails the build if a surface
 * reading this data omits it.
 */
export default async function TradingJournalPage(
  props: {
    searchParams: Promise<{ account?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const t = await getTranslations("dashboard.trading");
  const supabase = await createClient();

  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const accountId = searchParams.account ?? null;
  const { trades, rules } = await loadJournal(supabase, { accountId });

  // THE LOG (lib/trading/habits.ts), behind "trade-log": the rows as they are, for what a trade is not sure of the numbers above fill in and this does not.
  const log = trades.length > 0 && (await isFeatureOn("trade-log", user)) ? (((await supabase.from("trades").select("*").eq("user_id", user.id).order("exited_at", { ascending: true, nullsFirst: false }).order("created_at", { ascending: true }).limit(2000)).data ?? []) as Record<string, unknown>[]) : null;

  // THE ACCOUNT FILTER IS GONE, and it never worked. Nothing in this
  // application writes to trading_accounts, so the list was always empty:
  // the nav that stood below rendered only `when accounts.length > 0` and
  // therefore never rendered, and no link to `?account=` could exist. These
  // two are the values every visitor already got.
  const startingBalance: number | null = null;
  const currency = "EUR";

  const stats = computeStats(trades, startingBalance);
  const curve = equityCurve(trades, startingBalance);
  const guardian = evaluate(trades, rules, { startingBalance });
  const violations = summarise(guardian.violations);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <PageHeader
        icon={TRADING_WORKFLOW_ICON}
        title={t("title")}
        description={t("subtitle")}
        helpKey="help.tradingJournal"
      />

      {/* RULE 5. First thing on the page, before a single number. */}
      <TradingDisclaimer variant="block" />

      {trades.length === 0 ? (
        <p className="surface text-sm text-muted">
          {t("empty")}{" "}
          <Link href="/dashboard/trading" className="text-foreground underline">
            {t("emptyCta")}
          </Link>
        </p>
      ) : (
        <div className="space-y-6">
          <JournalStats
            stats={stats}
            byInstrument={statsByInstrument(trades)}
            bySession={statsBySession(trades)}
            curve={curve}
            pattern={afterLossPattern(trades)}
            currency={currency}
          />

          <RuleEditor
            rules={rules.map((r) => ({
              id: r.id,
              originalText: r.originalText,
              kind: r.params.kind,
              isActive: r.isActive,
            }))}
            violations={violations}
            accountId={accountId}
          />

          {/* WHAT COULD NOT BE CHECKED, said out loud. A rule that
              silently skipped half the trades would report a clean record
              somebody had not earned. */}
          {guardian.uncheckable.length > 0 && (
            <p className="text-[11px] leading-relaxed text-muted">
              {t("violations.uncheckable", {
                count: guardian.uncheckable.length,
              })}
            </p>
          )}
        </div>
      )}
      {log && <TradeLog trades={log.map(toLog)} pictures={log.length > 0 && "picture_file" in log[0]!} currency={currency} />}
      {(await isFeatureOn("backtest", user)) && <BacktestCard />}
    </div>
  );
}
