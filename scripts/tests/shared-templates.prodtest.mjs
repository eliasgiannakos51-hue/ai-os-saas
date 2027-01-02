/*
 * WHAT WORKED, FOR OTHERS TOO, IN THE BUILT APP (docs/BUILD-SPECS.md 2.14 Ζ.2; docs/QUEUE.md E.8; the switch "shared-templates").
 *
 * Run: node scripts/tests/shared-templates.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/shared-templates.prodtest.mjs
 *
 * On a computer and on a phone: under a helper that was talked to five times its maker is asked; what would go is on the screen without its documents, and a name in it stops it
 * until it is changed; the owner reads it, without a word of whose it is, and says yes; another person, and the maker, find it among the ready ones and begin from it; its maker
 * takes it back. The same is asked under an automation that ran five times. The model of the second check is answered on this machine.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")), O = T.offer, ME = MOCK_USER.id, id = (n) => `a0000000-0000-4000-8000-0000000000${n}`, AT = "2026-12-30T10:00:00Z", HELPER = id(51), FLOW = id(52);
const store = {};
const boxes = [{ id: "s", kind: "start", when: "time", every: "day", at: "08:30" }, { id: "r", kind: "read", source: "finances_week" }, { id: "a", kind: "ai", instruction: "Γράψε μια σύντομη σύνοψη των εσόδων" }, { id: "t", kind: "action", do: "notify" }];
const fresh = () => Object.assign(store, {
  user_helpers: [{ id: HELPER, user_id: ME, name: "Βοηθός κρατήσεων", does: "Απαντάς σε όσους ρωτούν για δωμάτια.\nΣτέλνεις τα δύσκολα στη Μαρία.", asks: ["Έχετε δωμάτιο για απόψε;"], knows: [id(53)], created_at: AT, updated_at: AT }],
  chat_conversations: Array.from({ length: 5 }, (_, i) => ({ id: id(60 + i), user_id: ME, helper_id: HELPER, title: "Κράτηση", created_at: AT, updated_at: AT })), chat_messages: [], offered_templates: [], shared_templates: [], ready_counts: [], ready_answers: [],
  automation_flows: [{ id: FLOW, user_id: ME, name: "Έσοδα της εβδομάδας", said: "κάθε πρωί μια σύνοψη των εσόδων", boxes, version: 1, is_active: false, time_zone: "Europe/Athens", next_run_at: null, last_run_at: AT, cost_limit: 100, busy_since: null, created_at: AT, edges: null, layout: null }],
  automation_flow_versions: [], automation_runs: Array.from({ length: 5 }, (_, i) => ({ id: id(70 + i), flow_id: FLOW, user_id: ME, started_by: "time", status: "done", steps: [], state: null, credits_charged: 3, error: null, approval_expires_at: null, started_at: AT, finished_at: AT })),
  user_documents: [{ id: id(53), user_id: ME, title: "Τιμές δωματίων", content: { html: "<p>Δίκλινο 61 €</p>" }, created_at: AT, updated_at: AT, status: "done" }], user_files: [], user_sheets: [], ai_presentations: [], work_versions: [], user_notifications: [], user_integrations: [], user_delivery_channels: [], user_automations: [],
});
fresh();
let looked = 0;
const app = await startStage({
  store, answer: () => { looked += 1; return { tool: "who_is_in_it", input: { somebody: "no", what: [] } }; },
  defaults: { offered_templates: { status: "waiting", shared_id: null, decided_at: null, looked: false, created_at: AT }, user_helpers: { asks: [], knows: [] } },
  rpc: {
    template_decide: (a) => { const o = store.offered_templates.find((x) => x.id === a.p_offer && x.status === "waiting"); if (!o) return "none"; if (a.p_yes) { const s = { id: id(90 + store.shared_templates.length), kind: o.kind, locale: o.locale, name: o.name, about: o.about, body: o.body, taken: 0, created_at: AT }; store.shared_templates.push(s); o.shared_id = s.id; } o.status = a.p_yes ? "approved" : "refused"; return o.status; },
    template_taken: (a) => { const s = store.shared_templates.find((x) => x.id === a.p_id); if (s) s.taken += 1; return null; },
  },
});

try {
  const on = { "shared-templates": "everyone", "own-helpers": "everyone", "automation-templates": "everyone" };
  app.setFlags(on);
  const origin = await app.start("customer"), owners = await app.start("owner");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    fresh(); looked = 0;

    console.log(`\n== ${tag}: its maker is asked ==`);
    store.chat_conversations.pop();
    await page.goto(`${origin}/dashboard/helpers`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    check("four talks are not five: nothing is asked", (await page.getByTestId("offer-ask").count()) === 0);
    store.chat_conversations.push({ id: id(64), user_id: ME, helper_id: HELPER, title: "Κράτηση", created_at: AT, updated_at: AT });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("offer-ask").waitFor({ timeout: 10_000 });
    check("five are: one line under it, and nothing has gone", (await page.getByTestId("offer-ask").innerText()).includes("Δούλεψε 5 φορές") && store.offered_templates.length === 0);
    await p.shot(`offer-${tag}-ask`);
    await p.press("offer-open");
    const words = await page.getByTestId("offer-words").evaluateAll((all) => all.map((e) => e.value));
    check("all that would go is on the screen, and its documents are not", words.length === 2 && words[0].includes("Απαντάς σε όσους") && !(await page.getByTestId("offer-form").innerText()).includes("Τιμές δωματίων"), words);
    check("the line with a name in it is marked, and says why", (await page.getByTestId("offer-words").first().getAttribute("aria-invalid")) === "true" && (await page.getByTestId("offer-wrong").innerText()) === O.somebody);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.shot(`offer-${tag}-form`);
    await p.press("offer-send");
    await page.waitForTimeout(800);
    check("with the name still in it nothing goes, and no model is asked", store.offered_templates.length === 0 && looked === 0);
    await page.getByTestId("offer-about").fill("Απαντά σε όσους ρωτούν για δωμάτια.");
    await page.getByTestId("offer-words").first().fill("Απαντάς σε όσους ρωτούν για δωμάτια.\nΣτέλνεις τα δύσκολα σε άνθρωπο.");
    await p.press("offer-send");
    await until(() => store.offered_templates.length === 1, 10_000);
    const sent = JSON.stringify(store.offered_templates[0]?.body ?? null);
    check("changed, it goes: read by the second check too, and with nothing of theirs", looked === 1 && store.offered_templates[0]?.looked === true && !sent.includes("Μαρία") && !sent.includes(id(53)) && store.offered_templates[0].locale === "el", sent);
    check("it says that it waits", (await until(async () => (await page.getByTestId("offer-state").getAttribute("data-status").catch(() => null)) === "waiting", 5_000)) === true);
    check("nobody sees it yet", (await page.getByTestId("shared-helper").count()) === 0);

    console.log(`\n== ${tag}: the owner ==`);
    const o = await app.open(owners, device);
    await o.page.goto(`${owners}/dashboard/system-health`, { waitUntil: "networkidle" });
    const waits = (await o.page.getByTestId("offered-template").innerText());
    check("all of it is there to be read, and not whose it is", waits.includes("Βοηθός κρατήσεων") && waits.includes("Στέλνεις τα δύσκολα σε άνθρωπο") && !waits.includes(ME) && !waits.includes(MOCK_USER.email), waits);
    await o.page.getByTestId("offered-template").scrollIntoViewIfNeeded();
    await o.shot(`offer-${tag}-owner`);
    await o.press("offered-yes");
    await until(() => store.shared_templates.length === 1, 8_000);
    check("his yes, and it is among the ready ones with no line to its maker", store.shared_templates.length === 1 && !JSON.stringify(store.shared_templates[0]).includes(ME));
    await o.context.close();

    console.log(`\n== ${tag}: others begin from it ==`);
    await page.reload({ waitUntil: "networkidle" });
    await p.press("shared-helper");
    check("the sheet is filled from it, and nothing is kept before they save", (await page.getByTestId("helper-name").inputValue()) === "Βοηθός κρατήσεων" && (await page.getByTestId("helper-does").inputValue()).includes("σε άνθρωπο") && store.user_helpers.length === 1);
    await p.press("helper-save");
    await until(() => store.user_helpers.length === 2, 8_000);
    check("saved, it is theirs", store.user_helpers.length === 2 && store.user_helpers.at(-1).knows.length === 0);
    await page.reload({ waitUntil: "networkidle" });
    await p.press("offer-back");
    await until(() => store.shared_templates.length === 0, 8_000);
    check("its maker takes it back: gone from others, and what somebody made from it stays", store.shared_templates.length === 0 && store.offered_templates.length === 0 && store.user_helpers.length === 2);

    console.log(`\n== ${tag}: an automation ==`);
    await page.goto(`${origin}/dashboard/automation?flow=${FLOW}`, { waitUntil: "networkidle" });
    await page.getByTestId("offer-ask").waitFor({ timeout: 15_000 });
    await p.press("offer-open");
    await p.shot(`offer-${tag}-flow`);
    await p.press("offer-send");
    await until(() => store.offered_templates.length === 1, 10_000);
    const flow = store.offered_templates[0];
    check("under one that ran five times the same is asked, and its boxes go without their places", flow?.kind === "automation" && flow.body.boxes.map((b) => b.id).join() === "b1,b2,b3,b4" && flow.body.boxes[2].instruction.includes("σύνοψη"), flow);
    app.tables; store.shared_templates.push({ id: id(95), kind: "automation", locale: "el", name: "Σύνοψη εσόδων", about: "Κάθε πρωί μια σύνοψη.", body: flow.body, taken: 0, created_at: AT });
    await page.goto(`${origin}/dashboard/automation`, { waitUntil: "networkidle" });
    await p.press("flow-templates-open");
    await page.getByTestId("shared-flow").scrollIntoViewIfNeeded();
    await p.shot(`offer-${tag}-gallery`);
    await p.press("shared-flow-start");
    await until(() => store.automation_flows.length === 2, 10_000);
    const made = store.automation_flows.at(-1);
    check("one press makes one's own from it, turned off, and it is counted", made?.user_id === ME && made.is_active === false && made.name === "Σύνοψη εσόδων" && store.shared_templates[0].taken === 1, made);

    app.setFlags({ "own-helpers": "everyone", "automation-templates": "everyone", "shared-templates": "off" });
    await page.goto(`${origin}/dashboard/helpers`, { waitUntil: "networkidle" });
    check("with the switch closed nothing is asked and nothing is shown", (await page.getByTestId("offer-ask").count()) + (await page.getByTestId("offer-state").count()) + (await page.getByTestId("shared-helper").count()) === 0);
    app.setFlags(on);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
