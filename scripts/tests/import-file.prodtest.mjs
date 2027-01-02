/*
 * «ΦΕΡΕ ΑΠΟ ΑΡΧΕΙΟ», IN THE BUILT APP (docs/BUILD-SPECS.md 3Δ; the switch "import-file").
 *
 * Run: node scripts/tests/import-file.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/import-file.prodtest.mjs
 *
 * On a computer and on a phone: a Greek bank's file with its older letters into Finances, brought again and taken back; a
 * MetaTrader report into Trading; customers into Sales with a column put right by hand; a file that is none of these; the
 * switch closed.
 */
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";
import { BANK, CUSTOMERS, MT5, greek } from "./fixtures/import-files.mjs";

const { check, done } = scorer();
const ME = MOCK_USER.id, fresh = () => ({ finance_entries: [], trades: [], leads: [], user_imports: [], user_favorites: [], entity_links: [], business_profiles: [] }), store = fresh(), app = await startStage({ store });
const file = (name, body, mimeType = "text/csv") => ({ name, mimeType, buffer: Buffer.isBuffer(body) ? body : Buffer.from(body) });

try {
  app.setFlags({ "import-file": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page, press } = p, pick = (f) => page.getByTestId("import-pick").setInputFiles(f), says = async () => page.getByTestId("import-says").innerText();
    Object.assign(store, fresh()); app.setFlags({ "import-file": "staff" });
    console.log(`\n== ${tag}: the bank ==`);
    await page.goto(`${origin}/dashboard/finance`, { waitUntil: "networkidle" });
    await pick(file("kiniseis.csv", greek(BANK)));
    await page.getByTestId("import-view").waitFor({ timeout: 15_000 });
    check("understood, with its Greek letters, and nothing is written yet", (await says()).includes("3 νέες") && (await page.getByTestId("import-rows").innerText()).includes("ΔΕΗ ΛΟΓΑΡΙΑΣΜΟΣ") && store.finance_entries.length === 0, await says());
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.shot(`import-bank-${tag}`);
    await press("import-write");
    await page.getByTestId("import-done").waitFor({ timeout: 15_000 });
    check("written: what went out and what came in", store.finance_entries.length === 3 && store.finance_entries.filter((e) => e.type === "expense").length === 2 && Number(store.finance_entries.find((e) => e.type === "income").amount) === 1200, store.finance_entries);
    await pick(file("kiniseis.csv", BANK));
    await page.getByTestId("import-view").waitFor({ timeout: 15_000 });
    check("the same again: nothing new, and nothing to press", (await says()).includes("3 υπάρχουν ήδη") && (await page.getByTestId("import-write").isDisabled()), await says());
    await press("import-drop");
    store.finance_entries.splice(0, 1);
    await pick(file("kiniseis.csv", BANK));
    await page.getByTestId("import-view").waitFor({ timeout: 15_000 });
    await press("import-write");
    await page.getByTestId("import-done").waitFor({ timeout: 15_000 });
    check("only the one that was missing is written", store.finance_entries.length === 3);
    await press("import-undo");
    check("and that one is taken back, alone", Boolean(await until(() => store.finance_entries.length === 2)));

    console.log(`\n== ${tag}: the broker, and customers ==`);
    await page.goto(`${origin}/dashboard/trading`, { waitUntil: "networkidle" });
    await pick(file("ReportHistory.html", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(MT5, "utf16le")]), "text/html"));
    await page.getByTestId("import-view").waitFor({ timeout: 15_000 });
    check("it says whose statement it is", (await says()).includes("MetaTrader 5"));
    await p.shot(`import-broker-${tag}`);
    await press("import-write");
    await page.getByTestId("import-done").waitFor({ timeout: 15_000 });
    check("two trades, with their times, their prices and their costs", store.trades.length === 2 && store.trades[0].entered_at?.startsWith("2026-11-03T09:15") && Number(store.trades[1].commission) === 3.4 && store.trades[1].result === "loss", store.trades);
    await page.goto(`${origin}/dashboard/sales`, { waitUntil: "networkidle" });
    await pick(file("pelates.csv", CUSTOMERS.replace("Επωνυμία", "Ποιος")));
    await page.getByTestId("import-missing").waitFor({ timeout: 15_000 });
    check("a column that it did not know is asked for", (await page.getByTestId("import-write").isDisabled()) && (await page.getByTestId("import-missing").innerText()).includes("Όνομα"));
    await page.locator('[data-testid="import-column"][data-column="Ποιος"]').selectOption("lead_name");
    check("put right by hand, and read again", Boolean(await until(async () => (await says()).includes("2 νέες"), 10_000)), await says());
    await press("import-write");
    await page.getByTestId("import-done").waitFor({ timeout: 15_000 });
    check("two customers", store.leads.map((l) => l.lead_name).sort().join() === "Καφέ Μύλος,Φούρνος Ρήγα");

    console.log(`\n== ${tag}: something else, and the switch ==`);
    await pick(file("photo.csv", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1])));
    check("what is no such file says so and writes nothing", Boolean(await until(async () => (await page.getByTestId("import-problem").count()) === 1, 10_000)) && store.leads.length === 2);
    app.setFlags({ "import-file": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/sales`, { waitUntil: "networkidle" }); return (await page.getByTestId("import-file").count()) === 0; }, 90_000);
    check("with the switch closed the page is as it was", (await page.getByTestId("import-file").count()) === 0);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1200));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
