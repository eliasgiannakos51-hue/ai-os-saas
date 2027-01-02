import type { ProposedAction } from "@/lib/meetings/meeting-analysis";
import type { PdfBlock } from "@/lib/pdf/blocks";
import type { Outcome } from "@/lib/meetings/outcome";

/**
 * A MEETING AS LINES (docs/design/approved/03-Meetings.png), behind the switch
 * "meeting-stage": who said what and when, with the names the person gave. The names are
 * beside the lines and not in them, so that one press changes a name everywhere it is.
 *
 * Pure and safe in a browser: scripts/tests/meeting-stage.test.mjs runs it.
 */
export type Line = { who: number; start: number; end: number; text: string };
export const MAX_SPEAKERS = 20;
export const MAX_LINES = 3000;
export const MAX_NAME = 60;

const clean = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001F]+/g, " ").replace(/\s+/g, " ").trim().slice(0, most) : "");
const at = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : 0);
export function readLines(raw: unknown): Line[] {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_LINES).flatMap((x): Line[] => {
    const l = x as Partial<Line> | null, text = clean(l?.text, 2000);
    return l && text ? [{ who: Number.isInteger(l.who) && l.who! >= 0 && l.who! < MAX_SPEAKERS ? l.who! : 0, start: at(l.start), end: Math.max(at(l.start), at(l.end)), text }] : [];
  });
}
export const readNames = (raw: unknown): string[] => (Array.isArray(raw) ? raw : []).slice(0, MAX_SPEAKERS).map((n) => clean(n, MAX_NAME));
/** «Speaker» in the meeting's own language, as its text has always said it (lib/meetings/meeting-analysis.ts). */
export const UNNAMED = (language: string | null) => (letter: string) => (language === "el" ? `Ομιλητής ${letter}` : letter);
/** The name that was given, or a letter until one is. */
export const nameOf = (names: readonly string[], who: number, unnamed: (letter: string) => string) => names[who] || unnamed(String.fromCharCode(65 + (who % 26)));
export const speakersIn = (lines: readonly Line[]) => [...new Set(lines.map((l) => l.who))].sort((a, b) => a - b);

export type Heard = { from: number; to: number; text: string; speaker: string };
/** Lines out of words with their seconds: a new one when somebody else speaks, after a pause, and at the end of a sentence once it is long. */
export function linesOf(words: readonly Heard[]): Line[] {
  const order = new Map<string, number>();
  const out: Line[] = [];
  let now: (Line & { raw: string }) | null = null;
  for (const w of words) {
    const said = w.text.trim();
    if (!said) continue;
    if (!order.has(w.speaker)) order.set(w.speaker, Math.min(order.size, MAX_SPEAKERS - 1));
    const dense = /[\u3040-\u30ff\u3400-\u9fff]/.test(said);
    if (now && (now.raw !== w.speaker || w.from - now.end > 2.5 || (now.text.length > 220 && /[.!?;…。！？؟]$/.test(now.text)) || now.text.length > 600)) { out.push({ who: now.who, start: now.start, end: now.end, text: now.text }); now = null; }
    if (now) { now.text += (dense || /^[,.!?;:…»)]/.test(said) ? "" : " ") + said; now.end = w.to; } else now = { raw: w.speaker, who: order.get(w.speaker)!, start: w.from, end: w.to, text: said };
  }
  if (now) out.push({ who: now.who, start: now.start, end: now.end, text: now.text });
  return out.slice(0, MAX_LINES).map((l) => ({ ...l, start: at(l.start), end: at(l.end) }));
}
/** As one text, with the names: what the summary and the questions are answered from. */
export const transcriptOf = (lines: readonly Line[], names: readonly string[], unnamed: (letter: string) => string) => lines.map((l) => `${nameOf(names, l.who, unnamed)}: ${l.text}`).join("\n");
export const clockOf = (s: number) => { const n = Math.floor(s), h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60); return `${h > 0 ? `${h}:` : ""}${String(m).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; };

/** What a request can carry, and how the sound is made to fit: never thinner than speech is still heard in. */
export const PACKED_BYTES = 4_100_000;
export const THICKEST = 24_000;
export const THINNEST = 7_500;
/** What the file itself takes around the sound, a second of it, with its pieces as long as they can be (meeting-audio.ts). */
export const WRAPPING = 1_200;
const ROOM = PACKED_BYTES * 8 * 0.97;
export const bitsFor = (seconds: number) => Math.min(THICKEST, Math.max(THINNEST, Math.floor(ROOM / Math.max(1, seconds)) - WRAPPING));
export const longestSeconds = (limit: number) => Math.min(limit, Math.floor(ROOM / (THINNEST + WRAPPING)));

/** The shape of the recording in so many bars, beside its loudest moment. */
export const MEETING_BARS = 110;
export function peaksFrom(loud: readonly number[], bars: number): number[] {
  if (loud.length === 0) return [];
  const most = Math.max(...loud, 0.01);
  return Array.from({ length: Math.min(bars, loud.length) }, (_, i, all = Math.min(bars, loud.length)) => Math.max(...loud.slice(Math.floor((i * loud.length) / all), Math.max(Math.floor((i * loud.length) / all) + 1, Math.floor(((i + 1) * loud.length) / all)))) / most);
}

/** «Remind me»: days from now, at nine in the morning where the person is. */
export const REMIND_DAYS = [1, 3, 7, 30] as const;
export function remindAt(days: number, now = new Date()): Date { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(9, 0, 0, 0); return d; }

/** The meeting as pages: for the Word file, and for a document of the person's own. */
export function minutesOf(m: { summary: string | null; actions: readonly (ProposedAction & { done?: boolean })[]; outcome?: Outcome | null; lines: readonly Line[]; names: readonly string[]; facts: string }, t: { summary: string; decisions?: string; open?: string; actions: string; transcript: string; unnamed: (letter: string) => string }): PdfBlock[] {
  const run = (text: string, bold = false) => ({ text, ...(bold ? { bold: true } : {}) });
  const part = (title: string | undefined, list: readonly string[] | undefined) => (title && list?.length ? [{ kind: "heading", level: 2, runs: [run(title)] }, ...list.map((s) => ({ kind: "listItem", marker: "•", runs: [run(s)] }))] : []);
  return [
    { kind: "paragraph", runs: [run(m.facts)] },
    ...(m.summary ? [{ kind: "heading", level: 2, runs: [run(t.summary)] }, ...m.summary.split(/\n+/).map((p) => ({ kind: "paragraph", runs: [run(p)] }))] : []),
    ...part(t.decisions, m.outcome?.decisions),
    ...part(t.open, m.outcome?.open),
    ...(m.actions.length > 0 ? [{ kind: "heading", level: 2, runs: [run(t.actions)] }, ...m.actions.map((a) => ({ kind: "listItem", marker: a.done ? "✓" : "•", runs: [run([a.who ? `${a.who}:` : "", a.what, a.when ? `(${a.when})` : ""].filter(Boolean).join(" "))] }))] : []),
    ...(m.lines.length > 0 ? [{ kind: "heading", level: 2, runs: [run(t.transcript)] }, ...m.lines.map((l) => ({ kind: "paragraph", runs: [run(`${clockOf(l.start)}  `), run(`${nameOf(m.names, l.who, t.unnamed)}: `, true), run(l.text)] }))] : []),
  ] as PdfBlock[];
}
