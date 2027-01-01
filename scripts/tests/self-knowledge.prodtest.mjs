/*
 * CHAT ANSWERS ABOUT IONEXA FROM IONEXA'S OWN PAGES, IN THE BUILT APP (docs/QUEUE.md H41.2; the switch
 * "self-knowledge").
 *
 * Run: node scripts/tests/self-knowledge.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/self-knowledge.prodtest.mjs
 *
 * On a computer and on a phone, with the real articles read from their migrations: a question about
 * Ionexa takes its pages with it, and the address in the answer can be pressed; a question about the
 * person's own work takes nothing; one an article answers by itself asks no model; with the switch
 * closed all is as it was. The model is answered on this machine: what it makes of the pages is not
 * tested here.
 */
import { readFileSync, readdirSync } from "node:fs";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const TEXT = "'((?:[^']|'')*)'", un = (s) => s.replace(/''/g, "'");
const sql = readdirSync("supabase/migrations").filter((f) => /help_articles/.test(f)).map((f) => readFileSync(`supabase/migrations/${f}`, "utf8")).join("\n");
const help_articles = [...sql.matchAll(new RegExp(`\\(${TEXT},\\s*'(el|en)',\\s*${TEXT},\\s*${TEXT},\\s*${TEXT},\\s*(\\d+),\\s*true,\\s*array\\[([^\\]]*)\\]::text\\[\\],\\s*(?:${TEXT}|null)\\)`, "g"))]
  .map((m) => ({ slug: m[1], locale: m[2], title: un(m[3]), body: un(m[4]), category: m[5], order: Number(m[6]), published: true, triggers: [...m[7].matchAll(new RegExp(TEXT, "g"))].map((t) => un(t[1])), href: m[8] ?? null }));
const GMAIL = help_articles.find((a) => a.slug === "connect-gmail" && a.locale === "el");
const inJson = (text) => JSON.stringify(text.slice(0, 60)).slice(1, -1), ours = (system) => help_articles.some((a) => system.includes(inJson(a.body)));
const asked = [];
const store = { help_articles, chat_conversations: [], chat_messages: [], user_documents: [], user_sheets: [], ai_presentations: [], user_files: [] };
const app = await startStage({
  store,
  answer: (body) => {
    if (!body.stream) return { text: "[]" };
    asked.push(JSON.stringify(body.system ?? ""));
    return { text: ours(asked.at(-1)) ? `Ναι. Διαλέγεις εσύ τι διαβάζει.\n\n→ [${GMAIL.title}](${GMAIL.href})` : "Ορίστε το κείμενο." };
  },
  defaults: { chat_conversations: { title: null, pinned_at: null, project_id: null }, chat_messages: { attachments: null, provenance: null, rating: null } },
});

try {
  check(`the real articles are in the table (${help_articles.length})`, help_articles.length >= 54 && Boolean(GMAIL?.href));
  app.setFlags({ "self-knowledge": "staff", "fair-credits": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, field = page.locator("form textarea").last();
    const say = async (text) => { const was = asked.length; await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" }); await field.fill(text); await field.press("Enter"); await until(async () => asked.length > was || (await page.locator("main").innerText()).includes("→"), 15_000); await page.waitForTimeout(900); return asked.length - was; };
    Object.assign(store, { chat_conversations: [], chat_messages: [] }); asked.length = 0; app.setFlags({ "self-knowledge": "staff", "fair-credits": "staff" });

    console.log(`\n== ${tag}: a question about Ionexa ==`);
    check("it goes to the model with the pages that answer", (await say("Μπορώ να συνδέσω το Gmail μου στο Ionexa και να διαβάζει μόνο όσα θέλω;")) === 1 && asked[0].includes(inJson(GMAIL.body)), asked[0]?.slice(-900));
    const link = page.locator(`main a[href='${GMAIL.href}']`).filter({ hasText: GMAIL.title }).last();
    check("and the address in the answer opens where they are", (await link.count()) === 1 && (await link.getAttribute("target")) === null);
    await p.shot(`self-knowledge-${tag}`);
    check("nothing past the edge", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: and the rest ==`);
    const before = app.ledger.settled.length;
    check("their own work takes none of it", (await say("Γράψε μου ένα email για έναν πελάτη που ζητά επιστροφή χρημάτων")) === 1 && !ours(asked.at(-1)));
    const charged = app.ledger.settled.slice(before);
    check("and one thing is charged for one answer: the button under it, which nobody asked for, is on us", charged.filter((c) => Number(c.p_credits_to_charge) > 0).length === 1, charged);
    const settled = app.ledger.settled.length, title = [...GMAIL.triggers].sort((a, b) => b.length - a.length)[0];
    check("a question an article answers by itself asks no model and costs nothing", (await say(title)) === 0 && app.ledger.settled.slice(settled).every((x) => Number(x.p_credits_to_charge) === 0) && (await page.locator("main").innerText()).includes(GMAIL.body.slice(0, 40)), { title, asked: asked.length, settled: app.ledger.settled.slice(settled).map((x) => [x.p_credits_to_charge, x.p_feature ?? x.p_metadata]), said: (await page.locator("main").innerText()).slice(-500) });
    check("and its address can be pressed too", (await page.locator(`main a[href='${GMAIL.href}']`).filter({ hasText: GMAIL.title }).count()) >= 1);
    app.setFlags({ "self-knowledge": "off", "fair-credits": "staff" });
    check("with the switch closed nothing goes with the question", (await say("Μπορώ να συνδέσω το Gmail μου στο Ionexa και να διαβάζει μόνο όσα θέλω;")) === 1 && !ours(asked.at(-1)));
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
