/*
 * Mutation tests for import-file.test.mjs.
 *
 * Run: node scripts/tests/import-file.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const READ = "src/lib/import/file-read.ts", COERCE = "src/lib/import/coerce.ts", ROUTE = "src/app/api/import/file/route.ts", UI = "src/components/import/import-file.tsx", PAGE = "src/app/dashboard/[module]/page.tsx";
const MUTANTS = [
  { name: "MetaTrader's deals as trades", file: READ, from: 'const own = slug === "trading" ?', to: "const own = false ?", expect: "its trades, and not its orders" },
  { name: "orders under the trades", file: READ, from: "if (again >= 0) rows = rows.slice(0, again);", to: "", expect: "its trades, and not its orders" },
  { name: "one «Time» over the other", file: READ, from: "return n === 1 ? name : `${name} ${n}`;", to: "return name;", expect: "the second «Time»" },
  { name: "interest forgotten", file: READ, from: "(n(r[c]) + n(r[w]))", to: "n(r[c])", expect: "the night's interest" },
  { name: "interest paid to them as a cost", file: READ, from: 'program?.startsWith("MetaTrader") ? r.commission : Math.abs(r.commission)', to: "Math.abs(r.commission)", expect: "interest that was paid to them" },
  { name: "what was only opened", file: READ, from: ' && (pnl < 0 || Number((r[pnl] ?? "0").replace(/,/g, "")) !== 0)', to: "", expect: "only what closed something" },
  { name: "a closing sale as a short", file: READ, from: '.startsWith("-") ? "long" : "short"', to: '.startsWith("-") ? "short" : "long"', expect: "what was closed by selling was long" },
  { name: "shares that were bought as trades", file: READ, from: 'rows = rows.filter((r) => (r[won] ?? "") !== "").map(', to: "rows = rows.map(", expect: "the sale that has a result" },
  { name: "money out as money in", file: READ, from: "!empty(out) ? `-${bare(out)}`", to: "!empty(out) ? bare(out)", expect: "money out and in are one" },
  { name: "«Χ» not understood", file: COERCE, from: '"χρέωση", "χρεωση", "χ", ', to: "", expect: "«Χ» is money out" },
  { name: "a worth with no column for it", file: READ, from: 'slug === "sales" && board ?', to: 'slug === "sales" ?', expect: "no worth is written" },
  { name: "another day is the same", file: READ, from: "[w(r.description), time(r.occurred_at).slice(0, 10), n(r.amount), w(r.type)]", to: "[w(r.description), n(r.amount), w(r.type)]", expect: "another amount, another day" },
  { name: "a Greek bank's letters lost", file: READ, from: 'new TextDecoder("windows-1253")', to: 'new TextDecoder("utf-8")', expect: "a Greek bank's older letters" },
  { name: "written without a press", file: ROUTE, from: 'if (!form?.get("write")) return', to: "if (false) return", expect: "until the person presses" },
  { name: "brought twice, written twice", file: ROUTE, from: "if (!seen.has(same)) { seen.add(same); fresh.push", to: "{ fresh.push", expect: "what is there already" },
  { name: "half a statement", file: ROUTE, from: "await takeBack(supabase, user.id, slug, String(kept.id));\n        throw writeError;", to: "throw writeError;", expect: "all of a file or none" },
  { name: "the day guessed in silence", file: ROUTE, from: "unsure: found.ambiguous && !typed", to: "unsure: false", expect: "the person is asked" },
  { name: "somebody else's row", file: ROUTE, from: "({ ...r, user_id: user.id, import_id: kept.id })", to: "({ user_id: user.id, import_id: kept.id, ...r })", expect: "whose it is comes from the session" },
  { name: "the screen does not ask", file: UI, from: 'data-testid="import-dates"', to: 'data-testid="x"', expect: "the person is asked" },
  { name: "for everybody", file: PAGE, from: 'isFileTarget(moduleConfig.slug) && (await isFeatureOn("import-file", user))', to: "isFileTarget(moduleConfig.slug)", expect: "behind the switch" },
];

runMutations({ name: "import-file", gate: "scripts/tests/import-file.test.mjs", targets: [READ, COERCE, ROUTE, UI, PAGE], mutants: MUTANTS });
