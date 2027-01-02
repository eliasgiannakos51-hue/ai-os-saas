/*
 * THE LOG OF THE TRADING JOURNAL, IN THE BUILT APP (docs/BUILD-SPECS.md 3Δ Trading; the switch "trade-log").
 *
 * Run: node scripts/tests/trade-log.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/trade-log.prodtest.mjs
 *
 * On a computer and on a phone: won and lost by day and by hour, what stands out, a note typed and kept, a picture put beside
 * a trade and taken off, and the switch closed.
 */
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ME = MOCK_USER.id, two = (n) => String(n).padStart(2, "0");
const trade = (i) => { const monday = i % 3 === 0, d = `2026-11-${two(monday ? [2, 9, 16, 23][i % 4] : [3, 4, 5, 6][i % 4])}`, at = `${d}T${two(9 + (i % 7))}:15:00+00:00`; return { id: `e0000000-0000-4000-8000-${String(i).padStart(12, "0")}`, user_id: ME, symbol: ["EURUSD", "XAUUSD", "US30"][(i >> 2) % 3], instrument: null, direction: i % 5 < 3 ? "long" : "short", result: null, pnl: (monday ? i % 10 !== 0 : i % 10 < 3) ? 20 : -15, notes: null, size: 1, entry_price: null, exit_price: null, commission: 0.5, entered_at: at, exited_at: at.replace(":15:", ":55:"), occurred_at: at, session: null, import_id: "f0000000-0000-4000-8000-000000000001", picture_file: null, created_at: at, updated_at: at }; };
const fresh = () => ({ trades: Array.from({ length: 60 }, (_, i) => trade(i)), trading_rules: [], user_files: [], user_favorites: [], entity_links: [] }), store = fresh(), app = await startStage({ store });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

try {
  app.setFlags({ "trade-log": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page, press } = p, newest = () => store.trades.reduce((m, t) => (t.exited_at >= m.exited_at ? t : m));
    Object.assign(store, fresh()); app.setFlags({ "trade-log": "staff" });
    console.log(`\n== ${tag}: the log ==`);
    await page.goto(`${origin}/dashboard/trading-journal`, { waitUntil: "networkidle" });
    await page.getByTestId("trade-log").waitFor({ timeout: 15_000 });
    check("by day, with its trades, those that won and what was left", (await page.getByTestId("trade-days").locator("tbody tr").count()) === 5 && /20/.test(await page.getByTestId("trade-days").locator("tbody tr").first().innerText()), await page.getByTestId("trade-days").innerText());
    check("by hour", (await page.getByTestId("trade-hours").locator("tbody tr").count()) === 7);
    check("Mondays stand out among those that won, with the rest beside them", /90%|80%|85%/.test(await page.getByTestId("trade-more").innerText()) && /Δευτέρα/i.test(await page.getByTestId("trade-more").innerText()), await page.getByTestId("trade-repeats").innerText());
    check("as wide as the screen", (await p.sideways()) <= 0);
    await page.getByTestId("trade-log").scrollIntoViewIfNeeded();
    await p.shot(`trade-log-${tag}`);

    console.log(`\n== ${tag}: one trade ==`);
    await page.getByTestId("trade-notes").first().fill("Μπήκα νωρίς, χωρίς επιβεβαίωση.");
    await page.getByTestId("trade-notes").first().blur();
    check("a note typed where it stands is kept", Boolean(await until(() => store.trades.some((t) => t.notes === "Μπήκα νωρίς, χωρίς επιβεβαίωση."))));
    await page.getByTestId("trade-pick").first().setInputFiles({ name: "chart.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
    check("what is no picture is not taken", Boolean(await until(async () => (await page.getByTestId("trade-state").first().innerText()).includes("δεν είναι εικόνα"))) && store.user_files.length === 0);
    await page.getByTestId("trade-pick").first().setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: PNG });
    check("a picture is kept in Files and is beside its trade", Boolean(await until(() => store.user_files.length === 1 && store.trades.some((t) => t.picture_file === store.user_files[0].id), 20_000)), { files: store.user_files, state: await page.getByTestId("trade-state").first().innerText().catch(() => "") });
    await page.getByTestId("trade-picture").first().waitFor({ timeout: 10_000 });
    await p.shot(`trade-picture-${tag}`);
    await press(page.getByTestId("trade-picture-off").first());
    check("taken off the trade, and it stays in Files", Boolean(await until(() => !store.trades.some((t) => t.picture_file))) && store.user_files.length === 1);

    app.setFlags({ "trade-log": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/trading-journal`, { waitUntil: "networkidle" }); return (await page.getByTestId("trade-log").count()) === 0; }, 90_000);
    check("with the switch closed the journal is as it was", (await page.getByTestId("trade-log").count()) === 0);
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
