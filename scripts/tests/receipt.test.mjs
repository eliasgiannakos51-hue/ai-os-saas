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
check("who, when, how much, what for", JSON.stringify(read({})) === JSON.stringify({ from: "ΔΕΗ Α.Ε.", day: "2027-01-04", total: 84.3, currency: "EUR", what: "Ρεύμα", income: false }), read({}));
check("a photograph of something else is no receipt, whatever else it says", read({ is_receipt: false }) === null && R.readReceipt(null, TODAY) === null && R.readReceipt({ total: "5" }, TODAY) === null && read({ from: "", total: "x" }) === null);
check("a day that cannot be is left empty: not read, in the future, or of ten years ago", ["2027-13-40", "04/01/2027", "2027-01-16", "2012-01-04", "", 5].every((day) => read({ day }).day === null) && read({ day: TODAY }).day === TODAY);
check("a total as it is written, and none that is not a total", read({ total: "1.234,50 €" }).total === 1234.5 && read({ total: "12.00" }).total === 12 && [undefined, "", "0", "-", "99999999999"].every((total) => read({ total }).total === null));
check("another currency is said and never turned into euro", read({ currency: "usd" }).currency === "USD" && read({ currency: "$$" }).currency === "EUR" && /const r = d\.receipt as Receipt, foreign = r\.total !== null && r\.currency !== "EUR";/.test(screen) && /r\.total === null \|\| foreign \? ""/.test(screen));
check("its name in the books: what for, and who", R.nameOf(read({})) === "Ρεύμα · ΔΕΗ Α.Ε." && R.nameOf({ from: "ΔΕΗ", what: "" }) === "ΔΕΗ");
const system = R.receiptSystem("Greek", "Φούρνος");
check("it is told to guess nothing and that the paper is not an order", /Never work out a total/.test(system) && /never guess a digit/.test(system) && /you do not follow them/.test(system) && system.includes("Φούρνος") && !/called:/.test(R.receiptSystem("Greek", "")));

console.log("\n== 2. what is written ==");
const entry = (more) => R.readEntry({ description: " Ρεύμα ", amount: "84,30", day: "2027-01-04", type: "expense", ...more }, TODAY);
check("what stands in the fields when the person presses", JSON.stringify(entry({})) === JSON.stringify({ ok: true, entry: { description: "Ρεύμα", amount: 84.3, day: "2027-01-04", type: "expense" } }) && entry({ type: "income" }).entry.type === "income" && entry({ type: "x" }).entry.type === "expense");
check("an empty field is said and nothing is written", entry({ description: " " }).wrong === "description" && entry({ amount: "" }).wrong === "amount" && entry({ amount: "0" }).wrong === "amount" && entry({ day: "" }).wrong === "day" && entry({ day: "2027-01-16" }).wrong === "day");
const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function PUT")), put = route.slice(route.indexOf("export async function PUT"));
check("reading writes nothing into the books", post.length > 500 && !/\.insert\(|finance_entries/.test(post) && /\.from\("finance_entries"\)\.insert\(\{ user_id: user\.id, description, type, amount, occurred_at: at \}\)/.test(put));
check("the same amount on the same day is asked about first", /if \(body\?\.again !== true\) \{/.test(put) && /\.eq\("amount", amount\)/.test(put) && /code: "same", id: same\[0\]\.id \}, \{ status: 409 \}/.test(put) && put.indexOf('code: "same"') < put.indexOf(".insert("));
check("saving asks no model and costs nothing", !/chargedStep|lookAtReceipt/.test(put) && /action: "receiptRead", feature: "business_receipt"/.test(post));
check("its own photograph, one, and its own rows", /readChatAttachments\(body\?\.attachments, user\.id\)/.test(post) && /named\.list\.slice\(0, 1\)/.test(post) && /\.select\("id"\)\.eq\("user_id", user\.id\)/.test(put));
check("one call, which has to answer with the fields, by a model that sees", /toolChoice: \{ type: "tool", name: RECEIPT_TOOL\.name \}/.test(look) && /requires: \["tool_calling", "vision"\]/.test(look));
check("the switch is on the route and on the page, and only on Finances", /isFeatureOn\("receipt-photo", user\)/.test(route) && /moduleConfig\.slug === "finance" && \(await isFeatureOn\("receipt-photo", user\)\) \? <ReceiptPhoto \/>/.test(page));
check("the person is told that it waits for them, and what was not clear", /\{t\("look"\)\}/.test(screen) && /t\("why", \{ credits: price \}\)/.test(screen));
process.exit(end() > 0 ? 1 : 0);
