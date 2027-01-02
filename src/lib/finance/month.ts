/**
 * THE MONTH, FOR WHOEVER KEEPS THE BOOKS (docs/QUEUE.md FS47.2, FS47.3 and FS47.5; the switch "finance-month"): what came
 * in, what went out and for what, what changed since the month before, and the same as an Excel file.
 *
 * WORKED OUT BY CODE. A category is read from the words of the entry by a list, the person puts a wrong one
 * right, and the next entry with the same words follows them. Nothing here says what is owed in tax: that
 * is their accountant's (FS47.X).
 *
 * Pure: scripts/tests/finance-month.test.mjs runs it.
 */
export const INCOME_KINDS = ["sales", "other_income"] as const;
export const EXPENSE_KINDS = ["goods", "rent", "utilities", "staff", "taxes", "marketing", "travel", "equipment", "services", "other"] as const;
export type Category = (typeof INCOME_KINDS)[number] | (typeof EXPENSE_KINDS)[number];
export type Entry = { id: string; description: string; type: "income" | "expense"; amount: number; day: string; category: Category; /** Read from its words, and not yet said by the person. */ guessed: boolean; /** What its receipt says (src/lib/finance/receipt.ts). */ vat: number | null; taxNumber: string };
export type Row = { id: string; description: string | null; type: string; amount: number | string; occurred_at: string | null; created_at: string; category?: string | null; vat?: number | string | null; tax_number?: string | null };
export const MOST_ENTRIES = 5_000;

export const kindsOf = (type: "income" | "expense"): readonly Category[] => (type === "income" ? INCOME_KINDS : EXPENSE_KINDS);
export const isCategory = (v: unknown, type: "income" | "expense"): v is Category => typeof v === "string" && (kindsOf(type) as readonly string[]).includes(v);

export const foldWords = (s: string): string => s.toLocaleLowerCase("el").normalize("NFD").replace(/\p{M}/gu, "").replace(/ς/g, "σ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The beginnings of the words each is told by, folded. A word of three letters or less is matched whole. */
const WORDS: Record<(typeof EXPENSE_KINDS)[number], readonly string[]> = {
  rent: ["ενοικι", "μισθωμα", "μισθωτηρ", "rent", "miete", "pacht", "loyer", "alquiler", "affitto", "aluguel", "renda", "إيجار", "家賃", "房租", "租金"],
  utilities: ["ρευμα", "δεη", "νερο", "υδρευση", "ευδαπ", "δευα", "αεριο", "ιντερνετ", "internet", "τηλεφων", "cosmote", "vodafone", "nova", "κοινοχρηστ", "electric", "water bill", "utilit", "strom", "wasser", "telefon", "electricite", "telephone", "electricidad", "luz", "bolletta", "eletricidade", "كهرباء", "电费", "水费", "電気", "水道"],
  staff: ["μισθο", "μισθοδοσ", "ικα", "εφκα", "efka", "προσωπικ", "ημερομισθ", "δωρο χριστουγεννων", "salary", "salaries", "wages", "payroll", "gehalt", "lohn", "salaire", "nomina", "sueldo", "stipend", "salario", "رواتب", "工资", "給料", "給与"],
  taxes: ["φορο", "φορολογ", "εφορια", "φπα", "ααδε", "εισφορ", "παραβολ", "τελη", "tax", "vat", "steuer", "mwst", "impot", "tva", "impuesto", "tasse", "imposte", "imposto", "ضريب", "税"],
  marketing: ["διαφημ", "facebook", "instagram", "google ads", "φυλλαδι", "marketing", "advert", "ads", "werbung", "publicite", "publicidad", "pubblicita", "publicidade", "إعلان", "广告", "広告"],
  travel: ["βενζιν", "καυσιμ", "diesel", "πετρελαιο κιν", "διοδια", "ταξι", "εισιτηρι", "ξενοδοχ", "μεταφορικ", "courier", "fuel", "petrol", "toll", "taxi", "hotel", "travel", "shipping", "benzin", "maut", "reise", "essence", "peage", "gasolina", "peaje", "viaje", "benzina", "viaggio", "viagem", "وقود", "油费", "交通費", "ガソリン"],
  equipment: ["εξοπλισμ", "μηχανημα", "υπολογιστ", "laptop", "εκτυπωτ", "επιπλ", "εργαλει", "ανταλλακτ", "επισκευ", "equipment", "machine", "computer", "printer", "furniture", "repair", "gerat", "reparatur", "materiel", "equipo", "reparacion", "attrezzatur", "riparazion", "معدات", "设备", "修理", "設備"],
  services: ["λογιστ", "δικηγορ", "συμβολαιογραφ", "ασφαλεια", "ασφαλιστρ", "συνδρομ", "ionexa", "λογισμικ", "τραπεζ", "προμηθεια τραπ", "προμηθεια συν", "accountant", "lawyer", "insurance", "subscription", "software", "bank fee", "versicherung", "abo", "assurance", "abonnement", "seguro", "suscripcion", "assicurazione", "abbonamento", "assinatura", "تأمين", "保险", "保険"],
  goods: ["εμπορευμ", "προμηθευτ", "πρωτεσ υλ", "υλικα", "τροφιμ", "ποτα", "καφε", "αλευρ", "ψωμι", "κρεα", "λαχανικ", "συσκευασ", "αναλωσιμ", "supplies", "supplier", "goods", "stock", "ingredients", "food", "packaging", "ware", "lebensmittel", "fourniture", "marchandise", "mercancia", "proveedor", "merce", "fornitor", "mercadoria", "بضاعة", "食材", "原料", "货"],
  other: [],
};
const ORDER: (typeof EXPENSE_KINDS)[number][] = ["taxes", "staff", "rent", "utilities", "marketing", "travel", "services", "equipment", "goods"];
const SALES = ["πωλησ", "εισπραξ", "ταμει", "παραγγελι", "κρατηση", "πελατ", "τζιροσ", "sale", "order", "booking", "customer", "invoice", "verkauf", "umsatz", "vente", "venta", "vendit", "venda", "مبيعات", "销售", "売上"];
const told = (said: string, list: readonly string[]): boolean => list.some((raw) => { const w = foldWords(raw); return /[\u3040-\u30ff\u4e00-\u9fff]/.test(w) ? said.includes(w) : w.length <= 3 ? ` ${said} `.includes(` ${w} `) : ` ${said}`.includes(` ${w}`); });

export function categoryOf(description: string, type: "income" | "expense"): Category {
  const said = foldWords(description);
  if (type === "income") return told(said, SALES) ? "sales" : "other_income";
  return ORDER.find((k) => told(said, WORDS[k])) ?? "other";
}

/** What the person has said about the same words before: the newest wins. `rows` as they come, newest first. */
export function learnedFrom(rows: readonly Pick<Row, "description" | "type" | "category">[]): Map<string, Category> {
  const out = new Map<string, Category>();
  for (const r of rows) {
    const key = `${r.type}:${foldWords(r.description ?? "")}`;
    if ((r.type === "income" || r.type === "expense") && isCategory(r.category, r.type) && !out.has(key)) out.set(key, r.category);
  }
  return out;
}

export function toEntry(r: Row, learned: ReadonlyMap<string, Category>, dayOf: (iso: string) => string): Entry | null {
  const amount = Number(r.amount);
  if ((r.type !== "income" && r.type !== "expense") || !Number.isFinite(amount)) return null;
  const own = isCategory(r.category, r.type) ? r.category : null, description = (r.description ?? "").trim();
  return { id: r.id, description, type: r.type, amount: Math.round(amount * 100) / 100, day: dayOf(r.occurred_at ?? r.created_at), category: own ?? learned.get(`${r.type}:${foldWords(description)}`) ?? categoryOf(description, r.type), guessed: own === null, vat: Number(r.vat) > 0 ? Math.round(Number(r.vat) * 100) / 100 : null, taxNumber: r.tax_number ?? "" };
}

const cents = (n: number) => Math.round(n * 100);
/** In cents, so that a hundred small amounts come to what they come to on paper. */
export const sumOf = (entries: readonly Pick<Entry, "amount">[]): number => entries.reduce((n, e) => n + cents(e.amount), 0) / 100;
export type Share = { category: Category; type: "income" | "expense"; total: number; count: number };
export type Month = { income: number; expense: number; left: number; shares: Share[] };
export function monthOf(entries: readonly Entry[]): Month {
  const income = sumOf(entries.filter((e) => e.type === "income")), expense = sumOf(entries.filter((e) => e.type === "expense"));
  const shares = (["income", "expense"] as const).flatMap((type) => kindsOf(type).flatMap((category): Share[] => {
    const own = entries.filter((e) => e.type === type && e.category === category);
    return own.length ? [{ category, type, total: sumOf(own), count: own.length }] : [];
  }).sort((a, b) => b.total - a.total));
  return { income, expense, left: (cents(income) - cents(expense)) / 100, shares };
}

/** What moved most since the month before, in money: the three largest, and none under five euro. */
export function changesSince(now: Month, before: Month): { category: Category; type: "income" | "expense"; by: number }[] {
  const keys = new Set([...now.shares, ...before.shares].map((s) => `${s.type}:${s.category}`));
  const of = (m: Month, key: string) => m.shares.find((s) => `${s.type}:${s.category}` === key)?.total ?? 0;
  return [...keys].map((key) => { const [type, category] = key.split(":") as ["income" | "expense", Category]; return { category, type, by: (cents(of(now, key)) - cents(of(before, key))) / 100 }; }).filter((c) => Math.abs(c.by) >= 5).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 3);
}

export const MONTH = /^(20\d{2})-(0[1-9]|1[0-2])$/;
/** The month so many before or after. */
export function monthBy(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number), d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** What the receipts say their VAT is: read off the papers and added, and no word on what anybody owes. */
export const vatOf = (entries: readonly Pick<Entry, "vat">[]): number => sumOf(entries.flatMap((e) => (e.vat === null ? [] : [{ amount: e.vat }])));

export type FileWords = { vat: string; taxNumber: string; vatIncome: string; vatExpense: string; summary: string; entries: string; income: string; expense: string; left: string; day: string; kind: string; what: string; category: string; amount: string; note: string; names: Record<Category, string> };
/** The two sheets of the file: every entry, and a summary whose sums are formulas over them, so the accountant who corrects one sees the other follow. */
export function monthSheets(entries: readonly Entry[], month: Month, w: FileWords): { name: string; data: Record<string, string>; text: Set<string> }[] {
  const list: Record<string, string> = { A1: w.day, B1: w.kind, C1: w.what, D1: w.category, E1: w.amount }, words = new Set<string>();
  // The two columns are there when a receipt has filled one of them.
  const tax = entries.some((e) => e.vat !== null || e.taxNumber);
  if (tax) Object.assign(list, { F1: w.vat, G1: w.taxNumber });
  [...entries].sort((a, b) => a.day.localeCompare(b.day)).forEach((e, i) => {
    const r = i + 2;
    Object.assign(list, { [`A${r}`]: e.day, [`B${r}`]: e.type === "income" ? w.income : w.expense, [`C${r}`]: e.description, [`D${r}`]: w.names[e.category], [`E${r}`]: String(e.amount) });
    if (e.vat !== null) list[`F${r}`] = String(e.vat);
    if (e.taxNumber) list[`G${r}`] = e.taxNumber;
    // What somebody wrote is never a formula, and a tax number keeps its first zero. The kind and the category are words of ours, and the sums read them.
    for (const c of ["A", "C", "G"]) words.add(`${c}${r}`);
  });
  const last = Math.max(2, entries.length + 1), sheet = `'${w.entries.replace(/'/g, "''")}'`, range = (c: string) => `${sheet}!$${c}$2:$${c}$${last}`;
  const sum: Record<string, string> = { A1: w.category, B1: w.amount }, said = new Set<string>();
  let r = 2;
  const line = (label: string, value: string) => { sum[`A${r}`] = label; sum[`B${r}`] = value; said.add(`A${r}`); return r++; };
  const totals: number[] = [];
  for (const type of ["income", "expense"] as const) {
    const of = type === "income" ? w.income : w.expense;
    for (const s of month.shares.filter((x) => x.type === type)) line(w.names[s.category], `=SUMIFS(${range("E")},${range("B")},"${of.replace(/"/g, '""')}",${range("D")},"${w.names[s.category].replace(/"/g, '""')}")`);
    totals.push(line(of, `=SUMIFS(${range("E")},${range("B")},"${of.replace(/"/g, '""')}")`));
  }
  line(w.left, `=B${totals[0]}-B${totals[1]}`);
  for (const type of ["income", "expense"] as const) {
    if (entries.some((e) => e.type === type && e.vat !== null)) line(type === "income" ? w.vatIncome : w.vatExpense, `=SUMIFS(${range("F")},${range("B")},"${(type === "income" ? w.income : w.expense).replace(/"/g, '""')}")`);
  }
  sum[`A${r + 1}`] = w.note; said.add(`A${r + 1}`);
  return [{ name: w.summary, data: sum, text: said }, { name: w.entries, data: list, text: words }];
}
