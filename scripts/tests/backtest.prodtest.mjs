/*
 * A STRATEGY TRIED ON THE PAST, AND A NOTE SAID INSTEAD OF TYPED, IN THE BUILT APP (docs/QUEUE.md TR48.4 and GO45.6;
 * the switches "backtest" and "chat-stage").
 *
 * Run: node scripts/tests/backtest.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/backtest.prodtest.mjs
 *
 * On a computer and on a phone: a Greek price file, a plan, what would have happened, with the numbers that the
 * same rules give here; a file that is no price file; and that the file leaves the device in no request.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const W = JSON.parse(readFileSync("messages/el.json", "utf8")), T = W.backtest, ME = MOCK_USER.id, { backtest, readBars } = await loadTs("src/lib/trading/backtest.ts");
const greek = (n) => new Intl.NumberFormat("el", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n), rows = [];
for (let i = 0; i < 420; i++) { const c = 1200 + 140 * Math.sin(i / 11) + i * 0.6, o = c - 6 * Math.cos(i / 3), d = new Date(Date.UTC(2025, 0, 1 + i)); rows.push([`${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`, o, Math.max(o, c) + 9, Math.min(o, c) - 9, c].map((v) => (typeof v === "number" ? greek(v) : v))); }
const headers = ["Ημερομηνία", "Άνοιγμα", "Υψηλό", "Χαμηλό", "Κλείσιμο"], csv = [headers, ...rows].map((r) => r.join(";")).join("\n");
const expected = (over) => backtest(readBars(headers, rows).bars, { signal: "above_average", days: 20, level: 30, stop: 5, target: 10, most: null, cost: 0.1, ...over });
const at = new Date().toISOString(), store = { trades: [], trading_rules: [], trading_accounts: [], user_notes: [{ id: "f2000000-0000-4000-8000-000000000001", user_id: ME, title: "Ψώνια", body: "Γάλα", source: "user", source_url: null, created_at: at, updated_at: at }] };
const app = await startStage({ store, answer: () => ({ text: "NONE" }) });

try {
  const on = { backtest: "staff", "chat-stage": "staff", "user-notes": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, out = async (k) => (await page.getByTestId(`backtest-out-${k}`).innerText()).replace(/\s/g, " "), number = new Intl.NumberFormat("el", { maximumFractionDigits: 2 }), percent = (n) => `${n > 0 ? "+" : ""}${number.format(n)}%`, sent = [];
    app.setFlags(on);
    page.on("request", (r) => { if (r.method() !== "GET") sent.push(`${r.url()} ${r.postData() ?? ""}`); });
    console.log(`\n== ${tag}: the file and the plan ==`);
    await page.goto(`${origin}/dashboard/trading-journal`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await page.getByTestId("backtest").waitFor({ timeout: 15_000 });
    await page.getByTestId("backtest-file").setInputFiles({ name: "λάθος.csv", mimeType: "text/csv", buffer: Buffer.from("Όνομα;Πόλη\nΆννα;Βόλος") });
    await page.getByTestId("backtest-problem").waitFor({ timeout: 8_000 });
    check("a file with no prices says what it needs", (await page.getByTestId("backtest-problem").innerText()) === T.unread);
    await page.getByTestId("backtest-file").setInputFiles({ name: "δείκτης.csv", mimeType: "text/csv", buffer: Buffer.from(`\uFEFF${csv}`) });
    await page.getByTestId("backtest-read").waitFor({ timeout: 8_000 });
    check("how many days were read, and from when to when", /420 ημέρες/.test(await page.getByTestId("backtest-read").innerText()) && /2025/.test(await page.getByTestId("backtest-read").innerText()), await page.getByTestId("backtest-read").innerText());
    await page.getByTestId("backtest-days").fill("0");
    await p.press("backtest-run");
    check("an impossible number is said", (await page.getByTestId("backtest-problem").innerText()) === T.wrong && (await page.getByTestId("backtest-result").count()) === 0);
    await page.getByTestId("backtest-days").fill("20");
    await p.press("backtest-run");
    await page.getByTestId("backtest-result").waitFor({ timeout: 8_000 });
    const r = expected();
    check("what would have happened, to the hundredth", (await out("total")) === percent(r.total) && (await out("holding")) === percent(r.holding) && (await out("trades")) === String(r.trades.length) && (await out("wins")) === `${r.wins} / ${r.trades.length}` && (await out("fall")) === `−${number.format(r.worstFall)}%`, [await out("total"), percent(r.total), await out("fall"), r.worstFall]);
    check("and that so few trades may be luck", r.few && /τύχη/.test(await page.getByTestId("backtest-few").innerText()) && (await page.getByTestId("backtest-result").innerText()).includes(T.honest));
    await page.getByTestId("backtest-result").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await p.shot(`backtest-${tag}`);
    check("as wide as the screen, and as big as a finger", (await p.sideways()) <= 0 && (await page.getByTestId("backtest-run").boundingBox()).height >= 44 && (await page.getByTestId("backtest-stop").boundingBox()).height >= 44, [await p.sideways(), await page.getByTestId("backtest-run").boundingBox(), await page.getByTestId("backtest-stop").boundingBox(), await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map((e) => `${e.tagName}.${e.className?.baseVal ?? e.className}`.slice(0, 120)))]);
    await page.getByTestId("backtest-signal").selectOption("rsi_below");
    check("another plan clears the old result", (await page.getByTestId("backtest-result").count()) === 0 && (await page.getByTestId("backtest-level").count()) === 1);
    await page.getByTestId("backtest-stop").fill(""); await page.getByTestId("backtest-target").fill(""); await page.getByTestId("backtest-most").fill("10"); await page.getByTestId("backtest-cost").fill("0,25");
    await p.press("backtest-run");
    await page.getByTestId("backtest-result").waitFor({ timeout: 8_000 });
    const other = expected({ signal: "rsi_below", stop: null, target: null, most: 10, cost: 0.25 });
    check("empty is without, a comma is a decimal, and the sum follows", (await out("total")) === percent(other.total) && (await out("trades")) === String(other.trades.length), [await out("total"), other.total]);
    await p.press(page.getByTestId("backtest-result").locator("summary"));
    check("each trade, with why it ended", (await page.getByTestId("backtest-trade").count()) === other.trades.length && (await page.getByTestId("backtest-trade").first().innerText()).includes(T.reasons.days));
    check("nothing of the file left the device", !sent.some((s) => /1\.2\d\d,|Κλείσιμο|δείκτης/.test(decodeURIComponent(s.replace(/%(?![0-9a-f]{2})/gi, "")))), sent.map((s) => s.slice(0, 120)));
    app.setFlags({ ...on, backtest: "off" });
    await page.goto(`${origin}/dashboard/trading-journal`, { waitUntil: "networkidle" });
    check("closed, the journal is as it was", (await page.getByTestId("backtest").count()) === 0);

    console.log(`\n== ${tag}: a note ==`);
    await page.goto(`${origin}/dashboard/notes`, { waitUntil: "networkidle" });
    await page.locator("textarea").first().waitFor({ timeout: 15_000 });
    const voice = await page.getByTestId("note-voice").count();
    check("with no voice provider here there is no button that would do nothing", voice === (process.env.ELEVENLABS_API_KEY ? 1 : 0), voice);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
