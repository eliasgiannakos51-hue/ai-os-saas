/*
 * A GOAL'S DAYS, ITS PLAN CHANGED WITH WORDS, AND THE CALENDAR, IN THE BUILT APP (docs/QUEUE.md GO45.1 and GO45.2; the
 * switch "goal-dates").
 *
 * Run: node scripts/tests/goal-dates.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/goal-dates.prodtest.mjs
 *
 * On a computer and on a phone: two weeks dealt among the steps, one step's day changed by hand, a sentence that the
 * model answers, seen first, refused once and then made, with the run that was set for a step still on that step; a plan
 * that changed in another window; the month; and the switch closed.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).goalDates, ME = MOCK_USER.id, id = (n) => `a0000000-0000-4000-8000-0000000000${n}`, GOAL = id(96);
const pad = (n) => String(n).padStart(2, "0"), here = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }, at = new Date().toISOString();
const noon = () => { const d = new Date(); d.setHours(12, 0, 0, 0); return d.toISOString(); };
const fresh = () => ({
  ai_missions: [{ id: GOAL, user_id: ME, goal: "Άνοιγμα δεύτερου μαγαζιού", status: "in_progress", plan_steps_version: 3, created_at: at, updated_at: at, plan_steps: { steps: [{ text: "Βρες χώρο στο κέντρο", status: "completed" }, { text: "Ρώτα για την άδεια", status: "pending", estimatedMinutes: 60 }, { text: "Πάρε τρεις προσφορές", status: "pending", estimatedMinutes: 60 }, { text: "Υπόγραψε το μισθωτήριο", status: "pending", estimatedMinutes: 60 }] } }],
  scheduled_agent_runs: [{ id: id(81), user_id: ME, mission_id: GOAL, step_index: 3, step_text: "Υπόγραψε το μισθωτήριο", agent_role: "general", status: "pending", scheduled_for: here(1), created_at: at }],
  assistant_tasks: [{ id: id(91), user_id: ME, title: "Ραντεβού με τον υδραυλικό", due_at: noon(), timed: true, done: false, done_at: null, created_at: at }],
  meeting_actions: [{ id: id(94), user_id: ME, meeting_id: id(99), what: "Στείλε την προσφορά", remind_at: noon(), done: true }], leads: [], energy_checkins: [], user_favorites: [],
});
const store = fresh(), asked = [];
let answer = null;
const app = await startStage({ store, answer: (body) => { asked.push(body); return answer; } });
const steps = () => store.ai_missions[0].plan_steps.steps, days = () => steps().map((s) => s.due ?? null);

try {
  app.setFlags({ "goal-dates": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, fresh()); app.setFlags({ "goal-dates": "staff" }); asked.length = 0;
    console.log(`\n== ${tag}: when ==`);
    await page.goto(`${origin}/dashboard/mission?mission=${GOAL}`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await page.getByTestId("goal-dates").waitFor({ timeout: 15_000 });
    check("with no end it asks for one, and says that it costs nothing", (await page.getByTestId("goal-when").innerText()).includes(T.whenWhy) && (await page.getByTestId("step-day").count()) === 3);
    const free = app.ledger.settled.length;
    await p.press("goal-in-14");
    await until(() => days()[3] !== null, 10_000);
    const dealt = days();
    check("two weeks, shared among what is open, the last step on the last day, and no credit", dealt[0] === null && dealt[3] === here(14) && dealt[1] > here(0) && dealt[1] < dealt[2] && dealt[2] < dealt[3] && app.ledger.settled.length === free && asked.length === 0, dealt);
    await page.getByTestId("goal-until").waitFor({ timeout: 15_000 });
    await p.shot(`goal-dates-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await page.getByTestId("step-day").first().fill(here(-1));
    await until(() => days()[1] === here(-1), 10_000);
    const boxes = await page.locator("li").filter({ has: page.getByTestId("step-day") }).evaluateAll((all) => all.map((li) => { const card = li.getBoundingClientRect(), words = li.querySelector("p").getBoundingClientRect(), pressed = [...li.querySelectorAll("button, select")].map((b) => b.getBoundingClientRect()); return { words: words.width, over: pressed.some((b) => b.left < words.right && b.right > words.left && b.top < words.bottom && b.bottom > words.top), out: pressed.some((b) => b.right > card.right + 1) }; }));
    check("what a step can do stands on no word of it, and nothing leaves its card", boxes.length === 3 && boxes.every((b) => !b.over && !b.out && b.words > 180), boxes);
    check("one step's day, by hand", days()[1] === here(-1) && days()[2] === dealt[2]);
    check("and what is behind is said", Boolean(await until(async () => (await page.getByTestId("goal-late").count()) === 1, 10_000)));

    console.log(`\n== ${tag}: with words ==`);
    const settled = app.ledger.settled.length, before = JSON.stringify(steps());
    answer = { tool: "change_plan", input: { understood: true, changes: [{ do: "move", step: 4, after: 1 }, { do: "day", step: 2, day: here(5) }, { do: "add", after: 3, text: "Πάρε τον λογιστή τηλέφωνο", day: here(6) }, { do: "remove", step: 1 }] } };
    await page.getByTestId("goal-words").fill("Η υπογραφή πρώτη, η άδεια σε πέντε μέρες, και πρόσθεσε τηλέφωνο στον λογιστή");
    await p.press("goal-ask");
    await page.getByTestId("goal-asked").waitFor({ timeout: 20_000 });
    const will = await page.getByTestId("goal-change").allInnerTexts();
    check("what will change is said, one line each; the step that is done is not in it", will.length === 3 && will[0].includes("Υπόγραψε το μισθωτήριο") && will[2].includes("Πάρε τον λογιστή τηλέφωνο"), will);
    check("nothing has changed yet, and it was charged once", JSON.stringify(steps()) === before && app.ledger.settled.length === settled + 1);
    check("the model was told which step is done, and its day", /1\. DONE/.test(JSON.stringify(asked.at(-1).messages)) && JSON.stringify(asked.at(-1).system).includes(here(0)));
    await p.shot(`goal-words-${tag}`);
    await p.press("goal-no");
    check("«leave it», and it is left", (await page.getByTestId("goal-asked").count()) === 0 && JSON.stringify(steps()) === before);
    await p.press("goal-ask");
    await page.getByTestId("goal-asked").waitFor({ timeout: 20_000 });
    await p.press("goal-yes");
    await until(() => steps().length === 5, 10_000);
    check("«change them»: the order, the day and the new step", JSON.stringify(steps().map((s) => s.text)) === JSON.stringify(["Βρες χώρο στο κέντρο", "Υπόγραψε το μισθωτήριο", "Ρώτα για την άδεια", "Πάρε τρεις προσφορές", "Πάρε τον λογιστή τηλέφωνο"]) && steps()[2].due === here(5) && steps()[4].due === here(6), steps());
    await until(() => store.scheduled_agent_runs[0]?.step_index === 1, 10_000);
    check("what was set for tomorrow is still set for the same step", store.scheduled_agent_runs.length === 1 && store.scheduled_agent_runs[0].step_index === 1 && store.scheduled_agent_runs[0].step_text === steps()[1].text, store.scheduled_agent_runs);
    answer = { tool: "change_plan", input: { understood: false, changes: [] } };
    await page.getByTestId("goal-words").fill("Τι καιρό θα κάνει;");
    await p.press("goal-ask");
    check("a sentence with nothing for this plan changes nothing and says so", Boolean(await until(async () => (await page.getByText(T.notUnderstood).count()) > 0, 20_000)) && (await page.getByTestId("goal-asked").count()) === 0);
    answer = { tool: "change_plan", input: { understood: true, changes: [{ do: "remove", step: 5 }] } };
    await p.press("goal-ask");
    await page.getByTestId("goal-asked").waitFor({ timeout: 20_000 });
    store.ai_missions[0].plan_steps_version += 1;
    await p.press("goal-yes");
    check("a plan that changed in another window is not written over", Boolean(await until(async () => (await page.getByText(T.changed).count()) > 0, 10_000)) && steps().length === 5);

    console.log(`\n== ${tag}: the month ==`);
    await page.goto(`${origin}/dashboard/mission`, { waitUntil: "networkidle" });
    const calendar = page.getByTestId("goal-calendar"), today = calendar.locator(`[data-day="${here(0)}"]`);
    await calendar.waitFor({ timeout: 15_000 });
    const list = await page.getByTestId("calendar-list").innerText();
    check("today is open, with the reminder and its hour, and what was agreed in a meeting", (await today.getAttribute("aria-pressed")) === "true" && list.includes("Ραντεβού με τον υδραυλικό") && /12:00/.test(list) && list.includes("Στείλε την προσφορά"), list);
    const ahead = here(5), month = here(0).slice(0, 7);
    if (ahead.slice(0, 7) !== month && !(await calendar.locator(`[data-day="${ahead}"]`).count())) await p.press("month-after");
    await calendar.locator(`[data-day="${ahead}"]`).waitFor({ timeout: 10_000 });
    await p.press(calendar.locator(`[data-day="${ahead}"]`));
    const then = await page.getByTestId("calendar-list").innerText();
    check("a step on its day, with the goal it is of", then.includes("Ρώτα για την άδεια") && then.includes("Άνοιγμα δεύτερου μαγαζιού"), then);
    await calendar.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await p.shot(`goal-calendar-${tag}`);
    check("each day is as big as a finger, and the page as wide as the screen", (await today.boundingBox().then((b) => !b || b.height >= 44)) && (await p.sideways()) <= 0);
    await p.press(page.getByTestId("calendar-item").first());
    await page.getByTestId("goal-dates").waitFor({ timeout: 15_000 });
    check("and it opens that goal", Boolean(await until(async () => page.url().includes(`mission=${GOAL}`), 10_000)));

    app.setFlags({ "goal-dates": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/mission?mission=${GOAL}`, { waitUntil: "networkidle" }); return (await page.getByTestId("goal-calendar").count()) === 0; }, 90_000);
    check("with the switch closed Goals is as it was", (await page.getByTestId("goal-dates").count()) === 0 && (await page.getByTestId("goal-calendar").count()) === 0 && (await page.locator("body").innerText()).includes("Άνοιγμα δεύτερου μαγαζιού"));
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
