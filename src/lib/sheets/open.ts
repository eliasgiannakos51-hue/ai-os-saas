import { readZipEntry, readZipIndex } from "@/lib/data-analysis/zip";
import { decodeXml, excelSerialToIso, parseDateStyles, parseSharedStrings } from "@/lib/data-analysis/xlsx";
import { detectDelimiter, stripBom } from "@/lib/data-analysis/csv";
import { evaluateBook, type CellValue, type SheetData } from "@/lib/sheets/engine";
import { parseRef, refOf } from "@/lib/sheets/refs";
import { readDelimited, readsOf, shiftFormula, typed } from "@/lib/sheets/move";
import { MAX_CELLS_PER_BOOK, MAX_SHEET_CELL_CHARS } from "@/lib/sheets/saved";

/**
 * AN EXCEL FILE OR A CSV, OPENED AS A WORKBOOK: every sheet, with its formulas alive
 * (the owner's «28. SHEETS», part 8). Analyze reads the same file for its values alone
 * (lib/data-analysis/xlsx.ts); here the formula is what matters.
 *
 * IT NEVER SHOWS A NUMBER THE FILE DID NOT. Excel keeps beside every formula what it came to. Each
 * is worked out again here, and a formula that comes to something else, because it uses what this
 * engine does not know, is kept as the number Excel had; `kept` says how many. TODAY and the like
 * are let be: they are meant to come to something else.
 *
 * Nothing in the file is run: macros, links and everything that is not a cell are not read.
 */
export type Opened = { ok: true; names: string[]; sheets: SheetData[]; kept: number; cut: boolean } | { ok: false; reason: "not_a_sheet" | "empty" };
export const MAX_OPENED_SHEETS = 15;
const OPEN_ROWS = 10_000, OPEN_COLS = 26, EVER_NEW = /\b(TODAY|NOW|RAND|RANDBETWEEN)\s*\(/i;
const partOf = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

export function openXlsx(bytes: Buffer): Opened {
  const index = readZipIndex(bytes);
  if (!index.ok) return { ok: false, reason: "not_a_sheet" };
  const read = (name: string) => { const e = index.entries.get(name), d = e ? readZipEntry(bytes, e) : null; return d ? d.toString("utf8") : null; };
  const workbook = read("xl/workbook.xml");
  if (!workbook) return { ok: false, reason: "not_a_sheet" };
  const targets = new Map([...(read("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [partOf(m[0], "Id"), partOf(m[0], "Target")]));
  const strings = parseSharedStrings(read("xl/sharedStrings.xml") ?? ""), dates = parseDateStyles(read("xl/styles.xml") ?? "");
  const names: string[] = [], sheets: SheetData[] = [], was: Record<string, CellValue>[] = [];
  let left = MAX_CELLS_PER_BOOK, cut = false;
  for (const m of workbook.matchAll(/<sheet\b[^>]*\/?>/g)) {
    const target = targets.get(partOf(m[0], "r:id") ?? partOf(m[0], "id")), xml = target ? read(target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`) : null;
    if (!xml || !/<sheetData\b/.test(xml)) continue;
    if (names.length >= MAX_OPENED_SHEETS) { cut = true; break; }
    const data: SheetData = {}, came: Record<string, CellValue> = {}, shared = new Map<string, { ref: string; formula: string }>();
    for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = partOf(c[1], "r"), at = ref ? parseRef(ref) : null, inner = c[2] ?? "";
      if (!ref || !at || inner === "") continue;
      if (at.row > OPEN_ROWS || at.col > OPEN_COLS || left <= 0) { cut = true; continue; }
      const value = valueOf(c[1], inner, strings, dates), f = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(inner);
      let formula = f ? decodeXml(f[2] ?? "").trim() : "";
      if (f && partOf(f[1], "t") === "shared") {
        const si = partOf(f[1], "si") ?? "";
        if (formula) shared.set(si, { ref, formula });
        else { const first = shared.get(si), from = first ? parseRef(first.ref) : null; formula = first && from ? shiftFormula(`=${first.formula}`, at.row - from.row, at.col - from.col).slice(1) : ""; }
      }
      // What Excel writes before a function it added later: it is read without it.
      formula = formula.replace(/\b_xlfn\.(?:_xlws\.)?/g, "");
      if (formula && formula.length < MAX_SHEET_CELL_CHARS) { data[ref] = `=${formula}`; came[ref] = value.v; }
      else if (value.text !== "") data[ref] = value.text.slice(0, MAX_SHEET_CELL_CHARS);
      else continue;
      left--;
    }
    names.push(decodeXml(partOf(m[0], "name") ?? "").slice(0, 31) || `Sheet${names.length + 1}`);
    sheets.push(data); was.push(came);
  }
  if (!sheets.some((s) => Object.keys(s).length > 0)) return { ok: false, reason: sheets.length > 0 ? "empty" : "not_a_sheet" };
  return { ok: true, names, sheets, kept: keepWhatDiffers(names, sheets, was), cut };
}

/** A cell's own value: what it shows, and what it is. A date is written as a date. */
function valueOf(attrs: string, inner: string, strings: readonly string[], dates: ReadonlySet<number>): { text: string; v: CellValue } {
  const type = partOf(attrs, "t") ?? "n", words = (s: string) => ({ text: s.startsWith("=") ? ` ${s}` : s, v: s });
  if (type === "inlineStr") return words([...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join(""));
  const raw = decodeXml(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
  if (raw === "") return { text: "", v: null };
  if (type === "s") return words(strings[Number(raw)] ?? "");
  if (type === "b") return { text: raw === "1" ? "TRUE" : "FALSE", v: raw === "1" };
  if (type === "str" || type === "e") return words(raw);
  const n = Number(raw);
  if (dates.has(Number(partOf(attrs, "s") ?? "-1")) && n > 0) { const iso = excelSerialToIso(n); return { text: iso, v: iso }; }
  return Number.isFinite(n) ? { text: plainNumber(n), v: n } : { text: raw, v: raw };
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
/**
 * The ones that differ on their own account, round after round: a formula that only differs because
 * of a cell it reads comes right by itself when that one does, and stays a formula.
 */
const ROUNDS = 6;
function keepWhatDiffers(names: string[], sheets: SheetData[], was: Record<string, CellValue>[]): number {
  let kept = 0;
  for (let round = 1; round <= ROUNDS; round++) {
    const now = evaluateBook(names.map((name, i) => ({ name, data: sheets[i] })));
    const off = was.map((came, i) => new Map(Object.entries(came).filter(([ref, v]) => {
      const raw = sheets[i][ref], mine = now[i][ref] ?? null;
      if (!raw?.startsWith("=") || v === null || EVER_NEW.test(raw)) return false;
      if (typeof v === "number") return !(typeof mine === "number" && near(mine, v));
      if (typeof v === "boolean") return mine !== v;
      return v.startsWith("#") ? !(typeof mine === "string" && mine.startsWith("#")) : String(mine ?? "") !== v;
    })));
    if (off.every((m) => m.size === 0)) break;
    const places = off.map((m) => [...m.keys()].map((ref) => parseRef(ref)!));
    const own = (i: number, ref: string) => !readsOf(sheets[i][ref]).some((r) => {
      const at = r.sheet === null ? i : names.findIndex((n) => n.toLowerCase() === r.sheet!.toLowerCase());
      return (places[at] ?? []).some((p) => p.row >= r.top && p.row <= r.bottom && p.col >= r.left && p.col <= r.right);
    });
    const roots = off.flatMap((m, i) => [...m].filter(([ref]) => round === ROUNDS || own(i, ref)).map(([ref, v]) => ({ i, ref, v })));
    // Nothing but a circle is left: each is kept as it was.
    for (const { i, ref, v } of roots.length > 0 ? roots : off.flatMap((m, i) => [...m].map(([ref, v]) => ({ i, ref, v })))) {
      sheets[i][ref] = typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : typeof v === "number" ? plainNumber(v) : typeof v === "string" && v.startsWith("=") ? ` ${v}` : String(v);
      kept++;
    }
  }
  return kept;
}
/** A number as it is typed: fifteen digits, as Excel keeps them, and never «1e-7». */
function plainNumber(n: number): string {
  const s = String(Number(n.toPrecision(15)));
  return /e/i.test(s) ? n.toFixed(20).replace(/\.?0+$/, "").slice(0, 40) : s;
}

/** The words of a text file: UTF-8, or what a Greek or a western Excel writes when it does not ask. */
export function decodeText(bytes: Uint8Array, locale: string): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { /* not UTF-8 */ }
  return new TextDecoder(locale === "el" ? "windows-1253" : locale === "ar" ? "windows-1256" : "windows-1252").decode(bytes);
}
export function openCsv(text: string, comma: boolean): Opened {
  const clean = stripBom(text), sep = detectDelimiter(clean), rows = readDelimited(clean, sep), data: SheetData = {};
  // A semicolon between the cells is what is written where the comma is inside the numbers.
  const decimals = comma || sep === ";";
  let n = 0, cut = false;
  rows.forEach((row, r) => row.forEach((raw, c) => {
    if (raw.trim() === "") return;
    if (r >= OPEN_ROWS || c >= OPEN_COLS || n >= MAX_CELLS_PER_BOOK) { cut = true; return; }
    const v = typed(raw, decimals);
    data[refOf(r + 1, c + 1)] = (v.startsWith("=") ? ` ${v}` : v).slice(0, MAX_SHEET_CELL_CHARS);
    n++;
  }));
  return n === 0 ? { ok: false, reason: "empty" } : { ok: true, names: [], sheets: [data], kept: 0, cut };
}
