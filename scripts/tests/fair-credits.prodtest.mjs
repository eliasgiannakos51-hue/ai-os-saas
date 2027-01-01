/*
 * «ΔΕΝ ΜΟΥ ΚΑΝΕΙ», AND WHERE THE CREDITS WENT, IN THE BUILT APP
 * (docs/MASTER.md, Part 18 §2.1; the switch "fair-credits").
 *
 * Run: node scripts/tests/fair-credits.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/fair-credits.prodtest.mjs
 *
 * On a computer and on a phone: a post is made and paid for, the message that says so offers the
 * credits back, and with a reason they come; the page of the month has them, by tool and by day; a
 * charge that is too old cannot go back; the owner sees what was given back and why. The return itself
 * is the database's (scripts/tests/credit-returns.dbtest.mjs); here it is answered with its rules.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ALL = JSON.parse(readFileSync("messages/el.json", "utf8")), T = ALL.credits, NAMES = ALL.dashboard.tools.names;
const WORK = "AI usage (settled at real cost)", HOURS = 3_600_000;
const store = { credit_transactions: [], credit_returns: [], credit_reservations: [], user_skills: [] };
const answer = (body) => (body.tool_choice?.name === "skill" ? { tool: "skill", input: { name: "Προσφορά", whenUsed: "Όταν ζητάω προσφορά.", steps: ["Ρώτα για ποιον είναι.", "Γράψε την τιμή."] } } : { text: "[]" });
const asked = [];
const app = await startStage({
  store, answer,
  rpc: {
    settle_reservation: (a) => { if (a.p_credits_to_charge > 0) store.credit_transactions.push({ id: randomUUID(), user_id: a.p_user_id, amount: -a.p_credits_to_charge, action_type: a.p_feature, description: WORK, created_at: new Date().toISOString() }); return null; },
    return_credits: (a) => {
      asked.push(a);
      const paid = store.credit_transactions.find((t) => t.id === a.p_transaction_id && t.user_id === a.p_user_id && t.amount < 0), back = store.credit_returns.reduce((n, r) => n + r.credits, 0), left = a.p_month_cap - back;
      const say = (outcome, credits = 0, rest = left) => [{ outcome, credits, left_this_month: rest }];
      if (!paid) return say("not_found");
      if (store.credit_returns.some((r) => r.transaction_id === paid.id)) return say("already");
      if (Date.parse(paid.created_at) < Date.now() - a.p_minutes * 60_000) return say("late");
      if (left <= 0) return say("limit");
      const credits = Math.min(-paid.amount, left);
      store.credit_returns.push({ id: randomUUID(), user_id: a.p_user_id, transaction_id: paid.id, feature: paid.action_type, credits, reason: a.p_reason, note: a.p_note, created_at: new Date().toISOString() });
      return say("returned", credits, left - credits);
    },
  },
  defaults: { user_skills: { when_used: "", steps: [], files: [], enabled: true, versions: [] } },
});
const before = (hours, credits, feature) => ({ id: randomUUID(), user_id: MOCK_USER.id, amount: -credits, action_type: feature, description: WORK, created_at: new Date(Date.now() - hours * HOURS).toISOString() });

try {
  app.setFlags({ "fair-credits": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    store.credit_transactions.splice(0, store.credit_transactions.length, before(0.5, 40, "website_generate"), before(0.4, 12, "posts_generate"), { ...before(0.3, -500, "purchase"), amount: 500, description: "Credit pack" });
    store.credit_returns.length = 0; store.user_skills.length = 0; asked.length = 0;
    store.credit_reservations.splice(0, store.credit_reservations.length, { id: randomUUID(), user_id: MOCK_USER.id, status: "released", created_at: new Date().toISOString() });

    console.log(`\n== ${tag}: beside what was spent ==`);
    await page.goto(`${origin}/dashboard/skills`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await p.say("Όταν μου ζητούν προσφορά, ρωτάω για ποιον είναι και γράφω την τιμή.");
    const ask = page.getByTestId("credit-return-ask");
    await ask.waitFor({ timeout: 25_000 });
    const paid = store.credit_transactions.at(-1);
    check("the message that says what it cost offers it back", (await ask.innerText()) === T.notRight.ask && paid.action_type === "skill_draft");
    await p.shot(`fair-${tag}-toast`);
    await p.press(ask);
    await page.getByTestId("credit-return").waitFor({ timeout: 8_000 });
    check("nothing goes back before a reason", (await page.getByTestId("credit-return-send").isDisabled()) && asked.length === 0);
    await p.shot(`fair-${tag}-ask`);
    await p.press(page.getByTestId("credit-return-ignored").locator("input"));
    await page.getByTestId("credit-return").locator("textarea").fill("Ήθελα και ημερομηνία");
    await p.press("credit-return-send");
    check("with one, they come back", Boolean(await until(() => store.credit_returns.length === 1, 10_000)) && store.credit_returns[0].credits === -paid.amount && store.credit_returns[0].reason === "ignored" && store.credit_returns[0].note === "Ήθελα και ημερομηνία", store.credit_returns);
    check("the limit sent is a tenth of the plan's, ten minutes, three in ten", asked[0].p_month_cap === 250 && asked[0].p_minutes === 10 && asked[0].p_often === 0.3 && asked[0].p_user_id === MOCK_USER.id, asked[0]);
    check("what was made is still there", (await page.getByTestId("skill-open").count()) === 1);

    console.log(`\n== ${tag}: the month ==`);
    const fresh = { ...before(0, 7, "document_edit"), created_at: new Date(Date.now() - 60_000).toISOString() };
    store.credit_transactions.push(fresh);
    await page.goto(`${origin}/dashboard/usage`, { waitUntil: "networkidle" });
    const tools = await page.getByTestId("usage-tool").allInnerTexts(), figures = await page.getByTestId("usage-figures").innerText(), sum = 40 + 12 + 7 - paid.amount;
    check("what was spent is the sum of the charges, and a purchase is not one", figures.includes(String(sum)) && !figures.includes("500"), figures);
    check("by tool, the most first, in the reader's own words", tools[0].startsWith(NAMES.site) && tools.some((x) => x.startsWith(NAMES.posts)) && tools.some((x) => x.startsWith(NAMES.skills)), tools);
    const rows = page.getByTestId("usage-charge");
    check("every charge, and the press only beside the ones of the last ten minutes", (await rows.count()) === 4 && (await page.getByTestId("usage-return").count()) === 1 && (await rows.filter({ hasText: NAMES.document }).getByTestId("usage-return").count()) === 1, await rows.allInnerTexts());
    check("the one that went back says so", /γύρισαν/.test(await rows.filter({ hasText: NAMES.skills }).innerText()));
    check("what failed is counted as not charged", (await page.locator("main").innerText()).includes("δεν χρεώθηκε"));
    await p.shot(`fair-${tag}-usage`);
    check("the page is as wide as the screen", (await p.sideways()) <= 0);
    await p.press("usage-return");
    await p.press(page.getByTestId("credit-return-ugly").locator("input"));
    await p.press("credit-return-send");
    check("from here too, and its row says it at once", Boolean(await until(async () => /γύρισαν/.test(await rows.filter({ hasText: NAMES.document }).innerText()), 10_000)) && store.credit_returns.length === 2);
    store.credit_transactions.push({ ...fresh, id: randomUUID(), created_at: new Date(Date.now() - 9.9 * 60_000).toISOString() });
    await page.reload({ waitUntil: "networkidle" });
    check("when the ten minutes pass, the press goes", Boolean(await until(async () => (await page.getByTestId("usage-return").count()) === 0, 40_000)));
    check("no error on any page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== the owner ==");
  app.setFlags({ "fair-credits": "staff", "admin-dashboard": "staff" });
  const mine = await app.start("owner"), o = await app.open(mine, DESKTOP), seen = await o.page.request.get(`${mine}/api/admin/payments?returns=1`).then((r) => r.json());
  check("sees which tool, why, and the words that were left", seen.ok && seen.tools.length === 2 && seen.tools.some((x) => x.tool === "skills" && x.reasons.ignored === 1) && seen.notes[0].note === "Ήθελα και ημερομηνία", seen);

  console.log("\n== with the switch closed ==");
  app.setFlags({ "fair-credits": "off" });
  const off = await app.start("staff"), c = await app.open(off, DESKTOP);
  await c.page.goto(`${off}/dashboard/skills`, { waitUntil: "networkidle" });
  await c.say("Όταν μου ζητούν προσφορά, ρωτάω για ποιον είναι και γράφω την τιμή.");
  await c.page.getByTestId("skill-open").waitFor({ timeout: 25_000 });
  await c.page.waitForTimeout(1_500);
  const refused = await c.page.request.post(`${off}/api/credits/returns`, { data: { id: store.credit_transactions.at(-1).id, reason: "wrong" } });
  check("nothing is offered, and nothing is given", (await c.page.getByTestId("credit-return-ask").count()) === 0 && refused.status() === 404);
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
