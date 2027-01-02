/*
 * A GOAL WITH A NUMBER, IN THE BUILT APP (docs/BUILD-SPECS.md 3Γ Στόχοι; the switch "goal-measure").
 *
 * Run: node scripts/tests/goal-measure.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/goal-measure.prodtest.mjs
 *
 * On a computer and on a phone: a number given to a goal, looked at, behind and then reached; one that is counted from the
 * finances; taken off; and the switch closed.
 */
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ME = MOCK_USER.id, G = "a7000000-0000-4000-8000-000000000001", day = (n) => new Date(Date.now() + n * 86_400_000).toISOString(), goal = { id: G, user_id: ME, goal: "Περισσότεροι πελάτες", status: "in_progress", plan_steps: { steps: [{ text: "Φτιάξε λίστα", status: "pending" }] }, plan_steps_version: 1, created_at: day(-30), updated_at: day(-1) };
const fresh = () => ({ ai_missions: [structuredClone(goal)], goal_measures: [], finance_entries: [{ id: "a7000000-0000-4000-8000-000000000002", user_id: ME, type: "income", amount: 250, description: "Τιμολόγιο", occurred_at: day(0), created_at: day(0) }], leads: [], scheduled_agent_runs: [], user_favorites: [], energy_checkins: [] }), store = fresh(), app = await startStage({ store, defaults: { goal_measures: { readings: [] } } });

try {
  app.setFlags({ "goal-measure": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page, press } = p, says = () => page.getByTestId("measure-says").innerText();
    Object.assign(store, fresh()); app.setFlags({ "goal-measure": "staff" });
    console.log(`\n== ${tag}: a number ==`);
    await page.goto(`${origin}/dashboard/mission?mission=${G}`, { waitUntil: "networkidle" });
    await press("measure-begin");
    await page.getByTestId("measure-name").fill("Πελάτες");
    await page.getByTestId("measure-start").fill("10");
    check("with nowhere to get it is not kept", await page.getByTestId("measure-save").isDisabled());
    await page.getByTestId("measure-target").fill("30");
    await page.getByTestId("measure-by").fill(day(20).slice(0, 10));
    await press("measure-save");
    await page.getByTestId("goal-measure").waitFor({ timeout: 10_000 });
    check("kept, where it began and how much a week it takes", store.goal_measures.length === 1 && Number(store.goal_measures[0].start_value) === 10 && /6[,.]67/.test(await says()), await says());
    check("as wide as the screen", (await p.sideways()) <= 0);
    store.goal_measures[0].created_at = day(-20);
    await page.getByTestId("measure-value").fill("12");
    await press("measure-put");
    check("looked at: twelve, and behind", Boolean(await until(() => store.goal_measures[0].readings.length === 1)) && Boolean(await until(async () => (await page.getByTestId("goal-measure").getAttribute("data-pace")) === "behind")), await says());
    await p.shot(`goal-measure-${tag}`);
    await page.getByTestId("measure-value").fill("31");
    await press("measure-put");
    check("the same day again is one look, and it is reached", Boolean(await until(async () => (await page.getByTestId("goal-measure").getAttribute("data-pace")) === "done")) && store.goal_measures[0].readings.length === 1);

    console.log(`\n== ${tag}: counted ==`);
    await press("measure-edit");
    await page.getByTestId("measure-source").selectOption("income");
    await page.getByTestId("measure-target").fill("1.000");
    await press("measure-save");
    check("from the finances, since the day it was set", Boolean(await until(async () => (await page.getByTestId("measure-now").innerText().catch(() => "")) === "250")) && (await page.getByTestId("measure-value").count()) === 0);
    await press("measure-edit");
    await press("measure-delete");
    check("taken off, and the goal stays", Boolean(await until(() => store.goal_measures.length === 0)) && store.ai_missions.length === 1);

    app.setFlags({ "goal-measure": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/mission?mission=${G}`, { waitUntil: "networkidle" }); return (await page.getByTestId("measure-begin").count()) === 0; }, 90_000);
    check("with the switch closed a goal is its steps", (await page.getByTestId("measure-begin").count()) === 0);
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
