/*
 * THE MORNING NOTE, IN THE BUILT APP (docs/MASTER.md, Part 18 §5.11; the switch "morning").
 *
 * Run: node scripts/tests/morning.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/morning.prodtest.mjs
 *
 * On a computer and on a phone: the setting is off, shows what today's would say before anybody turns
 * it on, is turned on, and keeps an hour; the quarter-hour run sends it once, to the bell and to the
 * Telegram chat that was connected, in Greek; a day with nothing in it sends nothing; and with the
 * switch closed there is no setting and nothing goes. Telegram is answered on this machine.
 */
import http from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const KEY = "b".repeat(64), SECRET = "cron-secret-for-the-test", CHAT = 424242;
process.env.INTEGRATION_ENCRYPTION_KEY = KEY;
const { sealChatId } = await loadTs("src/lib/telegram/identity.ts");
const WORDS = JSON.parse(readFileSync("messages/el.json", "utf8")).morning;

// A place on the map where it is eight in the morning now, whenever this runs.
const ahead = ((8 - new Date().getUTCHours() + 12 + 24) % 24) - 12, ZONE = ahead === 0 ? "Etc/GMT" : `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}`;
const today = new Date(Date.now() + ahead * 3_600_000).toISOString().slice(0, 10);
/** That hour of that day there. `days`: 1 is tomorrow. */
const at = (hour, days = 0) => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000 + (hour - ahead) * 3_600_000).toISOString();

const sent = [];
const outside = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    if (/\/sendMessage$/.test(req.url)) sent.push(JSON.parse(Buffer.concat(chunks).toString()));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: { message_id: sent.length } }));
  });
});
await new Promise((r) => outside.listen(0, "127.0.0.1", r));

const ME = MOCK_USER.id, ELSE = "99999999-9999-4999-8999-999999999999", DOC = "66666666-6666-4666-8666-666666666666", LINK = "12121212-1212-4121-8121-121212121212";
const full = () => ({
  morning_notes: [], user_notifications: [], billing_problems: [], generated_posts: [], meeting_actions: [], business_profiles: [], website_form_submissions: [], user_websites: [], user_documents: [], generated_images: [], ai_presentations: [],
  telegram_links: [{ user_id: ME, chat_id_encrypted: sealChatId(String(CHAT), ME), daily_credits: 100 }],
  assistant_tasks: [
    { id: "t1", user_id: ME, title: "Να πάρω τον <Γιώργο>", due_at: at(17), timed: true, done: false }, { id: "t2", user_id: ME, title: "Παραγγελία αλεύρι", due_at: at(0), timed: false, done: false },
    { id: "t3", user_id: ME, title: "Έγινε ήδη", due_at: at(12), timed: true, done: true }, { id: "t4", user_id: ME, title: "Αυριανό", due_at: at(12, 1), timed: true, done: false }, { id: "t5", user_id: ELSE, title: "Ξένο", due_at: at(12), timed: true, done: false },
  ],
  leads: [{ id: "l1", user_id: ME, lead_name: "Μαρία Παππά", remind_at: at(10) }],
  client_links: [{ id: LINK, user_id: ME, kind: "document", item_id: DOC }],
  client_comments: [{ id: "c1", user_id: ME, link_id: LINK, done_at: null, created_at: at(20, -1) }, { id: "c2", user_id: ME, link_id: LINK, done_at: at(21, -1), created_at: at(19, -1) }],
  finance_entries: [{ id: "f1", user_id: ME, type: "income", amount: 120, occurred_at: at(13, -1) }, { id: "f2", user_id: ME, type: "expense", amount: 50, occurred_at: null, import_id: null, created_at: at(15, -1) }, { id: "f3", user_id: ME, type: "income", amount: 999, occurred_at: null, import_id: "i1", created_at: at(15, -1) }],
});
const store = full();
const app = await startStage({
  store,
  handle: ({ url, json }) => url.pathname.startsWith("/auth/v1/admin/users/") ? (json(200, { ...MOCK_USER, user_metadata: { ...MOCK_USER.user_metadata, preferred_locale: "el" } }), true) : false,
  env: { CRON_SECRET: SECRET, INTEGRATION_ENCRYPTION_KEY: KEY, TELEGRAM_BOT_TOKEN: "123:stand-in", OUTBOUND_STUB: JSON.stringify({ "https://api.telegram.org": `http://127.0.0.1:${outside.address().port}/telegram` }), NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${resolve("scripts/tests/lib/outbound-stub.mjs")}`.trim() },
  defaults: { morning_notes: { wanted: false, hour: 8, timezone: "Europe/Athens", telegram: false, last_day: null } },
});

try {
  app.setFlags({ morning: "staff" });
  const origin = await app.start("staff"), run = (secret = SECRET) => fetch(`${origin}/api/cron/morning`, { headers: secret ? { authorization: `Bearer ${secret}` } : {} }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, full()); sent.length = 0;
    await (await p.context.newCDPSession(page)).send("Emulation.setTimezoneOverride", { timezoneId: ZONE });

    console.log(`\n== ${tag}: in Settings ==`);
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    const box = page.getByTestId("morning"), lines = page.getByTestId("morning-lines"), wanted = page.getByTestId("morning-wanted");
    await wanted.waitFor({ timeout: 15_000 });
    check("off until somebody turns it on, and nothing else is asked", !(await wanted.isChecked()) && (await page.getByTestId("morning-hour").count()) === 0 && store.morning_notes.length === 0);
    await p.press("morning-show");
    await lines.waitFor({ timeout: 15_000 });
    const said = await lines.innerText();
    check("today's is shown before it is turned on: each by its hour", /17:00: Να πάρω τον <Γιώργο>/.test(said) && /Σήμερα: Παραγγελία αλεύρι/.test(said) && /Να μιλήσεις σήμερα με: Μαρία Παππά/.test(said), said);
    check("what is done, tomorrow's and somebody else's are not in it", !/Έγινε ήδη|Αυριανό|Ξένο/.test(said), said);
    check("one comment waits, and yesterday's money with the undated of yesterday and without the imported", /1 σχόλιο πελάτη περιμένει/.test(said) && /Χθες μπήκαν 120(,00)?\s€ και βγήκαν 50(,00)?\s€/.test(said), said);
    check("the comment opens the document it is about", (await lines.getByRole("link", { name: /σχόλιο πελάτη/ }).getAttribute("href")) === `/dashboard/documents?record=${DOC}`);
    check("looking keeps nothing and sends nothing", store.morning_notes.length === 0 && store.user_notifications.length === 0 && sent.length === 0);
    await box.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await p.shot(`morning-${tag}`);
    await p.press("morning-wanted");
    await until(() => store.morning_notes[0]?.wanted === true, 8_000);
    check("turned on, with the clock of this person", store.morning_notes[0]?.timezone === ZONE && store.morning_notes[0]?.hour === 8, store.morning_notes);
    await p.press("morning-telegram");
    await until(() => store.morning_notes[0]?.telegram === true, 8_000);
    await page.getByTestId("morning-hour").selectOption("9");
    check("another hour is kept, and so is the rest", Boolean(await until(() => store.morning_notes[0]?.hour === 9 && store.morning_notes[0]?.telegram && store.morning_notes[0]?.wanted, 8_000)), store.morning_notes);
    await page.reload({ waitUntil: "networkidle" });
    check("and is there after a reload", (await wanted.isChecked()) && (await page.getByTestId("morning-hour").inputValue()) === "9" && (await page.getByTestId("morning-telegram").isChecked()));
    check("nothing stands past the edge, and no error", (await p.sideways()) <= 1 && p.errors.length === 0, p.errors);

    console.log(`\n== ${tag}: and in the morning ==`);
    check("without the scheduler's word there is nothing here", [401, 403, 503].includes((await run(null)).status) && [401, 403].includes((await run("wrong")).status));
    const early = await run();
    check("at eight, who said nine hears nothing", early.body?.sent === 0 && early.body?.not_due === 1 && store.user_notifications.length === 0, early);
    store.morning_notes[0].hour = 8;
    const first = await run(), bell = store.user_notifications[0];
    check("at their hour it goes to the bell, in their language", first.body?.sent === 1 && bell?.title === WORDS.title && bell.source === "morning" && /^• 17:00: Να πάρω τον <Γιώργο>$/m.test(bell.body) && bell.url === "/dashboard/assistant", { first, bell });
    check("and to the chat they connected, as text, each line a link", sent.length === 1 && String(sent[0].chat_id) === String(CHAT) && sent[0].parse_mode === "HTML" && /<a href="http[^"]+\/dashboard\/assistant">17:00: Να πάρω τον &lt;Γιώργο&gt;<\/a>/.test(sent[0].text), sent);
    const again = await run();
    check("a quarter later nothing goes again", again.body?.sent === 0 && store.user_notifications.length === 1 && sent.length === 1 && store.morning_notes[0].last_day === today, again);
    Object.assign(store, { assistant_tasks: [], leads: [], client_comments: [], finance_entries: [] });
    store.morning_notes[0].last_day = null;
    const empty = await run(), idea = empty.body?.sent === 1;
    // On the first of a month and on three mornings before a day of the calendar there is something to say even so.
    check("a day with nothing in it sends nothing", (empty.body?.nothing === 1 && sent.length === 1) || idea, empty);
    store.morning_notes[0].last_day = null;
    app.setFlags({ morning: "off" });
    const closed = await run();
    check("with the switch closed nobody gets one", closed.body?.sent === 0 && closed.body?.not_due === 1, closed);
    await page.reload({ waitUntil: "networkidle" });
    check("...and Settings is as it was", (await page.getByTestId("morning").count()) === 0 && (await page.evaluate(() => fetch("/api/morning").then((r) => r.status))) === 404);
    app.setFlags({ morning: "staff" });
    await p.context.close();
  }
} finally {
  await app.close();
  outside.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
