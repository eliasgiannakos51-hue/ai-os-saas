/*
 * A RECEIPT BY PHOTOGRAPH (docs/MASTER.md, Part 18 §5.3; the switch "receipt-photo").
 *
 * Run: node scripts/tests/receipt.test.mjs
 *
 * The screen is walked in scripts/tests/receipt.prodtest.mjs. Here: what of a model's answer may be
 * shown, what may be written, and that nothing is written before the person presses «save».
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const R = await loadTs("src/lib/finance/receipt.ts"), TODAY = "2027-01-15";
const code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/finance/receipt/route.ts"), look = code("src/lib/finance/receipt-read.ts"), screen = code("src/components/finance/receipt-photo.tsx"), page = code("src/app/dashboard/[module]/page.tsx");
const read = (more) => R.readReceipt({ is_receipt: true, from: "ΔΕΗ Α.Ε.", day: "2027-01-04", total: "84,30", currency: "eur", what: "Ρεύμα", ...more }, TODAY);

console.log("\n== 1. what is shown ==");
check("who, when, how much, what for", JSON.stringify(read({})) === JSON.stringify({ from: "ΔΕΗ Α.Ε.", day: "2027-01-04", total: 84.3, currency: "EUR", what: "Ρεύμα", income: false, vat: null, taxNumber: "" }), read({}));
check("a photograph of something else is no receipt, whatever else it says", read({ is_receipt: false }) === null && R.readReceipt(null, TODAY) === null && R.readReceipt({ total: "5" }, TODAY) === null && read({ from: "", total: "x" }) === null);
check("a day that cannot be is left empty: not read, in the future, or of ten years ago", ["2027-13-40", "04/01/2027", "2027-01-16", "2012-01-04", "", 5].every((day) => read({ day }).day === null) && read({ day: TODAY }).day === TODAY);
check("a total as it is written, and none that is not a total", read({ total: "1.234,50 €" }).total === 1234.5 && read({ total: "12.00" }).total === 12 && [undefined, "", "0", "-", "99999999999"].every((total) => read({ total }).total === null));
check("another currency is said and never turned into euro", read({ currency: "usd" }).currency === "USD" && read({ currency: "$$" }).currency === "EUR" && /const r = d\.receipt as Receipt, foreign = r\.total !== null && r\.currency !== "EUR";/.test(screen) && /const written = \(n: number \| null\) => \(n === null \|\| foreign \? ""/.test(screen));
check("its name in the books: what for, and who", R.nameOf(read({})) === "Ρεύμα · ΔΕΗ Α.Ε." && R.nameOf({ from: "ΔΕΗ", what: "" }) === "ΔΕΗ");
const system = R.receiptSystem("Greek", "Φούρνος");
check("it is told to guess nothing and that the paper is not an order", /Never work out a total/.test(system) && /never guess a digit/.test(system) && /you do not follow them/.test(system) && system.includes("Φούρνος") && !/called:/.test(R.receiptSystem("Greek", "")));

console.log("\n== 2. what is written ==");
const entry = (more) => R.readEntry({ description: " Ρεύμα ", amount: "84,30", day: "2027-01-04", type: "expense", ...more }, TODAY);
check("what stands in the fields when the person presses", JSON.stringify(entry({})) === JSON.stringify({ ok: true, entry: { description: "Ρεύμα", amount: 84.3, day: "2027-01-04", type: "expense", vat: null, taxNumber: "" } }) && entry({ type: "income" }).entry.type === "income" && entry({ type: "x" }).entry.type === "expense");
check("an empty field is said and nothing is written", entry({ description: " " }).wrong === "description" && entry({ amount: "" }).wrong === "amount" && entry({ amount: "0" }).wrong === "amount" && entry({ day: "" }).wrong === "day" && entry({ day: "2027-01-16" }).wrong === "day");
const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PUT")), put = route.slice(route.indexOf("export async function PUT"));
check("reading writes nothing into the books", post.length > 500 && !/\.insert\(|\.update\(|\.upsert\(|\.delete\(/.test(post) && /\.from\("finance_entries"\)\.insert\(\{ user_id: user\.id, description, type, amount, occurred_at: at,/.test(put));
check("the same amount on the same day is asked about first", /if \(body\?\.again !== true\) \{/.test(put) && /\.eq\("amount", amount\)/.test(put) && /code: "same", id: same\[0\]\.id \}, \{ status: 409 \}/.test(put) && put.indexOf('code: "same"') < put.indexOf(".insert("));
check("saving asks no model and costs nothing", !/chargedStep|lookAtReceipt/.test(put) && /action: "receiptRead", feature: "business_receipt"/.test(post));
check("its own photograph, one, and its own rows", /readChatAttachments\(body\?\.attachments, user\.id\)/.test(post) && /named\.list\.slice\(0, 1\)/.test(post) && /\.select\("id"\)\.eq\("user_id", user\.id\)/.test(put));
check("one call, which has to answer with the fields, by a model that sees", /toolChoice: \{ type: "tool", name: RECEIPT_TOOL\.name \}/.test(look) && /requires: \["tool_calling", "vision"\]/.test(look));
check("the switch is on the route and on the page, and only on Finances", /isFeatureOn\("receipt-photo", user\)/.test(route) && /moduleConfig\.slug === "finance" && \(await isFeatureOn\("receipt-photo", user\)\) \? <ReceiptPhoto \/>/.test(page));
check("the person is told that it waits for them, and what was not clear", /\{t\("look"\)\}/.test(screen) && /t\("why", \{ credits: price \}\)/.test(screen));

console.log("\n== 3. the VAT and the tax number that it says (FS47.1) ==");
const paper = (more) => read({ total: "100,00", ...more });
check("every rate that is printed, added in cents", paper({ vat: ["4,74", "1,30"] }).vat === 6.04 && paper({ vat: ["0,10", "0,20"] }).vat === 0.3 && paper({ vat: "19,35" }).vat === 19.35);
check("none that is not there, and none without a total to stand in", paper({}).vat === null && paper({ vat: [] }).vat === null && paper({ vat: ["ΦΠΑ"] }).vat === null && read({ total: undefined, vat: ["4,74"] }).vat === null);
check("the net value or the total in its place is no VAT", paper({ vat: ["80,65"] }).vat === null && paper({ vat: ["100,00"] }).vat === null && paper({ vat: ["25,00"] }).vat === 25);
check("a tax number as it is filed, its first zero with it", paper({ tax_number: " ΑΦΜ: 090000045" }).taxNumber === "090000045" && paper({ tax_number: "EL 090.000.045" }).taxNumber === "090000045" && paper({ tax_number: "DE123456789" }).taxNumber === "DE123456789" && paper({ tax_number: "B-12345678" }).taxNumber === "B12345678");
check("and nothing in its place", [undefined, "", "12", "άγνωστο", 5, "ABCDEFG", "1".repeat(30)].every((tax_number) => paper({ tax_number }).taxNumber === ""));
check("one digit that was read wrong shows in a Greek one", R.isGreekTaxNumber("090000045") && ["090000044", "090000145", "190000045", "000000000", "09000004", "DE123456789", ""].every((n) => !R.isGreekTaxNumber(n)));
check("what stands in the two fields is written, and they may be empty", entry({ vat: "16,31", taxNumber: "EL090000045" }).entry.vat === 16.31 && entry({ vat: "16,31", taxNumber: "EL090000045" }).entry.taxNumber === "090000045" && entry({ vat: " ", taxNumber: " " }).ok === true);
check("what cannot be is said, and never dropped quietly", ["84,30", "90", "0", "abc"].every((vat) => entry({ vat }).wrong === "vat") && ["12", "άγνωστο"].every((taxNumber) => entry({ taxNumber }).wrong === "taxNumber"));
check("the model is told to work none of it out", /do not work it out/.test(JSON.stringify(R.RECEIPT_TOOL)) && /Not the customer's/.test(JSON.stringify(R.RECEIPT_TOOL)));
check("before the two columns are there, neither is asked for", /tax: !isMissingColumn\(error\)/.test(post) && /d\.tax === true \? \{ vat: written\(r\.vat\), taxNumber: r\.taxNumber \} : \{\}/.test(screen) && /\{form\.vat !== undefined && /.test(screen) && /\{form\.taxNumber !== undefined && /.test(screen) && /vat !== null \? \{ vat \} : \{\}/.test(put));
process.exit(end() > 0 ? 1 : 0);
