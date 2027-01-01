/*
 * THE DAY OF THE BUSINESS AND THE EVENING NOTE, IN THE BUILT APP (docs/QUEUE.md FS47.5 and GO45.4; the switches
 * "business-today" and "evening-note").
 *
 * Run: node scripts/tests/business-today.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/business-today.prodtest.mjs
 *
 * On a computer and on a phone: what today has, each line a press away; this week beside the same days of the one
 * before; an empty day. Then the evening: turned on in Settings, shown before it goes, and sent once by the run.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const W = JSON.parse(readFileSync("messages/el.json", "utf8")), T = W.businessToday, E = W.evening, ME = MOCK_USER.id, SECRET = "cron-secret-of-the-walk";
const id = (n) => `e5000000-0000-4000-8000-0000000000${n}`;
// The page is read in Athens, whatever the clock of this machine.
const athens = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Athens" }).format(d), day = (n) => new Date(Date.parse(`${athens()}T10:00:00Z`) + n * 86_400_000).toISOString();
const weekday = (new Date(`${athens()}T00:00:00Z`).getUTCDay() + 6) % 7;
const money = (n, type, amount, back, description) => ({ id: id(n), user_id: ME, type, amount, description, occurred_at: day(-back), created_at: day(-back), updated_at: day(-back), import_id: null, category: null, source_ref: null });
const fresh = () => ({
  assistant_tasks: [{ id: id(11), user_id: ME, title: "Τράπεζα", due_at: day(0), timed: false, done: false, done_at: null, created_at: day(-1) }, { id: id(12), user_id: ME, title: "Τιμολόγια", due_at: day(0), timed: false, done: true, done_at: day(0), created_at: day(-1) }, { id: id(13), user_id: ME, title: "Ψώνια", due_at: day(1), timed: false, done: false, done_at: null, created_at: day(-1) }],
  leads: [{ id: id(21), user_id: ME, lead_name: "Άννα Ρήγα", stage: "meeting", remind_at: day(0), reminded_at: null, created_at: day(-3), updated_at: day(-3) }],
  finance_entries: [money(31, "income", 200, 0, "Πώληση"), money(32, "expense", 45.5, 0, "Ενοίκιο"), money(33, "income", 120, 7, "Πώληση"), ...(weekday < 6 ? [money(34, "income", 9000, weekday + 1, "Πώληση")] : [])],
  business_profiles: [], business_bookings: [], morning_notes: [], user_notifications: [], telegram_links: [], user_documents: [], generated_images: [], generated_posts: [], ai_presentations: [], user_websites: [], chat_memory: [], meeting_actions: [], client_comments: [], website_form_submissions: [], push_subscriptions: [],
});
const store = fresh();
const app = await startStage({ store, env: { CRON_SECRET: SECRET }, answer: () => ({ text: "NONE" }) });
const plain = (s) => s.replace(/\s/g, " ");

try {
  const on = { "business-profile": "staff", "business-today": "staff", "evening-note": "staff", morning: "staff" };
  app.setFlags(on);
  const origin = await app.start("staff"), run = async () => (await fetch(`${origin}/api/cron/morning`, { headers: { authorization: `Bearer ${SECRET}` } })).json();
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, fresh()); app.setFlags(on);
    console.log(`\n== ${tag}: the day ==`);
    await page.goto(`${origin}/dashboard/my-business`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await page.getByTestId("business-today").waitFor({ timeout: 15_000 });
    const lines = await page.getByTestId("business-today-lines").innerText();
    check("what is due, and who to talk to, and not what is done or tomorrow's", lines.includes("Σήμερα: Τράπεζα") && lines.includes("Άννα Ρήγα") && !lines.includes("Τιμολόγια") && !lines.includes("Ψώνια"), lines);
    check("each is a press away", (await page.getByTestId("business-today-lines").locator('a[href="/dashboard/sales"]').count()) === 1 && (await page.getByTestId("business-today-lines").locator("a").first().boundingBox()).height >= 44);
    const week = plain(await page.getByTestId("business-today-week").innerText());
    check("this week beside the same days of the one before, and not its other days", week.includes("200,00 €") && week.includes(plain(T.up).replace("{amount}", "80,00 €")) && !week.includes("9.0"), week);
    check("what changed, and what it is set against", plain(await page.getByTestId("business-week-changes").innerText()).includes(`${W.financeMonth.names.sales}: 80,00 € περισσότερα`) && week.includes(T.sameDays), week);
    await page.getByTestId("business-today").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await p.shot(`business-today-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    for (const k of ["assistant_tasks", "leads", "finance_entries"]) store[k] = [];
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("business-today-quiet").waitFor({ timeout: 15_000 });
    check("a quiet day is one line, with no week of nothing", (await page.getByTestId("business-today-quiet").innerText()) === T.quiet && (await page.getByTestId("business-today-week").count()) === 0);

    console.log(`\n== ${tag}: the evening ==`);
    Object.assign(store, fresh());
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    await page.getByTestId("evening").waitFor({ timeout: 15_000 });
    await p.press("evening-show");
    await page.getByTestId("evening-lines").waitFor({ timeout: 10_000 });
    const said = plain(await page.getByTestId("evening-lines").innerText());
    check("before it is turned on, what tonight's would say", ["Έγιναν σήμερα: Τιμολόγια", "Σήμερα μπήκαν 200 € και βγήκαν 45,50 €", "Έμειναν: Τράπεζα", "Αύριο: Ψώνια"].every((x) => said.includes(x)) && store.morning_notes.length === 0, said);
    await p.press("evening-wanted");
    await until(() => store.morning_notes[0]?.evening === true, 8_000);
    await page.getByTestId("evening-hour").selectOption("21");
    await until(() => store.morning_notes[0]?.evening_hour === 21, 8_000);
    check("turned on, at the hour they chose, and the morning stays as it was", store.morning_notes.length === 1 && store.morning_notes[0].evening_hour === 21 && !store.morning_notes[0].wanted, store.morning_notes[0]);
    await page.getByTestId("evening").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await p.shot(`evening-${tag}`);
    check("as wide as the screen there too", (await p.sideways()) <= 0);
    // A clock in which it is nine in the evening now, and its own day.
    let off = 21 - new Date().getUTCHours(); if (off > 14) off -= 24; if (off < -12) off += 24;
    const zone = off === 0 ? "Etc/UTC" : `Etc/GMT${off > 0 ? "-" : "+"}${Math.abs(off)}`;
    Object.assign(store.morning_notes[0], { timezone: zone, last_evening: null });
    const now = new Date().toISOString();
    store.assistant_tasks[1].done_at = now;
    const first = await run(), second = await run();
    check("sent at their hour, once, in their bell", first.evenings === 1 && second.evenings === 0 && store.user_notifications.length === 1 && /Τιμολόγια/.test(store.user_notifications[0].body), [first, second, store.user_notifications]);
    store.morning_notes[0].last_evening = null; store.morning_notes[0].evening_hour = 18;
    check("two hours late is late", (await run()).evenings === 0);
    Object.assign(store.morning_notes[0], { evening_hour: 21, last_evening: null });
    for (const k of ["assistant_tasks", "leads", "finance_entries"]) store[k] = [];
    check("an evening with nothing in it sends nothing", (await run()).evenings === 0 && store.user_notifications.length === 1);

    app.setFlags({ ...on, "business-today": "off", "evening-note": "off" });
    await page.goto(`${origin}/dashboard/my-business`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const closed = await page.getByTestId("business-today").count();
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    check("closed, neither is there", closed === 0 && (await page.getByTestId("evening").count()) === 0 && (await page.getByTestId("morning").count()) === 1);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
