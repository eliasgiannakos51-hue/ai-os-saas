/**
 * A CLEANED COPY OF THE FILE — the owner's list of 510, numbers 189
 * (cleaning), 190 (duplicates), 191 (missing values) and 203 (outliers),
 * 2026-12-19.
 *
 * Same rule as profile.ts beside it: every change is made in code and
 * COUNTED, never by a model. A model asked to "clean" fifty thousand rows
 * returns something that looks clean; nobody can tell which rows it
 * quietly rewrote. Here the person sees, before downloading, how many
 * cells were tidied, rows removed and values filled, column by column.
 *
 * Nothing is invented. A missing value is left empty unless the person
 * chooses the median for a number column (said so in the report), and an
 * outlier is MARKED by default, not deleted: profile.ts's own note holds —
 * the outlier is frequently the most interesting row in the file.
 *
 * Pure. No SDK, no database, no clock. The export route
 * (api/data-analysis/[id]/export, format=clean) is its one caller.
 */
import { isBlank, parseDate, parseNumber, type TableProfile } from "./profile";

export const MISSING_CHOICES = ["keep", "median", "drop"] as const;
export const OUTLIER_CHOICES = ["mark", "drop", "keep"] as const;
export type MissingChoice = (typeof MISSING_CHOICES)[number];
export type OutlierChoice = (typeof OUTLIER_CHOICES)[number];
export type CleanOptions = { missing: MissingChoice; outliers: OutlierChoice };

/** The same three standard deviations profile.ts reports by. */
export const CLEAN_OUTLIER_SIGMAS = 3;
/** The column added when outliers are marked; holds the names of the columns the row is extreme in. */
export const OUTLIER_COLUMN = "outlier_in";

export type CleanReport = {
  rowsBefore: number;
  rowsAfter: number;
  /** Cells whose spaces were trimmed or collapsed. */
  cellsTrimmed: number;
  /** Cells written the same way as the rest: 1.234,56 → 1234.56, 3/1/2024 → 2024-01-03, N/A → empty. */
  cellsStandardised: number;
  duplicatesRemoved: number;
  missing: { column: string; count: number; filled: number }[];
  rowsDroppedForMissing: number;
  outliers: { column: string; count: number }[];
  outlierRowsMarked: number;
  outlierRowsDropped: number;
};

export function parseCleanOptions(params: URLSearchParams): CleanOptions {
  const missing = params.get("missing");
  const outliers = params.get("outliers");
  return {
    missing: (MISSING_CHOICES as readonly string[]).includes(missing ?? "") ? (missing as MissingChoice) : "keep",
    outliers: (OUTLIER_CHOICES as readonly string[]).includes(outliers ?? "") ? (outliers as OutlierChoice) : "mark",
  };
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** A number written plainly, without float noise (0.1 + 0.2 → "0.3"). */
function plainNumber(n: number): string {
  return String(Number(n.toPrecision(12)));
}

export function cleanTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  profile: TableProfile,
  options: CleanOptions
): { headers: string[]; rows: string[][]; report: CleanReport } {
  const columns = headers.map((name, index) => profile.columns[index] ?? { name, index, type: "text" as const });
  const numeric = (i: number) => columns[i].type === "number" || columns[i].type === "integer";
  let cellsTrimmed = 0;
  let cellsStandardised = 0;

  // 1. Every cell: spaces trimmed and collapsed, "N/A"-style markers made
  //    empty, numbers and dates written one way per column.
  const tidy: string[][] = rows.map((row) =>
    headers.map((_, i) => {
      const raw = row[i] ?? "";
      const spaced = raw.replace(/[\t ]+/g, " ").trim();
      if (spaced !== raw) cellsTrimmed++;
      if (isBlank(spaced)) {
        if (spaced !== "") cellsStandardised++;
        return "";
      }
      let out = spaced;
      if (numeric(i)) {
        const n = parseNumber(spaced, columns[i].numberFormat ?? "plain");
        if (n !== null) out = plainNumber(n);
      } else if (columns[i].type === "date") {
        out = parseDate(spaced) ?? spaced;
      }
      if (out !== spaced) cellsStandardised++;
      return out;
    })
  );

  // 2. Rows identical to an earlier row, after tidying (so " Athens" and
  //    "Athens" are the same row, as a person reading them would say).
  const seen = new Set<string>();
  let unique: string[][] = [];
  for (const row of tidy) {
    const key = row.join("\u001F");
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  const duplicatesRemoved = tidy.length - unique.length;

  // 3. Missing values, counted per column; then the person's choice.
  const missing = headers.map((column, i) => ({ column, count: unique.filter((r) => r[i] === "").length, filled: 0 }));
  let rowsDroppedForMissing = 0;
  if (options.missing === "drop") {
    // A column that is empty everywhere would drop every row: it is left out of the rule.
    const counted = headers.map((_, i) => missing[i].count < unique.length);
    const kept = unique.filter((r) => r.every((v, i) => v !== "" || !counted[i]));
    rowsDroppedForMissing = unique.length - kept.length;
    unique = kept;
  } else if (options.missing === "median") {
    headers.forEach((_, i) => {
      if (!numeric(i)) return;
      const values = unique.map((r) => r[i]).filter((v) => v !== "").map(Number);
      if (values.length === 0) return;
      const m = plainNumber(median(values));
      for (const r of unique) if (r[i] === "") { r[i] = m; missing[i].filled++; }
    });
  }

  // 4. Outliers: further than three standard deviations from the column's
  //    mean, measured on the cleaned values.
  const extremeIn: string[][] = unique.map(() => []);
  const outliers: CleanReport["outliers"] = [];
  headers.forEach((name, i) => {
    if (!numeric(i)) return;
    const values = unique.map((r) => (r[i] === "" ? null : Number(r[i])));
    const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
    if (present.length < 3) return;
    const mean = present.reduce((a, b) => a + b, 0) / present.length;
    const sd = Math.sqrt(present.reduce((a, b) => a + (b - mean) ** 2, 0) / present.length);
    if (sd === 0) return;
    let count = 0;
    values.forEach((v, r) => {
      if (v !== null && Math.abs(v - mean) > CLEAN_OUTLIER_SIGMAS * sd) { extremeIn[r].push(name); count++; }
    });
    if (count > 0) outliers.push({ column: name, count });
  });
  const flagged = extremeIn.filter((c) => c.length > 0).length;
  let outHeaders = [...headers];
  let outRows = unique;
  if (options.outliers === "drop") {
    outRows = unique.filter((_, r) => extremeIn[r].length === 0);
  } else if (options.outliers === "mark" && flagged > 0) {
    outHeaders = [...headers, OUTLIER_COLUMN];
    outRows = unique.map((row, r) => [...row, extremeIn[r].join("; ")]);
  }

  return {
    headers: outHeaders,
    rows: outRows,
    report: {
      rowsBefore: rows.length,
      rowsAfter: outRows.length,
      cellsTrimmed,
      cellsStandardised,
      duplicatesRemoved,
      missing: missing.filter((m) => m.count > 0),
      rowsDroppedForMissing,
      outliers,
      outlierRowsMarked: options.outliers === "mark" ? flagged : 0,
      outlierRowsDropped: options.outliers === "drop" ? flagged : 0,
    },
  };
}
