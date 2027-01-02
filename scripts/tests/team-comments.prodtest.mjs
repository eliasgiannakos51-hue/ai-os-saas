/*
 * A TEAM'S COMMENTS, IN THE BUILT APP (docs/QUEUE.md CO51.2 and CO51.3; the switch "team-space").
 *
 * Run: node scripts/tests/team-comments.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/team-comments.prodtest.mjs
 *
 * Three people, one after the other in the same browser, on a computer and on a phone: one writes on a section and names another,
 * who hears of it, answers and settles it; the first answers again and it opens; whoever only looks reads and writes
 * nothing; the section goes, and what was said of it does not.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).teamTalk, /** Of whoever has said no language. */ EN = JSON.parse(readFileSync("messages/en.json", "utf8")).teamTalk, at = "2027-01-01T09:00:00Z", id = (n) => `a0000000-0000-4000-8000-0000000000${n}`;
const person = (n, name, more = {}) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, email: `${n}@example.com`, user_metadata: { display_name: name, subscription_tier: "free", ...more } });
const people = { owner: person("01", "Νίκος", { subscription_tier: "professional", stripe_subscription_id: "sub_1", seat_count: 5 }), member: person("03", "Μαρία", { team_owner_id: "00000000-0000-4000-8000-000000000001", subscription_tier: "professional" }), viewer: person("04", "Βασίλης", { team_owner_id: "00000000-0000-4000-8000-000000000001", preferred_locale: "el" }), stranger: person("05", "Πέτρος") };
const become = (who) => Object.assign(MOCK_USER, { id: people[who].id, email: people[who].email, user_metadata: people[who].user_metadata });
const DOC = id(11), ITEM = id(31), words = (price) => `<h1>Τιμή</h1><p>Μπουφές ${price} €</p><h1>Όροι</h1><p>Προκαταβολή 30%</p>`;
const fresh = () => ({
  team_members: [["member", 22], ["viewer", 23]].map(([who, n]) => ({ id: id(n), owner_id: people.owner.id, member_email: people[who].email, member_user_id: people[who].id, access: who, status: "active", role: "member", invited_at: at, joined_at: at })),
  team_items: [{ id: ITEM, owner_id: people.owner.id, shared_by: people.owner.id, kind: "document", item_id: DOC, title: "Προσφορά catering", created_at: at }],
  team_comments: [], team_invite_links: [], team_log: [], user_notifications: [], client_links: [], client_comments: [], work_versions: [], user_files: [],
  user_documents: [{ id: DOC, user_id: people.owner.id, title: "Προσφορά catering", content: { html: words("2.400") }, created_at: at, updated_at: at }],
});
const store = fresh(), asked = [];
/** The writer: the section that was asked about, with what was asked in it. */
const writer = (body) => { if (!(body.tools ?? []).some((t) => t.name === "write_document")) return { text: "NONE" }; asked.push(body); return { tool: "write_document", input: { title: "Προσφορά catering", blocks: [{ kind: "heading", level: 1, text: "Τιμή" }, { kind: "paragraph", text: "Μπουφές 2.400 €, με τον ΦΠΑ μέσα." }] } }; };
const app = await startStage({
  store, answer: writer, defaults: { team_comments: { done_at: null, done_by: null, proposal: null, proposal_state: null }, team_log: { at } },
  handle: ({ req, url, json }) => { const who = url.pathname.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1]; if (!who || req.method !== "GET") return false; const p = Object.values(people).find((x) => x.id === who); return json(p ? 200 : 404, p ? { ...MOCK_USER, ...p } : { msg: "User not found" }), true; },
});

try {
  app.setFlags({ "team-space": "everyone" });
  become("owner");
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, threads = page.getByTestId("team-thread"), here = `${origin}/dashboard/team?item=${ITEM}`;
    Object.assign(store, fresh());
    const ask = (method, body) => page.evaluate(async ([m, b]) => (await fetch("/api/team/comments", { method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })).status, [method, body]);
    console.log(`\n== ${tag}: one writes ==`);
    become("member");
    await page.goto(here, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    const price = page.getByTestId("team-part").first();
    await p.press(price.getByTestId("team-comment-write"));
    check("the others are there to be named, and not oneself", JSON.stringify((await page.getByTestId("team-name").allInnerTexts()).sort()) === JSON.stringify(["@Ionexa", "@Βασίλης", "@Νίκος"]));
    await page.getByTestId("team-comment-words").fill("Δεν είναι πολλά;");
    await p.press(page.getByTestId("team-name").filter({ hasText: "Βασίλης" }));
    await p.press("team-comment-send");
    await threads.first().waitFor({ timeout: 15_000 });
    const made = store.team_comments[0];
    check("kept on its section, signed by who wrote it", made?.part_name === "Τιμή" && made.author === "Μαρία" && made.user_id === people.member.id && made.body === "Δεν είναι πολλά; @Βασίλης" && (await price.getByTestId("team-thread").count()) === 1, made);
    const bells = store.user_notifications.map((b) => [b.user_id, b.title]);
    check("whoever put it there hears of it, and whoever was named hears that they were: each in the language they use", bells.length === 2 && bells.some(([who, t]) => who === people.viewer.id && t === "Μαρία: σε ανέφερε στο «Προσφορά catering»") && bells.some(([who, t]) => who === people.owner.id && t === EN.bell.wrote.replace("{who}", "Μαρία").replace("{what}", "Προσφορά catering")), bells);
    await p.shot(`team-comment-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: another answers and settles ==`);
    become("owner");
    await page.goto(here, { waitUntil: "networkidle" });
    await threads.first().waitFor({ timeout: 15_000 });
    await p.press("team-answer");
    await page.getByTestId("team-comment-words").fill("Ρίχνω 100.");
    await p.press("team-comment-send");
    await until(async () => (await threads.first().getByTestId("team-comment").count()) === 2);
    check("the answer stands under it", store.team_comments[1]?.reply_to === made.id && store.team_comments[1].part === made.part && store.user_notifications.at(-1).user_id === people.member.id);
    await p.press("team-settle");
    await until(async () => (await threads.first().getAttribute("data-done")) === "true");
    check("settled at once under one's own name", (await page.getByTestId("team-settled").innerText()) === T.settledBy.replace("{name}", "Νίκος"));
    await page.reload({ waitUntil: "networkidle" });
    check("settled, and by whom", store.team_comments[0].done_by === "Νίκος" && (await page.getByTestId("team-settled").innerText()) === T.settledBy.replace("{name}", "Νίκος"));
    await p.shot(`team-comment-settled-${tag}`);
    become("member");
    await page.goto(here, { waitUntil: "networkidle" });
    await p.press("team-answer");
    await page.getByTestId("team-comment-words").fill("Και πάλι.");
    await p.press("team-comment-send");
    await until(async () => (await threads.first().getAttribute("data-done")) === "false");
    check("a new answer opens it again", store.team_comments[0].done_at === null && (await threads.first().getAttribute("data-done")) === "false");

    console.log(`\n== ${tag}: whoever only looks, whoever is not in it, and a section that goes ==`);
    become("viewer");
    await page.goto(here, { waitUntil: "networkidle" });
    check("reads everything and has nothing to press", (await page.getByTestId("team-comment").count()) === 3 && (await page.getByTestId("team-comment-write").count()) === 0 && (await page.getByTestId("team-answer").count()) === 0 && (await page.getByTestId("team-comment-back").count()) === 0);
    const n = store.team_comments.length, tries = [await ask("POST", { item: ITEM, part: "", body: "εγώ" }), await ask("PATCH", { id: made.id, done: true }), await ask("DELETE", { id: made.id })];
    become("stranger");
    const outside = [await ask("POST", { item: ITEM, part: "", body: "εγώ" }), await ask("PATCH", { id: made.id, done: true }), await ask("DELETE", { id: made.id })];
    become("member");
    const notTheirs = await ask("DELETE", { id: store.team_comments[1].id });
    check("and the routes say the same", tries.join() === "403,403,403" && outside.join() === "404,404,404" && notTheirs === 404 && store.team_comments.length === n && store.team_comments[0].done_at === null, [tries, outside, notTheirs]);
    store.user_documents[0].content.html = "<h1>Όροι</h1><p>Προκαταβολή 30%</p>";
    await page.goto(here, { waitUntil: "networkidle" });
    const whole = page.locator('[data-testid="team-comments"][data-part=""]'), stands = await threads.count();
    check("the section went: what was said of it stands with the whole, says what it was about, and not beside the one that took its place", stands === 1 && (await whole.innerText()).includes("Δεν είναι πολλά;") && (await whole.innerText()).includes(T.wasOn.replace("{part}", "Τιμή")) && !(await page.getByTestId("team-part").first().innerText()).includes("Δεν είναι πολλά;"), await whole.innerText());
    await p.press(page.getByTestId("team-comment-back").first());
    await until(() => store.team_comments.length === 0);
    check("one's own word is taken back, and the answers under it go too", store.team_comments.length === 0 && (await threads.count()) === 0);

    console.log(`\n== ${tag}: «@Ionexa» writes a proposal ==`);
    Object.assign(store, fresh()); asked.length = 0;
    const box = page.getByTestId("team-proposal"), was = words("2.400"), ring = () => store.user_notifications.map((b) => [b.user_id, b.title]), now = () => store.user_documents[0].content.html;
    /** One comment that asks for it, on the first section, until what was written is there. */
    const wish = async (said) => {
      become("member");
      await page.goto(here, { waitUntil: "networkidle" });
      await p.press(page.getByTestId("team-part").first().getByTestId("team-comment-write"));
      await p.press(page.getByTestId("team-name").filter({ hasText: "Ionexa" }));
      await page.getByTestId("team-comment-words").pressSequentially(said);
      const price = await page.getByTestId("team-proposal-price").innerText();
      await p.shot(`team-proposal-asked-${tag}`);
      await p.press("team-comment-send");
      await until(async () => (await box.last().getAttribute("data-state")) === "open", 40_000);
      return price;
    };
    const settledBefore = app.ledger.settled.length, price1 = await wish("πες ότι είναι με ΦΠΑ");
    check("the price, and that nothing changes by itself, before it is sent", /credits/.test(price1) && price1.includes(T.proposal.hint), price1);
    check("the section is written again under the words, whoever has the document decides, and the document is as it was", (await box.innerText()).includes("με τον ΦΠΑ μέσα") && (await box.innerText()).includes(T.proposal.waits.replace("{name}", "Νίκος")) && (await page.getByTestId("team-proposal-use").count()) === 0 && now() === was && /ΦΠΑ/.test(JSON.stringify(asked[0].messages)) && app.ledger.settled.length === settledBefore + 1, [await box.innerText(), asked.length]);
    check("...and hears that it waits", ring().some(([who, t]) => who === people.owner.id && t === EN.bell.proposed.replace("{who}", "Μαρία").replace("{what}", "Προσφορά catering")), ring());
    await p.shot(`team-proposal-${tag}`);
    check("as wide as the screen, and as big as a finger", (await p.sideways()) <= 0 && (await page.getByTestId("team-proposal-leave").boundingBox()).height >= 44);
    const PROPOSAL = (method, body) => page.evaluate(async ([m, b]) => (await fetch("/api/team/comments/proposal", { method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })).status, [method, body]), asker = store.team_comments[0].id;
    const member = await PROPOSAL("PATCH", { item: ITEM, id: asker, use: true }), again = await PROPOSAL("POST", { item: ITEM, id: asker });
    become("viewer"); const looks = [await PROPOSAL("POST", { item: ITEM, id: asker }), await PROPOSAL("PATCH", { item: ITEM, id: asker, use: false })];
    become("stranger"); const out = await PROPOSAL("PATCH", { item: ITEM, id: asker, use: true });
    check("nobody else puts it in, and it is written once", member === 403 && again === 409 && looks.join() === "403,403" && out === 404 && now() === was, [member, again, looks, out]);
    become("owner");
    await page.goto(here, { waitUntil: "networkidle" });
    await p.press("team-proposal-use");
    await until(async () => (await box.getAttribute("data-state")) === "used", 20_000);
    await until(async () => (await page.getByTestId("team-part").first().innerText()).includes("με τον ΦΠΑ μέσα"));
    check("put in: that section alone changed, what it was is a version, and the thread is settled", now() === "<h1>Τιμή</h1><p>Μπουφές 2.400 €, με τον ΦΠΑ μέσα.</p><h1>Όροι</h1><p>Προκαταβολή 30%</p>" && store.work_versions.length === 1 && store.work_versions[0].content.html === was && Boolean(store.team_comments[0].done_at) && (await threads.first().getAttribute("data-done")) === "true", now());
    check("...and whoever asked hears of it", ring().some(([who, t]) => who === people.member.id && t === EN.bell.used.replace("{who}", "Νίκος").replace("{what}", "Προσφορά catering")), ring());
    await p.shot(`team-proposal-used-${tag}`);
    Object.assign(store, fresh());
    await wish("πες το πιο απλά");
    store.user_documents[0].content.html = words("2.600");
    become("owner");
    await page.goto(here, { waitUntil: "networkidle" });
    await p.press("team-proposal-use");
    await page.getByTestId("team-proposal-said").waitFor({ timeout: 15_000 });
    check("a section that changed since is not written over, and it says so", (await page.getByTestId("team-proposal-said").innerText()) === T.proposal.changed && now() === words("2.600"));
    await p.press("team-proposal-leave");
    await until(async () => (await box.getAttribute("data-state")) === "left");
    check("left, and nothing changed", store.team_comments[0].proposal_state === "left" && now() === words("2.600"));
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
