import { parseRef, refOf } from "@/lib/sheets/refs";
import type { CellValue, SheetData } from "@/lib/sheets/engine";

/**
 * «ΤΙ ΚΑΝΕΙ ΑΥΤΟΣ Ο ΤΥΠΟΣ;» (the owner's «28. SHEETS», part 6), answered by code: what it does in
 * one sentence, then each piece of it with what is in it now. No model is asked, so it is free,
 * instant and never wrong about the sheet in front of it. A function it has no sentence for is
 * still shown with its pieces; nothing is guessed.
 *
 * It names a column by its heading where there is one: «Ποσό (B2:B9)» says more than «B2:B9».
 * Pure: scripts/tests/sheets-stage.test.mjs runs it.
 */
export const EXPLAINED = ["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "COUNTA", "COUNTIF", "SUMIF", "AVERAGEIF", "SUMIFS", "COUNTIFS", "AVERAGEIFS", "IF", "IFERROR", "ROUND", "ROUNDUP", "ROUNDDOWN", "VLOOKUP", "INDEX", "MATCH", "AND", "OR", "TODAY", "PMT"] as const;
export type Explained = (typeof EXPLAINED)[number];
/** `fn`: the function of a piece, `null` for plain arithmetic. `parts`: what it is given, in its own order. */
export type Piece = { text: string; fn: string | null; known: Explained | null; parts: string[] };
export type Reference = { ref: string; name: string | null; cells: number; sample: string[] };
export type Explanation = { formula: string; main: Piece; inside: Piece[]; refs: Reference[] };

type Token = { kind: "name" | "ref" | "string" | "number" | "op" | "open" | "close" | "comma"; text: string; at: number };
function tokens(s: string): Token[] {
  const out: Token[] = [], re = /\s+|"(?:[^"]|"")*"|(?:(?:'[^']+'|[\p{L}_][\p{L}\p{N}_.]*)!)?\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?(?![\p{L}\p{N}_(])|[\p{L}_][\p{L}\p{N}_.]*|\d+(?:\.\d+)?%?|<>|<=|>=|[-+*/^&=<>%]|[()]|[,;]/gu;
  for (const m of s.matchAll(re)) {
    const text = m[0], at = m.index ?? 0;
    if (/^\s/.test(text)) continue;
    const kind = text[0] === '"' ? "string" : text === "(" ? "open" : text === ")" ? "close" : text === "," || text === ";" ? "comma" : /^\d/.test(text) ? "number" : /^[-+*/^&=<>%]/.test(text) ? "op" : /\d/.test(text) && /^(?:.*!)?\$?[A-Za-z]{1,3}\$?\d/.test(text) ? "ref" : "name";
    out.push({ kind, text, at });
  }
  return out;
}

function pieces(formula: string): { main: Piece; inside: Piece[]; refs: string[] } {
  const body = formula.replace(/^=/, "").trim(), t = tokens(body), calls: { fn: string; from: number; to: number; cuts: number[]; depth: number }[] = [], stack: ({ call: (typeof calls)[number] } | null)[] = [];
  t.forEach((k, i) => {
    if (k.kind === "open") {
      const before = t[i - 1], call = before?.kind === "name" ? { fn: before.text.toUpperCase(), from: before.at, to: body.length, cuts: [k.at + 1], depth: stack.filter(Boolean).length } : null;
      if (call) calls.push(call);
      stack.push(call ? { call } : null);
    } else if (k.kind === "comma") stack.at(-1)?.call.cuts.push(k.at, k.at + 1);
    else if (k.kind === "close") { const done = stack.pop(); if (done) { done.call.cuts.push(k.at); done.call.to = k.at + 1; } }
  });
  const piece = (c: (typeof calls)[number]): Piece => {
    const parts: string[] = [];
    for (let i = 0; i + 1 < c.cuts.length; i += 2) parts.push(body.slice(c.cuts[i], c.cuts[i + 1]).trim());
    return { text: body.slice(c.from, c.to), fn: c.fn, known: (EXPLAINED as readonly string[]).includes(c.fn) ? (c.fn as Explained) : null, parts: parts.filter((p, i) => p !== "" || i > 0) };
  };
  const whole = calls.find((c) => c.depth === 0 && c.from === 0 && c.to === body.length);
  const main: Piece = whole ? piece(whole) : { text: body, fn: null, known: null, parts: [] };
  return { main, inside: calls.filter((c) => c !== whole).map(piece), refs: [...new Set(t.filter((k) => k.kind === "ref").map((k) => k.text.toUpperCase()))] };
}

const plain = (ref: string) => ref.replace(/^.*!/, "").replace(/\$/g, "");
/** What a reference points at now: how many cells, the first few, and the heading over it. */
function look(ref: string, data: SheetData, values: Record<string, CellValue>, show: (v: CellValue) => string): Reference {
  const [a, b] = plain(ref).split(":"), from = parseRef(a), to = parseRef(b ?? a);
  if (!from || !to || ref.includes("!")) return { ref, name: null, cells: 0, sample: [] };
  const top = Math.min(from.row, to.row), bottom = Math.max(from.row, to.row), left = Math.min(from.col, to.col), right = Math.max(from.col, to.col);
  const sample: string[] = [];
  for (let r = top; r <= bottom && sample.length < 3; r++) for (let c = left; c <= right && sample.length < 3; c++) { const v = values[refOf(r, c)] ?? null; if (v !== null && v !== "") sample.push(show(v)); }
  // The heading: the nearest words above in the same column, or to the left on the same row.
  const words = (v: string | undefined) => (v && !v.startsWith("=") && /\p{L}/u.test(v) ? v.trim().slice(0, 40) : null);
  let name: string | null = null;
  if (left === right) for (let r = top - 1; r >= Math.max(1, top - 200) && !name; r--) name = words(data[refOf(r, left)]);
  if (!b && left > 1) name = words(data[refOf(top, left - 1)]) ?? name;
  return { ref, name, cells: (bottom - top + 1) * (right - left + 1), sample };
}

/** Null for a cell that holds no formula. */
export function explain(formula: string, data: SheetData, values: Record<string, CellValue>, show: (v: CellValue) => string): Explanation | null {
  if (!formula.startsWith("=") || formula.length < 2) return null;
  const { main, inside, refs } = pieces(formula);
  return { formula, main, inside: inside.slice(0, 6), refs: refs.slice(0, 8).map((r) => look(r, data, values, show)) };
}
