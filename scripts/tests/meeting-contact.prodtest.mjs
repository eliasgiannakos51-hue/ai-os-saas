/*
 * A MEETING TELLS THE CONTACT, IN THE BUILT APP (docs/MASTER.md, Part 18 §4.3; the switch "meeting-contact").
 *
 * Run: node scripts/tests/meeting-contact.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/meeting-contact.prodtest.mjs
 *
 * On a computer and on a phone, from a meeting that is already written down: the one it names is offered, its
 * words are put in a field, corrected and written on top of the card; pressed again for the same one nothing
 * is doubled; somebody new becomes a contact; the Sales page shows both where they now stand.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ALL = JSON.parse(readFileSync("messages/el.json", "utf8")), T = ALL.meetingContact, ME = MOCK_USER.id, MEETING = "a0000000-0000-4000-8000-000000000061", NIKOS = "a0000000-0000-4000-8000-000000000062", AT = "2026-12-30T10:00:00Z";
const lead = (id, lead_name, stage, next_steps = null, user_id = ME) => ({ id, user_id, lead_name, stage, next_steps, score: null, cold_email: null, follow_up_email: null, remind_at: null, reminded_at: null, stage_changed_at: AT, created_at: AT, updated_at: AT });
const fresh = () => ({
  meeting_actions: [], meeting_questions: [], user_documents: [], projects: [], ai_missions: [], entity_links: [], user_favorites: [],
  meetings: [{ id: MEETING, user_id: ME, title: "Προσφορά για γάμο", language: "el", transcript: "Μίλησα με τον Νίκο Παπαδόπουλο. Θέλει δύο δωμάτια.", summary: "Θέλει δύο δωμάτια για τον Ιούνιο. Το ποσό είναι έως 400 €.", proposed_actions: [{ who: "Μαρία", what: "στέλνει προσφορά", when: "ως την Τετάρτη" }], analysis_error: null, analysed_at: AT, duration_seconds: 300, lines: [{ who: 0, start: 0, end: 4, text: "Μίλησα με τον Νίκο Παπαδόπουλο." }], speakers: [], told: true, created_at: AT, updated_at: AT }],
  leads: [lead("a0000000-0000-4000-8000-000000000063", "Ελένη Μαυρίδου", "proposal"), lead(NIKOS, "Νίκος Παπαδόπουλος", "contacted", "Τηλέφωνο μόνο απόγευμα."), lead("a0000000-0000-4000-8000-000000000064", "Νίκος Παπαδόπουλος ξένος", "new", null, "b0000000-0000-4000-8000-000000000001")],
});
const store = fresh();
const app = await startStage({ store, answer: () => ({ text: "NONE" }), defaults: { leads: { score: null, cold_email: null, follow_up_email: null, remind_at: null, reminded_at: null } } });

try {
  const on = { "meeting-contact": "staff", "meeting-stage": "staff", "finance-sales": "staff", "editor-shell": "everyone" };
  app.setFlags(on);
  const origin = await app.start("staff", { ELEVENLABS_API_KEY: "placeholder" });
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, fresh()); app.setFlags(on);
    const mine = () => store.leads.find((l) => l.id === NIKOS);
    const begin = async () => {
      await page.goto(`${origin}/dashboard/meetings?record=${MEETING}`, { waitUntil: "networkidle" });
      await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
      await p.press("meeting-send"); await p.press("meeting-to-contact"); await page.getByTestId("meeting-contact-one").first().waitFor({ timeout: 15_000 });
    };

    console.log(`\n== ${tag}: to the one it names ==`);
    const settled = app.ledger.settled.length;
    await begin();
    const one = page.getByTestId("meeting-contact-one");
    check("the one it names is first and chosen, and nobody of another account is there", (await one.first().innerText()) === "Νίκος Παπαδόπουλος" && (await one.first().getAttribute("aria-pressed")) === "true" && (await one.count()) === 2, await one.allInnerTexts());
    const note = page.getByTestId("meeting-contact-note");
    check("its own words are in a field, and nothing is written yet", /^30 .*Προσφορά για γάμο\nΘέλει δύο δωμάτια[\s\S]*- Μαρία: στέλνει προσφορά \(ως την Τετάρτη\)$/.test(await note.inputValue()) && mine().next_steps === "Τηλέφωνο μόνο απόγευμα." && mine().stage === "contacted", await note.inputValue());
    await page.getByTestId("meeting-contact").scrollIntoViewIfNeeded();
    await p.shot(`meeting-contact-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    const text = `${await note.inputValue()}\nΘέλει και πρωινό.`;
    await note.fill(text);
    await p.press(page.getByTestId("meeting-contact-day").nth(1));
    await p.press("meeting-contact-write");
    await page.getByTestId("meeting-contact-done").waitFor({ timeout: 10_000 });
    check("written on top, what was there is under it, and they are «met» with a reminder", mine().next_steps === `${text}\n\nΤηλέφωνο μόνο απόγευμα.` && mine().stage === "meeting" && Date.parse(mine().remind_at) > Date.now() + 2 * 86_400_000, mine());
    check("it cost nothing", app.ledger.settled.length === settled);
    await begin();
    await page.getByTestId("meeting-contact-note").fill(text);
    const reminder = mine().remind_at;
    await p.press("meeting-contact-write");
    await page.getByTestId("meeting-contact-done").waitFor({ timeout: 10_000 });
    check("the same again is not written twice, and the reminder stays", mine().next_steps === `${text}\n\nΤηλέφωνο μόνο απόγευμα.` && mine().remind_at === reminder);

    console.log(`\n== ${tag}: to somebody new ==`);
    await begin();
    await p.press(page.getByTestId("meeting-contact-one").first());
    await p.press("meeting-contact-write");
    check("with nobody chosen it says so", (await page.getByTestId("meeting-contact-wrong").innerText()) === T.noContact && store.leads.length === 3);
    await page.getByTestId("meeting-contact-new").fill("Άννα Ρήγα");
    await p.press("meeting-contact-write");
    await until(() => store.leads.length === 4, 8_000);
    check("a name makes a new contact, already «met»", store.leads.at(-1).lead_name === "Άννα Ρήγα" && store.leads.at(-1).stage === "meeting" && store.leads.at(-1).user_id === ME && (await page.getByTestId("meeting-contact-done").innerText()).includes("Άννα Ρήγα"));
    await page.goto(`${origin}/dashboard/sales`, { waitUntil: "networkidle" });
    const sales = await page.locator("main").innerText();
    check("and the Sales page has them", sales.includes("Άννα Ρήγα") && sales.includes("Νίκος Παπαδόπουλος"));

    app.setFlags({ ...on, "meeting-contact": "off" });
    await page.goto(`${origin}/dashboard/meetings?record=${MEETING}`, { waitUntil: "networkidle" });
    await p.press("meeting-send");
    check("with the switch closed it is not among the places", (await page.getByTestId("meeting-to-document").count()) >= 1 && (await page.getByTestId("meeting-to-contact").count()) === 0);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
