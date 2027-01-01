/*
 * A TALK THAT IS KEPT NOWHERE, IN THE BUILT APP (docs/QUEUE.md PAR-10; the switch "private-chat").
 *
 * Run: node scripts/tests/private-chat.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/private-chat.prodtest.mjs
 *
 * On a computer and on a phone: opened from the list of conversations, two questions, the second answered with
 * the first in mind; then every table, the browser's storage and the address are searched for what was said.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).privateChat, ME = MOCK_USER.id, SECRET = "Σκορδαλιά Ζαφειρίου", at = new Date().toISOString();
const fresh = () => ({ chat_conversations: [{ id: "f1000000-0000-4000-8000-000000000001", user_id: ME, title: "Παλιά συνομιλία", is_pinned: false, created_at: at, updated_at: at }], chat_messages: [], chat_memory: [], credit_usage: [] });
const store = fresh(), asked = [];
let answer = "**Άκουσέ τον** πρώτα.\n\n- Πες τι άλλαξε\n- Πες τι ζητάς";
const app = await startStage({ store, answer: (body) => { asked.push(body); return answer === null ? { status: 500 } : { text: answer }; } });

try {
  const on = { "private-chat": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, field = page.locator("textarea").first(), answers = page.getByTestId("private-answer");
    Object.assign(store, fresh()); app.setFlags(on); asked.length = 0;
    console.log(`\n== ${tag}: opened from the list ==`);
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    if (!(await page.getByTestId("chat-private").isVisible().catch(() => false))) await p.press("chat-column-toggle");
    await p.press("chat-private");
    await page.waitForURL(/private=1/, { timeout: 15_000 });
    await page.getByText(T.heading).first().waitFor({ timeout: 15_000 });
    check("what is kept and what is not, before the first word", (await page.locator("body").innerText()).includes(T.why));
    await p.shot(`private-chat-start-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    const say = async (words, many) => { await field.fill(words); await field.press("Enter"); await until(async () => (await answers.count()) === many, 15_000); };
    await say(`Ο ${SECRET} μου χρωστά λεφτά. Τι του λέω;`, 1);
    check("answered, and the answer is drawn as Chat draws one", (await answers.first().locator("strong").innerText()) === "Άκουσέ τον" && (await answers.first().locator("li").count()) === 2);
    const settled = app.ledger.settled.length;
    await say("Και αν δεν απαντήσει;", 2);
    const sent = asked.at(-1).messages.map((m) => `${m.role}:${typeof m.content === "string" ? m.content : m.content.map((b) => b.text).join("")}`).join("|");
    check("the second question goes with what was said before it", sent.includes(SECRET) && /Άκουσέ τον/.test(sent) && sent.trim().endsWith("Και αν δεν απαντήσει;"), sent);
    check("and is charged once", app.ledger.settled.length === settled + 1);
    await p.shot(`private-chat-${tag}`);

    console.log(`\n== ${tag}: nothing of it is anywhere ==`);
    const everything = JSON.stringify(store) + JSON.stringify(app.ledger);
    check("in no table and in no charge", !everything.includes("Ζαφειρίου") && !everything.includes("δεν απαντήσει") && !everything.includes("Άκουσέ") && store.chat_conversations.length === 1 && store.chat_messages.length === 0, Object.entries(store).filter(([, rows]) => JSON.stringify(rows).includes("Ζαφειρίου")).map(([k]) => k));
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]));
    check("not in the browser's storage and not in the address", !kept.includes("Ζαφειρίου") && !decodeURIComponent(kept.replace(/%(?![0-9a-f]{2})/gi, "")).includes("Ζαφειρίου"), kept.slice(0, 400));
    answer = null;
    await field.fill("Άλλο ένα"); await field.press("Enter");
    check("an answer that did not come says so", Boolean(await until(async () => (await page.getByText(T.failed).count()) > 0, 20_000)));
    answer = "Εντάξει.";
    await say("Ξανά", 3);
    check("and what went wrong is not sent as something that was said", !JSON.stringify(asked.at(-1).messages).includes(T.failed));
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText(T.heading).first().waitFor({ timeout: 15_000 });
    check("the page again, and it is gone", (await answers.count()) === 0 && !(await page.locator("body").innerText()).includes("Ζαφειρίου"));
    await say("Γεια", 1);
    await p.press("private-again");
    check("cleared with one press too", Boolean(await until(async () => (await answers.count()) === 0, 5_000)) && (await page.getByText(T.heading).count()) > 0);

    app.setFlags({ "private-chat": "off" });
    await page.goto(`${origin}/dashboard/chat?private=1`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    check("closed, it is the Chat as it was, and the address answers nothing", (await page.getByText(T.heading).count()) === 0 && (await page.request.post(`${origin}/api/chat/private`, { data: { talk: [{ role: "user", text: "α" }] } })).status() === 404);
    const noise = p.errors.filter((e) => !/404|503/.test(String(e)));
    check("no error on the page", noise.length === 0, noise);
    await p.context.close();
    answer = "**Άκουσέ τον** πρώτα.\n\n- Πες τι άλλαξε\n- Πες τι ζητάς";
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
