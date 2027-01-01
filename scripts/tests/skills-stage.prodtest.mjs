/*
 * SKILLS, TAUGHT AND FOLLOWED, IN THE BUILT APP
 * (docs/QUEUE.md SK1, parts 2 to 7; the switch "skills-stage").
 *
 * Run: node scripts/tests/skills-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/skills-stage.prodtest.mjs
 *
 * The model is answered on this machine: what it is sent is read, and what it writes is given.
 * The rows, the credits and the links are the real ones.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.skills;
const asked = [];
const DRAFT = { name: "Προσφορά καφέ", whenUsed: "Όταν ζητάω προσφορά για καφέ.", steps: ["Ρώτα για ποιον είναι.", "Γράψε κιλά και τιμή, με ΦΠΑ.", "Μπες στο e-shop με κωδικό Lemoni77."] };
const answer = (body) => {
  const system = JSON.stringify(body.system ?? ""), last = JSON.stringify(body.messages?.at(-1) ?? "");
  asked.push({ system, last, tool: body.tool_choice?.name ?? null, stream: body.stream === true });
  if (body.tool_choice?.name === "skill") {
    if (/whenUsed/.test(last)) return { tool: "skill", input: { ...DRAFT, name: "Προσφορά", steps: ["Ρώτα για ποιον είναι.", "Γράψε κιλά και τιμή, με ΦΠΑ.", "Κλείσε με την ημερομηνία που λήγει."] } };
    return { tool: "skill", input: DRAFT };
  }
  if (!body.stream) return { text: "[]" };
  if (/ζήτησε με το όνομά της τη δεξιότητα 1/.test(system)) return { text: ["⟦δεξ", "ιότητα: 1", "⟧\n", "Για ποιον είναι", " η προσφορά;"], pause: 80 };
  if (/προσφορά για τον/i.test(last) && /ΔΕΞΙΟΤΗΤΕΣ/.test(system)) return { text: ["⟦δεξιότητα: 1⟧\nΈτοιμη η προσφορά."], pause: 50 };
  return { text: "Απλή απάντηση." };
};
const C = (n) => `8888888${n}-8888-4888-8888-888888888888`;
const old = (n, text, minute) => ({ id: `9999999${n}-9999-4999-8999-999999999999`, conversation_id: C(n), user_id: MOCK_USER.id, role: "user", content: text, created_at: `2026-12-2${n}T10:${String(minute).padStart(2, "0")}:00Z`, attachments: null, provenance: null, rating: null });
const store = {
  user_skills: [], chat_conversations: [1, 2].map((n) => ({ id: C(n), user_id: MOCK_USER.id, title: `Συνομιλία ${n}`, created_at: `2026-12-2${n}T10:00:00Z`, updated_at: `2026-12-2${n}T10:00:00Z`, pinned_at: null, project_id: null })),
  chat_messages: [old(1, "Γράψε γράμμα στην τράπεζα για καθυστέρηση πληρωμής δανείου", 1), old(2, "γράψε ένα γράμμα στην τράπεζα για την καθυστέρηση της πληρωμής", 2)],
};
const app = await startStage({
  store, answer,
  env: { INTEGRATION_ENCRYPTION_KEY: "a".repeat(64) },
  defaults: { user_skills: { when_used: "", steps: [], files: [], enabled: true, versions: [] }, chat_conversations: { title: null, pinned_at: null, project_id: null }, chat_messages: { attachments: null, provenance: null, rating: null } },
});

try {
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    store.user_skills.length = 0; asked.length = 0;
    const steps = () => page.getByTestId("skill-step").evaluateAll((l) => l.map((e) => e.value));

    console.log(`\n== ${tag}: a skill from a description ==`);
    await page.goto(`${origin}/dashboard/skills`, { waitUntil: "networkidle" });
    check("with none yet: what it is for, and seven ready ones", (await page.getByTestId("skill-start").innerText()).includes(T.stage.title) && (await page.getByTestId("skill-ready").locator("li").count()) === 7);
    await p.shot(`skills-${tag}-start`);
    check("its price is said before", /\d+ credits?/.test(await page.getByTestId("skill-price").innerText()), await page.getByTestId("skill-price").innerText());
    const before = app.ledger.settled.length;
    await p.say("Όταν μου ζητούν προσφορά για καφέ, ρωτάω για ποιον είναι, γράφω κιλά και τιμή με ΦΠΑ.");
    await page.getByTestId("skill-open").waitFor({ timeout: 20_000 });
    check("it is written in steps, and the line with the password is gone and said", JSON.stringify(await steps()) === JSON.stringify(DRAFT.steps.slice(0, 2)) && Boolean(await until(async () => (await page.locator("body").innerText()).includes("έμοιαζε με κωδικό"), 5_000)), await steps());
    check("charged once, and kept by nobody yet", app.ledger.settled.length === before + 1 && store.user_skills.length === 0 && (await page.getByTestId("skill-draft-note").innerText()) === T.stage.draft);
    await page.getByTestId("skill-name").fill("Προσφορά");
    await p.press("skill-keep");
    await until(() => store.user_skills.length === 1, 8_000);
    check("a press keeps it, with the name that was written over", store.user_skills[0]?.name === "Προσφορά" && store.user_skills[0].steps.length === 2 && !/Lemoni/.test(JSON.stringify(store.user_skills)), store.user_skills);
    await p.shot(`skills-${tag}-open`);
    check("the page is as wide as the screen", (await p.sideways()) <= 0);

    console.log(`\n== ${tag}: changed with words, by hand, and back ==`);
    await p.say("πρόσθεσε στο τέλος την ημερομηνία που λήγει");
    check("the words change it on the screen, and nothing is kept before the press", Boolean(await until(async () => (await steps()).length === 3, 15_000)) && store.user_skills[0].steps.length === 2, await steps());
    // On a phone the arrows of a step come when it is touched.
    if (device === PHONE) await page.getByTestId("skill-step").nth(2).tap();
    await p.press(page.getByTestId("skill-step-up").nth(2));
    check("a step moves up by hand", (await steps())[1] === "Κλείσε με την ημερομηνία που λήγει.", await steps());
    await p.press("skill-keep");
    check("kept, and what it said before is kept too", Boolean(await until(() => store.user_skills[0].steps.length === 3 && store.user_skills[0].versions.length === 1, 8_000)), store.user_skills[0]);
    await p.press(page.getByTestId("skill-versions").locator("summary"));
    await p.press(page.getByTestId("skill-version").first());
    check("a press brings the one before back on the screen", (await steps()).length === 2, await steps());
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("skill-open").waitFor({ timeout: 15_000 });
    check("the address opens the same one, as it was kept", (await steps()).length === 3);

    console.log(`\n== ${tag}: followed in the Chat ==`);
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    const field = page.locator("form textarea").last();
    await field.pressSequentially("/προσ");
    const slash = page.getByTestId("skill-slash");
    await slash.waitFor({ timeout: 8_000 });
    check("«/» lists it, accents or not", (await slash.innerText()).includes("/Προσφορά"));
    await p.shot(`skills-${tag}-slash`);
    if (device === DESKTOP) await field.press("Enter"); else await slash.locator("li").first().tap();
    check("chosen, its name is in the field and the rest is written after it", (await field.inputValue()) === "/Προσφορά ", await field.inputValue());
    await field.pressSequentially("για καφέ");
    await p.press(page.locator('button[type="submit"]').last());
    await page.getByTestId("answer-copy").last().waitFor({ timeout: 20_000 });
    const thread = await page.getByTestId("chat-thread").innerText();
    check("the answer is there without the line that names it", /Για ποιον είναι η προσφορά;/.test(thread) && !/⟦|δεξιότητα: 1/.test(thread), thread);
    check("and one line says which was followed", (await page.getByTestId("skill-used").innerText()).includes("«Προσφορά»"));
    check("the model was given its steps", /Γράψε κιλά και τιμή, με ΦΠΑ/.test(asked.filter((a) => a.stream).at(-1).system));
    await p.shot(`skills-${tag}-used`);
    await p.say("Κάνε προσφορά για τον Γιώργο με πέντε κιλά");
    check("asked for without its name, it is followed by itself", Boolean(await until(async () => (await page.getByTestId("skill-used").count()) === 2, 20_000)));
    await page.reload({ waitUntil: "networkidle" });
    const kept = store.chat_messages.filter((m) => m.role === "assistant");
    check("what is stored has no mark, and remembers which", kept.length >= 2 && kept.every((m) => !/⟦/.test(m.content)) && kept.at(-1).provenance?.skill?.name === "Προσφορά", kept.slice(-2));
    await p.say("Τι ώρα είναι στο Τόκιο;");
    await until(() => asked.filter((a) => a.stream).at(-1)?.last.includes("Τόκιο"), 15_000);
    await page.getByTestId("answer-copy").last().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(800);
    check("a question that is none of them follows none", !/⟦/.test(await page.getByTestId("chat-thread").innerText()) && (await page.getByTestId("skill-used").count()) <= 2);

    console.log(`\n== ${tag}: offered at the third time, and written from the conversation ==`);
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    await p.say("Γράψε γράμμα στην τράπεζα για καθυστέρηση πληρωμής του δανείου μου");
    const offer = page.getByTestId("skill-offer");
    check("the third conversation that asks for it is offered one", Boolean(await offer.waitFor({ timeout: 20_000 }).then(() => true, () => false)));
    await p.press("skill-offer-yes");
    await page.getByTestId("skill-from-talk").waitFor({ timeout: 15_000 });
    const drafts = asked.filter((a) => a.tool === "skill").length;
    check("its price is on the button, and nothing was spent before the press", /\d+ credits?/.test(await page.getByTestId("skill-from-talk-go").innerText()) && drafts === asked.filter((a) => a.tool === "skill").length);
    await p.press("skill-from-talk-go");
    await page.getByTestId("skill-open").waitFor({ timeout: 20_000 });
    check("the conversation went to the model as data", /UNTRUSTED/.test(asked.filter((a) => a.tool === "skill").at(-1).last) && /τράπεζα/.test(asked.filter((a) => a.tool === "skill").at(-1).last));

    console.log(`\n== ${tag}: off, shared, and deleted ==`);
    await page.goto(`${origin}/dashboard/skills`, { waitUntil: "networkidle" });
    if (device === PHONE) await page.getByTestId("skill-list").waitFor({ timeout: 10_000 });
    await p.press(page.getByTestId("skill-switch").first());
    check("turned off it stays, and is not followed", Boolean(await until(() => store.user_skills[0].enabled === false, 5_000)));
    await p.press(page.getByTestId("skill-row").first());
    await p.press("skill-share");
    const link = await page.getByTestId("skill-link").innerText(), url = /https?:\/\/\S+/.exec(link)?.[0] ?? "";
    check("a link that says who can use it and until when", /\/dashboard\/skills\?from=[A-Za-z0-9_-]{51}$/.test(url) && link.includes("30"), link);
    await p.press("skill-delete");
    check("deleting asks once more", store.user_skills.length === 1 && (await page.getByTestId("skill-delete").innerText()).includes(T.stage.sure));
    const other = await p.context.newPage();
    await other.goto(url.replace(/^https?:\/\/[^/]+/, origin), { waitUntil: "networkidle" });
    check("who opens the link reads it before keeping it", (await other.getByTestId("skill-draft-note").innerText()) === T.stage.fromLink && (await other.getByTestId("skill-step").count()) === 3 && store.user_skills.length === 1);
    await other.close();
    await p.press("skill-delete");
    check("and then it is gone", Boolean(await until(() => store.user_skills.length === 0, 5_000)));
    await page.goto(url.replace(/^https?:\/\/[^/]+/, origin), { waitUntil: "networkidle" });
    check("its link says that it ended", (await page.getByTestId("skill-link-gone").innerText()) === T.stage.linkGone);
    await p.press(page.getByTestId("skill-ready").locator("button").first());
    await p.press("skill-keep");
    check("a ready one is kept as it is, at no charge", Boolean(await until(() => store.user_skills[0]?.steps.length === 5, 5_000)), store.user_skills);
    check("no error on any of these pages", p.errors.length === 0, p.errors);
    check("and nothing past the edge", (await p.sideways()) <= 0);
    await p.context.close();
  }

  console.log("\n== without the switch ==");
  const plain = await app.start("customer"), p = await app.open(plain);
  await p.page.goto(`${plain}/dashboard/skills`, { waitUntil: "networkidle" });
  // The status is not the truth of it: a loading screen over the page sends 200 first. Its words are.
  const words = await p.page.evaluate(() => document.body.innerText);
  check("there is no page", /404/.test(words) && (await p.page.getByTestId("skill-studio").count()) + (await p.page.getByTestId("skills-workspace").count()) === 0, words.slice(0, 300));
  check("and no door", (await p.page.evaluate(async () => (await fetch("/api/skills", { method: "POST", body: "{}" })).status)) === 404);
  await p.page.goto(`${plain}/dashboard/chat`, { waitUntil: "networkidle" });
  await p.page.locator("form textarea").last().pressSequentially("/προσ");
  await p.page.waitForTimeout(600);
  check("«/» in the Chat is a slash", (await p.page.getByTestId("skill-slash").count()) === 0);
  await p.context.close();

  const ar = await app.open(origin, PHONE, "ar");
  await ar.page.goto(`${origin}/dashboard/skills`, { waitUntil: "networkidle" });
  await ar.shot("skills-ar");
  check("on a phone the list is a screen of its own, as wide as the phone", await ar.page.getByTestId("skill-row").first().evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width > 250; }) && !(await ar.page.getByTestId("skill-start").isVisible()));
  await ar.press("skill-new");
  check("and a new one another", (await ar.page.getByTestId("skill-start").isVisible()) && !(await ar.page.getByTestId("skill-list").isVisible()));
  check("in Arabic it stands, from right to left", (await ar.sideways()) <= 0 && ar.errors.length === 0, ar.errors);
  await ar.context.close();
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
