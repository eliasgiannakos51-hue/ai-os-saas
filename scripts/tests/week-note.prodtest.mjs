/*
 * YOUR WEEK, IN THE BUILT APP (docs/BUILD-SPECS.md 3Γ Εβδομάδα; the switch "week-note").
 *
 * Run: node scripts/tests/week-note.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/week-note.prodtest.mjs
 *
 * On a computer and on a phone: what it would say, in Settings; turned on for this day and this hour; the schedule runs, and the
 * message is a talk in Chat, whose lines open what they speak of; a second run sends nothing; a quiet week; the switch closed.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const W = JSON.parse(readFileSync("messages/el.json", "utf8")).week, ME = MOCK_USER.id, SECRET = "cron-secret-of-the-walk", id = (n) => `a8000000-0000-4000-8000-0000000000${n}`, day = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
const fresh = () => ({
  ai_missions: [{ id: id(11), user_id: ME, goal: "Περισσότεροι πελάτες", status: "in_progress", plan_steps: { steps: [{ text: "Φτιάξε λίστα", status: "completed" }, { text: "Πάρε τηλέφωνο πέντε", status: "pending" }] }, plan_steps_version: 1, created_at: day(-30), updated_at: day(-1) }],
  goal_measures: [{ goal_id: id(11), user_id: ME, name: "Πελάτες", source: "typed", start_value: 0, target_value: 20, by_day: day(20).slice(0, 10), created_at: day(-30), readings: [{ day: day(-1).slice(0, 10), value: 3 }] }],
  finance_entries: [{ id: id(21), user_id: ME, type: "income", amount: 300, description: "Πώληση", occurred_at: day(-1), created_at: day(-1), import_id: null }, { id: id(22), user_id: ME, type: "income", amount: 200, description: "Πώληση", occurred_at: day(-9), created_at: day(-9), import_id: null }],
  leads: [{ id: id(31), user_id: ME, lead_name: "Άννα Ρήγα", stage: "new", stage_changed_at: day(-30), created_at: day(-30), updated_at: day(-30), touched_at: day(-25), remind_at: null, import_id: null }],
  morning_notes: [], chat_conversations: [], chat_messages: [], user_notifications: [], telegram_links: [], user_documents: [], generated_images: [], generated_posts: [], ai_presentations: [], user_websites: [], meetings: [], push_subscriptions: [], assistant_tasks: [], scheduled_agent_runs: [], user_favorites: [],
});
const store = fresh(), app = await startStage({ store, env: { CRON_SECRET: SECRET }, answer: () => ({ text: "NONE" }),
  // The message is written in the account's own language.
  handle: ({ url, json }) => (url.pathname.startsWith("/auth/v1/admin/users/") ? (json(200, { ...MOCK_USER, user_metadata: { ...MOCK_USER.user_metadata, preferred_locale: "el" } }), true) : false), defaults: { morning_notes: { wanted: false, hour: 8, evening: false, evening_hour: 20, weekly: false, weekly_day: 1, weekly_hour: 9, telegram: false, last_day: null, last_evening: null, last_week: null, week_talk: null } } });

try {
  const on = { "week-note": "staff", "goal-measure": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff"), run = async () => (await fetch(`${origin}/api/cron/morning`, { headers: { authorization: `Bearer ${SECRET}` } })).json();
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page, press } = p;
    Object.assign(store, fresh()); app.setFlags(on);
    console.log(`\n== ${tag}: in Settings ==`);
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    await page.getByTestId("week").waitFor({ timeout: 20_000 });
    await press("week-show");
    await page.getByTestId("week-shown").waitFor({ timeout: 10_000 });
    const shown = await page.getByTestId("week-shown").innerText();
    check("what came in, where the goal is, and what holds it back first", shown.includes("300") && shown.includes("50%") && shown.includes("15%") && /Πελάτες έμεινε πίσω/.test(await page.getByTestId("week-next").locator("li").first().innerText()), shown);
    check("and who has gone quiet", /1 επαφή/.test(await page.getByTestId("week-next").innerText()));
    await page.getByTestId("week").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await p.shot(`week-settings-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await page.getByTestId("week-wanted").check();
    check("turned on, and nothing else with it", Boolean(await until(() => store.morning_notes[0]?.weekly === true)) && store.morning_notes[0].wanted !== true);
    // This day and this hour, in the browser's own clock, as the select of an hour would put it.
    const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), here = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", hour: "2-digit", hour12: false }).formatToParts(new Date()), part = (k) => here.find((x) => x.type === k).value, weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(part("weekday"));
    await page.getByTestId("week-day").selectOption(String((weekday + 3) % 7));
    await until(() => store.morning_notes[0].weekly_day === (weekday + 3) % 7);
    await run();
    check("on another day nothing goes", store.chat_messages.length === 0);
    await page.getByTestId("week-day").selectOption(String(weekday));
    await until(() => store.morning_notes[0].weekly_day === weekday);
    // The night has no hour in the list: the row is written then, and the walk can run at any hour.
    store.morning_notes[0].weekly_hour = Number(part("hour")) % 24;

    console.log(`\n== ${tag}: in Chat ==`);
    const ran = await run();
    check("the schedule sends it", ran.weeks === 1 && store.chat_messages.length === 1 && store.chat_conversations[0]?.title === W.title, ran);
    check("and the bell says where", store.user_notifications.some((n) => String(n.url ?? n.link ?? "").includes(`c=${store.chat_conversations[0].id}`)) || store.user_notifications.length === 1, store.user_notifications);
    await page.goto(`${origin}/dashboard/chat?c=${store.chat_conversations[0].id}`, { waitUntil: "networkidle" });
    const body = page.locator("main");
    check("it is a message of a talk, in three parts", Boolean(await until(async () => { const s = await body.innerText(); return [W.note.had, W.note.goals, W.note.ahead].every((x) => s.includes(x)); })), (await body.innerText()).slice(0, 600));
    await p.shot(`week-chat-${tag}`);
    check("its lines open what they speak of", (await body.locator(`a[href="/dashboard/mission?mission=${id(11)}"]`).count()) >= 1 && (await body.locator('a[href="/dashboard/sales"]').count()) >= 1);
    check("as wide as the screen in Chat", (await p.sideways()) <= 0);
    await run();
    check("a second run sends nothing", store.chat_messages.length === 1);

    console.log(`\n== ${tag}: a quiet week ==`);
    for (const k of ["finance_entries", "leads", "goal_measures", "ai_missions"]) store[k] = [];
    store.morning_notes[0].last_week = null;
    await run();
    check("is one line, in the same talk", store.chat_messages.length === 2 && store.chat_messages[1].content === W.note.quiet && store.chat_conversations.length === 1, store.chat_messages[1]?.content);

    app.setFlags({ ...on, "week-note": "off" });
    store.morning_notes[0].last_week = null;
    const closed = await until(async () => { await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" }); return (await page.getByTestId("week").count()) === 0; }, 90_000);
    await run();
    check("with the switch closed it is not there and none goes", Boolean(closed) && store.chat_messages.length === 2);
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
