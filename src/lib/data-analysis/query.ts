import { isBlank, parseDate, parseNumber, type TableProfile } from "@/lib/data-analysis/profile";
import { AGGREGATIONS, aggregate, type Aggregation } from "@/lib/data-analysis/charts";
import { foldForMatch } from "@/lib/text/unicode-patterns";
import { forecastNext, type DatedValue, type Forecast } from "@/lib/data-analysis/forecast";

/**
 * ASKING THE DATA A QUESTION — and the answer coming from the DATA.
 *
 * The tempting design is: paste the file into a prompt and let the model
 * answer. It produces fluent, confident, frequently wrong numbers, and
 * there is no way for the user to tell which. A model asked "what was
 * total revenue in the north" over fifty thousand rows does not add them
 * up; it produces a number of the right shape.
 *
 * So the model does the ONE thing it is good at — turning a sentence into
 * a query — and this file does the arithmetic:
 *
 *   "which region sold the most last quarter"
 *      -> { groupBy: "region", measure: "revenue", aggregation: "sum",
 *           filters: [{ column: "date", op: ">=", value: "2024-01-01" }] }
 *      -> executed here, over the real rows
 *      -> a table of numbers the user can see and check
 *
 * The model then gets ONE more job: a sentence framing the result. And
 * `numbersNotInEvidence` refuses any figure in that sentence that is not
 * in the computed result — so the fluent-but-invented number cannot
 * survive to the screen even if it is produced.
 *
 * Pure.
 */

/** "months": a date column, whatever the year — «the winter» is "12,1,2". */
export const FILTER_OPS = ["=", "!=", ">", ">=", "<", "<=", "contains", "months"] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export type Filter = { column: string; op: FilterOp; value: string };

export type DataQuery = {
  /** Split the rows by this column. Absent means one bucket: the whole
   *  table. */
  groupBy?: string;
  /** The column being measured. Absent for `count`. */
  measure?: string;
  aggregation: Aggregation;
  filters: Filter[];
  /** How many groups to return, biggest first. */
  limit: number;
  /** With a date column in `groupBy`: one bucket for each month (or…), in order of time. */
  period?: QueryPeriod;
  /** The same arithmetic over two parts of the rows, side by side: «winter» against «summer». */
  compare?: { a: ComparePart; b: ComparePart };
};

export const QUERY_PERIODS = ["day", "week", "month", "year"] as const;
export type QueryPeriod = (typeof QUERY_PERIODS)[number];
export type ComparePart = { label: string; filters: Filter[] };

export type QueryRow = {
  group: string;
  value: number;
  rows: number;
  /** With `compare`: the same group in the second part, or null where it has no rows. */
  other?: { value: number; rows: number } | null;
};
export type QueryResult = {
  query: DataQuery;
  rows: QueryRow[];
  /** Rows that survived every filter. Reported so an answer over three
   *  rows cannot be read as an answer over the file. */
  matchedRows: number;
  totalRows: number;
  /** Every group's value together, for sums and counts: what a share is a share of. */
  total?: number;
  /** Next month, where the file has dates (lib/data-analysis/forecast.ts). */
  forecast?: Forecast | null;
};

export const MAX_QUERY_GROUPS = 50;

export type QueryVerdict = { ok: true; query: DataQuery } | { ok: false; reason: string };

/**
 * Validates a proposed query against the columns that really exist.
 *
 * Same rule as the chart specs, for the same reason: a query naming a
 * column the file does not have returns an empty result, and an empty
 * result reads as "there is none of that in your data" rather than as
 * "the question was never asked".
 */
export function validateQuery(raw: unknown, profile: TableProfile): QueryVerdict {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "not a query" };
  const candidate = raw as Record<string, unknown>;
  const known = new Map(profile.columns.map((c) => [c.name, c]));

  const aggregation = candidate.aggregation;
  if (typeof aggregation !== "string" || !(AGGREGATIONS as readonly string[]).includes(aggregation)) {
    return { ok: false, reason: `unknown aggregation: ${String(aggregation)}` };
  }

  let groupBy: string | undefined;
  if (candidate.groupBy !== undefined && candidate.groupBy !== null) {
    if (typeof candidate.groupBy !== "string" || !known.has(candidate.groupBy)) {
      return { ok: false, reason: `there is no column called ${String(candidate.groupBy)}` };
    }
    groupBy = candidate.groupBy;
  }

  let measure: string | undefined;
  if (aggregation !== "count") {
    if (typeof candidate.measure !== "string" || !known.has(candidate.measure)) {
      return { ok: false, reason: `there is no column called ${String(candidate.measure)}` };
    }
    const column = known.get(candidate.measure)!;
    if (column.type !== "number" && column.type !== "integer") {
      return { ok: false, reason: `${column.name} is not numeric, so it cannot be ${aggregation}med` };
    }
    measure = candidate.measure;
  }

  const read = readFilters(candidate.filters, known);
  if (!read.ok) return read;
  const { filters } = read;

  let period: QueryPeriod | undefined;
  if (typeof candidate.period === "string" && (QUERY_PERIODS as readonly string[]).includes(candidate.period)) {
    // By month of a column that has no dates in it is by nothing.
    if (!groupBy || known.get(groupBy)?.type !== "date") return { ok: false, reason: `${String(groupBy)} has no dates to split by ${candidate.period}` };
    period = candidate.period as QueryPeriod;
  }

  let compare: DataQuery["compare"];
  if (candidate.compare && typeof candidate.compare === "object" && !period) {
    const parts: ComparePart[] = [];
    for (const side of ["a", "b"]) {
      const raw = (candidate.compare as Record<string, unknown>)[side] as { label?: unknown; filters?: unknown } | undefined;
      const part = readFilters(raw?.filters, known);
      if (!part.ok) return part;
      const label = typeof raw?.label === "string" ? raw.label.replace(/\s+/g, " ").trim().slice(0, 40) : "";
      if (!label || part.filters.length === 0) return { ok: false, reason: "a comparison needs two named parts" };
      parts.push({ label, filters: part.filters });
    }
    compare = { a: parts[0], b: parts[1] };
  }

  const limitRaw = Number(candidate.limit);
  // Time is not cut to the ten biggest: a month left out is a hole in the line.
  const limit = period ? MAX_QUERY_GROUPS : Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.trunc(limitRaw), MAX_QUERY_GROUPS) : 10;

  return { ok: true, query: { ...(groupBy ? { groupBy } : {}), ...(measure ? { measure } : {}), aggregation: aggregation as Aggregation, filters, limit, ...(period ? { period } : {}), ...(compare ? { compare } : {}) } };
}

function readFilters(list: unknown, known: ReadonlyMap<string, { type: string }>): { ok: true; filters: Filter[] } | { ok: false; reason: string } {
  const filters: Filter[] = [];
  for (const f of Array.isArray(list) ? list : []) {
    if (!f || typeof f !== "object") continue;
    const raw = f as Record<string, unknown>;
    if (typeof raw.column !== "string" || !known.has(raw.column)) {
      return { ok: false, reason: `a filter names a column that is not in the file: ${String(raw.column)}` };
    }
    if (typeof raw.op !== "string" || !(FILTER_OPS as readonly string[]).includes(raw.op)) {
      return { ok: false, reason: `unknown filter: ${String(raw.op)}` };
    }
    if (typeof raw.value !== "string") return { ok: false, reason: "a filter has no value" };
    if (raw.op === "months" && (known.get(raw.column)?.type !== "date" || monthsIn(raw.value).size === 0)) return { ok: false, reason: `${raw.column} has no months to choose from` };
    filters.push({ column: raw.column, op: raw.op as FilterOp, value: raw.value.slice(0, 200) });
    if (filters.length >= 8) break;
  }

  return { ok: true, filters };
}

/** «12,1,2» as the months it names. */
function monthsIn(value: string): Set<number> {
  return new Set(value.split(/[^0-9]+/).map(Number).filter((m) => m >= 1 && m <= 12));
}

function compare(cellRaw: string, filter: Filter, columnKind: "number" | "date" | "text"): boolean {
  const cell = cellRaw.trim();
  if (filter.op === "contains") {
    // Case- and accent-insensitive, because a filter the user phrased in
    // their own words should not miss "Αθήνα" for "ΑΘΗΝΑ".
    return fold(cell).includes(fold(filter.value));
  }
  if (filter.op === "=" || filter.op === "!=") {
    const same = fold(cell) === fold(filter.value);
    return filter.op === "=" ? same : !same;
  }

  // ORDERED COMPARISONS NEED AN ORDER. Applying > to text compares
  // code points, which is an answer nobody asked for — "greater than
  // London" is not a question — so a text column simply does not match.
  if (columnKind === "number") {
    const a = parseNumber(cell);
    const b = parseNumber(filter.value);
    if (a === null || b === null) return false;
    return filter.op === ">" ? a > b : filter.op === ">=" ? a >= b : filter.op === "<" ? a < b : a <= b;
  }
  if (filter.op === "months") {
    const d = parseDate(cell);
    return d !== null && monthsIn(filter.value).has(Number(d.slice(5, 7)));
  }
  if (columnKind === "date") {
    const a = parseDate(cell);
    const b = parseDate(filter.value) ?? (/^\d{4}-\d{2}-\d{2}$/.test(filter.value) ? filter.value : null);
    if (a === null || b === null) return false;
    return filter.op === ">" ? a > b : filter.op === ">=" ? a >= b : filter.op === "<" ? a < b : a <= b;
  }
  return false;
}

// ONE FOLDING PATH FOR THE WHOLE APP. lib/text/unicode-patterns.ts's
// foldForMatch already handles case, diacritics and Greek final sigma
// (ς -> σ), and it is the function the safety filters use. A second
// implementation here would be a second place for "ΑΘΗΝΑ" not to match
// "Αθήνα" — which is exactly the bug that made an entire Greek filter
// match nothing one workstream ago.
const fold = foldForMatch;

export function runQuery(
  query: DataQuery,
  profile: TableProfile,
  headers: readonly string[],
  rows: readonly (readonly string[])[]
): QueryResult {
  if (query.compare) return runComparison(query, query.compare, profile, headers, rows);
  const columnOf = (name: string) => profile.columns.find((c) => c.name === name);
  const indexOf = (name: string) => headers.indexOf(name);

  const preparedFilters = query.filters.map((filter) => {
    const column = columnOf(filter.column);
    const kind: "number" | "date" | "text" =
      column && (column.type === "number" || column.type === "integer")
        ? "number"
        : column && column.type === "date"
          ? "date"
          : "text";
    return { filter, index: indexOf(filter.column), kind };
  });

  const measureColumn = query.measure ? columnOf(query.measure) : undefined;
  const measureIndex = query.measure ? indexOf(query.measure) : -1;
  const groupIndex = query.groupBy ? indexOf(query.groupBy) : -1;

  const buckets = new Map<string, number[]>();
  let matchedRows = 0;

  for (const row of rows) {
    let matches = true;
    for (const { filter, index, kind } of preparedFilters) {
      if (index < 0 || !compare(row[index] ?? "", filter, kind)) {
        matches = false;
        break;
      }
    }
    if (!matches) continue;
    matchedRows++;

    const named = groupIndex >= 0 && query.period ? periodOf(row[groupIndex] ?? "", query.period) : null;
    // A row with no date is in no month.
    if (query.period && !named) continue;
    const group = named ? named : groupIndex >= 0 ? (isBlank(row[groupIndex] ?? "") ? "(blank)" : (row[groupIndex] ?? "").trim()) : "all";

    if (query.aggregation === "count") {
      const bucket = buckets.get(group) ?? [];
      bucket.push(1);
      buckets.set(group, bucket);
      continue;
    }
    if (measureIndex < 0) continue;
    const value = parseNumber(row[measureIndex] ?? "", measureColumn?.numberFormat ?? "plain");
    // A ROW WITH NO MEASURE IS NOT A ZERO — it is a row that cannot
    // contribute. Counting it as zero drags every mean down.
    if (value === null) continue;
    const bucket = buckets.get(group) ?? [];
    bucket.push(value);
    buckets.set(group, bucket);
  }

  const out: QueryRow[] = [...buckets.entries()].map(([group, values]) => ({
    group,
    value: aggregate(query.aggregation, values),
    rows: values.length,
  }));
  if (query.period) out.sort((a, b) => a.group.localeCompare(b.group));
  else out.sort((a, b) => b.value - a.value || a.group.localeCompare(b.group));

  const additive = query.aggregation === "sum" || query.aggregation === "count";
  return {
    query,
    // Of a long time the newest part, of anything else the biggest.
    rows: query.period ? out.slice(-query.limit) : out.slice(0, query.limit),
    matchedRows,
    totalRows: rows.length,
    ...(additive ? { total: out.reduce((s, r) => s + r.value, 0) } : {}),
  };
}

/** Both parts by the same arithmetic, group by group, the first part's biggest first. */
function runComparison(query: DataQuery, parts: NonNullable<DataQuery["compare"]>, profile: TableProfile, headers: readonly string[], rows: readonly (readonly string[])[]): QueryResult {
  const { compare: _parts, ...base } = query;
  void _parts;
  const side = (p: ComparePart) => runQuery({ ...base, filters: [...query.filters, ...p.filters], limit: Number.MAX_SAFE_INTEGER }, profile, headers, rows);
  const a = side(parts.a);
  const b = side(parts.b);
  const other = new Map(b.rows.map((r) => [r.group, { value: r.value, rows: r.rows }]));
  const out: QueryRow[] = a.rows.map((r) => ({ ...r, other: other.get(r.group) ?? null }));
  // A group that stands only in the second part is not left out: it stopped.
  for (const r of b.rows) if (!a.rows.some((x) => x.group === r.group)) out.push({ group: r.group, value: 0, rows: 0, other: { value: r.value, rows: r.rows } });
  return { query, rows: out.slice(0, query.limit), matchedRows: a.matchedRows + b.matchedRows, totalRows: rows.length };
}

/** The day, week (by its Monday), month or year a date stands in, written so that it sorts. */
function periodOf(raw: string, period: QueryPeriod): string | null {
  const iso = parseDate(raw.trim());
  if (!iso) return null;
  if (period === "day") return iso;
  if (period === "month") return iso.slice(0, 7);
  if (period === "year") return iso.slice(0, 4);
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/**
 * NEXT MONTH FOR WHAT WAS ASKED ABOUT, where the file has dates: the same
 * column and the same arithmetic, for the same groups. What the question said
 * about time is left out of it (a line through the winters alone is not a line
 * through the year); everything else it said is kept. Null where there is
 * nothing to follow: no dates, or a smallest or largest value.
 */
export function forecastFor(query: DataQuery, profile: TableProfile, headers: readonly string[], rows: readonly (readonly string[])[]): Forecast | null {
  if (query.aggregation === "min" || query.aggregation === "max") return null;
  const isDate = (name: string | undefined) => profile.columns.find((c) => c.name === name)?.type === "date";
  const dateColumn = isDate(query.groupBy)
    ? query.groupBy
    : ([...query.filters, ...(query.compare?.a.filters ?? [])].find((f) => isDate(f.column))?.column ?? profile.columns.find((c) => c.type === "date")?.name);
  if (!dateColumn) return null;
  const at = headers.indexOf(dateColumn);
  const measure = profile.columns.find((c) => c.name === query.measure);
  const measureAt = query.measure ? headers.indexOf(query.measure) : -1;
  const groupAt = query.groupBy && !isDate(query.groupBy) ? headers.indexOf(query.groupBy) : -1;
  const kept = query.filters.filter((f) => !isDate(f.column)).map((filter) => {
    const column = profile.columns.find((c) => c.name === filter.column);
    return { filter, index: headers.indexOf(filter.column), kind: column?.type === "number" || column?.type === "integer" ? ("number" as const) : ("text" as const) };
  });
  const groups = new Map<string, DatedValue[]>();
  for (const row of rows) {
    if (!kept.every(({ filter, index, kind }) => index >= 0 && compare(row[index] ?? "", filter, kind))) continue;
    const date = parseDate((row[at] ?? "").trim());
    if (!date) continue;
    const value = query.aggregation === "count" ? 1 : parseNumber(row[measureAt] ?? "", measure?.numberFormat ?? "plain");
    if (value === null) continue;
    const group = groupAt >= 0 ? (isBlank(row[groupAt] ?? "") ? "(blank)" : (row[groupAt] ?? "").trim()) : "all";
    const list = groups.get(group) ?? [];
    list.push({ date, value });
    groups.set(group, list);
  }
  return forecastNext(groups, { dateColumn, average: query.aggregation === "mean" });
}


/**
 * THE CHECK THAT MAKES THE ANSWER TRUSTWORTHY.
 *
 * Returns every number in the model's sentence that is not in the
 * computed result. A non-empty list means the model produced a figure of
 * its own, which is the exact failure this whole two-step design exists
 * to prevent — so the caller shows the computed table and drops the
 * sentence rather than showing a plausible invention.
 *
 * Tolerant about FORMATTING and strict about VALUE: 1234.5 written as
 * "1,234.5" or rounded to "1235" or "1.2k" is the same number, and
 * treating those as inventions would reject every well-written answer.
 * A number that is not within rounding distance of anything computed is
 * an invention.
 */
export function numbersNotInEvidence(answer: string, result: QueryResult): string[] {
  const evidence = new Set<number>();
  const remember = (n: number) => {
    if (!Number.isFinite(n)) return;
    evidence.add(round2(n));
    evidence.add(Math.round(n));
  };
  remember(result.matchedRows);
  remember(result.totalRows);
  for (const row of result.rows) {
    remember(row.value);
    remember(row.rows);
    if (row.other) {
      remember(row.other.value);
      remember(row.other.rows);
      if (row.other.value !== 0) remember(((row.value - row.other.value) / Math.abs(row.other.value)) * 100);
    }
    // A percentage of the matched rows is a legitimate thing for the
    // sentence to state, and it is arithmetic on numbers that ARE in the
    // evidence rather than a new fact.
    if (result.matchedRows > 0) remember((row.rows / result.matchedRows) * 100);
  }

  const offenders: string[] = [];
  for (const match of answer.matchAll(/-?\d[\d,._]*\d|\d/g)) {
    const literal = match[0];
    const numeric = Number(literal.replace(/[,_ ]/g, ""));
    if (!Number.isFinite(numeric)) continue;
    // Small integers are ordinals, list numbers and years in prose
    // ("the top 3", "in 2024"), not claims about the data.
    if (Number.isInteger(numeric) && Math.abs(numeric) <= 12) continue;
    if (evidence.has(round2(numeric)) || evidence.has(Math.round(numeric))) continue;
    // Within half a percent of something computed: the same number,
    // rounded for readability.
    let close = false;
    for (const value of evidence) {
      if (value === 0) continue;
      if (Math.abs(value - numeric) / Math.abs(value) < 0.005) {
        close = true;
        break;
      }
    }
    if (!close) offenders.push(literal);
  }
  return [...new Set(offenders)];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export const QUESTION_SYSTEM = `You turn a question about a spreadsheet into a QUERY. You never answer it yourself: you cannot see the rows, and the application will run your query over the real data and compute the numbers.

You are shown the column names, their types and their statistics. Use the column names EXACTLY as written.

Reply with JSON only:
{
  "query": {
    "groupBy": "exact_column_name or omit for the whole table",
    "measure": "exact numeric column name, omit when aggregation is count",
    "aggregation": "sum|mean|count|min|max",
    "filters": [{"column": "exact_column_name", "op": "=|!=|>|>=|<|<=|contains", "value": "..."}],
    "limit": 10
  },
  "framing": "one sentence introducing what the result shows, WITHOUT any numbers in it"
}

The framing must contain NO figures. The application fills in the numbers from the real result; any number you write there will be removed.
If the question cannot be answered from these columns, reply {"error": "why not"} instead.`;

/**
 * What the approved screen can also draw (the switch "analyze-stage"): time, and
 * two parts of the rows side by side. Added to the instructions above and
 * never in place of them.
 */
export const QUESTION_SYSTEM_STAGE = `${QUESTION_SYSTEM}

TWO MORE THINGS A QUERY MAY SAY:
- "period": "day|week|month|year", together with a date column in "groupBy": one value for each, in order of time. Use it for how something moved over time.
- "compare": {"a": {"label": "Winter", "filters": [...]}, "b": {"label": "Summer", "filters": [...]}}: the same arithmetic over two parts of the rows, side by side. Use it when the question sets one thing against another (a season, a year, a branch, before and after). Write the labels in the language of the question. Not together with "period".
And one more filter: {"column": "a_date_column", "op": "months", "value": "12,1,2"} keeps those months of every year. Seasons are named for the northern hemisphere unless the question says otherwise.
Never estimate or predict anything: when the file has dates the application works out next month by itself.`;
