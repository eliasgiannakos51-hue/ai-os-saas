/*
 * A TEAM WRITES ONE DOCUMENT TOGETHER, IN THE BUILT APP (docs/QUEUE.md CO51.1, CO51.4 and CO51.5; the switch "team-space").
 *
 * Run: node scripts/tests/team-together.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/team-together.prodtest.mjs
 *
 * Three people in three browsers at the same moment, one of them on a phone: whoever has the document lets the team write in
 * it; all three type at once, two of them in the same paragraph, and every word of each is on every screen in the order
 * it was typed; one loses the connection, goes on, and comes back; one takes a step back around what
 * the others wrote; who changed what is there, and the whole as it was before. Then the right is taken away while the page is
 * open, whoever only looks and whoever is not in the team are refused, and the owner's own page writes over nobody.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";
import { cookieFor } from "../lib/mock-supabase.mjs";

const { check, done } = scorer();
const WORDS = JSON.parse(readFileSync("messages/el.json", "utf8")), T = WORDS.teamWrite, S = WORDS.teamSpace, at = "2027-01-01T09:00:00Z", id = (n) => `a0000000-0000-4000-8000-0000000000${n}`;
const OWNER = "00000000-0000-4000-8000-000000000001", person = (n, name, more = {}) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, email: `${n}@example.com`, user_metadata: { display_name: name, subscription_tier: "free", team_owner_id: OWNER, ...more } });
const people = { nikos: person("01", "Νίκος", { subscription_tier: "professional", stripe_subscription_id: "sub_1", seat_count: 5, team_owner_id: undefined }), maria: person("03", "Μαρία"), petros: person("05", "Πέτρος"), vasilis: person("04", "Βασίλης"), stranger: person("06", "Ξένος", { team_owner_id: undefined }) };
Object.assign(MOCK_USER, { id: people.nikos.id, email: people.nikos.email });
const DOC = id(11), ITEM = id(31), FIRST = "<h1>Πρόταση</h1><p>Καλησπέρα σας.</p><h1>Τιμή</h1><p>Ο μπουφές κοστίζει 2.400 ευρώ.</p><p>Το προσωπικό είναι μέσα.</p>";
const store = {
  team_members: [["maria", 22, "member"], ["petros", 23, "member"], ["vasilis", 24, "viewer"]].map(([who, n, access]) => ({ id: id(n), owner_id: OWNER, member_email: people[who].email, member_user_id: people[who].id, access, status: "active", role: "member", invited_at: at, joined_at: at })),
  team_items: [{ id: ITEM, owner_id: OWNER, shared_by: OWNER, kind: "document", item_id: DOC, title: "Προσφορά catering", created_at: at, lets: "comment" }, { id: id(32), owner_id: OWNER, shared_by: OWNER, kind: "dashboard", item_id: id(12), title: "Κόστη", created_at: at, lets: "comment" }],
  team_comments: [], team_invite_links: [], team_log: [], team_edits: [], team_here: [], user_notifications: [], client_links: [], client_comments: [], work_versions: [], user_files: [], user_sheets: [], user_canvases: [{ id: id(12), user_id: OWNER, kind: "dashboard", title: "Κόστη", content: { dashboard: { title: "Κόστη", tiles: [] }, table: null }, created_at: at, updated_at: at }],
  user_documents: [{ id: DOC, user_id: OWNER, title: "Προσφορά catering", content: { html: FIRST, locale: "el" }, rev: 7, created_at: at, updated_at: at }],
};
const app = await startStage({
  store, answer: () => ({ text: "NONE" }), defaults: { team_log: { at } },
  triggers: { user_documents: (was, now) => { now.rev = was.rev + (JSON.stringify(was.content) === JSON.stringify(now.content) ? 0 : 1); } },
  handle: ({ req, url, json }) => {
    const byId = (who) => Object.values(people).find((x) => x.id === who), whole = (p) => ({ ...MOCK_USER, ...p });
    const named = url.pathname.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    if (named && req.method === "GET") { const p = byId(named); return json(p ? 200 : 404, p ? whole(p) : { msg: "User not found" }), true; }
    if (url.pathname !== "/auth/v1/user" || req.method !== "GET") return false;
    // Each browser is somebody else: who, its own token says.
    try { const p = byId(JSON.parse(Buffer.from(String(req.headers.authorization).split(".")[1], "base64url").toString()).sub); return p ? (json(200, whole(p)), true) : false; } catch { return false; }
  },
});
const doc = () => store.user_documents[0], html = () => String(doc().content.html), text = (h) => h.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

try {
  app.setFlags({ "team-space": "everyone", "document-stage": "everyone" });
  const origin = await app.start("staff");
  /** A browser of somebody's own. */
  async function browserOf(who, device) {
    const p = await app.open(origin, device), c = cookieFor(people[who]);
    await p.context.addCookies([{ name: c.name, value: c.value, url: origin, httpOnly: false, secure: false, sameSite: "Lax" }]);
    return { ...p, who };
  }
  const agree = (p) => p.press(p.page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
  const nikos = await browserOf("nikos", DESKTOP), maria = await browserOf("maria", PHONE), petros = await browserOf("petros", DESKTOP), vasilis = await browserOf("vasilis", DESKTOP);
  const view = `${origin}/dashboard/team?item=${ITEM}`, write = `${view}&write=1`, all = [nikos, maria, petros];
  const shown = (p) => p.page.getByTestId("doc-words").innerText().then((s) => s.replace(/\s+/g, " ").trim()), state = (p) => p.page.getByTestId("team-write").getAttribute("data-state");
  /** The caret at the end of the nth thing on the page, as a finger or a mouse puts it. */
  const standAt = (p, n) => p.page.evaluate((k) => { const el = document.querySelector('[data-testid="doc-words"]').children[k], r = document.createRange(); document.querySelector('[data-testid="doc-words"]').focus({ preventScroll: true }); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }, n);

  console.log("\n== what the team may do with it ==");
  await maria.page.goto(view, { waitUntil: "networkidle" });
  await agree(maria);
  check("until whoever has it says so, nobody else writes in it", (await maria.page.getByTestId("team-write-open").count()) === 0 && (await maria.page.getByTestId("team-comment-write").count()) > 0);
  await maria.page.goto(write, { waitUntil: "networkidle" });
  check("...nor by its address", (await maria.page.getByTestId("team-write").count()) === 0 && (await maria.page.getByTestId("team-item-view").count()) === 1);
  await nikos.page.goto(`${origin}/dashboard/team`, { waitUntil: "networkidle" });
  await agree(nikos);
  const may = nikos.page.getByTestId("team-item").filter({ hasText: "Προσφορά catering" }).getByTestId("team-lets"), sheet = nikos.page.getByTestId("team-item").filter({ hasText: "Κόστη" }).getByTestId("team-lets");
  check("three things for a document, two for what several cannot write at once", (await may.locator("option").allInnerTexts()).join() === [S.lets.see, S.lets.comment, S.lets.write].join() && (await sheet.locator("option").allInnerTexts()).join() === [S.lets.see, S.lets.comment].join());
  await may.selectOption("write");
  await until(() => store.team_items[0].lets === "write");
  check("said once, and in the list of what happened", store.team_items[0].lets === "write" && store.team_log.some((l) => l.what === "lets" && l.about === "Προσφορά catering"));
  await nikos.shot("together-lets-desktop");

  console.log("\n== three people at once ==");
  await maria.page.goto(view, { waitUntil: "networkidle" });
  await maria.press("team-write-open");
  await maria.page.getByTestId("team-write").waitFor({ timeout: 20_000 });
  await Promise.all([nikos, petros].map((p) => p.page.goto(write, { waitUntil: "networkidle" })));
  await agree(petros);
  check("each sees who else is here", Boolean(await until(async () => (await maria.page.getByTestId("team-here").innerText()).includes("Νίκος") && (await maria.page.getByTestId("team-here").innerText()).includes("Πέτρος") && (await nikos.page.getByTestId("team-here").innerText()).includes("Μαρία"), 20_000)), await maria.page.getByTestId("team-here").innerText());
  // Two in the same paragraph, at its end and in the one under it; the third at the greeting. Every word is its own.
  const mine = { nikos: Array.from({ length: 24 }, (_, n) => `νικ${n}`), maria: Array.from({ length: 24 }, (_, n) => `μαρ${n}`), petros: Array.from({ length: 24 }, (_, n) => `πετ${n}`) };
  await standAt(nikos, 3); await standAt(maria, 3); await standAt(petros, 1);
  await Promise.all(all.map(async (p) => { for (const w of mine[p.who]) { await p.page.keyboard.type(` ${w}`, { delay: 45 + (w.length % 3) * 20 }); await p.page.waitForTimeout(120); } }));
  await nikos.shot("together-typing-desktop"); await maria.shot("together-typing-phone");
  await until(async () => (await Promise.all(all.map(state))).every((s) => s === "saved") && new Set(await Promise.all(all.map(shown))).size === 1, 30_000);
  const end = text(html()), missing = Object.values(mine).flat().filter((w) => !end.split(" ").includes(w)), inOrder = (list) => list.every((w, i) => i === 0 || end.split(" ").indexOf(w) > end.split(" ").indexOf(list[i - 1]));
  check("every word of each is written, once", missing.length === 0 && Object.values(mine).flat().every((w) => end.split(" ").filter((x) => x === w).length === 1), missing.length ? missing : end);
  check("each one's words in the order they were typed: nobody's caret was thrown", Object.values(mine).every(inOrder), end);
  const screens = await Promise.all(all.map(shown));
  check("and all three screens say the same, as it is stored", screens.every((s) => s === end), screens);
  check("what was there before is still there", ["Καλησπέρα", "Ο μπουφές κοστίζει 2.400 ευρώ.", "Το προσωπικό είναι μέσα."].every((w) => end.includes(w)));
  check("the others' names stand beside where they write", (await nikos.page.getByTestId("doc-other").count()) >= 1, await nikos.page.getByTestId("doc-other").allInnerTexts());
  check("as wide as each screen", (await Promise.all(all.map((p) => p.sideways()))).every((n) => n <= 0));

  console.log("\n== the connection goes and comes back ==");
  await maria.context.setOffline(true);
  await standAt(maria, 4);
  await maria.page.keyboard.type(" Χωρίς δίκτυο γράφω.", { delay: 30 });
  await until(async () => (await state(maria)) === "away", 15_000);
  check("she is told, and goes on writing", (await state(maria)) === "away" && (await maria.page.getByTestId("team-write-state").innerText()) === T.away && !html().includes("Χωρίς δίκτυο"));
  await maria.shot("together-away-phone");
  await standAt(nikos, 4);
  await nikos.page.keyboard.type(" Με δίκτυο γράφω.", { delay: 30 });
  await until(() => html().includes("Με δίκτυο γράφω."), 15_000);
  await maria.context.setOffline(false);
  await until(() => html().includes("Χωρίς δίκτυο γράφω.") && html().includes("Με δίκτυο γράφω."), 20_000);
  check("back again, hers goes in around his, and neither is lost", html().includes("Χωρίς δίκτυο γράφω.") && html().includes("Με δίκτυο γράφω."), text(html()).slice(-160));
  check("and his screen has hers", Boolean(await until(async () => (await shown(nikos)).includes("Χωρίς δίκτυο γράφω."), 10_000)));
  // The tab is closed in the tunnel, and opened again the next day.
  await until(async () => (await state(maria)) === "saved", 10_000);
  await maria.context.setOffline(true);
  await standAt(maria, 1);
  await maria.page.keyboard.type(" Στο τούνελ.", { delay: 30 });
  await until(async () => (await state(maria)) === "away", 15_000);
  await maria.context.route("**/api/team/write", (r) => r.abort());
  await maria.context.setOffline(false);
  await maria.page.goto(`${origin}/offline`, { waitUntil: "load" }).catch(() => undefined);
  const without = html().includes("Στο τούνελ.");
  await maria.context.unroute("**/api/team/write");
  await maria.page.goto(write, { waitUntil: "networkidle" });
  check("what was typed in a tab that was closed is there the next time", !without && Boolean(await until(() => html().includes("Στο τούνελ."), 15_000)), text(html()).slice(0, 120));

  console.log("\n== a step back ==");
  await until(async () => (await state(nikos)) === "saved", 10_000);
  await standAt(nikos, 0);
  await nikos.page.waitForTimeout(900);
  await nikos.page.keyboard.type(" ΛΑΘΟΣ", { delay: 30 });
  await until(() => html().includes("ΛΑΘΟΣ"), 10_000);
  await standAt(maria, 2);
  await maria.page.keyboard.type(" με έκπτωση", { delay: 30 });
  await until(async () => (await shown(nikos)).includes("με έκπτωση"), 15_000);
  await nikos.press(nikos.page.getByTestId("doc-undo").or(nikos.page.getByRole("button", { name: WORDS.dashboard.documents.page.undo })).first());
  await until(() => !html().includes("ΛΑΘΟΣ"), 10_000);
  check("his own is undone, and what she wrote since stays", !html().includes("ΛΑΘΟΣ") && html().includes("με έκπτωση") && html().includes("Στο τούνελ."), text(html()).slice(0, 200));

  console.log("\n== who changed what ==");
  await nikos.press("team-edits-open");
  await nikos.page.getByTestId("team-sitting").first().waitFor({ timeout: 15_000 });
  const said = await nikos.page.getByTestId("team-edits").innerText();
  check("each by name, and oneself as oneself", ["Μαρία", "Πέτρος", T.you].every((w) => said.includes(w)) && store.team_edits.every((e) => ["Νίκος", "Μαρία", "Πέτρος"].includes(e.who_name)), said.slice(0, 300));
  const hers = store.team_edits.filter((e) => e.who_name === "Μαρία").flatMap((e) => e.changes), his = store.team_edits.filter((e) => e.who_name === "Πέτρος").flatMap((e) => e.changes);
  check("...and each only what they wrote themselves", hers.some((c) => c.now.includes("μαρ3")) && his.every((c) => c.now.includes("πετ") || c.was.includes("πετ")), { his });
  check("what came is underlined and what went is struck through", (await nikos.page.getByTestId("team-change").locator("ins").count()) > 0);
  await nikos.page.getByTestId("team-edits").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await nikos.shot("together-who-desktop");
  // Whoever wrote first: before them there was nobody's.
  const firstBy = [...store.team_edits].sort((a, b) => a.since.localeCompare(b.since))[0].who_name, oldest = nikos.page.getByTestId("team-sitting").filter({ has: nikos.page.getByText(firstBy === "Νίκος" ? T.you : firstBy, { exact: true }) }).last();
  await nikos.press(oldest.getByTestId("team-put-back"));
  check("before the whole goes back it is said what goes with it", (await oldest.innerText()).includes(T.putBackWhy));
  await nikos.press("team-put-back-yes");
  await until(() => !/πετ3|μαρ3|νικ3/.test(html()), 15_000);
  check("the whole as it was before it, on every screen", !/πετ|μαρ|νικ/.test(html()) && Boolean(await until(async () => !(await shown(maria)).includes("πετ"), 15_000)), text(html()).slice(0, 200));
  check("and that too is a change that can be taken back", store.team_edits.some((e) => e.who_name === "Νίκος" && e.changes.some((c) => c.was.includes("πετ3") && !c.now.includes("πετ3"))) && store.work_versions.length > 0 && store.work_versions.every((v) => v.user_id === OWNER));
  await maria.press("team-edits-open");
  await maria.page.getByTestId("team-sitting").first().waitFor({ timeout: 15_000 });
  await maria.page.getByTestId("team-edits").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await maria.shot("together-who-phone");
  check("as wide as a phone", (await maria.sideways()) <= 0);

  console.log("\n== the owner's own page ==");
  await nikos.page.goto(`${origin}/dashboard/documents?record=${DOC}`, { waitUntil: "networkidle" });
  await nikos.page.getByTestId("doc-words").waitFor({ timeout: 20_000 });
  await standAt(maria, 1);
  await maria.page.keyboard.type(" Από την ομάδα.", { delay: 30 });
  await until(() => html().includes("Από την ομάδα."), 15_000);
  await standAt(nikos, 3);
  await nikos.page.keyboard.type(" Από τη σελίδα μου.", { delay: 30 });
  await until(() => html().includes("Από τη σελίδα μου."), 15_000);
  check("typed there, it goes in around what the team wrote", html().includes("Από τη σελίδα μου.") && html().includes("Από την ομάδα."), text(html()).slice(0, 220));
  check("and the page has both", Boolean(await until(async () => (await shown(nikos)).includes("Από την ομάδα.") && (await shown(nikos)).includes("Από τη σελίδα μου."), 8_000)));
  await nikos.page.goto(`${origin}/dashboard/documents/${DOC}`, { waitUntil: "networkidle" });
  check("the older page sends to the team's", nikos.page.url().includes(`item=${ITEM}`) && (await nikos.page.getByTestId("team-write").count()) === 1, nikos.page.url());

  console.log("\n== who may not ==");
  const ask = (p, body, method = "POST") => p.page.evaluate(async ([m, b]) => (await fetch(`/api/team/write${m === "GET" ? `?item=${b.item}&before=${b.before}` : ""}`, { method: m, ...(m === "GET" ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }) })).status, [method, body]);
  await vasilis.page.goto(write, { waitUntil: "networkidle" });
  const was = html(), now = { item: ITEM, rev: doc().rev, place: 0, html: "<p>εγώ</p>" };
  check("whoever only looks sees it and does not write", (await vasilis.page.getByTestId("team-item-view").count()) === 1 && (await vasilis.page.getByTestId("team-write-open").count()) === 0 && (await ask(vasilis, now)) === 403 && (await ask(vasilis, { item: ITEM, before: store.team_edits[0].id }, "GET")) === 403);
  const stranger = await browserOf("stranger", DESKTOP);
  await stranger.page.goto(`${origin}/dashboard/chat`, { waitUntil: "load" });
  check("whoever is not in the team finds nothing", (await ask(stranger, now)) === 404 && html() === was);
  check("what nobody may write at once is not written by asking", (await ask(maria, { ...now, item: id(32) })) === 404 && (await ask(maria, { ...now, rev: "x" })) === 400);
  store.team_items[0].lets = "comment";
  check("the right is taken away while she has it open: she is told, and nothing more is written", Boolean(await until(async () => (await state(maria)) === "closed", 20_000)) && (await maria.page.getByTestId("team-write-state").innerText()) === T.closed && (await maria.page.getByTestId("doc-words").getAttribute("contenteditable")) === "false");
  check("no error on any of the pages", [nikos, maria, petros, vasilis].every((p) => p.errors.length === 0), [nikos, maria, petros, vasilis].flatMap((p) => p.errors));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
