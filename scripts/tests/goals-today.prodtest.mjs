/*
 * «ΣΗΜΕΡΑ» ON TOP OF GOALS, IN THE BUILT APP (docs/QUEUE.md GO45.1 and GO45.3; the switch "goals-today").
 *
 * Run: node scripts/tests/goals-today.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/goals-today.prodtest.mjs
 *
 * On a computer and on a phone: four things out of six, in their order, each ticked in the table it came
 * from and back again; a step that changed meanwhile is not ticked; an empty day shows nothing.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).goalsToday, ME = MOCK_USER.id;
const id = (n) => `a0000000-0000-4000-8000-0000000000${n}`;
const noon = () => { const d = new Date(); d.setHours(12, 0, 0, 0); return d; }, day = (n, h = 12) => { const d = noon(); d.setDate(d.getDate() + n); d.setHours(h); return d.toISOString(); };
const fresh = () => ({
  assistant_tasks: [{ id: id(91), user_id: ME, title: "Πλήρωσε τη ΔΕΗ", due_at: day(-2), timed: false, done: false, done_at: null, created_at: day(-5) }, { id: id(92), user_id: ME, title: "Ραντεβού με τον υδραυλικό", due_at: day(0, 17), timed: true, done: false, done_at: null, created_at: day(-1) }, { id: id(93), user_id: ME, title: "Αύριο, όχι σήμερα", due_at: day(1), timed: false, done: false, done_at: null, created_at: day(-1) }],
  meeting_actions: [{ id: id(94), user_id: ME, meeting_id: id(99), what: "Στείλε την προσφορά", remind_at: day(0, 9), done: false }],
  leads: [{ id: id(95), user_id: ME, lead_name: "Άννα Ρήγα", stage: "meeting", remind_at: day(0, 10), reminded_at: null, created_at: day(-3), updated_at: day(-3) }],
  ai_missions: [{ id: id(96), user_id: ME, goal: "Άνοιγμα δεύτερου μαγαζιού", status: "in_progress", plan_steps: { steps: [{ text: "Βρες χώρο", status: "completed" }, { text: "Ρώτα για άδεια", status: "pending" }] }, plan_steps_version: 3, created_at: day(-20), updated_at: day(-1) }],
  scheduled_agent_runs: [], energy_checkins: [], user_favorites: [],
});
const store = fresh();
const app = await startStage({ store, answer: () => ({ text: "NONE" }) });

try {
  app.setFlags({ "goals-today": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, items = page.getByTestId("today-item");
    Object.assign(store, fresh()); app.setFlags({ "goals-today": "staff" });
    console.log(`\n== ${tag} ==`);
    await page.goto(`${origin}/dashboard/mission`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await items.first().waitFor({ timeout: 15_000 });
    check("four things: the late one, the one with an hour, one of today, and the goal's next step", JSON.stringify(await items.evaluateAll((all) => all.map((e) => [e.dataset.kind, e.dataset.late]))) === JSON.stringify([["task", "true"], ["task", "false"], ["meeting", "false"], ["step", "false"]]), await items.allInnerTexts());
    const said = await page.getByTestId("goals-today").innerText();
    check("each says why it is there, tomorrow's is not, and how many wait", said.includes("Ρώτα για άδεια") && said.includes("Για: Άνοιγμα δεύτερου μαγαζιού") && /Ήταν για/.test(said) && said.includes(T.fromMeeting) && !said.includes("Αύριο, όχι σήμερα") && (await page.getByTestId("today-left").innerText()) === "Περιμένει 1 ακόμα", said);
    await p.shot(`goals-today-${tag}`);
    check("as wide as the screen, and as big as a finger", (await p.sideways()) <= 0 && (await page.getByTestId("today-tick").first().locator("xpath=..").boundingBox()).height >= 44);
    const tick = async (n) => p.press(page.getByTestId("today-tick").nth(n));
    await tick(0);
    await until(() => store.assistant_tasks[0].done === true, 8_000);
    check("done where it came from, and it stays on the screen, struck", Boolean(store.assistant_tasks[0].done_at) && Boolean(await until(async () => (await items.first().getAttribute("data-done")) === "true", 5_000)));
    await tick(0);
    await until(() => store.assistant_tasks[0].done === false, 8_000);
    check("and back again", store.assistant_tasks[0].done === false && store.assistant_tasks[0].done_at === null);
    await tick(3);
    await until(() => store.ai_missions[0].status === "completed", 8_000);
    check("the goal's last step ends the goal", store.ai_missions[0].plan_steps.steps.every((s) => s.status === "completed") && store.ai_missions[0].plan_steps_version === 4, store.ai_missions[0]);

    Object.assign(store, fresh());
    await page.reload({ waitUntil: "networkidle" });
    await items.first().waitFor({ timeout: 15_000 });
    store.ai_missions[0].plan_steps = { steps: [{ text: "Βρες χώρο", status: "completed" }, { text: "Άλλο βήμα", status: "pending" }] };
    await tick(3);
    check("a step that changed meanwhile is not ticked, and the day is read again", Boolean(await until(async () => (await page.getByTestId("goals-today").innerText()).includes("Άλλο βήμα"), 8_000)) && store.ai_missions[0].plan_steps.steps[1].status === "pending");
    for (const k of ["assistant_tasks", "meeting_actions", "leads", "ai_missions"]) store[k] = [];
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    const empty = await page.getByTestId("goals-today").count();
    Object.assign(store, fresh()); app.setFlags({ "goals-today": "off" });
    await page.goto(`${origin}/dashboard/mission`, { waitUntil: "networkidle" });
    await page.waitForTimeout(800);
    check("an empty day shows nothing, and so does a closed switch", empty === 0 && (await page.getByTestId("goals-today").count()) === 0);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
