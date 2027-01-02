/*
 * SALES AS A BOARD, IN THE BUILT APP (docs/BUILD-SPECS.md 3Δ Πωλήσεις; the switches "finance-sales" and "sales-board").
 *
 * Run: node scripts/tests/sales-board.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/sales-board.prodtest.mjs
 *
 * On a computer and on a phone: what is expected, an amount typed and kept, a contact moved (dragged with a mouse, by its list
 * with a finger), a chance changed, who was left alone, what was won written in the finances once; the nightly note; the
 * switch closed.
 */
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ME = MOCK_USER.id, id = (n) => `c0000000-0000-4000-8000-0000000000${n}`, ago = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
const lead = (n, lead_name, stage, value, more = {}) => ({ id: id(n), user_id: ME, lead_name, stage, value, score: null, cold_email: null, follow_up_email: null, next_steps: null, remind_at: null, reminded_at: null, touched_at: ago(1), quiet_told_at: null, income_id: null, stage_changed_at: null, created_at: ago(30), updated_at: ago(1), ...more });
const fresh = () => ({
  leads: [lead(11, "Άννα Ρήγα", "proposal", 1200, { next_steps: "Θέλει catering για 40 άτομα" }), lead(12, "Καφέ Μύλος", "new", null), lead(13, "Ξενοδοχείο Αύρα", "meeting", 3000, { touched_at: ago(21) }), lead(14, "Νίκος Βλάχος", "won", 480), lead(15, "Παλιός πελάτης", "lost", 200)],
  finance_entries: [], user_notifications: [], user_favorites: [], entity_links: [], business_profiles: [],
});
const SECRET = "cron-secret-for-the-test", store = fresh(), app = await startStage({ store, env: { CRON_SECRET: SECRET } });

try {
  const on = { "finance-sales": "staff", "sales-board": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page, press } = p;
    Object.assign(store, fresh()); app.setFlags(on);
    console.log(`\n== ${tag}: the board ==`);
    await page.goto(`${origin}/dashboard/sales`, { waitUntil: "networkidle" });
    await page.getByTestId("sales-board").waitFor({ timeout: 15_000 });
    check("six columns, and a card for each contact in its own", (await page.getByTestId("sales-column").count()) === 6 && (await page.locator('[data-stage="proposal"] [data-testid="sales-card"]').innerText()).includes("Άννα Ρήγα"));
    // 1200·0.6 + 3000·0.4 = 1920
    check("what may be expected, with its range and what has no amount", /1[.,]920/.test(await page.getByTestId("sales-expected").innerText()) && /4[.,]200/.test(await page.getByTestId("sales-expected").innerText()) && (await page.getByTestId("sales-expected").innerText()).includes("1 ανοιχτή"), await page.getByTestId("sales-expected").innerText());
    check("the page is as wide as the screen; only the board moves sideways", (await p.sideways()) <= 0);
    await p.shot(`sales-board-${tag}`);

    console.log(`\n== ${tag}: one contact ==`);
    const card = (name) => page.getByTestId("sales-card").filter({ hasText: name });
    await press(card("Καφέ Μύλος").getByTestId("sales-open"));
    await page.getByTestId("sales-value").fill("πολλά");
    check("what is no amount is not kept", await page.getByTestId("sales-save").isDisabled());
    await page.getByTestId("sales-value").fill("1.500,50");
    await page.getByTestId("sales-next").fill("Τηλέφωνο την Τρίτη");
    await press("sales-save");
    check("an amount and a next step, kept", Boolean(await until(() => Number(store.leads[1].value) === 1500.5 && store.leads[1].next_steps === "Τηλέφωνο την Τρίτη")), store.leads[1]);
    check("and it is counted at once", Boolean(await until(async () => /2[.,]070/.test(await page.getByTestId("sales-expected").innerText()))), await page.getByTestId("sales-expected").innerText());
    await p.shot(`sales-card-${tag}`);
    if (device.touch) { await page.getByTestId("sales-card-stage").selectOption("contacted"); }
    else { await press(card("Καφέ Μύλος").getByTestId("sales-open")); await card("Καφέ Μύλος").dragTo(page.locator('[data-testid="sales-column"][data-stage="contacted"]')); }
    check(device.touch ? "moved with its list" : "dragged to another column", Boolean(await until(() => store.leads[1].stage === "contacted")) && Boolean(await until(async () => (await page.locator('[data-stage="contacted"] [data-testid="sales-card"]').count()) === 1)));
    await page.getByTestId("sales-chance").nth(3).fill("80");
    await page.getByTestId("sales-chance").nth(3).blur();
    check("a chance of one's own changes what is expected", Boolean(await until(async () => /2[.,]460/.test(await page.getByTestId("sales-expected").innerText()))), await page.getByTestId("sales-expected").innerText());

    console.log(`\n== ${tag}: left alone, and won ==`);
    await press(page.locator('[data-testid="sales-quiet"] summary'));
    check("who was left alone is named, with the days", (await page.getByTestId("sales-quiet").innerText()).includes("Ξενοδοχείο Αύρα") && (await page.getByTestId("sales-quiet").innerText()).includes("21"));
    await press(card("Νίκος Βλάχος").getByTestId("sales-open"));
    await press("sales-income");
    await page.getByTestId("sales-in-finances").waitFor({ timeout: 10_000 });
    check("what was won is in the finances, once", store.finance_entries.length === 1 && Number(store.finance_entries[0].amount) === 480 && store.finance_entries[0].type === "income" && store.leads[3].income_id === store.finance_entries[0].id);
    const cron = () => fetch(`${origin}/api/cron/lead-reminders`, { headers: { authorization: `Bearer ${SECRET}` } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })), run = await cron(), again = await cron();
    check("the bell tells of who was left alone, once", run.body?.quiet === 1 && again.body?.quiet === 0 && store.user_notifications.length === 1 && store.user_notifications[0].body.includes("Ξενοδοχείο Αύρα"), [run, store.user_notifications]);

    // The chance is kept on the account: the next device begins where this one did.
    await page.getByTestId("sales-chance").nth(3).fill("60");
    await page.getByTestId("sales-chance").nth(3).blur();
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: "networkidle" });
    check("a chance is kept on the account", (await page.getByTestId("sales-chance").nth(3).inputValue()) === "60");

    app.setFlags({ ...on, "sales-board": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/sales`, { waitUntil: "networkidle" }); return (await page.getByTestId("sales-board").count()) === 0; }, 90_000);
    check("with the switch closed Sales is the list it was", (await page.getByTestId("sales-board").count()) === 0 && (await page.getByTestId("sales-lead").count()) === 5);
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
