/**
 * SALES AS A BOARD (docs/BUILD-SPECS.md 3Δ Πωλήσεις, scenarios 1, 3, 6 and 7), behind the switch "sales-board": what each
 * stage is worth, what may be expected of it and between which two amounts, and who has been left alone for two weeks.
 *
 * ARITHMETIC ONLY. The chance of each stage is an assumption, shown over its column and changed by the person; where ten
 * or more of their own contacts are closed, the share of those that were won is said beside it, and nothing is changed for
 * them.
 *
 * Pure: scripts/tests/sales-board.test.mjs runs it.
 */
import { LEAD_STAGES, type LeadStage } from "./stages";

export const OPEN_STAGES = ["new", "contacted", "meeting", "proposal"] as const;
export type OpenStage = (typeof OPEN_STAGES)[number];
export const isOpen = (s: LeadStage): s is OpenStage => (OPEN_STAGES as readonly string[]).includes(s);
export type Chances = Record<OpenStage, number>;
/** Out of a hundred. Nobody measured these for this business: they are where it starts. */
export const CHANCES: Chances = { new: 10, contacted: 20, meeting: 40, proposal: 60 };
export const MAX_VALUE = 99_999_999;
export const QUIET_DAYS = 14;
/** As few closed contacts as say something of the next one. */
export const LEAST_CLOSED = 10;

export type BoardLead = { id: string; lead_name: string; stage: LeadStage; value: number | null; remind_at: string | null; touched_at: string | null; next_steps: string | null; income_id: string | null };

/** An amount as it was typed: «1.200,50», «1,200.50», «1200 €». Null for none, undefined for what is no amount. */
export function readValue(raw: unknown): number | null | undefined {
  if (raw === null || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) && raw >= 0 && raw <= MAX_VALUE ? Math.round(raw * 100) / 100 : undefined;
  if (typeof raw !== "string") return undefined;
  const s = raw.replace(/[\s\u00a0€$£]/g, "");
  if (!s) return null;
  if (!/^\d[\d.,]*$/.test(s)) return undefined;
  // The last mark is the decimal one only when one or two digits follow it.
  const cents = /[.,](\d{1,2})$/.exec(s), whole = (cents ? s.slice(0, -cents[0].length) : s).replace(/[.,]/g, ""), n = Number(`${whole || "0"}.${cents?.[1] ?? "0"}`);
  return Number.isFinite(n) && n <= MAX_VALUE ? n : undefined;
}
export function readChances(raw: unknown): Chances {
  const o = (raw ?? {}) as Record<string, unknown>;
  return Object.fromEntries(OPEN_STAGES.map((s) => [s, typeof o[s] === "number" && Number.isInteger(o[s]) && (o[s] as number) >= 0 && (o[s] as number) <= 100 ? o[s] : CHANCES[s]])) as Chances;
}

export type Column = { stage: LeadStage; leads: BoardLead[]; sum: number };
/** The six stages in their order; in each the one whose reminder comes first, then the one that was left alone longest. */
export function columnsOf(leads: readonly BoardLead[]): Column[] {
  const when = (l: BoardLead) => (l.remind_at ? Date.parse(l.remind_at) : Number.MAX_SAFE_INTEGER), touched = (l: BoardLead) => (l.touched_at ? Date.parse(l.touched_at) : 0);
  return LEAD_STAGES.map((stage) => {
    const own = leads.filter((l) => l.stage === stage).sort((a, b) => when(a) - when(b) || touched(a) - touched(b));
    return { stage, leads: own, sum: own.reduce((n, l) => n + (l.value ?? 0), 0) };
  });
}

export type Expected = { value: number; low: number; high: number; total: number; counted: number; /** Open, with no amount: they are in no sum. */ noValue: number };
/**
 * What the open contacts may bring: each worth times its chance. The range is where four times in five the sum would fall if
 * every chance were right and the contacts had nothing to do with one another, never under nothing or over the whole. With one
 * contact there is no range to speak of: it comes or it does not.
 */
export function expectedOf(leads: readonly BoardLead[], chances: Chances): Expected {
  let value = 0, spread = 0, total = 0, counted = 0, noValue = 0;
  for (const l of leads) {
    if (!isOpen(l.stage)) continue;
    if (!l.value) { noValue++; continue; }
    const p = chances[l.stage] / 100;
    value += l.value * p; spread += l.value * l.value * p * (1 - p); total += l.value; counted++;
  }
  const half = 1.2816 * Math.sqrt(spread), cents = (n: number) => Math.round(n);
  return { value: cents(value), low: cents(Math.max(0, value - half)), high: cents(Math.min(total, value + half)), total: cents(total), counted, noValue };
}
/** Of the contacts that were closed, how many in a hundred were won; null where there are too few to say. */
export function wonShare(leads: readonly { stage: LeadStage }[]): { won: number; closed: number; percent: number } | null {
  const won = leads.filter((l) => l.stage === "won").length, closed = won + leads.filter((l) => l.stage === "lost").length;
  return closed >= LEAST_CLOSED ? { won, closed, percent: Math.round((won / closed) * 100) } : null;
}

/** Open, untouched for two weeks, and with no reminder ahead that says somebody has it in mind. The longest first. */
export function quietOf<L extends Pick<BoardLead, "stage" | "touched_at" | "remind_at">>(leads: readonly L[], now: number): (L & { days: number })[] {
  return leads.flatMap((l) => {
    const since = l.touched_at ? Date.parse(l.touched_at) : Number.NaN, days = Math.floor((now - since) / 86_400_000);
    return isOpen(l.stage) && Number.isFinite(since) && days >= QUIET_DAYS && !(l.remind_at && Date.parse(l.remind_at) > now) ? [{ ...l, days }] : [];
  }).sort((a, b) => b.days - a.days);
}
