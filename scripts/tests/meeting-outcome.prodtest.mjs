/*
 * WHAT A MEETING DECIDED AND LEFT OPEN, AND A WORD INSIDE ALL OF THEM, IN THE BUILT APP (docs/BUILD-SPECS.md 3Γ, scenarios 3
 * and 5; the switch "meeting-outcome").
 *
 * Run: node scripts/tests/meeting-outcome.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/meeting-outcome.prodtest.mjs
 *
 * On a computer and on a phone: a meeting with no summary gets one with the two lists; one from before is asked for the
 * lists alone and its actions stay; the minutes carry them; a word with no accents finds the line, and the meeting opens there.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).meetingOutcome, ME = MOCK_USER.id, id = (n) => `b0000000-0000-4000-8000-0000000000${n}`, at = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
const meeting = (n, title, more = {}) => ({ id: id(n), user_id: ME, title, language: "el", transcript: "Άννα: Καλημέρα, να κλείσουμε τον τιμοκατάλογο σήμερα.", summary: null, proposed_actions: [], duration_seconds: 600, credits_charged: 0, analysis_error: null, analysed_at: null, created_at: at(Number(n) - 10), lines: [], speakers: [], told: true, outcome: null, ...more });
const LINES = [{ who: 0, start: 3, end: 8, text: "Καλημέρα. Πάμε στον τιμοκατάλογο." }, ...Array.from({ length: 30 }, (_, i) => ({ who: i % 2, start: 10 + i * 5, end: 14 + i * 5, text: `Κουβέντα για το νούμερο ${i}.` })), { who: 1, start: 184, end: 190, text: "Ο προμηθευτής θα φέρει το αλεύρι την Παρασκευή." }];
const fresh = () => ({
  meetings: [meeting("11", "Νέα σύσκεψη"), meeting("12", "Παλιά σύσκεψη", { summary: "Μίλησαν για το αλεύρι.", lines: LINES, transcript: LINES.map((l) => l.text).join("\n"), speakers: ["Άννα", "Γιώργος"], proposed_actions: [{ what: "Παραγγελία αλευριού", who: "Γιώργος" }] })],
  meeting_actions: [{ id: id("21"), user_id: ME, meeting_id: id("12"), who: "Γιώργος", what: "Παραγγελία αλευριού", when_text: null, due_date: null, done: true, source_index: 0, created_at: at(1), remind_at: null, reminded_at: null }],
  meeting_questions: [], user_documents: [], projects: [], entity_links: [],
});
const store = fresh(), asked = [];
const app = await startStage({ store, answer: (body) => { asked.push(JSON.stringify(body.system)); return { text: JSON.stringify({ summary: "Έκλεισε ο τιμοκατάλογος.", actions: [{ what: "Άλλη ενέργεια" }], decisions: ["Ο τιμοκατάλογος αλλάζει από Νοέμβριο."], open: ["Ποιος θα πληρώσει τα μεταφορικά;"] }) }; }, defaults: { user_documents: {} } });

try {
  const on = { "meeting-stage": "everyone", "meeting-outcome": "everyone", "editor-shell": "everyone" };
  app.setFlags(on);
  const origin = await app.start("customer");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page, press } = p;
    Object.assign(store, fresh()); app.setFlags(on); asked.length = 0;
    console.log(`\n== ${tag}: a new one ==`);
    await page.goto(`${origin}/dashboard/meetings?record=${id("11")}`, { waitUntil: "networkidle" });
    await press("meeting-sum");
    await page.getByTestId("meeting-decisions").waitFor({ timeout: 20_000 });
    check("summed up, with what was decided and what was left open", (await page.getByTestId("meeting-decisions").innerText()).includes("από Νοέμβριο") && (await page.getByTestId("meeting-open").innerText()).includes("μεταφορικά") && asked.length === 1 && asked[0].includes("decisions"));
    check("kept on the meeting", store.meetings[0].outcome?.decisions.length === 1 && store.meetings[0].summary === "Έκλεισε ο τιμοκατάλογος.");
    await p.shot(`meeting-outcome-${tag}`);

    console.log(`\n== ${tag}: one from before ==`);
    await page.goto(`${origin}/dashboard/meetings?record=${id("12")}`, { waitUntil: "networkidle" });
    check("it offers to find them, with the price", /\d/.test(await page.getByTestId("meeting-decide").innerText()));
    const settled = app.ledger.settled.length;
    await press("meeting-decide");
    await page.getByTestId("meeting-decisions").waitFor({ timeout: 20_000 });
    check("found, and charged once", store.meetings[1].outcome?.open.length === 1 && app.ledger.settled.length === settled + 1);
    check("its summary and its ticked action are as they were", store.meetings[1].summary === "Μίλησαν για το αλεύρι." && store.meetings[1].proposed_actions[0].what === "Παραγγελία αλευριού" && (await page.getByTestId("meeting-action").first().getAttribute("data-done")) === "true");
    check("as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: a word ==`);
    await page.goto(`${origin}/dashboard/meetings`, { waitUntil: "networkidle" });
    if (!(await page.getByTestId("shell-history-search").isVisible().catch(() => false))) await press(page.getByTestId("tool-shell-history-toggle").first());
    await page.getByTestId("shell-history-search").fill("προμηθευτησ");
    await page.getByTestId("shell-history-hit").first().waitFor({ timeout: 10_000 });
    check("with no accents it is found, in the line it was said and with its second", (await page.getByTestId("shell-history-hit").count()) === 1 && (await page.getByTestId("shell-history-hit").first().innerText()).includes("03:04") && (await page.getByTestId("shell-history-hit").first().innerText()).includes("Ο προμηθευτής θα φέρει"));
    await p.shot(`meeting-inside-${tag}`);
    await press(page.getByTestId("shell-history-hit").first());
    await page.getByTestId("meeting-stage").waitFor({ timeout: 10_000 });
    check("the meeting opens, at that line", Boolean(await until(async () => { const b = await page.locator('[data-line="31"]').boundingBox(); return b && b.y > 0 && b.y < device.viewport.height; }, 8_000)));
    await page.goto(`${origin}/dashboard/meetings`, { waitUntil: "networkidle" });
    if (!(await page.getByTestId("shell-history-search").isVisible().catch(() => false))) await press(page.getByTestId("tool-shell-history-toggle").first());
    await page.getByTestId("shell-history-search").fill("ελικόπτερο");
    check("a word that nobody said says so", Boolean(await until(async () => (await page.getByText(T.nowhere).count()) > 0, 8_000)));

    app.setFlags({ ...on, "meeting-outcome": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/meetings?record=${id("12")}`, { waitUntil: "networkidle" }); return (await page.getByTestId("meeting-decisions").count()) === 0; }, 90_000);
    check("with the switch closed a meeting is as it was", (await page.getByTestId("meeting-decisions").count()) === 0 && (await page.getByTestId("meeting-decide").count()) === 0 && (await page.getByTestId("meeting-summary").count()) === 1);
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
