/**
 * A STRATEGY TRIED ON PRICES THAT HAVE BEEN (docs/QUEUE.md TR48.4; the switch "backtest"): on the person's own file of
 * daily prices, in their browser, by arithmetic. No model is asked and nothing is sent anywhere.
 *
 * WHAT KEEPS IT HONEST:
 *   · A decision is taken on a day's close and carried out at the next day's open, so it never knows what
 *     it could not have known.
 *   · Where a day touched both the stop and the target, the stop is what happened: daily prices do not say which came first.
 *   · A day that opens past the stop gets out at that open, not at the stop.
 *   · Every purchase and every sale costs what the person says it costs.
 *   · Beside it stands what simply holding would have done, over the same days and with the same costs.
 *   · Under thirty trades it says that they are too few to mean something.
 *
 * It says what would have happened. It never says «buy». Pure: scripts/tests/backtest.test.mjs.
 */
import { dotsAreThousands, parseDate, parseNumber } from "@/lib/dashboards/spec";

export type Bar = { day: string; open: number; high: number; low: number; close: number };
export const SIGNALS = ["above_average", "below_average", "new_high", "rsi_below"] as const;
export type Signal = (typeof SIGNALS)[number];
export type Plan = { signal: Signal; /** Over how many days. */ days: number; /** For rsi_below only. */ level: number; /** In percent of the price paid; null for none. */ stop: number | null; target: number | null; /** Sold after so many days at the latest. */ most: number | null; /** In percent, each way. */ cost: number };
export const DEFAULT_PLAN: Plan = { signal: "above_average", days: 50, level: 30, stop: 5, target: 10, most: null, cost: 0.1 };
export const FEW_TRADES = 30;
export const LEAST_BARS = 60;
export type Trade = { in: string; out: string; paid: number; got: number; /** After costs, in percent. */ result: number; why: "stop" | "target" | "signal" | "days" | "end" };
export type Result = { trades: Trade[]; wins: number; total: number; average: number | null; worstFall: number; holding: number; curve: { day: string; value: number }[]; from: string; to: string; few: boolean };

const NAMES: Record<"day" | "open" | "high" | "low" | "close", readonly string[]> = {
  day: ["date", "day", "time", "datum", "fecha", "data", "ημερομηνια", "ημερα", "日付", "日期", "التاريخ"],
  open: ["open", "ανοιγμα", "eroffnung", "ouverture", "apertura", "abertura", "始値", "开盘", "开盘价", "الافتتاح"],
  high: ["high", "max", "υψηλο", "μεγιστο", "hoch", "haut", "maximo", "massimo", "高値", "最高", "最高价", "الأعلى"],
  low: ["low", "min", "χαμηλο", "ελαχιστο", "tief", "bas", "minimo", "安値", "最低", "最低价", "الأدنى"],
  close: ["close", "price", "last", "adj close", "κλεισιμο", "τιμη", "schluss", "cloture", "cierre", "chiusura", "fecho", "fechamento", "終値", "收盘", "收盘价", "الإغلاق"],
};
const fold = (s: string) => s.trim().toLocaleLowerCase("el").normalize("NFD").replace(/\p{M}/gu, "").replace(/[*"]/g, "");
const MONTHS = [/^jan$/i, /^feb$/i, /^mar$/i, /^apr$/i, /^may$/i, /^jun$/i, /^jul$/i, /^aug$/i, /^sep$/i, /^oct$/i, /^nov$/i, /^dec$/i];
/** «2026-03-05», «5/3/2026», and «Mar 05, 2026» as price sites write it. */
export function dayOf(raw: string): string | null {
  const m = /^([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})/.exec(raw.trim()), at = m ? MONTHS.findIndex((x) => x.test(m[1])) : -1;
  return m && at >= 0 ? parseDate(`${m[3]}-${at + 1}-${m[2]}`) : parseDate(raw);
}

/** The days of a file, oldest first. `only`: it has closes and nothing else, so a stop inside the day cannot be seen. Null when there is no day or no price in it. */
export function readBars(headers: readonly string[], rows: readonly (readonly string[])[]): { bars: Bar[]; only: boolean; skipped: number } | null {
  const folded = headers.map(fold), at = (k: keyof typeof NAMES) => { const exact = folded.findIndex((h) => NAMES[k].includes(h)); return exact >= 0 ? exact : folded.findIndex((h) => NAMES[k].some((n) => h.startsWith(`${n} `) || h.startsWith(`${n}(`))); };
  const d = at("day"), c = at("close"), o = at("open"), h = at("high"), l = at("low");
  if (d < 0 || c < 0) return null;
  const only = o < 0 || h < 0 || l < 0, thousands = (i: number) => i >= 0 && dotsAreThousands(rows.map((r) => r[i] ?? "")), by = { c: thousands(c), o: thousands(o), h: thousands(h), l: thousands(l) };
  const days = new Map<string, Bar>();
  let skipped = 0;
  for (const r of rows) {
    const day = dayOf(r[d] ?? ""), close = parseNumber(r[c] ?? "", by.c), open = only ? close : parseNumber(r[o] ?? "", by.o), high = only ? close : parseNumber(r[h] ?? "", by.h), low = only ? close : parseNumber(r[l] ?? "", by.l);
    if (!day || close === null || open === null || high === null || low === null || Math.min(open, high, low, close) <= 0) { if (r.some((x) => x.trim())) skipped++; continue; }
    days.set(day, { day, open, close, high: Math.max(high, open, close), low: Math.min(low, open, close) });
  }
  const bars = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
  return bars.length ? { bars, only, skipped } : null;
}

/** For each day, what the signal says at its close; null before there are enough days behind it. */
export function signalOf(bars: readonly Bar[], p: Pick<Plan, "signal" | "days" | "level">): (boolean | null)[] {
  const n = Math.max(2, Math.round(p.days));
  if (p.signal === "rsi_below") {
    const out: (boolean | null)[] = bars.map(() => null);
    let up = 0, down = 0;
    for (let i = 1; i < bars.length; i++) {
      const by = bars[i].close - bars[i - 1].close, u = Math.max(0, by), w = Math.max(0, -by);
      if (i <= n) { up += u / n; down += w / n; } else { up = (up * (n - 1) + u) / n; down = (down * (n - 1) + w) / n; }
      if (i >= n) out[i] = (up + down === 0 ? 50 : (100 * up) / (up + down)) < p.level;
    }
    return out;
  }
  return bars.map((b, i) => {
    if (p.signal === "new_high") return i < n ? null : b.close > Math.max(...bars.slice(i - n, i).map((x) => x.high));
    if (i < n - 1) return null;
    const average = bars.slice(i - n + 1, i + 1).reduce((s, x) => s + x.close, 0) / n;
    return p.signal === "above_average" ? b.close > average : b.close < average;
  });
}

const round = (n: number) => Math.round(n * 100) / 100;
/** A tenth over a hundred is 110, and not 110.00000000000001 that a day whose high was 110 never touched. */
const exact = (n: number) => Math.round(n * 1e8) / 1e8;
export function backtest(bars: readonly Bar[], p: Plan): Result {
  const said = signalOf(bars, p), keep = 1 - p.cost / 100, trades: Trade[] = [], curve: { day: string; value: number }[] = [];
  // While the average says stay, it stays; the two that are a moment, and not a state, are left by stop, target or days.
  const leaves = p.signal === "above_average" || p.signal === "below_average";
  let money = 1, held: { units: number; paid: number; day: string; at: number; before: number } | null = null, top = 1, worst = 0;
  const sell = (i: number, price: number, why: Trade["why"]) => { money = held!.units * price * keep; trades.push({ in: held!.day, out: bars[i].day, paid: held!.paid, got: price, result: round((money / held!.before - 1) * 100), why }); held = null; };
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    // What yesterday's close decided, at today's open. Bought when it begins to say yes, and not again for as long as it goes on saying it.
    if (held && leaves && said[i - 1] === false) sell(i, b.open, "signal");
    else if (!held && i > 0 && said[i - 1] === true && said[i - 2] !== true) held = { units: (money * keep) / b.open, paid: b.open, day: b.day, at: i, before: money };
    if (held) {
      const stop = p.stop === null ? null : exact(held.paid * (1 - p.stop / 100)), target = p.target === null ? null : exact(held.paid * (1 + p.target / 100));
      if (stop !== null && b.low <= stop) sell(i, Math.min(stop, b.open), "stop");
      else if (target !== null && b.high >= target) sell(i, Math.max(target, b.open), "target");
      else if (p.most !== null && i - held.at + 1 >= p.most) sell(i, b.close, "days");
      else if (i === bars.length - 1) sell(i, b.close, "end");
    }
    const worth = held ? (held as { units: number }).units * b.close * keep : money;
    curve.push({ day: b.day, value: round((worth - 1) * 100) });
    top = Math.max(top, worth); worst = Math.max(worst, 1 - worth / top);
  }
  const first = bars[0], last = bars[bars.length - 1];
  return { trades, wins: trades.filter((t) => t.result > 0).length, total: round((money - 1) * 100), average: trades.length ? round(trades.reduce((s, t) => s + t.result, 0) / trades.length) : null, worstFall: round(worst * 100), holding: round(((last.close * keep * keep) / first.open - 1) * 100), curve, from: first.day, to: last.day, few: trades.length < FEW_TRADES };
}
