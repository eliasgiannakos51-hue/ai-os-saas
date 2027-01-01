"use client";

import { useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { parseCsv } from "@/lib/data-analysis/csv";
import { parseNumber } from "@/lib/dashboards/spec";
import { DEFAULT_PLAN, LEAST_BARS, SIGNALS, backtest, readBars, type Bar, type Plan, type Result, type Signal } from "@/lib/trading/backtest";

const MOST_BYTES = 8 * 1024 * 1024;
type Fields = { days: string; level: string; stop: string; target: string; most: string; cost: string };

/** A STRATEGY TRIED ON THE PAST (docs/QUEUE.md TR48.4; the switch "backtest"; lib/trading/backtest.ts), in the trading journal. The file is read here and goes nowhere. */
export function BacktestCard() {
  const t = useTranslations("backtest"), locale = useLocale(), file = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<{ bars: Bar[]; only: boolean; skipped: number; name: string } | null>(null), [problem, setProblem] = useState<string | null>(null), [signal, setSignal] = useState<Signal>(DEFAULT_PLAN.signal), [made, setMade] = useState<Result | null>(null);
  const number = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }), [locale]), day = useMemo(() => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }), [locale]);
  const [f, setF] = useState<Fields>({ days: String(DEFAULT_PLAN.days), level: String(DEFAULT_PLAN.level), stop: String(DEFAULT_PLAN.stop), target: String(DEFAULT_PLAN.target), most: "", cost: number.format(DEFAULT_PLAN.cost) });
  const date = (d: string) => day.format(new Date(`${d}T00:00:00Z`)), percent = (n: number) => `${n > 0 ? "+" : ""}${number.format(n)}%`;

  async function take(chosen: File | undefined) {
    if (!chosen) return;
    setMade(null); setProblem(null); setRead(null);
    const parsed = chosen.size <= MOST_BYTES ? parseCsv(await chosen.text().catch(() => "")) : null, got = parsed?.ok ? readBars(parsed.headers, parsed.rows) : null;
    if (!got) return setProblem(t("unread"));
    if (got.bars.length < LEAST_BARS) return setProblem(t("short", { least: LEAST_BARS }));
    setRead({ ...got, name: chosen.name });
  }
  function run() {
    if (!read) return;
    const n = (v: string, least: number, most: number): number | null => { const x = parseNumber(v); return x !== null && x >= least && x <= most ? x : null; }, may = (v: string, least: number, most: number) => (v.trim() === "" ? null : n(v, least, most));
    const days = n(f.days, 2, 400), level = n(f.level, 1, 99), cost = n(f.cost || "0", 0, 10), stop = may(f.stop, 0.1, 99), target = may(f.target, 0.1, 10_000), most = may(f.most, 1, 5_000);
    if (days === null || cost === null || (signal === "rsi_below" && level === null) || (f.stop.trim() && stop === null) || (f.target.trim() && target === null) || (f.most.trim() && most === null)) { setMade(null); return setProblem(t("wrong")); }
    if (days + 1 >= read.bars.length) { setMade(null); return setProblem(t("short", { least: days + 2 })); }
    setProblem(null);
    setMade(backtest(read.bars, { signal, days: Math.round(days), level: level ?? DEFAULT_PLAN.level, stop, target, most: most === null ? null : Math.round(most), cost } satisfies Plan));
  }
  const words: Record<Signal, string> = { above_average: t("above"), below_average: t("below"), new_high: t("high"), rsi_below: t("rsi") };
  const why = { stop: t("reasons.stop"), target: t("reasons.target"), signal: t("reasons.signal"), days: t("reasons.days"), end: t("reasons.end") };
  const field = "input";
  const one = (k: keyof Fields, label: string) => <label key={k} className="grid content-start gap-1.5 text-[13px] text-muted">{label}<input value={f[k]} inputMode="decimal" autoComplete="off" onChange={(e) => { setF({ ...f, [k]: e.target.value }); setMade(null); }} data-testid={`backtest-${k}`} className={field} /></label>;
  return (
    <section aria-labelledby="backtest" data-testid="backtest" className="surface mt-6">
      <h2 id="backtest" className="text-sm font-semibold text-foreground">{t("title")}</h2>
      <p className="mt-1 text-sm text-muted">{t("why")}</p>
      <input ref={file} type="file" accept=".csv,.txt,text/csv" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="backtest-file" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" onClick={() => file.current?.click()} data-testid="backtest-pick" className="btn-outline mt-3">{t("pick")}</button>
      {read && (
        <form onSubmit={(e) => { e.preventDefault(); run(); }} className="mt-4">
          <p data-testid="backtest-read" className="break-words text-sm text-foreground"><bdi>{read.name}</bdi>: {t("days", { count: read.bars.length, from: date(read.bars[0].day), to: date(read.bars[read.bars.length - 1].day) })}</p>
          {(read.only || read.skipped > 0) && <p className="mt-1 text-[13px] text-muted">{[read.only ? t("onlyClose") : "", read.skipped > 0 ? t("skipped", { count: read.skipped }) : ""].filter(Boolean).join(" ")}</p>}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="grid content-start gap-1.5 text-[13px] text-muted">{t("buyWhen")}<select value={signal} onChange={(e) => { setSignal(e.target.value as Signal); setMade(null); }} data-testid="backtest-signal" className={field}>{SIGNALS.map((s) => <option key={s} value={s}>{words[s]}</option>)}</select></label>
            {one("days", t("over"))}
            {signal === "rsi_below" && one("level", t("level"))}
            {one("stop", t("stop"))}
            {one("target", t("target"))}
            {one("most", t("most"))}
            {one("cost", t("cost"))}
          </div>
          <p className="mt-2 text-[13px] text-muted">{t("empty")}</p>
          <button type="submit" data-testid="backtest-run" className="btn-outline mt-3">{t("run")}</button>
        </form>
      )}
      {problem && <p role="alert" data-testid="backtest-problem" className="mt-3 text-sm text-body">{problem}</p>}
      {made && read && (
        <div data-testid="backtest-result" className="mt-8">
          <h3 className="text-sm font-semibold text-foreground">{t("result")}</h3>
          {made.few && <p data-testid="backtest-few" className="mt-2 text-sm text-foreground">{t("few", { count: made.trades.length })}</p>}
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {([["total", t("total"), percent(made.total)], ["holding", t("holding"), percent(made.holding)], ["fall", t("fall"), `−${number.format(made.worstFall)}%`], ["trades", t("trades"), number.format(made.trades.length)], ["wins", t("wins"), `${number.format(made.wins)} / ${number.format(made.trades.length)}`], ["average", t("average"), made.average === null ? "–" : percent(made.average)]] as const).map(([k, label, v]) => (
              <div key={k}><dt className="text-[13px] text-muted">{label}</dt><dd data-testid={`backtest-out-${k}`} dir="ltr" className="mt-0.5 text-start text-lg font-semibold tabular-nums text-foreground">{v}</dd></div>
            ))}
          </dl>
          <Curves made={made} bars={read.bars} names={[t("total"), t("holding")]} percent={percent} />
          {made.trades.length > 0 && (
            <details className="mt-3">
              <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-medium text-foreground underline underline-offset-4">{t("list", { count: made.trades.length })}</summary>
              <ul className="mt-1 max-h-96 overflow-y-auto">
                {made.trades.slice(0, 500).map((x, i) => (
                  <li key={i} data-testid="backtest-trade" className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm text-foreground">
                    <span>{date(x.in)} → {date(x.out)} <span className="text-[13px] text-muted">{why[x.why]}</span></span>
                    <span dir="ltr" className="tabular-nums">{number.format(x.paid)} → {number.format(x.got)} <strong className="ms-2 font-semibold">{percent(x.result)}</strong></span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="mt-3 text-[13px] text-muted">{t("honest")}</p>
        </div>
      )}
    </section>
  );
}

/** Two lines over the same days: the strategy, and simply holding. Told apart by their stroke as well as their shade. */
function Curves({ made, bars, names, percent }: { made: Result; bars: readonly Bar[]; names: readonly [string, string]; percent: (n: number) => string }) {
  const W = 560, H = 160, P = 8, step = Math.max(1, Math.ceil(bars.length / 240)), at = bars.map((_, i) => i).filter((i) => i % step === 0 || i === bars.length - 1);
  const a = at.map((i) => made.curve[i].value), b = at.map((i) => (bars[i].close / bars[0].open - 1) * 100), most = Math.max(0, ...a, ...b), least = Math.min(0, ...a, ...b);
  const line = (v: readonly number[]) => v.map((n, i) => `${(P + (i * (W - 2 * P)) / Math.max(1, v.length - 1)).toFixed(1)},${(H - P - ((n - least) / (most - least || 1)) * (H - 2 * P)).toFixed(1)}`).join(" "), zero = H - P - ((0 - least) / (most - least || 1)) * (H - 2 * P);
  return (
    <figure className="mt-4">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-40 w-full" style={{ direction: "ltr" }} role="img" aria-label={`${names[0]}: ${percent(made.total)}. ${names[1]}: ${percent(made.holding)}`}>
        <line x1={P} y1={zero} x2={W - P} y2={zero} stroke="rgb(var(--border))" />
        <polyline points={line(b)} fill="none" stroke="rgb(var(--muted))" strokeWidth={1.5} strokeDasharray="5 4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <polyline points={line(a)} fill="none" stroke="rgb(var(--chart-1))" strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 text-[13px] text-muted"><span>━ {names[0]}</span><span>┅ {names[1]}</span></figcaption>
    </figure>
  );
}
