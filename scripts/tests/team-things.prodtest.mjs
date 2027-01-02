/*
 * A TEAM WRITES ONE SHEET, ONE PRESENTATION AND ONE WHITEBOARD TOGETHER, IN THE BUILT APP (docs/QUEUE.md CO51.1; the switch "team-space").
 *
 * Run: node scripts/tests/team-things.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/team-things.prodtest.mjs
 *
 * Three people in three browsers at the same moment, one of them on a phone. In the sheet each fills a column of their own while one puts a
 * row in above the cell that another is writing in: every number is in the row that it was written in, on every screen. One takes a step
 * back and the others' stays; one loses the connection and comes back; a page of the owner's own that was open from before sends
 * what was made there to where it is put together. On the slides two write on the same one while the third puts another in
 * before it. On the whiteboard one moves a note while another writes in it. Who changed what is there for each, and whoever only
 * looks does not write.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";
import { cookieFor } from "../lib/mock-supabase.mjs";

const { check, done } = scorer();
const WORDS = JSON.parse(readFileSync("messages/el.json", "utf8")), T = WORDS.teamWrite, at = "2027-01-01T09:00:00Z", id = (n) => `a0000000-0000-4000-8000-0000000000${n}`;
const OWNER = "00000000-0000-4000-8000-000000000001", person = (n, name, more = {}) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, email: `${n}@example.com`, user_metadata: { display_name: name, subscription_tier: "free", team_owner_id: OWNER, ...more } });
const people = { nikos: person("01", "Νίκος", { subscription_tier: "professional", stripe_subscription_id: "sub_1", seat_count: 5, team_owner_id: undefined }), maria: person("03", "Μαρία"), petros: person("05", "Πέτρος"), vasilis: person("04", "Βασίλης") };
Object.assign(MOCK_USER, { id: people.nikos.id, email: people.nikos.email });
const SHEET = id(12), DECK = id(13), BOARD = id(14), ON_SHEET = id(32), ON_DECK = id(33), ON_BOARD = id(34);
const thing = (name, text, x, y = 0) => ({ id: name, kind: "note", x, y, w: 180, h: 110, text, tone: 0 });
const rows = ["Ενοίκιο", "Ρεύμα", "Αλεύρι", "Ζάχαρη", "Μισθοί", "Βενζίνη"], books = { 1: { A1: "Έξοδα", B1: "Ιανουάριος", C1: "Φεβρουάριος", D1: "Σύνολο", ...Object.fromEntries(rows.flatMap((w, n) => [[`A${n + 2}`, w], [`D${n + 2}`, `=B${n + 2}+C${n + 2}`]])) } };
const slide = (title, ...bullets) => ({ layout: "bullets", title, bullets, notes: "", imageQuery: null, image: null });
const store = {
  team_members: [["maria", 22, "member"], ["petros", 23, "member"], ["vasilis", 24, "viewer"]].map(([who, n, access]) => ({ id: id(n), owner_id: OWNER, member_email: people[who].email, member_user_id: people[who].id, access, status: "active", role: "member", invited_at: at, joined_at: at })),
  team_items: [{ id: ON_SHEET, owner_id: OWNER, shared_by: OWNER, kind: "sheet", item_id: SHEET, title: "Έξοδα φούρνου", created_at: at, lets: "write" }, { id: ON_DECK, owner_id: OWNER, shared_by: OWNER, kind: "slides", item_id: DECK, title: "Για την τράπεζα", created_at: at, lets: "write" }, { id: ON_BOARD, owner_id: OWNER, shared_by: OWNER, kind: "whiteboard", item_id: BOARD, title: "Η παραγγελία", created_at: at, lets: "write" }],
  team_comments: [], team_invite_links: [], team_log: [], team_edits: [], team_here: [], user_notifications: [], client_links: [], client_comments: [], work_versions: [], user_files: [], user_documents: [],
  user_canvases: [{ id: BOARD, user_id: OWNER, kind: "whiteboard", title: "Η παραγγελία", content: { title: "Η παραγγελία", items: [thing("a", "Τηλέφωνο", 0), thing("b", "Ψήσιμο", 320), { id: "ab", kind: "arrow", x: 0, y: 0, w: 20, h: 20, text: "", tone: 0, from: "a", to: "b" }] }, rev: 2, created_at: at, updated_at: at }],
  user_sheets: [{ id: SHEET, user_id: OWNER, title: "Έξοδα φούρνου", books, rev: 3, created_at: at, updated_at: at }],
  ai_presentations: [{ id: DECK, user_id: OWNER, title: "Για την τράπεζα", source: "generated", slide_count: 3, slides: { title: "Για την τράπεζα", locale: "el", imageSource: "none", theme: "warm", slides: [slide("Ποιοι είμαστε", "Φούρνος από το 1982", "Δύο μαγαζιά"), slide("Τι ζητάμε", "Τριάντα χιλιάδες ευρώ"), slide("Πότε τα γυρίζουμε", "Σε τέσσερα χρόνια")] }, rev: 5, created_at: at, updated_at: at }],
};
const counts = (column) => (was, now) => { now.rev = was.rev + (JSON.stringify(was[column]) === JSON.stringify(now[column]) ? 0 : 1); };
const app = await startStage({
  store, answer: () => ({ text: "NONE" }), defaults: { team_log: { at } }, triggers: { user_sheets: counts("books"), ai_presentations: counts("slides"), user_canvases: counts("content") },
  handle: ({ req, url, json }) => {
    const byId = (who) => Object.values(people).find((x) => x.id === who), whole = (p) => ({ ...MOCK_USER, ...p });
    const named = url.pathname.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    if (named && req.method === "GET") { const p = byId(named); return json(p ? 200 : 404, p ? whole(p) : { msg: "User not found" }), true; }
    if (url.pathname !== "/auth/v1/user" || req.method !== "GET") return false;
    // Each browser is somebody else: who, its own token says.
    try { const p = byId(JSON.parse(Buffer.from(String(req.headers.authorization).split(".")[1], "base64url").toString()).sub); return p ? (json(200, whole(p)), true) : false; } catch { return false; }
  },
});
const sheet = () => store.user_sheets[0].books[1], deck = () => store.ai_presentations[0].slides, lineOf = (what) => { const ref = Object.keys(sheet()).find((r) => sheet()[r] === what); return ref ? Number(ref.slice(1)) : 0; };

try {
  app.setFlags({ "team-space": "everyone", "sheets-tool": "everyone", "sheets-stage": "everyone", "slides-stage": "everyone", "whiteboard-tool": "everyone", "board-out": "everyone", "editor-shell": "everyone" });
  const origin = await app.start("staff");
  async function browserOf(who, device) {
    const p = await app.open(origin, device), c = cookieFor(people[who]);
    await p.context.addCookies([{ name: c.name, value: c.value, url: origin, httpOnly: false, secure: false, sameSite: "Lax" }]);
    return { ...p, who };
  }
  const agree = (p) => p.press(p.page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
  const nikos = await browserOf("nikos", DESKTOP), maria = await browserOf("maria", DESKTOP), petros = await browserOf("petros", PHONE), vasilis = await browserOf("vasilis", DESKTOP), all = [nikos, maria, petros];
  const write = (item) => `${origin}/dashboard/team?item=${item}&write=1`, state = (p) => p.page.getByTestId("team-head").getAttribute("data-state"), here = (p) => p.page.getByTestId("team-here").innerText();
  const settled = (ms = 30_000) => until(async () => (await Promise.all(all.map(state))).every((s) => s === "saved"), ms);
  const cell = (p, ref) => p.page.locator(`[data-testid="sheets-cell"][data-cell="${ref}"]`), shows = (p, ref) => cell(p, ref).innerText().then((s) => s.trim()).catch(() => "");
  /** A cell is chosen and written in, as one does it: pressed, typed, Enter. Playwright has no keys for Greek letters and puts them in where the caret is, so for words the bar is pressed first. */
  async function put(p, ref, words) {
    await cell(p, ref).scrollIntoViewIfNeeded();
    await cell(p, ref).click();
    if (/[^\x20-\x7e]/.test(words)) await p.page.getByTestId("sheets-formula-value").click();
    await p.page.keyboard.type(words, { delay: 35 });
    await p.page.keyboard.press("Enter");
  }

  console.log("\n== one sheet, three people ==");
  await Promise.all(all.map((p) => p.page.goto(write(ON_SHEET), { waitUntil: "networkidle" })));
  for (const p of all) await agree(p);
  await Promise.all(all.map((p) => p.page.getByTestId("sheets-grid").waitFor({ timeout: 20_000 })));
  check("each sees who else is here", Boolean(await until(async () => (await here(maria)).includes("Νίκος") && (await here(maria)).includes("Πέτρος") && (await here(petros)).includes("Μαρία"), 20_000)), await here(maria));
  await nikos.shot("things-sheet-desktop"); await petros.shot("things-sheet-phone");
  // Maria is half way through a number in the row of the flour; Nikos puts two rows in above it, and Petros fills another column.
  await cell(maria, "B4").click();
  await maria.page.keyboard.type("12", { delay: 60 });
  check("the others see in which cell she is, by her name", Boolean(await until(async () => (await cell(nikos, "B4").getAttribute("data-other")) === "Μαρία" && (await nikos.page.getByTestId("sheets-other").allInnerTexts()).includes("Μαρία"), 10_000)), await nikos.page.getByTestId("sheets-other").allInnerTexts());
  await nikos.shot("things-other-desktop");
  await cell(nikos, "A3").click();
  await nikos.press("sheets-cells"); await nikos.press("sheets-row-add");
  await until(async () => (await shows(maria, "A5")) === "Αλεύρι", 15_000);
  check("a row put in above her: the cell goes down with its row, and what she was writing is still there", (await shows(maria, "A5")) === "Αλεύρι" && (await maria.page.getByTestId("sheets-selection").innerText()).trim() === "B5" && (await maria.page.getByTestId("sheets-formula-value").inputValue()) === "12", [await maria.page.getByTestId("sheets-selection").innerText(), await maria.page.getByTestId("sheets-formula-value").inputValue()]);
  await Promise.all([
    (async () => { await maria.page.keyboard.type("0", { delay: 60 }); await maria.page.keyboard.press("Enter"); })(),
    (async () => { await put(nikos, "A3", "Νερό"); await put(nikos, "B3", "45"); })(),
    (async () => { await put(petros, "C2", "610"); })(),
  ]);
  await settled();
  for (const [n, what] of ["Ζάχαρη", "Μισθοί", "Βενζίνη"].entries()) await Promise.all([put(nikos, `B${6 + n}`, String(100 + n)), put(maria, `C${6 + n}`, String(200 + n))].concat(n === 0 ? [put(petros, "C4", "75")] : []));
  await settled();
  const line = (what, col) => sheet()[`${col}${lineOf(what)}`];
  check("every number is in the row it was written for", line("Αλεύρι", "B") === "120" && line("Νερό", "B") === "45" && line("Ενοίκιο", "C") === "610" && line("Ρεύμα", "C") === "75" && ["Ζάχαρη", "Μισθοί", "Βενζίνη"].every((w, n) => line(w, "B") === String(100 + n) && line(w, "C") === String(200 + n)), sheet());
  check("...the sums read their own row, the one that was put in aside", rows.every((w) => line(w, "D") === `=B${lineOf(w)}+C${lineOf(w)}`), Object.fromEntries(Object.entries(sheet()).filter(([r]) => r.startsWith("D"))));
  const same = async () => { const look = (p) => Promise.all(["A3", "B5", "C6", "D7"].map((r) => shows(p, r))).then((x) => x.join("|")); const s = await Promise.all([nikos, maria].map(look)); return s[0] === s[1] && s[0].startsWith("Νερό|120|") && s; };
  check("...and the screens say the same", Boolean(await until(same, 10_000)), await Promise.all([nikos, maria].map((p) => shows(p, "B5"))));

  console.log("\n== a step back, and the connection ==");
  await put(nikos, "B2", "999");
  await settled();
  await put(maria, "B4", "80");
  await until(() => line("Ρεύμα", "B") === "80", 10_000);
  await until(async () => (await shows(nikos, "B4")) === "80", 10_000);
  await nikos.press("sheets-undo");
  await until(() => !line("Ενοίκιο", "B"), 10_000);
  check("his own is undone, and what she wrote since stays", !line("Ενοίκιο", "B") && line("Ρεύμα", "B") === "80", sheet());
  await maria.context.setOffline(true);
  await put(maria, "C5", "33");
  await until(async () => (await state(maria)) === "away", 15_000);
  check("with no connection she is told, and goes on", (await state(maria)) === "away" && (await maria.page.getByTestId("team-write-state").innerText()) === T.away && line("Αλεύρι", "C") === undefined);
  await maria.shot("things-away-desktop");
  await put(nikos, "B5", "121");
  await until(() => line("Αλεύρι", "B") === "121", 10_000);
  await maria.context.setOffline(false);
  await until(() => line("Αλεύρι", "C") === "33", 20_000);
  check("back again: both are in", line("Αλεύρι", "C") === "33" && line("Αλεύρι", "B") === "121", sheet());

  console.log("\n== who changed what in it ==");
  await settled();
  await nikos.press("team-edits-open");
  await nikos.page.getByTestId("team-sitting").first().waitFor({ timeout: 15_000 });
  const said = await nikos.page.getByTestId("team-edits").innerText(), hers = store.team_edits.filter((e) => e.who_name === "Μαρία").flatMap((e) => e.changes);
  check("each by name, cell by cell", ["Μαρία", "Πέτρος", T.you].every((w) => said.includes(w)) && hers.some((c) => /^B5: 120$/.test(c.now)), hers.slice(0, 4));
  check("...a row that only moved down is not among them", hers.every((c) => !/Ζάχαρη|Μισθοί/.test(c.now)) && store.team_edits.flatMap((e) => e.changes).every((c) => !/Βενζίνη/.test(c.now)), hers.slice(0, 6));
  await nikos.page.getByTestId("team-edits").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await nikos.shot("things-who-desktop");
  check("an earlier form of it is among the owner's versions", store.work_versions.length > 0 && store.work_versions.every((v) => v.user_id === OWNER && v.tool === "sheets"));
  check("as wide as each screen", (await Promise.all(all.map((p) => p.sideways()))).every((n) => n <= 0));

  console.log("\n== the owner's own page of Sheets ==");
  await nikos.page.goto(`${origin}/dashboard/sheets?record=${SHEET}`, { waitUntil: "networkidle" });
  check("one that the team writes opens where it is written together", Boolean(await until(async () => nikos.page.url().includes(`item=${ON_SHEET}`) && (await nikos.page.getByTestId("team-head").count()) === 1, 20_000)), nikos.page.url());
  store.team_items[0].lets = "comment";
  await nikos.page.goto(`${origin}/dashboard/sheets?record=${SHEET}`, { waitUntil: "networkidle" });
  await nikos.page.getByTestId("sheets-grid").waitFor({ timeout: 20_000 });
  check("until then it is written there", nikos.page.url().includes("/dashboard/sheets") && (await nikos.page.getByTestId("team-head").count()) === 0);
  // It was open from before the team was let in, and she has written since.
  store.team_items[0].lets = "write";
  await maria.page.goto(write(ON_SHEET), { waitUntil: "networkidle" });
  await put(maria, "A9", "Συσκευασίες");
  await until(() => lineOf("Συσκευασίες") === 9, 15_000);
  await put(nikos, "B9", "15");
  check("an older page of it writes over nobody, and what was made there is not lost", Boolean(await until(() => sheet().B9 === "15" && sheet().A9 === "Συσκευασίες", 25_000)) && Boolean(await until(() => nikos.page.url().includes(`item=${ON_SHEET}`), 10_000)), [sheet().A9, sheet().B9, nikos.page.url()]);

  console.log("\n== one presentation, three people ==");
  await Promise.all(all.map((p) => p.page.goto(write(ON_DECK), { waitUntil: "networkidle" })));
  await Promise.all(all.map((p) => p.page.getByTestId("slides-stage").waitFor({ timeout: 20_000 })));
  for (const p of all) await p.page.getByTestId("slide-thumb").nth(1).click();
  check("who is on the same slide is said", Boolean(await until(async () => (await maria.page.getByTestId("team-slide-here").count()) === 1 && /Νίκος/.test(await maria.page.getByTestId("team-slide-here").innerText()), 15_000)));
  await nikos.shot("things-slides-desktop"); await petros.shot("things-slides-phone");
  // Petros is in the words of the second slide, on a phone; Nikos in its notes; Maria puts one in before it.
  await petros.press(petros.page.getByTestId("slide-fields").locator("summary"));
  await petros.page.getByTestId("slide-field-points").click();
  await petros.page.keyboard.press("End");
  await petros.page.getByTestId("slide-field-points").evaluate((e) => e.setSelectionRange(e.value.length, e.value.length));
  await petros.page.keyboard.type("\nΣε δύο δόσεις", { delay: 40 });
  await nikos.page.getByTestId("slide-notes").click();
  await nikos.page.keyboard.type("Να το πω αργά", { delay: 40 });
  await maria.page.getByTestId("slide-thumb").nth(0).click();
  await maria.press("slide-add");
  await until(() => deck().slides.length === 4, 15_000);
  await until(async () => (await petros.page.getByTestId("slide-thumb").count()) === 4 && (await nikos.page.getByTestId("slide-thumb").count()) === 4, 15_000);
  check("another slide before theirs: each is still on their own, with what they were writing", (await petros.page.getByTestId("slide-field-points").inputValue()).includes("Σε δύο δόσεις") && (await nikos.page.getByTestId("slide-notes").inputValue()) === "Να το πω αργά" && (await nikos.page.getByTestId("slide-thumb").nth(2).getAttribute("aria-current")) === "true", [await petros.page.getByTestId("slide-field-points").inputValue(), await nikos.page.getByTestId("slide-notes").inputValue()]);
  await nikos.page.getByTestId("slide-notes").blur();
  await until(() => deck().slides[2].notes === "Να το πω αργά", 15_000);
  await petros.page.getByTestId("slide-field-points").blur();
  await until(() => deck().slides[2].bullets.length === 2, 15_000);
  await settled();
  check("what the two wrote on one slide is on it, and the third's is before it", deck().slides[2].title === "Τι ζητάμε" && deck().slides[2].notes === "Να το πω αργά" && deck().slides[2].bullets.join() === "Τριάντα χιλιάδες ευρώ,Σε δύο δόσεις" && deck().slides.length === 4 && store.ai_presentations[0].slide_count === 4, deck().slides);
  check("...and the screens say the same", Boolean(await until(async () => (await maria.page.getByTestId("slide-thumb").nth(2).innerText()).includes("Σε δύο δόσεις") && (await nikos.page.getByTestId("slide-thumb").nth(2).innerText()).includes("Σε δύο δόσεις"), 15_000)));
  await maria.press("slide-undo");
  await until(() => deck().slides.length === 3, 15_000);
  check("her step back takes hers out, and leaves theirs", deck().slides.length === 3 && deck().slides[1].notes === "Να το πω αργά" && deck().slides[1].bullets.length === 2, deck().slides);
  await maria.press("team-edits-open");
  await maria.page.getByTestId("team-sitting").first().waitFor({ timeout: 15_000 });
  check("who changed what, slide by slide", /Σε δύο δόσεις/.test(await maria.page.getByTestId("team-edits").innerText()));
  await maria.shot("things-slides-who-desktop");
  const his = maria.page.getByTestId("team-sitting").filter({ hasText: "Πέτρος" }).first();
  await maria.press(his.getByTestId("team-put-back"));
  await maria.press("team-put-back-yes");
  check("the whole as it was before one of them, for everybody", Boolean(await until(() => deck().slides.find((s) => s.title === "Τι ζητάμε")?.bullets.length === 1, 15_000)) && deck().slides.length === 4 && Boolean(await until(async () => !(await nikos.page.getByTestId("slides-stage").innerText()).includes("Σε δύο δόσεις"), 15_000)), deck().slides);
  check("as wide as each screen", (await Promise.all(all.map((p) => p.sideways()))).every((n) => n <= 0));

  console.log("\n== the owner's own page of Slides ==");
  await nikos.page.goto(`${origin}/dashboard/presentations?record=${DECK}`, { waitUntil: "networkidle" });
  await nikos.page.getByTestId("slides-stage").waitFor({ timeout: 20_000 });
  await maria.page.getByTestId("slide-thumb").nth(2).click();
  await maria.page.getByTestId("slide-notes").fill("Από τη Μαρία");
  await maria.page.getByTestId("slide-notes").blur();
  await until(() => deck().slides[2].notes === "Από τη Μαρία", 15_000);
  await nikos.page.getByTestId("slide-notes").fill("Από τη σελίδα μου");
  await nikos.page.getByTestId("slide-notes").blur();
  check("a change there goes to where it is put together, around what the team wrote", Boolean(await until(() => deck().slides[0].notes === "Από τη σελίδα μου" && deck().slides[2].notes === "Από τη Μαρία", 25_000)) && nikos.page.url().includes(`item=${ON_DECK}`), [deck().slides.map((s) => s.notes), nikos.page.url()]);

  console.log("\n== one whiteboard, three people ==");
  const board = () => store.user_canvases[0].content, note = (name) => board().items.find((i) => i.id === name), on = (p, name) => p.page.locator(`[data-testid="whiteboard-canvas"] [data-item="${name}"]`), middle = async (p, name) => { const b = await on(p, name).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  await Promise.all(all.map((p) => p.page.goto(write(ON_BOARD), { waitUntil: "networkidle" })));
  await Promise.all(all.map((p) => p.page.getByTestId("whiteboard-canvas").waitFor({ timeout: 20_000 })));
  await until(async () => (await here(maria)).includes("Νίκος") && (await here(maria)).includes("Πέτρος"), 20_000);
  await nikos.page.waitForTimeout(600);
  // Maria has the first note in hand and writes in it; Nikos takes it elsewhere; Petros puts one of his own, with a finger.
  const hers2 = await middle(maria, "a");
  await maria.page.mouse.click(hers2.x, hers2.y);
  await maria.page.getByTestId("whiteboard-text").click();
  await maria.page.keyboard.press("End");
  await maria.page.keyboard.type(" ή μήνυμα", { delay: 50 });
  check("the others see what she has in hand, by her name", Boolean(await until(async () => (await nikos.page.getByTestId("whiteboard-other").allInnerTexts()).join().includes("Μαρία") || (await nikos.page.getByTestId("whiteboard-other").allTextContents()).join().includes("Μαρία"), 15_000)), await nikos.page.getByTestId("whiteboard-other").allTextContents());
  const his2 = await middle(nikos, "a");
  await nikos.page.mouse.move(his2.x, his2.y); await nikos.page.mouse.down();
  await nikos.page.mouse.move(his2.x + 40, his2.y + 60, { steps: 6 }); await nikos.page.mouse.move(his2.x + 40, his2.y + 140, { steps: 6 });
  await nikos.page.mouse.up();
  await petros.press(petros.page.locator('[data-testid="whiteboard-add"][data-kind="note"]'));
  await until(() => note("a").y > 50 && board().items.length === 4, 15_000);
  check("while she writes in it, it is moved under her, and what she was writing is still there", (await maria.page.getByTestId("whiteboard-text").inputValue()) === "Τηλέφωνο ή μήνυμα");
  await nikos.shot("things-board-desktop"); await petros.shot("things-board-phone");
  await maria.page.getByTestId("whiteboard-text").blur();
  await until(() => note("a").text === "Τηλέφωνο ή μήνυμα", 15_000);
  await settled();
  check("where he put it, with what she wrote, and the third's beside it", note("a").text === "Τηλέφωνο ή μήνυμα" && note("a").y > 50 && board().items.filter((i) => i.kind === "note").length === 3 && board().items.some((i) => i.id === "ab"), board().items);
  await nikos.press("whiteboard-undo");
  await until(() => note("a").y === 0, 15_000);
  check("his step back puts it where it was, and leaves her words and the third's note", note("a").y === 0 && note("a").text === "Τηλέφωνο ή μήνυμα" && board().items.filter((i) => i.kind === "note").length === 3, board().items);
  await maria.press("team-edits-open");
  await maria.page.getByTestId("team-sitting").first().waitFor({ timeout: 15_000 });
  check("who changed what is said by what is written on it", /ή μήνυμα/.test(await maria.page.getByTestId("team-edits").innerText()), await maria.page.getByTestId("team-edits").innerText());
  await maria.press("whiteboard-undo");
  await until(() => note("a").text === "Τηλέφωνο", 15_000);
  check("her step back is the whole of what she wrote, not a letter", note("a").text === "Τηλέφωνο", note("a"));
  check("as wide as each screen", (await Promise.all(all.map((p) => p.sideways()))).every((n) => n <= 0));
  await nikos.page.goto(`${origin}/dashboard/whiteboard?record=${BOARD}`, { waitUntil: "networkidle" });
  check("from the tool's own page it opens where it is drawn on together", Boolean(await until(async () => nikos.page.url().includes(`item=${ON_BOARD}`) && (await nikos.page.getByTestId("team-head").count()) === 1, 20_000)), nikos.page.url());
  await vasilis.page.goto(write(ON_BOARD), { waitUntil: "networkidle" });
  check("whoever only looks sees it drawn", (await vasilis.page.getByTestId("board-picture").count()) === 1 && (await vasilis.page.getByTestId("board-picture").textContent()).includes("Ψήσιμο"));
  await vasilis.shot("things-board-view-desktop");

  console.log("\n== who may not ==");
  const ask = (p, body) => p.page.evaluate(async (b) => (await fetch("/api/team/thing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })).status, body);
  await vasilis.page.goto(write(ON_SHEET), { waitUntil: "networkidle" });
  const was = JSON.stringify(store.user_sheets[0].books), now = { item: ON_SHEET, rev: store.user_sheets[0].rev, place: 0, body: { 1: { A1: "εγώ" } } };
  check("whoever only looks sees it and does not write", (await vasilis.page.getByTestId("team-item-view").count()) === 1 && (await vasilis.page.getByTestId("team-write-open").count()) === 0 && (await ask(vasilis, now)) === 403 && JSON.stringify(store.user_sheets[0].books) === was);
  check("what is not a sheet is refused", (await ask(maria, { ...now, body: { 1: { A1: 7 } } })) === 400 && JSON.stringify(store.user_sheets[0].books) === was);
  app.setFlags({ "team-space": "everyone", "sheets-tool": "everyone", "sheets-stage": "off", "slides-stage": "everyone", "whiteboard-tool": "everyone", "editor-shell": "everyone" });
  await maria.page.goto(`${origin}/dashboard/team?item=${ON_SHEET}`, { waitUntil: "networkidle" });
  check("without the tool it is written with, it is seen and nothing is promised", (await maria.page.getByTestId("team-item-view").count()) === 1 && (await maria.page.getByTestId("team-write-open").count()) === 0);
  check("no error on any of the pages", [nikos, maria, petros, vasilis].every((p) => p.errors.length === 0), [nikos, maria, petros, vasilis].flatMap((p) => p.errors));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
