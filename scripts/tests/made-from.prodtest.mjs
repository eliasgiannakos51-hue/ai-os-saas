/*
 * WHERE EVERYTHING CAME FROM, IN THE BUILT APP (docs/QUEUE.md Β.1; the switch "made-from").
 *
 * Run: node scripts/tests/made-from.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/made-from.prodtest.mjs
 *
 * On a computer and on a phone: a document is sent from My Stuff to Slides and the presentation knows where it came from; each of the two shows the other and opens it; the
 * document is changed after that, and the presentation says so and can be made again from what it says now; with the switch closed nothing of it is there.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).library, ME = MOCK_USER.id, DOC = "a0000000-0000-4000-8000-000000000061", DECK = "a0000000-0000-4000-8000-000000000062", at = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const deck = { version: 1, locale: "el", slides: [{ layout: "title", title: "Καλοκαίρι στον φούρνο", bullets: ["Ιούλιος"] }] };
const store = {};
const fresh = () => Object.assign(store, {
  user_documents: [{ id: DOC, user_id: ME, title: "Σχέδιο καλοκαιριού", content: { html: "<h1>Σχέδιο</h1><p>Ανοίγουμε στις έξι το πρωί όλο τον Ιούλιο.</p>", locale: "el" }, status: "done", created_at: at(3), updated_at: at(3) }],
  ai_presentations: [{ id: DECK, user_id: ME, title: "Παρουσίαση καλοκαιριού", description: "", error: null, slides: deck, source: "generated", slide_count: 1, created_at: at(2), updated_at: at(2) }],
  entity_links: [], user_files: [], user_sheets: [], work_versions: [], my_stuff_sessions: [], projects: [], generated_images: [], generated_posts: [], research_reports: [], meetings: [], user_websites: [], footage_projects: [], footage_takes: [], code_sessions: [], user_translations: [], chat_conversations: [], chat_messages: [], data_analyses: [], user_apps: [], user_games: [], finance_entries: [], leads: [], trades: [], project_flows: [], user_agents: [], user_canvases: [],
});
fresh();
const app = await startStage({ store, answer: () => ({ text: "Εντάξει." }), defaults: { entity_links: {}, my_stuff_sessions: { turns: [] } } });

try {
  const on = { "stuff-stage": "staff", "made-from": "staff", "document-stage": "staff", "slides-stage": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    fresh();
    const row = (name) => page.getByTestId("stuff-item").filter({ hasText: name }), stuff = async (name) => { await page.goto(`${origin}/dashboard/my-stuff`, { waitUntil: "networkidle" }); await p.press(row(name)); await page.getByTestId("stuff-facts").waitFor({ timeout: 15_000 }); await page.waitForTimeout(600); };

    console.log(`\n== ${tag}: one made from the other ==`);
    await page.goto(`${origin}/dashboard/my-stuff`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    const tied = await page.evaluate(async ([made, from]) => (await fetch("/api/origin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ made, from }) })).status, [`slides:${DECK}`, `document:${DOC}`]);
    check("the line between them is kept, for its person", tied === 200 && store.entity_links.length === 1 && store.entity_links[0].user_id === ME && store.entity_links[0].relationship_type === "made_from", { tied, links: store.entity_links });
    await stuff("Παρουσίαση καλοκαιριού");
    const from = page.getByTestId("stuff-made-from").first();
    check("the presentation says what it was made from", (await from.count()) === 1 && (await from.innerText()).includes("Σχέδιο καλοκαιριού"), await page.getByTestId("stuff-panel").innerText());
    check("...and nothing is said of a change, since there was none", (await page.getByTestId("stuff-origin-changed").count()) === 0);
    await p.shot(`from-${tag}-deck`);
    await stuff("Σχέδιο καλοκαιριού");
    check("the document says what was made from it", (await page.getByTestId("stuff-panel").innerText()).includes("Παρουσίαση καλοκαιριού"));
    check("as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: changed after that ==`);
    store.user_documents[0].updated_at = new Date().toISOString();
    store.entity_links[0].created_at = at(1);
    await stuff("Παρουσίαση καλοκαιριού");
    check("the presentation says that the first one was changed", (await page.getByTestId("stuff-origin-changed").count()) === 1, await page.getByTestId("stuff-panel").innerText());
    await p.shot(`from-${tag}-changed`);
    await p.press("stuff-make-again");
    await until(() => page.url().includes("/presentations") || page.url().includes("/slides"), 15_000);
    await page.waitForLoadState("networkidle");
    const field = page.getByTestId("composer-field").or(page.locator("form textarea")).last();
    check("one press takes the words as they are now to the tool that makes it again", (await until(async () => (await field.inputValue().catch(() => "")).includes("Ανοίγουμε στις έξι"), 10_000)) || (await page.locator("body").innerText()).includes("Σχέδιο καλοκαιριού"), page.url());
    await p.shot(`from-${tag}-again`);

    app.setFlags({ "stuff-stage": "staff", "document-stage": "staff", "slides-stage": "staff", "made-from": "off" });
    await stuff("Παρουσίαση καλοκαιριού");
    check("with the switch closed nothing of it is there", (await page.getByTestId("stuff-made-from").count()) === 0 && (await page.getByTestId("stuff-origin-changed").count()) === 0);
    app.setFlags(on);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
