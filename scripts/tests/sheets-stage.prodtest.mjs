/*
 * SHEETS, WHOLE, IN THE BUILT APP (docs/QUEUE.md SH1; the switch "sheets-stage").
 *
 * Run: node scripts/tests/sheets-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/sheets-stage.prodtest.mjs
 *
 * The model is answered on this machine: what it is sent is read, and what it writes is given.
 * The cells, the formulas, the files and the rows are the real ones.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";
import { loadTsWithDeps } from "./load-ts.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.sheets, AR = JSON.parse(readFileSync("messages/ar.json", "utf8")).dashboard.sheets;
const X = await loadTsWithDeps("src/lib/sheets/xlsx.ts"), O = await loadTsWithDeps("src/lib/sheets/open.ts", { allowServerOnly: true });
const asked = [];
const answer = (body) => {
  const last = JSON.stringify(body.messages?.at(-1) ?? "");
  if (body.tool_choice?.name !== "set_cells") return { text: "[]" };
  asked.push({ last, tool: body.tools?.[0] });
  if (/ΦΠΑ/.test(last)) return { tool: "set_cells", input: { reply: "Μπήκε στήλη με ΦΠΑ 24%.", cells: [{ ref: "D1", value: "Με ΦΠΑ" }, { ref: "D2", value: "=C2*1.24" }, { ref: "D3", value: "=C3*1.24" }] } };
  return { tool: "set_cells", input: { reply: "Έτοιμος ο προϋπολογισμός.", title: "Προϋπολογισμός καφέ", cells: [["A1", "Έξοδο"], ["B1", "Ποσό"], ["A2", "Ενοίκιο"], ["B2", "450"], ["A3", "Ρεύμα"], ["B3", "80"], ["A4", "Σύνολο"], ["B4", "=SUM(B2:B3)"]].map(([ref, value]) => ({ ref, value })), charts: [{ kind: "pie", title: "Πού πάνε", categories: "A2:A3", name: "Ποσό", values: "B2:B3" }] } };
};
const store = { user_sheets: [], work_versions: [], data_analyses: [], ai_presentations: [], data_analysis_charts: [], data_analysis_questions: [] };
const app = await startStage({ store, answer, defaults: { user_sheets: { title: "" }, work_versions: { note: "", title: "" }, data_analyses: { findings: null, analysed_at: null, ragged_rows: 0, truncated: false } } });
const dir = mkdtempSync(path.join(tmpdir(), "sheets-stage-"));
writeFileSync(path.join(dir, "Πωλήσεις 2027.xlsx"), Buffer.from(X.buildXlsx([
  { name: "Ιανουάριος", data: { A1: "Πόλη", B1: "Πωλήσεις", A2: "Ωραιόκαστρο", B2: "30", A3: "Άργος", B3: "70", A4: "Βόλος", B4: "50", A5: "Σύνολο", B5: "=SUM(B2:B4)" } },
  { name: "Σύνοψη", data: { A1: "Ιανουάριος", B1: "='Ιανουάριος'!B5", B2: "=IF(B1>100,\"καλά\",\"λίγα\")" } },
])));
writeFileSync(path.join(dir, "greek.csv"), "Είδος;Τιμή\r\nΚαφές;2,50\r\nΤσάι;1.250,75\r\n");

try {
  const origin = await app.start("staff");
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    app.setFlags({ "sheets-tool": "everyone", "sheets-stage": "staff", "editor-shell": editor ? "staff" : "off" });
    const tag = `${device.label}${editor ? "" : "-old"}`, p = await app.open(origin, device), { page } = p, phone = device === PHONE;
    store.user_sheets.length = 0; store.work_versions.length = 0; store.data_analyses.length = 0; asked.length = 0;
    await p.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    const cell = (ref) => page.locator(`[data-testid="sheets-cell"][data-cell="${ref}"]`), says = async (ref) => (await cell(ref).innerText()).trim();
    const go = async (ref) => { await p.press(cell(ref)); await until(async () => (await page.getByTestId("sheets-selection").innerText()) === ref, 3_000); };
    const type = async (ref, text) => { await go(ref); const bar = page.getByTestId("sheets-formula-value"); await bar.fill(text); await bar.press("Enter"); };
    const menu = async (name, item) => { await p.press(name); await p.press(item); };
    const show = async () => { const b = page.getByTestId("editor-switch-result"); if (phone && (await b.isVisible().catch(() => false))) await p.press(b); };
    const row = () => store.user_sheets[0], kept = (test) => until(() => row() && test(row().books), 8_000);

    console.log(`\n== ${tag}: a table by hand ==`);
    await page.goto(`${origin}/dashboard/sheets`, { waitUntil: "networkidle" });
    await p.shot(`sheets-${tag}-start`);
    await p.press("sheets-new");
    await page.getByTestId("sheets-stage").waitFor({ timeout: 15_000 });
    for (const [ref, v] of [["A1", "Είδος"], ["B1", "Τιμή"], ["C1", "Αξία"], ["A2", "Καφές"], ["B2", "12,50"], ["A3", "Τσάι"], ["B3", "7,5"], ["C2", "=IF(B4>15;\"πολλά\";\"λίγα\")"]]) await type(ref, v);
    check("«12,50» is the number it is to a Greek, and is shown as it was written", (await says("B2")) === "12,5" && (await cell("B2").getAttribute("class")).includes("text-end"), await says("B2"));
    await type("C2", '=IF(B4>15,"πολλά","λίγα")');
    await type("B4", "=SUM(B2:B3)");
    check("a formula works out, and one above it that reads it", (await says("B4")) === "20" && (await says("C2")) === "πολλά", [await says("B4"), await says("C2")]);
    check("the first row, when it is the headings, is written as headings", (await cell("A1").getAttribute("class")).includes("font-semibold"));
    check("it is kept a second later, without a button", Boolean(await kept((b) => b[1]?.B4 === "=SUM(B2:B3)")) && Boolean(await until(async () => (await page.locator("body").innerText()).includes(T.saved.saved), 6_000)), row());
    await go("B4");
    check("what the formula does is said in words, with the heading of what it reads and what is in it", (await page.getByTestId("sheets-says-main").innerText()).includes("Τιμή (B2:B3)") && (await page.getByTestId("sheets-says").innerText()).includes("12,5, 7,5"), await page.getByTestId("sheets-says").innerText());
    await type("C4", "=B4/0");
    await go("C4");
    check("an error is said as what to do about it", (await says("C4")) === "#DIV/0!" && (await page.getByTestId("sheets-says-wrong").innerText()) === T.stage.wrong.zero);

    console.log(`\n== ${tag}: back, and rows that the formulas follow ==`);
    await p.press("sheets-undo");
    check("one step back takes the last change out", (await says("C4")) === "");
    await p.press("sheets-redo");
    check("...and again brings it back", (await says("C4")) === "#DIV/0!");
    await p.press("sheets-undo");
    await go("B3");
    await menu("sheets-cells", "sheets-row-add");
    check("a row put in above: the total goes down and still adds all of them", Boolean(await until(async () => (await says("B5")) === "20", 4_000)) && Boolean(await kept((b) => b[1]?.B5 === "=SUM(B2:B4)")), row()?.books?.[1]);
    await type("A3", "Άνηθος"); await type("B3", "100");
    check("...and takes the new one in", (await says("B5")) === "120,0".replace(",0", ""), await says("B5"));
    await go("A2");
    await menu("sheets-cells", "sheets-sort-up");
    check("in the order of the names, accents aside, and the headings stay", Boolean(await until(async () => (await says("A2")) === "Άνηθος", 4_000)) && (await says("A1")) === "Είδος" && (await says("B2")) === "100" && (await says("A4")) === "Τσάι", [await says("A2"), await says("A3"), await says("A4")]);
    await go("B2");
    await menu("sheets-cells", "sheets-copy");
    await go("D2");
    await menu("sheets-cells", "sheets-paste");
    check("copied and pasted", Boolean(await until(async () => (await says("D2")) === "100", 4_000)), await says("D2"));
    if (!phone) {
      await go("B5"); await page.getByTestId("sheets-grid").focus(); await page.keyboard.press("Control+c");
      await go("D5"); await page.getByTestId("sheets-grid").focus(); await page.keyboard.press("Control+v");
      check("with the keys too, and the formula reads the cells above its own place", Boolean(await until(async () => (await says("D5")) === "100", 4_000)) && Boolean(await kept((b) => b[1]?.D5 === "=SUM(D2:D4)")), row()?.books?.[1]);
      await page.keyboard.press("Control+z");
      check("Ctrl+Z", Boolean(await until(async () => (await says("D5")) === "", 4_000)));
      await cell("B2").hover(); await page.mouse.down(); await cell("B4").hover(); await page.mouse.up();
      check("cells chosen by dragging are added up", (await page.getByTestId("sheets-selection").innerText()) === "B2:B4" && /120/.test(await page.getByTestId("sheets-sums").innerText()), await page.getByTestId("sheets-sums").innerText().catch(() => null));
      await go("F9"); await page.getByTestId("sheets-grid").focus(); await page.keyboard.type("5"); await page.keyboard.press("Enter");
      check("typed over a cell without touching the bar", (await says("F9")) === "5" && (await page.getByTestId("sheets-selection").innerText()) === "F10");
      await p.press("sheets-undo");
    }

    console.log(`\n== ${tag}: a chart ==`);
    await go("B3");
    await p.press("sheets-chart-add");
    await page.getByTestId("sheets-chart").waitFor({ timeout: 5_000 });
    const names = () => page.getByTestId("sheets-chart").first().locator("li").evaluateAll((l) => l.map((e) => e.textContent));
    check("from the table around the cell: its rows, and not its total", (await names()).length === 3 && !(await names()).join().includes("20"), await names());
    await type("B2", "200");
    check("a number changes and the chart with it", Boolean(await until(async () => (await names()).join().includes("200"), 4_000)), await names());
    await p.press(page.locator('[data-testid="sheets-chart-kind"][data-kind="bar"]'));
    check("another kind with one press", (await page.getByTestId("sheets-chart").getAttribute("data-kind")) === "bar");
    await p.shot(`sheets-${tag}-chart`);
    check("the page is as wide as the screen", (await p.sideways()) <= 0);
    const file = await p.download(!editor ? "sheets-download" : phone ? "editor-primary-phone" : "editor-primary"), bytes = readFileSync(file.path), out = O.openXlsx(bytes);
    check("the Excel file has the formulas and the chart in it", out.ok && out.sheets[0].B5 === "=SUM(B2:B4)" && bytes.includes("xl/charts/chart1.xml"), out);

    console.log(`\n== ${tag}: asked for in words ==`);
    await page.goto(`${origin}/dashboard/sheets`, { waitUntil: "networkidle" });
    store.user_sheets.length = 0; store.work_versions.length = 0;
    const before = app.ledger.settled.length;
    await p.say("Μηνιαίος προϋπολογισμός για το καφέ μου, με γράφημα");
    await until(async () => (await cell("B4").count()) > 0 && (await says("B4")) === "530", 20_000);
    check("the table, its name and its chart, for one charge", (await says("B4")) === "530" && (await page.getByTestId("sheets-chart").getAttribute("data-kind")) === "pie" && app.ledger.settled.length === before + 1 && Boolean(await until(() => row()?.title === "Προϋπολογισμός καφέ", 6_000)), row()?.title);
    await show();
    check("what changed is shown", (await page.locator('[data-testid="sheets-cell"][data-touched]').count()) === 8);
    await until(() => row()?.books?.[1]?.B4, 6_000);
    await p.say("πρόσθεσε στήλη με ΦΠΑ 24%");
    await until(async () => (await says("D1")) === "Με ΦΠΑ", 20_000);
    check("a change says which cells it may read, and what was there is kept with the words that asked", /B4 =SUM\(B2:B3\)/.test(asked.at(-1).last) && Boolean(await until(() => store.work_versions.some((v) => v.tool === "sheets" && v.note.includes("ΦΠΑ") && !v.content[1].D1), 8_000)), store.work_versions.map((v) => v.note));
    await show();
    await p.shot(`sheets-${tag}-words`);
    await until(async () => (await page.locator("body").innerText()).includes(T.saved.saved), 6_000);
    await p.press("versions");
    await p.press(page.getByTestId("version").first());
    check("back to the version before it", Boolean(await until(async () => (await says("D1")) === "", 8_000)) && !row().books[1].D1 && (await says("B4")) === "530");

    console.log(`\n== ${tag}: a file ==`);
    await page.goto(`${origin}/dashboard/sheets`, { waitUntil: "networkidle" });
    await page.getByTestId("sheets-file").setInputFiles(path.join(dir, "Πωλήσεις 2027.xlsx"));
    await page.getByTestId("sheets-stage").waitFor({ timeout: 15_000 });
    check("an Excel file opens with its tabs, and its formulas are formulas", (await page.getByTestId("sheets-tab").allInnerTexts()).join() === "Ιανουάριος,Σύνοψη" && (await says("B5")) === "150" && Boolean(await until(() => store.user_sheets.some((r) => r.title === "Πωλήσεις 2027" && r.books[2].B1 === "='Ιανουάριος'!B5"), 8_000)), store.user_sheets.map((r) => r.title));
    await type("B2", "130");
    await p.press(page.getByTestId("sheets-tab").nth(1));
    check("a tab that reads the other follows it", (await says("B1")) === "250" && (await says("B2")) === "καλά", [await says("B1"), await says("B2")]);
    await p.press(page.getByTestId("sheets-tab").first());
    await menu("sheets-more", "sheets-rename-tab");
    await p.say("Γενάρης");
    check("a tab is called something else, and what reads it still does", Boolean(await until(async () => (await page.getByTestId("sheets-tab").first().innerText()) === "Γενάρης", 5_000)) && Boolean(await until(() => store.user_sheets.some((r) => r.books[2]?.B1 === "=Γενάρης!B5"), 8_000)), store.user_sheets[0]?.books);
    await show();
    await menu("sheets-send", "sheets-to-slides");
    await page.waitForURL(/\/dashboard\/presentations\?data=/, { timeout: 15_000 });
    check("sent to Slides: the field has the table in it already", store.data_analyses.length === 1 && Boolean(await until(async () => (await page.locator("body").innerText()).includes("Πωλήσεις 2027"), 10_000)), store.data_analyses.map((a) => a.file_name));
    await page.goto(`${origin}/dashboard/sheets`, { waitUntil: "networkidle" });
    await page.getByTestId("sheets-file").setInputFiles(path.join(dir, "greek.csv"));
    await page.getByTestId("sheets-stage").waitFor({ timeout: 15_000 });
    check("a CSV of a Greek Excel: semicolons between, commas inside", (await says("B2")) === "2,5" && (await says("B3")) === "1250,75", [await says("B2"), await says("B3")]);
    writeFileSync(path.join(dir, "photo.csv"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13]));
    await page.getByTestId("sheets-file").setInputFiles(path.join(dir, "photo.csv"));
    check("a picture with another name is not a sheet, and it is said", Boolean(await until(async () => (await page.locator("body").innerText()).includes(T.stage.fileUnread), 6_000)) && (await says("B2")) === "2,5");
    const own = store.user_sheets.find((r) => r.title === "Πωλήσεις 2027");
    await page.goto(`${origin}/dashboard/sheets?record=${own.id}`, { waitUntil: "networkidle" });
    check("a link opens the one it names", Boolean(await until(async () => (await cell("A2").count()) > 0 && (await says("A2")) === "Ωραιόκαστρο", 10_000)));
    check("nothing went wrong on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== in Arabic, on a phone ==");
  app.setFlags({ "sheets-tool": "everyone", "sheets-stage": "staff", "editor-shell": "staff" });
  const ar = await app.open(origin, PHONE, "ar"), own = store.user_sheets.find((r) => r.title === "Πωλήσεις 2027");
  await ar.page.goto(`${origin}/dashboard/sheets?record=${own.id}`, { waitUntil: "networkidle" });
  await ar.page.locator('[data-cell="B5"]').first().waitFor({ timeout: 10_000 });
  await ar.press(ar.page.locator('[data-testid="sheets-cell"][data-cell="B5"]'));
  const a = await ar.page.locator('[data-testid="sheets-cell"][data-cell="A2"]').boundingBox(), b = await ar.page.locator('[data-testid="sheets-cell"][data-cell="B2"]').boundingBox();
  check("the columns run from the right, and the sentence is in Arabic", a.x > b.x && (await ar.page.getByTestId("sheets-says").innerText()).includes(AR.stage.whatItDoes) && (await ar.sideways()) <= 0);
  await ar.shot("sheets-ar");
  await ar.context.close();

  console.log("\n== with the switch off: the page of before ==");
  const plain = await app.start("customer"), p = await app.open(plain);
  await p.page.goto(`${plain}/dashboard/sheets?record=${own.id}`, { waitUntil: "networkidle" });
  await p.page.getByTestId("sheets-formula-bar").waitFor({ timeout: 10_000 });
  check("it opens the same workbook, and where the names are kept is not a tab", (await p.page.getByTestId("sheets-stage").count()) === 0 && (await p.page.getByTestId("sheets-tab").count()) === 2);
  const res = await p.page.evaluate(async () => (await fetch("/api/sheets/open", { method: "POST", body: new FormData() })).status);
  check("a file is not opened", res === 404, res);
  await p.context.close();
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
