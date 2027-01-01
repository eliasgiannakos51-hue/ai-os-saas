/*
 * HELPERS OF ONE'S OWN, IN THE BUILT APP (docs/MASTER.md, Part 18 §4.6; the switch "own-helpers").
 *
 * Run: node scripts/tests/own-helpers.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/own-helpers.prodtest.mjs
 *
 * On a computer and on a phone: a ready one is opened, changed and saved, with a document and a line
 * that carries a password; it is talked to from its own question; the second message, and the page
 * opened again, still know who it is with; a new talk is a plain one; deleted, its talk stays. The model is
 * answered on this machine: how well it follows what it was told is not tested here.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).helpers, ME = MOCK_USER.id, DOC = "a0000000-0000-4000-8000-000000000051", AT = "2026-12-30T10:00:00Z";
const fresh = () => ({ user_helpers: [], chat_conversations: [], chat_messages: [], chat_memory: [], ai_presentations: [], user_sheets: [], user_files: [], work_versions: [],
  user_documents: [{ id: DOC, user_id: ME, title: "Τιμές δωματίων", content: { html: "<h1>Τιμές</h1><p>Δίκλινο 61 € με πρωινό</p>" }, created_at: AT, updated_at: AT, status: "done" }, { id: DOC.replace("51", "52"), user_id: ME, title: "Άσχετο", content: { html: "<p>Κάτι άσχετο 999</p>" }, created_at: AT, updated_at: AT, status: "done" }] });
const store = fresh(), asked = [];
const app = await startStage({
  store,
  answer: (body) => { if (!body.stream) return { text: "[]" }; asked.push({ system: JSON.stringify(body.system ?? ""), said: JSON.stringify(body.messages?.at(-1) ?? "") }); return { text: "Καλησπέρα! Για ποια ημέρα και για πόσα άτομα;" }; },
  defaults: { chat_conversations: { title: null, pinned_at: null, project_id: null, helper_id: null }, chat_messages: { attachments: null, provenance: null, rating: null }, user_helpers: { asks: [], knows: [] } },
});

try {
  app.setFlags({ "own-helpers": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, field = page.locator("form textarea").last();
    Object.assign(store, fresh()); asked.length = 0;

    console.log(`\n== ${tag}: one is made ==`);
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    if (!(await page.getByTestId("chat-helpers").isVisible().catch(() => false))) await p.press("chat-column-toggle");
    await p.press("chat-helpers");
    await page.getByTestId("helper-new").waitFor({ timeout: 15_000 });
    check("from the foot of the talks, with nothing made yet and three to begin from", (await page.getByTestId("helper").count()) === 0 && (await page.getByTestId("helper-idea").count()) === 3 && (await page.locator("h1").innerText()) === T.title);
    await p.press(page.getByTestId("helper-idea").nth(1));
    check("a ready one is written in the sheet, and nothing is kept yet", (await page.getByTestId("helper-name").inputValue()) === T.ideas.bookings.name && (await page.getByTestId("helper-does").inputValue()) === T.ideas.bookings.does && store.user_helpers.length === 0);
    await page.getByTestId("helper-does").fill(`${T.ideas.bookings.does}\nΟ κωδικός μου είναι hunter2345!\nΜιλάς στον ενικό.`);
    await p.press(page.getByTestId("helper-knows").first());
    await p.shot(`helpers-${tag}-sheet`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.press("helper-save");
    await page.getByTestId("helper").waitFor({ timeout: 10_000 });
    check("kept with its document, and without the line that had a password", store.user_helpers.length === 1 && store.user_helpers[0].does.endsWith("Μιλάς στον ενικό.") && !store.user_helpers[0].does.includes("hunter") && store.user_helpers[0].knows.join() === DOC, store.user_helpers);
    check("and it says that a line was not kept", Boolean(await until(async () => (await page.locator("body").innerText()).includes("δεν αποθηκεύτηκε"), 5_000)));

    console.log(`\n== ${tag}: a talk with it ==`);
    await p.press("helper-talk");
    await page.getByTestId("helper-asks").waitFor({ timeout: 15_000 });
    check("Chat opens as it: its name and its questions", (await page.getByTestId("helper-opening").locator("h1").innerText()) === T.ideas.bookings.name && (await page.getByTestId("helper-asks").locator("button").count()) === 2);
    await p.shot(`helpers-${tag}-open`);
    await p.press(page.getByTestId("helper-asks").locator("button").first());
    check("a question that ends with «:» waits in the field for the rest", (await field.inputValue()).startsWith(T.ideas.bookings.a) && asked.length === 0);
    await field.fill("");
    await p.press(page.getByTestId("helper-asks").locator("button").nth(1));
    await until(() => store.chat_messages.length >= 2, 15_000);
    check("its job and its one document go with the question, as data", asked.length === 1 && asked[0].system.includes("Μιλάς στον ενικό.") && asked[0].system.includes("Δίκλινο 61 €") && !asked[0].system.includes("999") && asked[0].said.includes(T.ideas.bookings.b), asked[0]?.system.slice(-700));
    check("the talk is written down as its own", store.chat_conversations.length === 1 && store.chat_conversations[0].helper_id === store.user_helpers[0].id);
    await page.waitForTimeout(600);
    await field.fill("Πόσο κοστίζει;");
    await field.press("Enter");
    await until(() => asked.length === 2, 15_000);
    check("the second message goes to it too, and no article of ours answers", asked.length === 2 && asked[1].system.includes("Μιλάς στον ενικό."));
    await page.goto(`${origin}/dashboard/chat?c=${store.chat_conversations[0].id}`, { waitUntil: "networkidle" });
    check("opened again, it still says who it is with", (await page.getByTestId("chat-helper").getAttribute("title")).includes(T.ideas.bookings.name));
    await p.shot(`helpers-${tag}-talk`);
    await p.press("chat-new-conversation");
    await field.fill("Γράψε μου ένα ποίημα για τη βροχή");
    await field.press("Enter");
    await until(() => asked.length === 3, 15_000);
    check("a new talk is a plain one", asked.length === 3 && !asked[2].system.includes("Μιλάς στον ενικό.") && store.chat_conversations.at(-1).helper_id === null);

    console.log(`\n== ${tag}: changed and gone ==`);
    await page.goto(`${origin}/dashboard/helpers`, { waitUntil: "networkidle" });
    await p.press("helper-edit");
    await page.getByTestId("helper-name").fill("Η ρεσεψιόν");
    await p.press("helper-save");
    await until(() => store.user_helpers[0]?.name === "Η ρεσεψιόν", 8_000);
    check("changed where it stands, not made twice", store.user_helpers.length === 1 && (await page.getByTestId("helper").locator("h2").innerText()) === "Η ρεσεψιόν");
    await p.press("helper-remove");
    const still = store.user_helpers.length;
    await p.press("helper-remove");
    await until(() => store.user_helpers.length === 0, 8_000);
    check("it goes at the second press, and its talks stay", still === 1 && store.user_helpers.length === 0 && store.chat_conversations.length === 2);
    app.setFlags({ "own-helpers": "off" });
    await page.goto(`${origin}/dashboard/helpers`, { waitUntil: "networkidle" });
    const shut = (await page.getByTestId("helper-new").count()) === 0;
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    check("with the switch closed there is no page and no way to it", shut && (await page.getByTestId("chat-helpers").count()) === 0);
    check("no error on the page", p.errors.filter((e) => !/404/.test(String(e))).length === 0, p.errors);
    app.setFlags({ "own-helpers": "staff" });
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
