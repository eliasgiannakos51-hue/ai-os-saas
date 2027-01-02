/*
 * A FILE OF A BANK, A BROKER OR A CUSTOMER LIST (docs/BUILD-SPECS.md 3Δ: Trading 2, Οικονομικά 3, Πωλήσεις 5; the switch
 * "import-file").
 *
 * Run: node scripts/tests/import-file.test.mjs
 *
 * Files of the real programs' own shape (scripts/tests/fixtures/import-files.mjs), down to the rows that would be written. On
 * the screen: scripts/tests/import-file.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";
import * as FILES from "./fixtures/import-files.mjs";

const { ok, end } = tally();
const R = await loadTsLinked("src/lib/import/file-read.ts"), B = await loadTsLinked("src/lib/import/build-rows.ts"), C = await loadTsLinked("src/lib/import/coerce.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/import/file/route.ts"), ui = code("src/components/import/import-file.tsx"), page = code("src/app/dashboard/[module]/page.tsx");
const read = (grid, slug, worth = true) => {
  const table = R.tableOf(grid, slug), target = R.fileTarget(slug, worth), mapping = R.guess(table, slug, target);
  const dates = mapping.flatMap((m, i) => (/_at$/.test(m.field ?? "") ? table.rows.map((r) => r[i]) : [])).filter(Boolean);
  return { table, mapping, of: Object.fromEntries(mapping.filter((m) => m.field).map((m) => [m.field, m.column])), rows: R.finish(B.buildRows({ target, headers: table.headers, rows: table.rows, mappings: mapping, dateOrder: C.detectDateOrder(dates).order }).rows, slug, table.program) };
};

console.log("\n== 1. brokers ==");
const mt5 = read(R.gridOfHtml(FILES.MT5), "trading");
ok("MetaTrader 5: its trades, and not its orders or its deals", mt5.table.program === "MetaTrader 5" && mt5.rows.length === 2 && mt5.rows.map((r) => r.symbol).join() === "EURUSD,XAUUSD", mt5.rows);
ok("the second «Time» and «Price» are when and where it was closed", mt5.rows[0].entered_at === "2026-11-03T09:15:22.000Z" && mt5.rows[0].exited_at === "2026-11-03T14:02:10.000Z" && mt5.rows[0].occurred_at === mt5.rows[0].exited_at && mt5.rows[0].entry_price === 1.0852 && mt5.rows[0].exit_price === 1.0881 && mt5.rows[1].entry_price === 2701.4);
ok("bought is long, sold is short, and won or lost is read off the money", mt5.rows[0].direction === "long" && mt5.rows[1].direction === "short" && mt5.rows[0].result === "win" && mt5.rows[1].result === "loss" && mt5.rows[1].pnl === -115);
ok("the night's interest is among what it cost", mt5.rows[0].commission === 3.5 && mt5.rows[1].commission === 3.4);
const mt4 = read(R.gridOfHtml(FILES.MT4), "trading");
ok("MetaTrader 4: no deposit and nothing that is open still", mt4.table.program === "MetaTrader 4" && mt4.rows.length === 1 && mt4.rows[0].instrument === "GBPUSD" && mt4.rows[0].pnl === 80 && mt4.rows[0].size === 0.2);
ok("interest that was paid to them is taken off the cost", mt4.rows[0].commission === -0.3);
const ib = read(R.gridOfCsv(FILES.IBKR), "trading");
ok("Interactive Brokers: only what closed something, with no totals", ib.table.program === "Interactive Brokers" && ib.rows.length === 2 && ib.rows[0].pnl === 572.95 && ib.rows[1].pnl === -1474.5 && ib.rows[0].occurred_at === "2026-11-09T15:12:44.000Z");
ok("what was closed by selling was long, and what was closed by buying was short", ib.rows[0].direction === "long" && ib.rows[1].direction === "short" && ib.rows[0].size === 100 && ib.rows[0].commission === 1.05);
const t2 = read(R.gridOfCsv(FILES.T212), "trading");
ok("Trading 212: the sale that has a result, of shares that were held", t2.table.program === "Trading 212" && t2.rows.length === 1 && t2.rows[0].symbol === "AAPL" && t2.rows[0].pnl === 19.8 && t2.rows[0].direction === "long");
const bi = read(R.gridOfCsv(FILES.BINANCE), "trading");
ok("Binance: the hour too, and a sale is a short", bi.table.program === "Binance" && bi.rows.length === 2 && bi.rows[0].occurred_at === "2026-12-01T10:11:12.000Z" && bi.rows[1].direction === "short" && bi.rows[1].pnl === -8.25);

console.log("\n== 2. banks ==");
const bank = read(R.gridOfCsv(FILES.BANK), "finance");
ok("the table is found under the bank's own lines, and money out and in are one", bank.rows.length === 3 && bank.of.amount === R.SIGNED && JSON.stringify(bank.rows.map((r) => [r.description, r.type, r.amount])) === JSON.stringify([["ΔΕΗ ΛΟΓΑΡΙΑΣΜΟΣ", "expense", 84.2], ["ΕΜΒΑΣΜΑ ΡΗΓΑ ΑΝΝΑ", "income", 1200], ["ΕΝΟΙΚΙΟ", "expense", 450]]), bank.rows);
ok("the day before the month, as it is written here", bank.rows[0].occurred_at === "2026-12-03T00:00:00.000Z");
const signed = read(R.gridOfCsv(FILES.SIGNED_BANK), "finance");
ok("«Χ» is money out and «Π» is money in", signed.rows.map((r) => `${r.type}${r.amount}`).join() === "expense3.2,income150");
ok("a file with no such table is said to have none", R.tableOf(R.gridOfCsv("α,β\n1,2"), "finance") === null && R.tableOf([], "trading") === null);

console.log("\n== 3. customers ==");
const list = read(R.gridOfCsv(FILES.CUSTOMERS), "sales");
ok("a name, what it is worth and where it stands", list.rows.length === 2 && list.rows[0].lead_name === "Φούρνος Ρήγα" && list.rows[0].value === 1500 && list.rows[0].next_steps === "Θέλει προσφορά" && list.rows[1].value === null);
ok("with no column for it in the table, no worth is written", !("value" in read(R.gridOfCsv(FILES.CUSTOMERS), "sales", false).rows[0]));
ok("a list of names alone is a list", read(R.gridOfCsv("Όνομα\nΆννα\nΝίκος"), "sales").rows.length === 2);

console.log("\n== 4. the same row ==");
const again = (r, s) => R.sameness(r, s);
ok("what the account gives back is the row that was written", again(mt5.rows[0], "trading") === again({ symbol: "EURUSD", occurred_at: "2026-11-03T14:02:10+00:00", pnl: "145.00", size: "0.50000000" }, "trading") && again(bank.rows[1], "finance") === again({ description: "εμβασμα ρηγα αννα", occurred_at: "2026-12-04T00:00:00+00:00", amount: "1200.00", type: "income" }, "finance") && again(list.rows[0], "sales") === again({ lead_name: "ΦΟΥΡΝΟΣ ΡΗΓΑ" }, "sales"));
ok("another amount, another day or another name is another row", again({ ...bank.rows[1], amount: 1201 }, "finance") !== again(bank.rows[1], "finance") && again({ ...bank.rows[1], occurred_at: "2026-12-05T00:00:00Z" }, "finance") !== again(bank.rows[1], "finance"));

console.log("\n== 5. letters ==");
ok("a Greek bank's older letters, a modern file's, and MetaTrader's own", R.decode(FILES.greek(FILES.BANK)) === FILES.BANK && R.decode(Buffer.from(`\ufeff${FILES.BANK}`)) === FILES.BANK && R.decode(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(FILES.MT5, "utf16le")])) === FILES.MT5);
ok("a mark inside quotes is part of its cell, and two quotes are one", JSON.stringify(R.gridOfCsv('a,b\n"x, ""y""",2\n\n')) === JSON.stringify([["a", "b"], ['x, "y"', "2"]]));
ok("what is written in a page is read and not obeyed", R.gridOfHtml("<tr><td><script>x</script>A &amp; B&nbsp;</td></tr>")[0][0] === "x A & B");

console.log("\n== 6. nothing by itself ==");
const post = route.slice(route.indexOf("export async function POST"), route.indexOf("async function takeBack"));
ok("until the person presses, nothing is written", post.indexOf('if (!form?.get("write")) return') > 0 && post.indexOf('if (!form?.get("write")) return') < post.indexOf(".insert(") && /write: true/.test(ui));
ok("what is there already is not written again, and a file that is twice itself neither", /if \(!seen\.has\(same\)\) \{ seen\.add\(same\); fresh\.push/.test(post) && /insert\(fresh\.slice/.test(post));
ok("all of a file or none of it, and it is taken back whole", /await takeBack\(supabase, user\.id, slug, String\(kept\.id\)\);\n\s*throw writeError;/.test(post) && /\.delete\(\)\.eq\("import_id", id\)\.eq\("user_id", userId\)/.test(route));
ok("where the day and the month cannot be told apart, the person is asked", /unsure: found\.ambiguous && !typed/.test(post) && /data-testid="import-dates"/.test(ui));
ok("whose it is comes from the session, after whatever the file says", /\(\{ \.\.\.r, user_id: user\.id, import_id: kept\.id \}\)/.test(post));
ok("no model is asked, behind the switch, on its three pages", !/runCompletion|proposeMapping|chargedStep/.test(route) && /isFeatureOn\("import-file", user\)/.test(route) && /isFileTarget\(moduleConfig\.slug\) && \(await isFeatureOn\("import-file", user\)\)/.test(page));

process.exit(end() > 0 ? 1 : 0);
