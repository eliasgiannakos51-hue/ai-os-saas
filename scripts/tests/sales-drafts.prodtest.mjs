/*
 * A MESSAGE FOR A CONTACT, IN THE BUILT APP (docs/QUEUE.md FS47.4; the switches "finance-sales" and "sales-drafts").
 *
 * Run: node scripts/tests/sales-drafts.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/sales-drafts.prodtest.mjs
 *
 * On a computer and on a phone: what is said is the one for where the contact stands, an amount that nobody gave is
 * named, the words are changed by hand, kept on the contact, and nothing leaves. Then a stop, an answer that did not
 * come, and the switch closed.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).salesMessage, ME = MOCK_USER.id, id = (n) => `a0000000-0000-4000-8000-0000000000${n}`, at = new Date().toISOString();
const lead = (n, lead_name, stage, more = {}) => ({ id: id(n), user_id: ME, lead_name, stage, score: null, cold_email: null, follow_up_email: null, next_steps: null, remind_at: null, reminded_at: null, created_at: at, updated_at: at, ...more });
const fresh = () => ({
  leads: [lead(95, "Άννα Ρήγα", "proposal", { next_steps: "Θέλει catering για 40 άτομα την Πέμπτη" }), lead(96, "Καφέ Μύλος", "new")],
  business_profiles: [{ user_id: ME, profile: { name: "Φούρνος της Γειτονιάς", products: [{ id: "p1", name: "Μπουφές", price: 12, note: "το άτομο" }] }, card_slug: null, card_published: false }],
  user_favorites: [], entity_links: [],
});
const store = fresh(), asked = [], out = [];
let answer = null;
const app = await startStage({ store, answer: (body) => { asked.push(body); return answer; } });

try {
  const on = { "finance-sales": "staff", "sales-drafts": "staff", "business-profile": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, fresh()); app.setFlags(on); asked.length = 0; out.length = 0;
    page.on("request", (r) => { const u = new URL(r.url()); if (/^http/.test(u.protocol) && r.method() !== "GET" && (u.origin !== origin || /mail|send|message|telegram|push/.test(u.pathname.replace(/^\/api\/sales\/[^/]+\/message$/, "")))) out.push(`${r.method()} ${r.url()}`); });
    console.log(`\n== ${tag}: written ==`);
    await page.goto(`${origin}/dashboard/sales`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await page.getByTestId("sales-write").first().waitFor({ timeout: 15_000 });
    await p.press(page.getByTestId("sales-write").first());
    check("what is usually said to somebody who has an offer is chosen already", (await page.getByTestId("sales-purpose").inputValue()) === "offer" && (await page.getByTestId("sales-shape").inputValue()) === "email");
    await page.getByTestId("sales-ask").fill("πες ότι μπορούμε και Παρασκευή");
    const settled = app.ledger.settled.length, before = JSON.stringify(store.leads);
    answer = { tool: "write_message", input: { subject: "Η προσφορά για την Πέμπτη", body: "Γεια σου Άννα,\n\nο μπουφές βγαίνει 12 € το άτομο, και για εσένα 399 € όλα μαζί. Μπορούμε και Παρασκευή. Σου ταιριάζει;\n\nΦούρνος της Γειτονιάς" } };
    await p.press("sales-write-it");
    await page.getByTestId("sales-draft").waitFor({ timeout: 20_000 });
    const sent = JSON.stringify(asked.at(-1));
    check("written from the contact, the business and the wish", ["Άννα Ρήγα", "40 άτομα", "Φούρνος της Γειτονιάς", "Παρασκευή"].every((w) => sent.includes(w)));
    check("the amount that nobody gave is named, and the one from the prices is not", (await page.getByTestId("sales-unsure").innerText()).includes("399 €") && !(await page.getByTestId("sales-unsure").innerText()).includes("12 €"));
    check("charged once, and nothing is on the contact yet", app.ledger.settled.length === settled + 1 && JSON.stringify(store.leads) === before);
    check("it says that nothing was sent", (await page.getByTestId("sales-nothing-sent").innerText()) === T.notSent);
    await page.getByTestId("sales-draft").scrollIntoViewIfNeeded();
    await p.shot(`sales-draft-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await page.getByTestId("sales-body").fill("Γεια σου Άννα,\n\nμπορούμε και Παρασκευή. Σου ταιριάζει;");
    const mail = decodeURIComponent(await page.getByTestId("sales-mail").getAttribute("href"));
    check("the person's own mail opens with the words as they are now", mail.startsWith("mailto:?subject=Η προσφορά για την Πέμπτη") && mail.includes("μπορούμε και Παρασκευή") && !mail.includes("399"));
    await p.press("sales-keep");
    await until(() => store.leads[0].follow_up_email, 10_000);
    check("kept on the contact as it was left, over nothing else of theirs", store.leads[0].follow_up_email === "Η προσφορά για την Πέμπτη\n\nΓεια σου Άννα,\n\nμπορούμε και Παρασκευή. Σου ταιριάζει;" && store.leads[0].stage === "proposal" && store.leads[0].next_steps.includes("catering") && store.leads[1].follow_up_email === null, store.leads[0]);
    check("nothing went out to anybody", out.length === 0, out);

    console.log(`\n== ${tag}: a short one, a stop, and one that did not come ==`);
    await page.reload({ waitUntil: "networkidle" });
    await p.press(page.getByTestId("sales-write").first());
    await page.getByTestId("sales-shape").selectOption("short");
    answer = { tool: "write_message", input: { subject: "Θέμα", body: "Γεια σου Άννα! Είδες την προσφορά;" } };
    await p.press("sales-write-it");
    await page.getByTestId("sales-draft").waitFor({ timeout: 20_000 });
    check("a short message has no subject and no mail button, and knows what was said before", (await page.getByTestId("sales-subject").count()) === 0 && (await page.getByTestId("sales-mail").count()) === 0 && JSON.stringify(asked.at(-1)).includes("μπορούμε και Παρασκευή") && (await page.getByTestId("sales-unsure").count()) === 0);
    answer = { error: 500 };
    await p.press("sales-write-it");
    check("an answer that did not come says so, takes nothing, and the last one is still there", Boolean(await until(async () => (await page.getByText(T.failed).count()) > 0, 40_000)) && app.ledger.settled.length === settled + 2 && (await page.getByTestId("sales-body").inputValue()).includes("Είδες"));

    app.setFlags({ ...on, "sales-drafts": "off" });
    await until(async () => { await page.goto(`${origin}/dashboard/sales`, { waitUntil: "networkidle" }); return (await page.getByTestId("sales-write").count()) === 0; }, 90_000);
    check("with the switch closed Sales is as it was", (await page.getByTestId("sales-write").count()) === 0 && (await page.getByTestId("sales-lead").count()) === 2);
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
