/*
 * A TEAM'S SPACE, IN THE BUILT APP (docs/QUEUE.md TM46; the switch "team-space").
 *
 * Run: node scripts/tests/team-space.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/team-space.prodtest.mjs
 *
 * TM46.Q, «κάθε δικαίωμα δοκιμασμένο, με κάθε ρόλο»: six people, one after the other in the same browser (the stand-in answers who is
 * signed in), each asking every route for every act, and the answer is the one in the table below. Then the
 * screen, on a computer and on a phone: the owner puts something in and makes a link, somebody new comes in
 * with it, opens, copies, and is taken off.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).teamSpace, at = "2027-01-01T09:00:00Z", id = (n) => `a0000000-0000-4000-8000-0000000000${n}`;
const person = (n, name, more = {}) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, email: `${n}@example.com`, user_metadata: { display_name: name, subscription_tier: "free", ...more } });
const people = { owner: person("01", "Νίκος", { subscription_tier: "professional", stripe_subscription_id: "sub_1", seat_count: 5 }), admin: person("02", "Άννα"), member: person("03", "Μαρία"), viewer: person("04", "Βασίλης"), stranger: person("05", "Πέτρος"), other: person("06", "Ελένη", { subscription_tier: "professional", stripe_subscription_id: "sub_2", seat_count: 5 }) };
const lent = Object.fromEntries(Object.entries(people).map(([k, p]) => [k, structuredClone(p.user_metadata)]));
const become = (who) => Object.assign(MOCK_USER, { id: people[who].id, email: people[who].email, user_metadata: people[who].user_metadata });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), FILE = `${people.member.id}/foto.png`;
const DOC = id(11), DECK = id(12), SHEET = id(13), DASH = id(14), SECRET = id(15), OWN = id(16);
const row = (kind, item, who, n) => ({ id: id(n), owner_id: people.owner.id, shared_by: people[who].id, kind, item_id: item, title: { [DOC]: "Προσφορά catering", [DECK]: "Ανοίγουμε", [SHEET]: "Τιμές", [DASH]: "Πωλήσεις" }[item], created_at: at });
const fresh = () => ({
  team_members: [["admin", 21], ["member", 22], ["viewer", 23]].map(([who, n]) => ({ id: id(n), owner_id: people.owner.id, member_email: people[who].email, member_user_id: people[who].id, access: who, status: "active", role: "member", invited_at: `2026-12-${n}T09:00:00Z`, joined_at: `2026-12-${n}T10:00:00Z` })),
  team_items: [row("document", DOC, "member", 31), row("slides", DECK, "member", 32), row("sheet", SHEET, "owner", 33), row("dashboard", DASH, "owner", 34)],
  team_invite_links: [], team_log: [], client_comments: [], client_links: [], work_versions: [], user_notifications: [], user_files: [],
  user_documents: [
    { id: DOC, user_id: people.member.id, title: "Προσφορά catering", content: { html: `<h1>Τιμή</h1><p>Μπουφές 2.400 €</p><img data-file="${FILE}" src="/api/documents/image?path=${encodeURIComponent(FILE)}" alt="Ο μπουφές">` }, created_at: at, updated_at: at },
    { id: SECRET, user_id: people.member.id, title: "Το ημερολόγιό μου", content: { html: "<p>ΜΟΝΟ ΔΙΚΟ ΜΟΥ</p>" }, created_at: at, updated_at: at },
  ],
  ai_presentations: [{ id: DECK, user_id: people.member.id, title: "Ανοίγουμε", description: "", slide_count: 1, locale: "el", slides: { version: 1, title: "Ανοίγουμε", locale: "el", imageSource: "none", theme: "plain", slides: [{ layout: "bullets", title: "Τι φέρνουμε", bullets: ["Ψωμί", "Καφές"], notes: "ΜΥΣΤΙΚΗ ΣΗΜΕΙΩΣΗ", imageQuery: null, image: null }] }, created_at: at, updated_at: at }],
  user_sheets: [
    { id: SHEET, user_id: people.owner.id, title: "Τιμές", updated_at: at, created_at: at, books: { 1: { A1: "Είδος", B1: "Τιμή", A2: "Ψωμί", B2: "1.2" } } },
    ...Object.entries(people).map(([who, p], n) => ({ id: id(40 + n), user_id: p.id, title: `Φύλλο ${who}`, updated_at: at, created_at: at, books: { 1: { A1: who } } })),
    { id: OWN, user_id: people.owner.id, title: "Βάρδιες Ιανουαρίου", updated_at: at, created_at: "2027-01-01T10:00:00Z", books: { 1: { A1: "Ημέρα", B1: "Ποιος", A2: "Δευτέρα", B2: "Μαρία" } } },
  ],
  user_canvases: [{ id: DASH, user_id: people.owner.id, kind: "dashboard", title: "Πωλήσεις", updated_at: at, created_at: at, content: { from: "finance", dashboard: { title: "Πωλήσεις", tiles: [{ id: "t1", kind: "number", title: "Σύνολο", measure: "Ποσό", agg: "sum", by: null, period: null, filter: null, limit: 12 }] }, table: { headers: ["Πόλη", "Ποσό"], rows: [["Λάρισα", "1100"], ["Βόλος", "20"]] }, tableCut: false } }],
});
/** Maria's project (TM46.3): her document with its picture, a whiteboard, and a sheet of the owner's that somebody linked by mistake. */
const PROJECT = id(17), BOARD = id(18), link = (table, source, n, user = people.member.id) => ({ id: id(n), user_id: user, source_table: table, source_id: source, target_table: "projects", target_id: PROJECT, relationship_type: "in_project", created_at: at });
const withProject = () => {
  store.projects = [{ id: PROJECT, user_id: people.member.id, name: "Ο γάμος της Άννας", goal: "Catering για 120 άτομα", notes: "Τηλέφωνο μετά τις 6", status: "active", primary_colour: null, secondary_colour: null, share_token: null, created_at: "2027-01-01T12:00:00Z", updated_at: at }];
  store.user_canvases.push({ id: BOARD, user_id: people.member.id, kind: "whiteboard", title: "Ιδέες για το μενού", content: { title: "Ιδέες για το μενού", items: [{ id: "a", kind: "note", x: 0, y: 0, w: 180, h: 100, text: "Πίτες", tone: 0 }] }, created_at: at, updated_at: at });
  store.entity_links = [link("user_documents", DOC, 51), link("user_canvases", BOARD, 52), link("user_sheets", SHEET, 53)];
};
const store = { ...fresh(), projects: [], entity_links: [] }, reset = () => { for (const [k, rows] of Object.entries(fresh())) store[k] = rows; store.projects = []; store.entity_links = []; for (const [k, p] of Object.entries(people)) p.user_metadata = structuredClone(lent[k]); };
const app = await startStage({
  store,
  defaults: { team_log: { at }, team_invite_links: { used_at: null, used_by: null }, team_members: { member_user_id: null, joined_at: null, invited_at: at, role: "member" } },
  rpc: { merge_user_metadata: (a) => { const p = Object.values(people).find((x) => x.id === a.p_user_id); if (!p) return null; const next = { ...p.user_metadata, ...a.p_patch }; for (const k of a.p_remove ?? []) delete next[k]; p.user_metadata = next; if (MOCK_USER.id === p.id) MOCK_USER.user_metadata = next; return next; } },
  handle: ({ req, res, url, json }) => {
    const who = url.pathname.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    if (who && req.method === "GET") { const p = Object.values(people).find((x) => x.id === who); return json(p ? 200 : 404, p ? { ...MOCK_USER, ...p } : { msg: "User not found" }), true; }
    if (/^\/storage\/v1\/object\//.test(url.pathname) && req.method === "GET" && decodeURIComponent(url.pathname).endsWith(FILE)) { res.writeHead(200, { "Content-Type": "image/png" }); res.end(PNG); return true; }
    return false;
  },
});

try {
  app.setFlags({ "team-space": "everyone", "sheets-tool": "everyone", "dashboards-tool": "everyone" });
  become("owner");
  const origin = await app.start("staff");
  const p0 = await app.open(origin, DESKTOP), ask = (path, method = "GET", body) => p0.page.evaluate(async ([u, m, b]) => { const r = await fetch(u, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) }), text = await r.text(); let d = null; try { d = JSON.parse(text); } catch {} return { status: r.status, d, text }; }, [path, method, body]);
  await p0.page.goto(`${origin}/offline`, { waitUntil: "domcontentloaded" });

  console.log("\n== every role, every act, asked of the built routes ==");
  // 200 yes, 403 no, 404 there is no team for them.
  const sheetOf = (who) => id(40 + Object.keys(people).indexOf(who));
  const ACTS = {
    see: () => ask("/api/team/space"),
    "see a picture": () => ask(`/api/team/picture?item=${id(31)}&part=file-0`),
    copy: () => ask("/api/team/copy", "POST", { id: id(31) }),
    share: (who) => ask("/api/team/space", "POST", { kind: "sheet", id: sheetOf(who) }),
    "share what is not theirs": (who) => ask("/api/team/space", "POST", { kind: "document", id: who === "member" ? OWN : SECRET }),
    "take back their own": async (who) => { store.team_items.push({ ...row("sheet", SHEET, "owner", 39), item_id: id(99), shared_by: people[who].id }); return ask("/api/team/space", "DELETE", { id: id(39) }); },
    "take back another's": (who) => ask("/api/team/space", "DELETE", { id: who === "owner" ? id(31) : id(33) }),
    "change what somebody may do": () => ask("/api/team/space", "PATCH", { member: id(23), access: "member" }),
    "link for an admin": () => ask("/api/team/join", "POST", { access: "admin" }),
    "link for a member": () => ask("/api/team/join", "POST", { access: "member" }),
    "take off an admin": (who) => ask("/api/team/remove", "POST", { memberId: who === "admin" ? id(24) : id(21) }),
    "take off a viewer": () => ask("/api/team/remove", "POST", { memberId: who23() }),
    // CO51.4: what the team may do with something that the owner put in; and with a sheet nobody writes at once.
    "say what the team may do with it": () => ask("/api/team/space", "PATCH", { item: id(33), lets: "see" }),
    "let it be written in, when it cannot": () => ask("/api/team/space", "PATCH", { item: id(34), lets: "write" }),
  };
  const who23 = () => id(23);
  const WANT = {
    owner: [200, 200, 200, 200, 404, 200, 200, 200, 200, 200, 200, 200, 200, 400],
    admin: [200, 200, 200, 200, 404, 200, 200, 403, 403, 200, 404, 200, 200, 400],
    member: [200, 200, 200, 200, 404, 200, 403, 403, 403, 403, 404, 404, 403, 403],
    viewer: [200, 200, 403, 403, 403, 403, 403, 403, 403, 403, 404, 404, 403, 403],
    stranger: [404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 404],
    // The owner of another team: everything they may do is in their own team, and nothing of this one is there.
    other: [200, 404, 404, 200, 404, 404, 404, 404, 200, 200, 404, 404, 404, 404],
  };
  const keys = await (async () => { const { d } = await ask("/api/team/space"); return d; })();
  check("the owner sees four things, three people and each one's name", keys?.items?.length === 4 && keys.people.length === 3 && keys.owner === "Νίκος" && keys.items.filter((i) => i.by === "Μαρία").length === 2, keys);
  // The name of the picture's part, as the page itself asks for it.
  await p0.page.goto(`${origin}/dashboard/team?item=${id(31)}`, { waitUntil: "networkidle" });
  const src = await p0.page.locator(".client-words img").first().getAttribute("src");
  check("a picture in a document is at the team's own address, with no number of the person who made it", /^\/api\/team\/picture\?item=/.test(src ?? "") && !(await p0.page.getByTestId("team-item-view").innerHTML()).includes(people.member.id), src);
  ACTS["see a picture"] = () => ask(src);
  await p0.page.goto(`${origin}/offline`, { waitUntil: "domcontentloaded" });
  for (const [who, want] of Object.entries(WANT)) {
    const got = [];
    for (const act of Object.values(ACTS)) {
      reset();
      store.team_members.push({ ...store.team_members[0], id: id(24), member_email: "second-admin@example.com", member_user_id: null, status: "invited" });
      become(who);
      got.push((await act(who)).status);
    }
    const wrong = Object.keys(ACTS).map((k, i) => `${k}: ${got[i]}, not ${want[i]}`).filter((_, i) => got[i] !== want[i]);
    check(`${who}: ${want.filter((s) => s === 200).length} of ${want.length} acts, and no other`, wrong.length === 0, wrong.join(" · "));
  }
  reset(); become("viewer");
  const seen = await ask("/api/team/space");
  check("whoever only looks is given neither an address nor the list of what happened", seen.d.people.every((x) => x.email === "") && seen.d.log.length === 0 && JSON.stringify(seen.d.may) === '["see"]' && !seen.text.includes("@"), seen.text);
  reset(); become("admin"); store.team_members[0].status = "invited";
  check("somebody who was taken off a second ago has no team, whatever their own account still says", (people.admin.user_metadata.team_owner_id = people.owner.id) && (await ask("/api/team/space")).status === 404);
  reset(); become("member"); people.owner.user_metadata.subscription_tier = "starter";
  check("when the owner's plan has no team, there is no space, and nothing of it is gone", (await ask("/api/team/space")).status === 404 && store.team_items.length === 4);
  reset(); become("member");
  const copied = await ask("/api/team/copy", "POST", { id: id(34) });
  check("a copy of a dashboard is the person's own and no longer reads finances", copied.status === 200 && store.user_canvases[1]?.user_id === people.member.id && !("from" in store.user_canvases[1].content) && store.user_canvases[1].content.table.rows.length === 2, store.user_canvases[1]);
  await p0.context.close();

  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    reset(); become("owner");
    console.log(`\n== ${tag}: the owner ==`);
    await page.goto(`${origin}/dashboard/team`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await page.getByTestId("team-items").waitFor({ timeout: 15_000 });
    check("what is in common, by whom, and the people with what each may do", (await page.getByTestId("team-item").count()) === 4 && (await page.getByTestId("team-person").count()) === 3 && (await page.getByTestId("team-items").innerText()).includes("Από: Μαρία"));
    check("the promise that the rest stays theirs is on the screen", (await page.getByTestId("team-space").innerText()).includes(T.why));
    await p.shot(`team-owner-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.press("team-add");
    await page.getByTestId("team-own").waitFor({ timeout: 15_000 });
    const mine = await page.getByTestId("team-own-item").allInnerTexts();
    check("what they may put in is their own and is not there already", mine.length === 2 && mine[0].includes("Βάρδιες Ιανουαρίου") && mine.every((m) => !/Τιμές|ημερολόγιο/.test(m)), mine);
    await p.press(page.getByTestId("team-own-item").first());
    await until(async () => (await page.getByTestId("team-item").count()) === 5);
    check("one press, and it is in common", store.team_items.at(-1).item_id === OWN && (await page.getByTestId("team-item").first().innerText()).includes("Βάρδιες"));
    await page.getByTestId("team-access").nth(1).selectOption("viewer");
    await until(() => store.team_members[1].access === "viewer" && store.team_log.some((l) => l.what === "access"));
    check("what somebody may do is changed where they are", store.team_members[1].access === "viewer" && store.team_log.some((l) => l.what === "access" && l.about === people.member.email));
    await page.getByTestId("team-link-as").selectOption("member");
    check("what the role may do is said before the link is made", (await page.getByTestId("team-link").innerText()).includes(T.accessWhy.member));
    await p.press("team-link-make");
    const address = (await page.getByTestId("team-link-url").innerText()).trim(), token = address.split("join=")[1];
    check("a link that the table does not know", /^[A-Za-z0-9_-]{43}$/.test(token ?? "") && store.team_invite_links.length === 1 && !JSON.stringify(store).includes(token), address);
    await p.shot(`team-link-${tag}`);

    console.log(`\n== ${tag}: somebody new, with the link ==`);
    const out = await p.context.browser().newContext({ viewport: device.viewport, locale: "el-GR" }), q = await out.newPage();
    await q.goto(`${origin}/dashboard/team?join=${token}`, { waitUntil: "networkidle" });
    const signUp = await q.locator('a[href^="/signup"]').first().getAttribute("href");
    check("signed out, the sign-in and the sign-up both keep the link", new URL(q.url()).pathname === "/login" && decodeURIComponent(signUp ?? "").endsWith(`/dashboard/team?join=${token}`), [q.url(), signUp]);
    await out.close();
    become("stranger");
    await page.goto(`${origin}/dashboard/team?join=${token}`, { waitUntil: "networkidle" });
    await page.getByTestId("team-join").waitFor({ timeout: 15_000 });
    check("who asks them in, and that their own stays theirs, before anything happens", (await page.getByTestId("team-join").innerText()).includes("Νίκος") && (await page.getByTestId("team-join").innerText()).includes(T.joinWhy) && store.team_members.length === 3);
    await p.shot(`team-join-${tag}`);
    await p.press("team-join-yes");
    await page.getByTestId("team-items").waitFor({ timeout: 20_000 });
    check("one press, and they are in, as what the link said", store.team_members.at(-1).member_user_id === people.stranger.id && store.team_members.at(-1).access === "member" && store.team_members.at(-1).status === "active" && people.stranger.user_metadata.team_owner_id === people.owner.id && !page.url().includes("join="), store.team_members.at(-1));
    check("with the owner's name, and no button for what they may not do", (await page.locator("body").innerText()).includes("Ομάδα: Νίκος") && (await page.getByTestId("team-access").count()) === 0 && (await page.getByTestId("team-remove").count()) === 0 && (await page.getByTestId("team-link").count()) === 0);
    await p.shot(`team-member-${tag}`);
    check("the same link asks nobody else in", (become("other"), (await page.evaluate(async (t) => (await fetch("/api/team/join", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: t }) })).status, token)) === 404));
    become("stranger");
    await page.goto(`${origin}/dashboard/team?join=${token}`, { waitUntil: "networkidle" });
    check("and for them it is their team", (await page.getByTestId("team-space").count()) === 1 && (await page.getByTestId("team-join").count()) === 0);

    console.log(`\n== ${tag}: what is in common, opened and copied ==`);
    for (const [n, word] of [[31, "Μπουφές 2.400 €"], [32, "Τι φέρνουμε"], [33, "Ψωμί"], [34, "1.120"]]) {
      await page.goto(`${origin}/dashboard/team?item=${id(n)}`, { waitUntil: "networkidle" });
      const text = await page.getByTestId("team-item-view").innerText(), whole = await page.content();
      check(`${store.team_items.find((i) => i.id === id(n)).kind}: drawn, and with nothing that was written for its owner alone`, text.includes(word) && !whole.includes("ΜΥΣΤΙΚΗ") && !whole.includes("ΜΟΝΟ ΔΙΚΟ ΜΟΥ") && (await p.sideways()) <= 0, text.slice(0, 200));
      await p.shot(`team-item-${n}-${tag}`);
    }
    const docs = store.user_documents.length;
    await page.goto(`${origin}/dashboard/team?item=${id(31)}`, { waitUntil: "networkidle" });
    await p.press("team-copy");
    await page.waitForURL(/\/dashboard\/documents/, { timeout: 20_000 });
    const made = store.user_documents.at(-1);
    check("copied into their own account, and opened in its own tool", store.user_documents.length === docs + 1 && made.user_id === people.stranger.id && made.content.html.includes("2.400") && !made.content.html.includes(FILE) && store.user_documents[0].user_id === people.member.id && page.url().includes(made.id), made);
    const own = await page.evaluate(async (x) => (await fetch("/api/team/space", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "document", id: x }) })).status, made.id);

    console.log(`\n== ${tag}: and taken off ==`);
    become("owner");
    await page.goto(`${origin}/dashboard/team`, { waitUntil: "networkidle" });
    await page.getByTestId("team-person").nth(3).waitFor({ timeout: 15_000 });
    await p.press(page.getByTestId("team-remove").last());
    check("what happens to their things is said first", own === 200 && (await page.getByTestId("team-leaving").innerText()).includes(T.removeWhy) && store.team_members.length === 4);
    await p.shot(`team-leaving-${tag}`);
    await p.press("team-remove-yes");
    await until(() => store.team_members.length === 3);
    const left = store.team_items.find((i) => i.title === made.title && i.id !== id(31));
    check("they are off, what they had put in is the team's as a copy, and their own is still theirs", store.team_members.length === 3 && left?.shared_by === people.owner.id && left.item_id !== made.id && store.user_documents.some((d) => d.id === left.item_id && d.user_id === people.owner.id) && store.user_documents.some((d) => d.id === made.id && d.user_id === people.stranger.id) && people.stranger.user_metadata.team_owner_id === undefined, left);
    await until(async () => (await page.getByTestId("team-person").count()) === 3);
    await p.press(page.locator('[data-testid="team-log"] summary'));
    const log = await page.getByTestId("team-log").innerText();
    check("and the list says who did what", ["Νίκος: έφτιαξε σύνδεσμο πρόσκλησης", "Πέτρος: μπήκε στην ομάδα", "Πέτρος: έκανε αντίγραφο: Προσφορά catering", `Νίκος: έβγαλε από την ομάδα: ${people.stranger.email}`].every((w) => log.includes(w)), log);
    await p.shot(`team-log-${tag}`);
    become("stranger");
    await page.goto(`${origin}/dashboard/team?item=${id(31)}`, { waitUntil: "networkidle" });
    check("for whoever was taken off there is no space any more", (await page.getByTestId("team-item-view").count()) === 0 && !(await page.content()).includes("Μπουφές"));

    console.log(`\n== ${tag}: a whole project ==`);
    reset(); withProject(); people.member.user_metadata.team_owner_id = people.owner.id; become("member");
    await page.goto(`${origin}/dashboard/team`, { waitUntil: "networkidle" });
    await p.press("team-add");
    await page.getByTestId("team-own").waitFor({ timeout: 15_000 });
    await p.press(page.getByTestId("team-own-item").filter({ hasText: "Ο γάμος της Άννας" }));
    await until(() => store.team_items.some((i) => i.kind === "project"));
    const put = store.team_items.find((i) => i.kind === "project");
    check("a project is put in by its name, like anything else", put?.item_id === PROJECT && put.title === "Ο γάμος της Άννας" && put.shared_by === people.member.id, put);
    people.viewer.user_metadata.team_owner_id = people.owner.id; become("viewer");
    await page.goto(`${origin}/dashboard/team?item=${put.id}`, { waitUntil: "networkidle" });
    const shown = await page.getByTestId("team-item-view").innerText(), things = page.getByTestId("team-project-thing");
    check("what it is for, its notes, and what is in it, for whoever only looks too", ["Ο γάμος της Άννας", "Catering για 120 άτομα", "Τηλέφωνο μετά τις 6", "Προσφορά catering", "Ιδέες για το μενού"].every((w) => shown.includes(w)), shown);
    check("only what is of the one who has it: a link to somebody else's sheet shows nothing", !shown.includes("Τιμές") && (await things.count()) === 2);
    check("the document opens from it, and so does the whiteboard", (await things.filter({ hasText: "Προσφορά" }).getAttribute("data-opens")) === "true" && (await things.filter({ hasText: "Ιδέες" }).getAttribute("data-opens")) === "true");
    await p.shot(`team-project-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.press(things.filter({ hasText: "Προσφορά" }).locator("a"));
    await page.locator(".client-words").first().waitFor({ timeout: 15_000 });
    const image = page.locator(".client-words img").first(), drawnAt = await image.getAttribute("src"), real = await page.evaluate((u) => fetch(u).then((x) => [x.status, x.headers.get("content-type")]), drawnAt);
    check("drawn as it is, its picture with it, and a way back to the project", (await page.getByTestId("team-item-view").innerText()).includes("Μπουφές 2.400 €") && real.join() === "200,image/png" && (await page.getByTestId("team-back").getAttribute("href")) === `/dashboard/team?item=${put.id}`, [drawnAt, real]);
    check("whoever only looks makes nothing theirs", (await page.getByTestId("team-copy").count()) === 0 && (await page.evaluate(([i, x]) => fetch("/api/team/copy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: i, thing: x }) }).then((y) => y.status), [put.id, `document:${DOC}`])) === 403);
    // Out of the project a moment ago: its address, which somebody still has, opens nothing.
    store.entity_links = store.entity_links.filter((l) => l.source_id !== DOC);
    await page.reload({ waitUntil: "networkidle" });
    check("taken out of the project, it opens from it no more, nor its picture", (await page.getByTestId("team-item-gone").count()) === 1 && (await page.evaluate((u) => fetch(u).then((x) => x.status), drawnAt)) === 404);
    store.entity_links.push(link("user_documents", DOC, 51));
    become("admin"); people.admin.user_metadata.team_owner_id = people.owner.id;
    await page.goto(`${origin}/dashboard/team?item=${put.id}&thing=${encodeURIComponent(`document:${DOC}`)}`, { waitUntil: "networkidle" });
    await p.press("team-copy");
    await until(() => store.user_documents.some((d) => d.user_id === people.admin.id), 15_000);
    check("one thing of it may be made one's own", store.user_documents.some((d) => d.user_id === people.admin.id && d.title === "Προσφορά catering"));
    // Maria leaves.
    become("owner");
    await page.goto(`${origin}/dashboard/team`, { waitUntil: "networkidle" });
    const went = await page.evaluate((m) => fetch("/api/team/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ memberId: m }) }).then((x) => x.status), id(22));
    const stayed = store.projects.find((x) => x.user_id === people.owner.id), inIt = store.entity_links.filter((l) => l.target_id === stayed?.id);
    check("she leaves, and the project stays with the team, with what can be copied of it", went === 200 && stayed?.name === "Ο γάμος της Άννας" && store.team_items.find((i) => i.id === put.id)?.item_id === stayed.id && inIt.length === 2 && ["user_documents", "user_canvases"].every((t) => inIt.some((l) => l.source_table === t && store[t].find((d) => d.id === l.source_id)?.user_id === people.owner.id)) && store.projects.some((x) => x.user_id === people.member.id), [went, stayed, inIt]);

    console.log(`\n== ${tag}: one business for the team ==`);
    reset(); Object.assign(store, { business_profiles: [], chat_conversations: [], chat_messages: [], chat_memory: [] }); become("owner");
    await page.goto(`${origin}/dashboard/team`, { waitUntil: "networkidle" });
    check("with none written it says where to write it, and there is nothing to press", (await page.getByTestId("team-business").innerText()).includes(T.business.none) && (await page.getByTestId("team-business-share").count()) === 0);
    store.business_profiles.push({ user_id: people.owner.id, profile: { name: "Φούρνος η Κανέλα", tone: "ζεστά και απλά" }, team_shared: false, card_slug: null, card_published: false });
    await page.reload({ waitUntil: "networkidle" });
    await p.press("team-business-share");
    await until(() => store.business_profiles[0].team_shared === true);
    await until(async () => page.getByTestId("team-business-share").isChecked());
    await p.shot(`team-business-${tag}`);
    check("whoever has the team says it once", store.business_profiles[0].team_shared === true && (await p.sideways()) <= 0);
    // As it is written in their account when they come in (lib/team/accept-pending-invite.ts): the proxy reads it before the page does.
    people.member.user_metadata.team_owner_id = people.owner.id; become("member");
    const none = await page.evaluate(async () => { const r = await fetch("/api/team/space", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ business: false }) }); return { status: r.status }; });
    await page.goto(`${origin}/dashboard/team`, { waitUntil: "networkidle" });
    check("a member reads whose it is and cannot change it", none.status === 403 && (await page.getByTestId("team-business").innerText()).includes("Φούρνος η Κανέλα") && (await page.getByTestId("team-business-share").count()) === 0 && store.business_profiles[0].team_shared === true);
    const answered = await page.evaluate(async () => { const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Γράψε μου μια πρόταση για τη βιτρίνα" }) }); return `${r.status} ${(await r.text()).slice(0, 300)}`; });
    check("and the tools know it: Chat is told the business, by its name and tone", app.model.some((b) => JSON.stringify(b.system ?? "").includes("Φούρνος η Κανέλα") && JSON.stringify(b.system).includes("ζεστά και απλά")), [app.model.length, answered]);
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== the switch closed ==");
  reset(); become("owner"); app.setFlags({ "team-space": "off" });
  const p = await app.open(origin, DESKTOP);
  await until(async () => { await p.page.goto(`${origin}/dashboard/team`, { waitUntil: "networkidle" }); return (await p.page.getByTestId("team-space").count()) === 0; }, 90_000);
  check("the page is the list of people that it was", (await p.page.getByTestId("team-space").count()) === 0 && (await p.page.locator("body").innerText()).includes(people.member.email));
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1200));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
