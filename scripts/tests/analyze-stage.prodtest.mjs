/*
 * THE ANALYZE SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/04-Analyze.png, the switch "analyze-stage").
 *
 * Run: node scripts/tests/analyze-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/analyze-stage.prodtest.mjs
 *
 * A file of twenty-six months of sales whose every total is worked out here,
 * apart from the app: winter set against summer, month by month, one number,
 * something the file cannot say, a file too short to estimate from. The numbers
 * on the screen, in the PDF, the Excel file, the document and the slides are
 * compared with these. On a computer and on a phone.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";
import { loadTs } from "./load-ts.mjs";

const JSZip = createRequire(import.meta.url)("jszip");
const { extractPdfText } = await loadTs("src/lib/files/pdf.ts");
const { check, done } = scorer();

// ---- the file: two sales of each product every month, on the 5th and the 28th, and the last month whole
const PRODUCTS = { "Τυροπιτάκια": (m) => (m === 12 || m <= 2 ? 82 : m >= 6 && m <= 8 ? 54 : 66), "Κουλούρια": (m) => (m === 12 || m <= 2 ? 70 : m >= 6 && m <= 8 ? 92 : 80), "Χωριάτικο": (m) => (m === 12 || m <= 2 ? 65 : m >= 6 && m <= 8 ? 47 : 55) };
const rows = [];
for (let i = 0; i < 26; i++) {
  const year = 2024 + Math.floor((8 + i) / 12);
  const month = ((8 + i) % 12) + 1;
  for (const [name, of] of Object.entries(PRODUCTS)) for (const day of ["05", "28"]) rows.push([`${year}-${String(month).padStart(2, "0")}-${day}`, name, of(month)]);
}
const csv = `Ημερομηνία,Προϊόν,Τεμάχια\n${rows.map((r) => r.join(",")).join("\n")}\n`;
const sum = (keep) => rows.filter(keep).reduce((n, r) => n + r[2], 0);
const monthOf = (r) => Number(r[0].slice(5, 7));
const winter = (r) => [12, 1, 2].includes(monthOf(r));
const summer = (r) => [6, 7, 8].includes(monthOf(r));
const el = (n) => new Intl.NumberFormat("el", { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 }).format(n);
const pct = (n) => new Intl.NumberFormat("el", { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" }).format(n);
const flat = (s) => s.replace(/\s+/g, "");

const store = { data_analyses: [], data_analysis_questions: [], data_analysis_charts: [], user_documents: [], ai_presentations: [], user_files: [], file_collections: [], jobs: [] };
const app = await startStage({
  store,
  answer: (b) => {
    const q = JSON.stringify(b.messages);
    const say = (query, framing) => ({ text: JSON.stringify({ query: { filters: [], limit: 10, ...query }, framing }) });
    if (q.includes("χειμώνα")) return say({ groupBy: "Προϊόν", measure: "Τεμάχια", aggregation: "sum", compare: { a: { label: "Χειμώνας", filters: [{ column: "Ημερομηνία", op: "months", value: "12,1,2" }] }, b: { label: "Καλοκαίρι", filters: [{ column: "Ημερομηνία", op: "months", value: "6,7,8" }] } } }, "Τον χειμώνα ανεβαίνουν τα τυροπιτάκια, τα κουλούρια πέφτουν.");
    if (q.includes("κάθε μήνα")) return say({ groupBy: "Ημερομηνία", period: "month", measure: "Τεμάχια", aggregation: "sum" }, "Οι πωλήσεις μήνα με τον μήνα, 99.999 συνολικά.");
    if (q.includes("συνολικά")) return say({ measure: "Τεμάχια", aggregation: "sum" }, "Όλα τα τεμάχια μαζί.");
    if (q.includes("ποιο προϊόν")) return say({ groupBy: "Προϊόν", measure: "Τεμάχια", aggregation: "sum" }, "Τα προϊόντα με τη σειρά.");
    return { text: JSON.stringify({ error: "Το αρχείο δεν έχει στήλη με τον καιρό." }) };
  },
});

try {
  const STAFF = await app.start("staff");
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
    for (const t of Object.values(store)) t.length = 0;
    app.setFlags({ "editor-shell": editor ? "staff" : "off" });
    const p = await app.open(STAFF, device);
    const { page, press } = p;
    const section = (n = 0) => page.getByTestId("analysis-section").nth(n);
    await page.goto(`${STAFF}/dashboard/data-analysis`, { waitUntil: "networkidle" });
    await page.getByTestId("analyze-upload-input").setInputFiles({ name: "πωλήσεις.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await page.waitForURL(/id=/, { waitUntil: "commit", timeout: 20_000 });
    const show = async () => { if (device.touch) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); else await press(page.getByTestId("tool-shell-card").last()); } };
    await page.getByTestId("analysis-file").waitFor();
    check("before anything is asked the file itself is the screen", (await page.getByTestId("analysis-answers").count()) === 0 && (await page.getByTestId("analysis-file").innerText()).includes("Τεμάχια"));

    // ---- winter against summer
    await p.say("Ποια προϊόντα πάνε καλύτερα τον χειμώνα;");
    await section().waitFor({ timeout: 20_000 });
    await show();
    check("the question stands on top, its sentence under it", (await section().locator("h2").innerText()) === "Ποια προϊόντα πάνε καλύτερα τον χειμώνα;" && (await section().innerText()).includes("τα κουλούρια πέφτουν"));
    const change = (name) => { const a = sum((r) => r[1] === name && winter(r)); const b = sum((r) => r[1] === name && summer(r)); return pct((a - b) / b); };
    const numbers = await section().getByTestId("analysis-number").allInnerTexts();
    check("the big numbers are the two that rose most and the one that fell", numbers.join() === [change("Τυροπιτάκια"), change("Χωριάτικο"), change("Κουλούρια")].join(), [numbers, change("Τυροπιτάκια"), change("Χωριάτικο"), change("Κουλούρια")]);
    const bars = await section().getByTestId("analysis-bars").innerText();
    check("two bars for each product, with their totals", (await section().getByTestId("analysis-bars").getAttribute("data-kind")) === "compare" && [winter, summer].every((part) => Object.keys(PRODUCTS).every((n) => bars.includes(el(sum((r) => r[1] === n && part(r)))))), bars);
    const next = await section().getByTestId("analysis-forecast").innerText();
    check("next month beside it, called an estimate, with a range and its months", next.includes("Νοέμβρι") && next.includes("2026") && next.includes("Εκτίμηση") && next.includes("24 ολόκληρους μήνες") && (await section().getByTestId("analysis-forecast-row").count()) === 3, next);
    // November is an ordinary month in this file: 132 a product, twice 66.
    const row = await section().getByTestId("analysis-forecast-row").filter({ hasText: "Τυροπιτάκια" }).innerText();
    const expected = Number(row.split(/\s+/)[1].replace(".", "").replace(",", "."));
    check("...close to what an ordinary November was (132)", Math.abs(expected - 132) < 12, row);
    check("nothing stands past the side of the screen", (await p.sideways()) <= 0);
    await p.shot(`analyze-stage-${device.label}-${editor ? "editor" : "old"}`);

    // ---- a second question, over the first
    await p.say("Πώς πάνε οι πωλήσεις κάθε μήνα;");
    await until(async () => (await page.getByTestId("analysis-section").count()) === 2, 20_000);
    await show();
    check("a new question adds a section over the first", (await section(0).locator("h2").innerText()).includes("κάθε μήνα") && (await section(1).locator("h2").innerText()).includes("χειμώνα"));
    check("time is drawn in its order, a column for each month", (await section().getByTestId("analysis-bars").getAttribute("data-kind")) === "time" && (await section().getByTestId("analysis-bars").locator("ol").first().locator("li").count()) === 24);
    check("a number the model made up took its sentence with it", !(await section().innerText()).includes("99.999"));
    const last = sum((r) => r[0].startsWith("2026-10"));
    check("the first big number is the latest month", (await section().getByTestId("analysis-number").first().innerText()) === el(last), [await section().getByTestId("analysis-number").first().innerText(), el(last)]);

    await p.say("Πόσα τεμάχια συνολικά;");
    await until(async () => (await page.getByTestId("analysis-section").count()) === 3, 20_000);
    await show();
    check("one number is one number", (await section().getByTestId("analysis-number").allInnerTexts()).join() === el(sum(() => true)) && (await section().getByTestId("analysis-bars").count()) === 0);
    await p.say("Έβρεχε εκείνες τις μέρες;");
    await until(async () => (await page.getByTestId("analysis-section").count()) === 4, 20_000);
    await show();
    check("what the file cannot say is said to be so, with the reason", (await section().innerText()).includes("δεν έχει στήλη με τον καιρό") && (await section().getByTestId("analysis-number").count()) === 0);
    await press(section().getByTestId("analysis-remove"));
    check("a section can be taken out", Boolean(await until(async () => (await page.getByTestId("analysis-section").count()) === 3)) && store.data_analysis_questions.length === 3, store.data_analysis_questions.length);

    // ---- how
    const seen = (id) => page.locator(`[data-testid="${id}"]:visible`).first();
    await press(seen("analysis-how-toggle"));
    const how = await page.getByTestId("analysis-section-how").last().innerText();
    check("how it was calculated: the arithmetic, both parts, the rows, the method", ["Προστέθηκε η στήλη «Τεμάχια»", "για κάθε «Προϊόν»", "Χειμώνας: Ημερομηνία: Δεκέμβρι", `${el(rows.filter((r) => winter(r) || summer(r)).length)} από ${el(rows.length)}`, "ευθεία γραμμή"].every((s) => how.includes(s)), how);

    // ---- out of here
    const pdf = extractPdfText(readFileSync((await p.download(editor ? page.getByRole("button", { name: "Λήψη PDF" }).last() : seen("analysis-pdf"))).path)).pages.map((x) => x.text).join("");
    check("the PDF has the questions, the totals and the estimate", ["Ποιαπροϊόνταπάνεκαλύτερατονχειμώνα;", flat(el(sum((r) => r[1] === "Τυροπιτάκια" && winter(r)))), "Εκτίμηση", flat(el(sum(() => true)))].every((s) => flat(pdf).includes(s)), flat(pdf).slice(0, 300));
    await press(seen("analysis-more"));
    const book = await JSZip.loadAsync(readFileSync((await p.download("analysis-xlsx")).path));
    const first = await book.file("xl/worksheets/sheet1.xml").async("string");
    check("the Excel file has a sheet for each question, real numbers and a chart that follows them", Object.keys(book.files).filter((f) => /worksheets\/sheet\d+\.xml$/.test(f)).length === 3 && first.includes(`<v>${sum((r) => r[1] === "Τυροπιτάκια" && winter(r))}</v>`) && Object.keys(book.files).some((f) => /charts\/chart\d+\.xml$/.test(f)));
    const paid = app.ledger.settled.length;
    await press(seen("analysis-more"));
    await press("analysis-to-slides");
    await page.waitForURL(/presentations\?record=/, { waitUntil: "commit", timeout: 20_000 });
    const deck = store.ai_presentations.at(-1)?.slides;
    const chart = deck?.slides.find((s) => s.chart)?.chart;
    check("«Send to slides»: a deck with the same numbers on its charts", deck?.slides.length === 4 && chart?.points[0].value === sum((r) => r[1] === "Τυροπιτάκια" && winter(r)) && chart.points[0].label === "Τυροπιτάκια · Χειμώνας", chart);
    await page.goBack({ waitUntil: "networkidle" });
    if (device.touch && !(await page.getByTestId("analysis-answers").isVisible().catch(() => false))) await press(page.getByTestId("tool-shell-card").last());
    await press(seen("analysis-more"));
    await press("analysis-to-document");
    await page.waitForURL(/documents\?record=/, { waitUntil: "commit", timeout: 20_000 });
    check("«Send to a document»: the report, to go on with", store.user_documents.at(-1)?.content.html.includes("<h1>Ποια προϊόντα πάνε καλύτερα τον χειμώνα;</h1>") && store.user_documents.at(-1).content.html.includes("<table>"));
    check("none of it cost anything", app.ledger.settled.length === paid);
    check("no page threw", p.errors.length === 0, p.errors.slice(0, 3));
    await p.context.close();
  }

  console.log("\n== too little, and nothing at all ==");
  {
    for (const t of Object.values(store)) t.length = 0;
    app.setFlags({ "editor-shell": "staff" });
    const p = await app.open(STAFF);
    const short = `Ημερομηνία,Προϊόν,Τεμάχια\n${rows.slice(0, 24).map((r) => r.join(",")).join("\n")}\n`;
    await p.page.goto(`${STAFF}/dashboard/data-analysis`, { waitUntil: "networkidle" });
    await p.page.getByTestId("analyze-upload-input").setInputFiles({ name: "λίγα.csv", mimeType: "text/csv", buffer: Buffer.from(short) });
    await p.page.waitForURL(/id=/, { waitUntil: "commit", timeout: 20_000 });
    const id = store.data_analyses.at(-1).id;
    const empty = await p.page.request.get(`${STAFF}/api/data-analysis/${id}/report?format=pdf&locale=el`);
    check("a report of no answers is refused, not an empty page", empty.status() === 409);
    await p.say("ποιο προϊόν πουλάει πιο πολύ;");
    await p.page.getByTestId("analysis-section").waitFor({ timeout: 20_000 });
    // The file begins on the 5th of its first month, so that month is not a whole one.
    check("three whole months are too few to estimate from, and it says how many there are", (await p.page.getByTestId("analysis-too-few").innerText()).includes("3 ολόκληρους μήνες"));
    const tiles = await p.page.getByTestId("analysis-tile").first().innerText();
    check("a share of the whole under each", /%/.test(tiles) && tiles.includes("του συνόλου"), tiles);
    app.setFlags({ "analyze-stage": "off", "editor-shell": "off" });
    check("with the switch off the report is not there", (await p.page.request.get(`${STAFF}/api/data-analysis/${id}/report?format=pdf`)).status() === 404);
    await p.page.goto(`${STAFF}/dashboard/data-analysis?id=${id}`, { waitUntil: "networkidle" });
    check("...and the screen is the one of before", (await p.page.getByTestId("analysis-answers").count()) === 0 && (await p.page.getByTestId("analysis-evidence").count()) === 1);
    await p.context.close();
  }
} catch (err) {
  check("the run completed", false, String(err?.stack ?? err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
