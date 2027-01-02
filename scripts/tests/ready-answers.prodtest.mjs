/*
 * READY ANSWERS, IN THE BUILT APP (docs/BUILD-SPECS.md 2.14, the personal space; the switch "ready-answers").
 *
 * Run: node scripts/tests/ready-answers.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/ready-answers.prodtest.mjs
 *
 * On a computer and on a phone: a question is asked and paid; the same one in a new talk is answered with no model, for a quarter, and says so; «Ξαναρώτα» asks the model
 * and is paid whole; the same words in the middle of a talk, and a question about today, go to the model; a thumb down takes it away; and the owner sees the numbers and
 * empties all of it. How good an answer is, is not tested here: the model is answered on this machine.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard, ME = MOCK_USER.id, Q = "Τι είναι η φωτοσύνθεση;";
const store = { chat_conversations: [], chat_messages: [], chat_memory: [], ready_answers: [], ready_counts: [], user_helpers: [], user_files: [], user_documents: [], user_sheets: [], ai_presentations: [], work_versions: [], offered_templates: [] };
let asked = 0;
const count = (o) => { const day = (store.ready_counts[0] ??= { day: new Date().toISOString().slice(0, 10), given: 0, credits: 0, saved_usd: 0, asked_again: 0, disliked: 0, kept: 0 }); for (const [k, v] of Object.entries(o)) day[k] += v; return true; };
const taken = [];
const app = await startStage({
  store,
  answer: (body) => { if (!body.stream) return { text: "[]" }; asked += 1; return { text: `Τα φυτά φτιάχνουν τροφή από το φως (${asked}).` }; },
  defaults: { chat_conversations: { title: null, pinned_at: null, project_id: null, helper_id: null }, chat_messages: { attachments: null, provenance: null, rating: null } },
  rpc: {
    consume_free_chat: () => false,
    ready_hit: (a) => count({ given: 1, credits: a.p_credits, saved_usd: Number(store.ready_answers.find((r) => r.id === a.p_id)?.cost_usd ?? 0) }),
    ready_count: (a) => count({ asked_again: a.p_again, disliked: a.p_disliked, kept: a.p_kept }),
    deduct_credits_atomic: (a) => { taken.push(a.p_amount); app.credits[0].credits_remaining -= a.p_amount; return [{ ok: true, remaining: app.credits[0].credits_remaining }]; },
  },
  metadata: { subscription_tier: "professional" },
});

try {
  app.setFlags({ "ready-answers": "staff", "chat-attachments": "staff", "chat-stage": "staff" });
  const origin = await app.start("staff"), owners = await app.start("owner");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, field = page.locator("form textarea").last();
    for (const k of ["chat_conversations", "chat_messages", "ready_answers", "ready_counts"]) store[k].length = 0;
    asked = 0; taken.length = 0; app.ledger.settled.length = 0;
    const ask = async (text, answers) => { await field.fill(text); await field.press("Enter"); return until(() => store.chat_messages.filter((m) => m.role === "assistant").length >= answers, 20_000); };
    const fresh = () => page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });

    console.log(`\n== ${tag}: the same question ==`);
    await fresh();
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await ask(Q, 1);
    await until(() => store.ready_answers.length === 1, 10_000);
    const whole = Number(app.ledger.settled.at(-1)?.p_credits_to_charge), kept = store.ready_answers[0];
    check("asked once: the model answers, it is paid whole, and it is kept for its person", asked === 1 && whole > 0 && kept?.user_id === ME && kept.credits === whole && (await page.getByTestId("ready-answer").count()) === 0, { asked, whole, kept });
    check("what was asked is not kept as it was asked", /^[0-9a-f]{64}$/.test(kept?.key ?? "") && !JSON.stringify(kept).includes("είναι η φωτοσύνθεση"));
    await fresh();
    await ask("  τι ειναι η ΦΩΤΟΣΥΝΘΕΣΗ", 2);
    await page.getByTestId("ready-answer").waitFor({ timeout: 10_000 });
    const quarter = Math.max(1, Math.ceil(whole / 4)), line = (await page.getByTestId("ready-answer").innerText()).replace(/\s+/g, " ");
    check("asked again in a new talk: the same answer, no model, a quarter of it", asked === 1 && taken.join() === String(quarter) && (await page.locator("body").innerText()).includes("από το φως (1)"), { asked, taken, quarter });
    check("it says that it was ready, what it took, and what asking again takes", line.includes("Έτοιμη απάντηση") && line.includes(`Πήρε ${quarter} credit`) && line.includes(`Ξαναρώτα (${whole} credit`), line);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.shot(`ready-${tag}`);
    await page.goto(`${origin}/dashboard/chat?c=${store.chat_conversations.at(-1).id}`, { waitUntil: "networkidle" });
    await page.getByTestId("ready-answer").waitFor({ timeout: 10_000 }).catch(() => undefined);
    check("opened again it still says it", (await page.getByTestId("ready-answer").count()) === 1);

    console.log(`\n== ${tag}: asked again ==`);
    const settled = app.ledger.settled.length;
    await p.press("ready-again");
    await until(() => asked === 2 && store.chat_messages.filter((m) => m.role === "assistant").length === 3, 15_000);
    await until(() => store.ready_answers[0]?.answer.includes("(2)"), 8_000);
    check("the model is asked, and it is paid whole", asked === 2 && app.ledger.settled.length === settled + 1 && Number(app.ledger.settled.at(-1).p_credits_to_charge) >= whole && taken.length === 1);
    check("...in the same talk, and the new answer takes the place of the old one", store.chat_conversations.length === 2 && store.ready_answers.length === 1 && store.ready_answers[0].answer.includes("(2)") && store.ready_counts[0].asked_again === 1, store.ready_answers);
    await p.shot(`ready-${tag}-again`);
    await ask(Q, 4);
    check("the same words in the middle of a talk go to the model", asked === 3 && taken.length === 1);
    await fresh();
    await ask("Τι καιρό κάνει σήμερα;", 5);
    check("a question about today goes to the model, and is not kept", asked === 4 && store.ready_answers.length === 1);

    console.log(`\n== ${tag}: it did not please ==`);
    await fresh();
    await ask(Q, 6);
    await page.getByTestId("ready-answer").waitFor({ timeout: 10_000 });
    check("the newer one is given", asked === 4 && (await page.locator("body").innerText()).includes("(2)"));
    await p.press(page.getByTestId("answer-bad").last());
    await until(() => store.ready_answers.length === 0, 8_000);
    check("a thumb down takes it away", store.ready_answers.length === 0 && store.ready_counts[0].disliked === 1, store.ready_counts);
    await fresh();
    await ask(Q, 7);
    check("and the next time the model is asked", asked === 5);

    console.log(`\n== ${tag}: the owner ==`);
    const o = await app.open(owners, device);
    await o.page.goto(`${owners}/dashboard/system-health`, { waitUntil: "networkidle" });
    const numbers = (await o.page.getByTestId("ready-numbers").innerText()).replace(/\s+/g, " ");
    check("how many were given, what they saved, what was thought of them", numbers.includes(T.systemHealth.ready.given) && /2 \(/.test(numbers) && numbers.includes("$"), numbers);
    await o.page.getByTestId("ready-numbers").scrollIntoViewIfNeeded();
    await o.shot(`ready-${tag}-owner`);
    await o.press("ready-clear");
    const still = store.ready_answers.length;
    await o.press("ready-clear-yes");
    await until(() => store.ready_answers.length === 0, 8_000);
    check("all of them go at the second press", still === 1 && store.ready_answers.length === 0);
    await o.context.close();
    app.setFlags({ "ready-answers": "off", "chat-attachments": "staff", "chat-stage": "staff" });
    await fresh();
    await ask(Q, 8);
    check("with the switch closed it is as it was: asked, paid, and nothing kept", asked === 6 && store.ready_answers.length === 0);
    app.setFlags({ "ready-answers": "staff", "chat-attachments": "staff", "chat-stage": "staff" });
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
