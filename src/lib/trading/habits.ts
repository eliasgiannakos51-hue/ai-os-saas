/**
 * WHAT REPEATS IN THE TRADES THAT WON AND IN THOSE THAT LOST (docs/BUILD-SPECS.md 3Δ Trading, scenarios 3, 4 and 5), behind the
 * switch "trade-log": by day of the week and by hour, and what stands out from the rest, each with how many trades it rests on.
 *
 * IT SAYS WHAT WAS, NEVER WHAT TO DO. Nothing stands out until it has eight trades of its own and eight outside it, is fifteen
 * points apart from the rest, and is further apart than chance alone puts one in a hundred. So strict because a trade has some
 * eighteen things to be told apart by: measured 2027-01-02 on three hundred logs of pure chance, of 120 trades each, something
 * was said of 84 in a hundred at the usual one in five, and of 13 at this. Under twenty trades it is said to be few.
 *
 * Pure: scripts/tests/trade-log.test.mjs runs it.
 */
export type LogTrade = {
  id: string; symbol: string; direction: string | null; /** After its costs. */ net: number | null; notes: string | null;
  /** When it was opened, if that is known; a day alone has no hour. */
  at: string | null; timed: boolean;
  /** It came from a broker's file, whose clock is the one its times are in; what was typed is in the person's own. */
  brought: boolean;
  seconds: number | null; picture: string | null;
};

const iso = (v: unknown) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null), num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
export function toLog(r: Record<string, unknown>): LogTrade {
  const opened = iso(r.entered_at), closed = iso(r.exited_at), day = iso(r.occurred_at), at = opened ?? day, pnl = num(r.pnl);
  return {
    id: String(r.id), symbol: String(r.symbol ?? ""), direction: typeof r.direction === "string" ? r.direction : null, net: pnl === null ? null : pnl - (num(r.commission) ?? 0), notes: typeof r.notes === "string" && r.notes.trim() ? r.notes : null,
    // Midnight to the second is how a day with no hour is kept.
    at, timed: Boolean(at) && !/T00:00:00(?:\.0+)?(?:Z|\+00:00)$/.test(at!), brought: Boolean(r.import_id), seconds: opened && closed ? Math.max(0, (Date.parse(closed) - Date.parse(opened)) / 1000) : null, picture: typeof r.picture_file === "string" ? r.picture_file : null,
  };
}

/** The day of the week, Monday 0, and the hour, by the clock the trade is written in. */
export function clock(t: Pick<LogTrade, "at" | "timed" | "brought">): { weekday: number; hour: number | null } | null {
  if (!t.at) return null;
  const d = new Date(t.at), utc = t.brought || !t.timed;
  return { weekday: ((utc ? d.getUTCDay() : d.getDay()) + 6) % 7, hour: t.timed ? (utc ? d.getUTCHours() : d.getHours()) : null };
}

export type Tally = { key: number; trades: number; won: number; net: number };
function tallied(trades: readonly LogTrade[], keyOf: (t: LogTrade) => number | null): Tally[] {
  const by = new Map<number, Tally>();
  for (const t of trades) {
    const key = t.net === null ? null : keyOf(t);
    if (key === null) continue;
    const c = by.get(key) ?? { key, trades: 0, won: 0, net: 0 };
    by.set(key, { key, trades: c.trades + 1, won: c.won + (t.net! > 0 ? 1 : 0), net: Math.round((c.net + t.net!) * 100) / 100 });
  }
  return [...by.values()].sort((a, b) => a.key - b.key);
}
export const byWeekday = (trades: readonly LogTrade[]): Tally[] => tallied(trades, (t) => clock(t)?.weekday ?? null);
export const byHour = (trades: readonly LogTrade[]): Tally[] => tallied(trades, (t) => clock(t)?.hour ?? null);

export const LEAST = 8, FEW = 20, APART = 15;
export type Trait = { kind: "weekday" | "hours" | "direction" | "symbol" | "held"; value: string };
export type Repeat = Trait & { trades: number; won: number; percent: number; /** The share of all the others that won. */ rest: number; few: boolean };

const held = (s: number | null) => (s === null ? null : s < 3_600 ? "hour" : s < 86_400 ? "day" : "longer");
function traitsOf(t: LogTrade): Trait[] {
  const c = clock(t), h = held(t.seconds), d = (t.direction ?? "").toLowerCase();
  return [
    ...(c ? [{ kind: "weekday" as const, value: String(c.weekday) }] : []),
    // Four hours at a time: an hour by itself has too few to say anything.
    ...(c && c.hour !== null ? [{ kind: "hours" as const, value: String(Math.floor(c.hour / 4) * 4) }] : []),
    ...(d === "long" || d === "short" ? [{ kind: "direction" as const, value: d }] : []),
    ...(t.symbol ? [{ kind: "symbol" as const, value: t.symbol.toUpperCase() }] : []),
    ...(h ? [{ kind: "held" as const, value: h }] : []),
  ];
}
/** What the trades that won have more often than the rest, and what those that lost have: three of each at most, the furthest apart first. */
export function repeatsOf(trades: readonly LogTrade[]): { more: Repeat[]; less: Repeat[] } {
  const scored = trades.filter((t) => t.net !== null), won = scored.filter((t) => t.net! > 0).length, by = new Map<string, { trait: Trait; trades: number; won: number }>();
  for (const t of scored) for (const trait of traitsOf(t)) { const k = `${trait.kind}:${trait.value}`, c = by.get(k) ?? { trait, trades: 0, won: 0 }; by.set(k, { trait, trades: c.trades + 1, won: c.won + (t.net! > 0 ? 1 : 0) }); }
  const found = [...by.values()].flatMap((c): (Repeat & { apart: number })[] => {
    const others = scored.length - c.trades;
    if (c.trades < LEAST || others < LEAST) return [];
    const own = c.won / c.trades, rest = (won - c.won) / others, all = won / scored.length, noise = Math.sqrt(all * (1 - all) * (1 / c.trades + 1 / others)), apart = (own - rest) * 100;
    return Math.abs(apart) >= APART && noise > 0 && Math.abs(own - rest) / noise >= 2.58 ? [{ ...c.trait, trades: c.trades, won: c.won, percent: Math.round(own * 100), rest: Math.round(rest * 100), few: c.trades < FEW, apart }] : [];
  }).sort((a, b) => Math.abs(b.apart) - Math.abs(a.apart));
  const plain = (up: boolean) => found.filter((f) => f.apart > 0 === up).slice(0, 3).map((f): Repeat => ({ kind: f.kind, value: f.value, trades: f.trades, won: f.won, percent: f.percent, rest: f.rest, few: f.few }));
  return { more: plain(true), less: plain(false) };
}
