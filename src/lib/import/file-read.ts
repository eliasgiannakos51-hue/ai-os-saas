/**
 * A FILE FROM THE BANK, THE BROKER OR THE OLD CUSTOMER LIST, READ WITHOUT A MODEL (docs/BUILD-SPECS.md 3Δ: Trading 2,
 * Οικονομικά 3, Πωλήσεις 5), behind the switch "import-file". Where the table begins in it (statements have lines of their own
 * over it), which column is which by the words that banks and brokers use, in Greek and in English, and which program wrote it.
 *
 * IT IS A PROPOSAL. The screen shows each column with what it was taken for and the first rows as they would be written, the
 * person changes either, and nothing is written before they press.
 *
 * Pure: scripts/tests/import-file.test.mjs runs it on files of the real programs' own shape.
 */
// BOUNDARY-FORMAT: html
import { foldForMatch } from "@/lib/text/unicode-patterns";
import { getImportTarget, type ImportField, type ImportTarget } from "./targets";

export const FILE_TARGETS = ["finance", "sales", "trading"] as const;
export type FileTarget = (typeof FILE_TARGETS)[number];
export const isFileTarget = (v: unknown): v is FileTarget => (FILE_TARGETS as readonly unknown[]).includes(v);

/** What a broker's file says of a trade is more than what is typed by hand: its own two times, its two prices, its size and its costs (20260830000000_trading_journal.sql has the columns). */
const TRADE_MORE: ImportField[] = [
  { key: "entered_at", label: "Opened", type: "date", hint: "When it was opened." },
  { key: "exited_at", label: "Closed", type: "date", hint: "When it was closed." },
  { key: "size", label: "Size", type: "number", hint: "Lots, shares or contracts." },
  { key: "entry_price", label: "Entry price", type: "number", hint: "" },
  { key: "exit_price", label: "Exit price", type: "number", hint: "" },
  { key: "commission", label: "Commission", type: "number", hint: "" },
];
export function fileTarget(slug: FileTarget, board: boolean): ImportTarget {
  const t = getImportTarget(slug)!;
  return slug === "trading" ? { ...t, fields: [...t.fields, ...TRADE_MORE] } : slug === "sales" && board ? { ...t, fields: [...t.fields, { key: "value", label: "Worth", type: "number", hint: "" }] } : t;
}

/** What each field is called in the files of banks, brokers and customer lists. Folded: no accents, no capitals, no marks. The first that fits wins, so the surer words are first. */
const CALLED: Record<FileTarget, [field: string, words: string[]][]> = {
  trading: [
    ["symbol", ["symbol", "συμβολο", "ticker", "item", "pair", "market", "instrument", "contract", "asset", "ζευγος"]],
    ["direction", ["type", "side", "direction", "b/s", "buy/sell", "action", "position type", "κατευθυνση", "πλευρα"]],
    ["entered_at", ["open time", "opening time", "entry time", "open date", "opened", "entry date", "time", "ανοιγμα"]],
    ["exited_at", ["close time", "closing time", "exit time", "close date", "closed", "exit date", "time 2", "κλεισιμο"]],
    ["occurred_at", ["date/time", "date(utc)", "date utc", "date", "trade date", "executed at", "ημερομηνια"]],
    ["size", ["volume", "size", "lots", "quantity", "qty", "executed", "no. of shares", "units", "contracts", "ποσοτητα", "μεγεθος"]],
    ["entry_price", ["open price", "entry price", "opening price", "open rate", "entry", "price", "t. price", "price / share", "avg. entry price", "τιμη εισοδου"]],
    ["exit_price", ["close price", "exit price", "closing price", "close rate", "exit", "price 2", "avg. exit price", "τιμη εξοδου"]],
    ["commission", ["commission + swap", "commission", "commissions", "comm/fee", "fee", "fees", "trading fee", "προμηθεια"]],
    ["pnl", ["realized p/l", "realized pnl", "realised pnl", "realized profit", "closed pnl", "net profit", "profit", "p/l", "pnl", "p&l", "result", "net p&l", "gain", "κερδος", "αποτελεσμα"]],
    ["notes", ["comment", "comments", "notes", "note", "σχολια", "σημειωσεις"]],
  ],
  finance: [
    ["occurred_at", ["ημερομηνια συναλλαγης", "ημ/νια συναλλαγης", "ημερομηνια", "ημ/νια", "ημερ/νια", "ημερομηνια κινησης", "transaction date", "booking date", "completed date", "started date", "date", "value date", "αξια", "ημερομηνια αξιας"]],
    ["description", ["αιτιολογια", "περιγραφη", "description", "details", "transaction details", "memo", "narrative", "reference", "title", "reason", "λεπτομερειες", "category", "κατηγορια"]],
    ["amount", ["ποσο", "ποσο συναλλαγης", "amount", "value", "ποσο (eur)", "amount (eur)", "total", "συνολο", "αξια τιμολογιου"]],
    ["type", ["ειδος κινησης", "χ/π", "χρεωση/πιστωση", "debit/credit", "dr/cr", "προσημο", "type", "τυπος", "ειδος"]],
    ["counterparty", ["αντισυμβαλλομενος", "πελατης", "προμηθευτης", "δικαιουχος", "payee", "counterparty", "merchant", "client", "customer", "vendor", "supplier", "name", "beneficiary"]],
  ],
  sales: [
    ["lead_name", ["ονοματεπωνυμο", "επωνυμια", "ονομα", "πελατης", "full name", "display name", "contact name", "deal name", "name", "company", "company name", "account name", "customer", "lead", "first name", "εταιρεια"]],
    ["value", ["αξια", "ποσο", "deal value", "amount", "value", "expected revenue", "opportunity amount", "budget"]],
    ["score", ["score", "rating", "βαθμος", "lead score"]],
    ["next_steps", ["επομενο βημα", "next step", "next steps", "σημειωσεις", "notes", "note", "status", "stage", "κατασταση", "σταδιο", "comment", "comments"]],
    ["occurred_at", ["ημερομηνια", "created", "created at", "create date", "date added", "date created", "date"]],
  ],
};
const DEBIT = ["χρεωση", "χρεωσεις", "debit", "debit amount", "paid out", "money out", "withdrawal", "withdrawals", "εξοδα", "εξοδο"], CREDIT = ["πιστωση", "πιστωσεις", "credit", "credit amount", "paid in", "money in", "deposit", "deposits", "εσοδα", "εσοδο"];
/** What the two columns of money out and money in are made into: one, with its sign. */
export const SIGNED = "±";
/** Commission and swap of a MetaTrader trade in one, as what it cost. */
export const COSTS = "Commission + Swap";

export const foldHead = (s: string): string => foldForMatch(s).replace(/ς/g, "σ").replace(/[\u00a0\s_]+/g, " ").replace(/[:*"']/g, "").trim();
const words = (slug: FileTarget) => new Set([...CALLED[slug].flatMap(([, w]) => w), ...(slug === "finance" ? [...DEBIT, ...CREDIT] : [])].map(foldHead));

export type Grid = string[][];
/** The table of a file: the line with the most of the words we know is its head, and what is under it its rows. */
export type FileTable = { headers: string[]; rows: Grid; program: string | null };

/** No two columns by one name: MetaTrader's second «Time» is when it was closed. */
function apart(head: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return head.map((h, i) => { const name = h.replace(/\s+/g, " ").trim() || `#${i + 1}`, n = (seen.get(foldHead(name)) ?? 0) + 1; seen.set(foldHead(name), n); return n === 1 ? name : `${name} ${n}`; });
}
const PROGRAMS: [name: string, has: string[]][] = [
  ["MetaTrader 5", ["position", "symbol", "volume", "s / l", "swap"]],
  ["MetaTrader 4", ["ticket", "open time", "item", "swap"]],
  ["Binance", ["date(utc)", "side", "executed", "fee"]],
  ["Trading 212", ["action", "isin", "no. of shares"]],
  ["eToro", ["position id", "open rate", "close rate"]],
  ["cTrader", ["closing time", "entry price", "closing quantity"]],
];
export function tableOf(grid: Grid, slug: FileTarget): FileTable | null {
  // INTERACTIVE BROKERS writes every table of a statement in one file, each line with the name of its table first.
  if (slug === "trading" && grid.some((r) => r[0] === "Trades" && r[1] === "Header")) {
    const head = apart(grid.find((r) => r[0] === "Trades" && r[1] === "Header")!.slice(2)), kind = head.indexOf("DataDiscriminator"), pnl = head.findIndex((h) => foldHead(h) === "realized p/l"), qty = head.findIndex((h) => foldHead(h) === "quantity");
    // An order that only opened a position has won and lost nothing yet. One that closed it by selling was long.
    const rows = grid.filter((r) => r[0] === "Trades" && r[1] === "Data").map((r) => r.slice(2)).filter((r) => (kind < 0 || r[kind] === "Order") && (pnl < 0 || Number((r[pnl] ?? "0").replace(/,/g, "")) !== 0));
    return { headers: [...head, "Side"], rows: rows.map((r) => [...head.map((_, i) => (r[i] ?? "").replace(/^(\d{4}-\d{2}-\d{2}), /, "$1 ")), (r[qty] ?? "").trim().startsWith("-") ? "long" : "short"]), program: "Interactive Brokers" };
  }
  const known = words(slug);
  // A PROGRAM THAT WE KNOW IS KNOWN BY ITS OWN TABLE: MetaTrader writes its orders and its deals in the same report, each with more of our words in its head than its trades have.
  const own = slug === "trading" ? grid.findIndex((r) => { const h = r.map(foldHead); return PROGRAMS.some(([, has]) => has.every((w) => h.includes(w))); }) : -1;
  let at = own, best = own >= 0 ? new Set(grid[own]!.map(foldHead).filter((h) => known.has(h))).size : 1;
  for (let i = 0; own < 0 && i < Math.min(grid.length, 60); i++) {
    const n = new Set(grid[i]!.map(foldHead).filter((h) => known.has(h))).size;
    if (n > best) { best = n; at = i; }
  }
  // A list of names has one word we know, in its first line; anything else with fewer than two is no table of this kind.
  if (at < 0) { if (slug !== "sales" || !grid[0]?.some((h) => known.has(foldHead(h)))) return null; at = 0; }
  let headers = apart(grid[at]!), rows = grid.slice(at + 1).filter((r) => r.some((c) => c.trim() !== "")).map((r) => headers.map((_, i) => r[i] ?? ""));
  // THE HEAD SAID AGAIN is where another table of the same statement begins (MetaTrader's orders, under its trades).
  const again = rows.findIndex((r) => r.filter((c) => known.has(foldHead(c))).length >= Math.max(2, best - 1));
  if (again >= 0) rows = rows.slice(0, again);
  const folded = headers.map(foldHead), program = slug === "trading" ? PROGRAMS.find(([, has]) => has.every((h) => folded.includes(h)))?.[0] ?? null : null;
  // THE NIGHT'S INTEREST IS A COST LIKE ANY OTHER, and MetaTrader's profit has neither it nor the commission in it.
  if (program?.startsWith("MetaTrader")) {
    const c = folded.indexOf("commission"), w = folded.indexOf("swap"), n = (v: string | undefined) => Number((v ?? "").replace(/[\s\u00a0,]/g, "")) || 0;
    headers = [...headers, COSTS];
    rows = rows.map((r) => [...r, String(0 - Math.round((n(r[c]) + n(r[w])) * 100) / 100)]);
  }
  // SHARES THAT WERE SOLD were bought before: what was won or lost is said on the sale, of a holding that was long.
  if (program === "Trading 212") { const act = folded.indexOf("action"), won = folded.indexOf("result"); if (won >= 0) rows = rows.filter((r) => (r[won] ?? "") !== "").map((r) => r.map((c, i) => (i === act ? "long" : c))); }
  if (slug === "finance") {
    const out = folded.findIndex((h) => DEBIT.includes(h)), into = folded.findIndex((h) => CREDIT.includes(h));
    if (out >= 0 && into >= 0) { headers = [...headers, SIGNED]; rows = rows.map((r) => [...r, signed(r[out] ?? "", r[into] ?? "")]); }
  }
  return { headers, rows, program };
}
const empty = (s: string) => !/[1-9]/.test(s);
/** Out is less than nothing and in is more, whatever sign the bank gave them. */
function signed(out: string, into: string): string {
  const bare = (s: string) => s.replace(/[-−()]/g, "").trim();
  return !empty(into) ? bare(into) : !empty(out) ? `-${bare(out)}` : "";
}

export type Mapping = { column: string; field: string | null }[];
/** Each column with the field it was taken for, no field twice; the surer word wins over the order of the columns. */
export function guess(table: FileTable, slug: FileTarget, target: ImportTarget): Mapping {
  const folded = table.headers.map(foldHead), taken = new Map<number, string>(), allowed = new Set(target.fields.map((f) => f.key));
  if (slug === "finance" && table.headers.includes(SIGNED)) taken.set(table.headers.indexOf(SIGNED), "amount");
  for (const [field, called] of CALLED[slug]) {
    if (!allowed.has(field) || [...taken.values()].includes(field)) continue;
    for (const word of called.map(foldHead)) {
      const i = folded.findIndex((h, k) => h === word && !taken.has(k));
      if (i >= 0) { taken.set(i, field); break; }
    }
  }
  // A file with one time has the time of the trade.
  if (slug === "trading" && ![...taken.values()].includes("occurred_at")) {
    const last = [...taken.entries()].find(([, f]) => f === "exited_at") ?? [...taken.entries()].find(([, f]) => f === "entered_at");
    if (last && last[1] === "entered_at") taken.set(last[0], "occurred_at");
  }
  return table.headers.map((column, i) => ({ column, field: taken.get(i) ?? null }));
}

export type Row = Record<string, string | number | null>;
/** What the table has to have and the file does not say: a trade is of the day it was closed, and its two names are one. A line that is not a trade (a deposit, a fee) has no symbol and is not among these. */
export function finish(rows: readonly Row[], slug: FileTarget, program: string | null): Row[] {
  if (slug !== "trading") return [...rows];
  return rows.map((r) => ({ ...r, occurred_at: r.occurred_at ?? r.exited_at ?? r.entered_at ?? null, instrument: typeof r.symbol === "string" ? r.symbol.toUpperCase().slice(0, 40) : null, ...(typeof r.commission === "number" ? { commission: program?.startsWith("MetaTrader") ? r.commission : Math.abs(r.commission) } : {}), ...(typeof r.size === "number" ? { size: Math.abs(r.size) } : {}) }));
}
/** What makes two rows the same one: a file that is brought twice writes nothing the second time. */
export function sameness(r: Record<string, unknown>, slug: FileTarget): string {
  const time = (v: unknown) => (v ? new Date(String(v)).toISOString().slice(0, 16) : ""), n = (v: unknown) => (v === null || v === undefined || v === "" ? "" : Number(v).toFixed(2)), w = (v: unknown) => foldHead(String(v ?? ""));
  return slug === "trading" ? [w(r.symbol), time(r.occurred_at), n(r.pnl), n(r.size)].join("|") : slug === "finance" ? [w(r.description), time(r.occurred_at).slice(0, 10), n(r.amount), w(r.type)].join("|") : w(r.lead_name);
}

const text = (cell: string) => cell.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(Math.min(Number(c), 0x10ffff))).replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim();
/** The rows of a statement that was saved as a page (MetaTrader's): cells that span more columns than one leave the rest empty, and hidden ones are not read. */
export function gridOfHtml(html: string): Grid {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].slice(0, 20_000).map((tr) => [...tr[1]!.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)].flatMap((td) => (/class\s*=\s*["']?hidden/i.test(td[1]!) ? [] : [text(td[2]!), ...Array.from({ length: Math.min(40, Math.max(0, Number(/colspan\s*=\s*["']?(\d+)/i.exec(td[1]!)?.[1] ?? 1) - 1)) }, () => "")])));
}
/** The words of a file, whichever way its program wrote them: with its own mark, as most do today, or the way Greek banks' older programs still do. */
export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\ufeff/, ""); } catch { return new TextDecoder("windows-1253").decode(bytes); }
}
/** Every cell of a file of values, each line as long as it is: a statement's own lines over the table are shorter than the table, and none is cut to them. */
export function gridOfCsv(csv: string): Grid {
  const lines = csv.slice(0, 20_000).split(/\r?\n/).slice(0, 60), mark = [",", ";", "\t", "|"].map((m) => ({ m, n: Math.max(...lines.map((l) => l.replace(/"[^"]*"/g, "").split(m).length)) })).sort((a, b) => b.n - a.n)[0]!.m;
  const out: Grid = [];
  let row: string[] = [], cell = "", quoted = false;
  const end = () => { row.push(cell.trim().slice(0, 2_000)); cell = ""; }, line = () => { end(); if (row.some((c) => c !== "")) out.push(row); row = []; };
  for (let i = 0; i < csv.length && out.length < 20_000; i++) {
    const ch = csv[i]!;
    if (quoted) { if (ch !== '"') cell += ch; else if (csv[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (ch === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (ch === mark) end();
    else if (ch === "\n") line();
    else if (ch !== "\r") cell += ch;
  }
  if (cell !== "" || row.length > 0) line();
  return out;
}
