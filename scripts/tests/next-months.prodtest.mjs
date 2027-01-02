/*
 * THE NEXT THREE MONTHS, IN THE BUILT APP (docs/BUILD-SPECS.md 3Β Προβλέψεις; the switch "next-months").
 *
 * Run: node scripts/tests/next-months.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/next-months.prodtest.mjs
 *
 * On a computer and on a phone, on Finances and on Predictions: the three months with their ranges, the four ways, one's own
 * numbers, too few months, and the switch closed.
 */
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ME = MOCK_USER.id, now = new Date(), monthsAgo = (n, day) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n, day, 9)).toISOString();
const entries = (n) => Array.from({ length: n }, (_, i) => [[3, "income", 1000 + (n - i) * 100 + (i % 2) * 60, "Τιμολόγιο"], [10, "expense", 450, "Ενοίκιο"]].map(([day, type, amount, description], k) => ({ id: `d0000000-0000-4000-8000-0000000${String(i * 2 + k + 100)}00`, user_id: ME, description, type, amount, occurred_at: monthsAgo(i + 1, day), created_at: monthsAgo(i + 1, day), updated_at: monthsAgo(i + 1, day) }))).flat();
const store = { finance_entries: entries(9), user_insights: [], user_favorites: [], entity_links: [] }, app = await startStage({ store });

try {
  const on = { "next-months": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page, press } = p, sum = async () => Number((await page.getByTestId("ahead-sum").innerText()).replace(/[^\d-−]/g, "").replace("−", "-"));
    store.finance_entries = entries(9); app.setFlags(on);
    console.log(`\n== ${tag}: on Finances ==`);
    await page.goto(`${origin}/dashboard/finance`, { waitUntil: "networkidle" });
    await page.getByTestId("next-months").waitFor({ timeout: 15_000 });
    check("three months, each with what comes in, goes out and is left, and its range", (await page.getByTestId("ahead-row").count()) === 3 && /–/.test(await page.getByTestId("ahead-row").first().innerText()));
    const usual = await sum();
    check("as it has been going: growing, and more is left than is spent", usual > 4000 && usual < 6000, usual);
    check("nine months of what was, and three of what may be", (await page.getByTestId("ahead-bars").locator("> div").count()) === 12);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await page.getByTestId("next-months").scrollIntoViewIfNeeded();
    await p.shot(`next-months-${tag}`);
    await press(page.locator('[data-way="good"]'));
    const good = await sum(), goodWhy = await page.getByTestId("ahead-why").innerText();
    await press(page.locator('[data-way="hard"]'));
    const hard = await sum();
    check("a good one leaves more, a hard one less, and each says what it takes for granted", good > usual && hard < usual && goodWhy !== (await page.getByTestId("ahead-why").innerText()), { usual, good, hard });
    await press(page.locator('[data-way="own"]'));
    await page.getByTestId("ahead-expense").fill("300");
    check("three hundred more a month is nine hundred less", (await sum()) === usual - 900, await sum());
    await page.getByTestId("ahead-income").fill("πολλά");
    check("what is no number says so, and counts for nothing", (await page.getByTestId("ahead-income").getAttribute("aria-invalid")) === "true" && (await sum()) === usual - 900);
    await page.goto(`${origin}/dashboard/predictions`, { waitUntil: "networkidle" });
    check("the same on Predictions", Boolean(await until(async () => (await page.getByTestId("next-months").count()) === 1 && (await sum()) === usual, 10_000)));
    await p.shot(`next-months-predictions-${tag}`);

    console.log(`\n== ${tag}: too few, and the switch ==`);
    store.finance_entries = entries(4);
    await page.goto(`${origin}/dashboard/finance`, { waitUntil: "networkidle" });
    check("with four months it says so, and that two more are needed", Boolean(await until(async () => /4.*2/.test(await page.getByTestId("ahead-few").innerText().catch(() => "")), 10_000)));
    app.setFlags({ "next-months": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/finance`, { waitUntil: "networkidle" }); return (await page.getByTestId("ahead-few").count()) === 0; }, 90_000);
    check("with the switch closed Finances is as it was", (await page.getByTestId("ahead-few").count()) === 0 && (await page.getByTestId("next-months").count()) === 0);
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
