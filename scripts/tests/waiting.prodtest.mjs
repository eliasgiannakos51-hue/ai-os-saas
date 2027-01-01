/*
 * WHAT WAITS FOR A YES, IN THE BUILT APP (docs/MASTER.md, Part 18 §4.4; the switch "waiting-list").
 *
 * Run: node scripts/tests/waiting.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/waiting.prodtest.mjs
 *
 * On a computer and on a phone: a number beside Settings, one page with an automation that stopped
 * to ask, a post with an hour and a customer's comment; a yes runs what comes after the question and
 * nothing else, a no sends nothing, an approved post keeps its words and gets its reminder, and what
 * was answered leaves the list and the number. With the switch closed there is no number and no page.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const WORDS = JSON.parse(readFileSync("messages/el.json", "utf8")), T = WORDS.waiting;
const ME = MOCK_USER.id, ELSE = "99999999-9999-4999-8999-999999999999";
const FLOW = "a0000000-0000-4000-8000-000000000001", YES = "a0000000-0000-4000-8000-000000000011", NO = "a0000000-0000-4000-8000-000000000012", SET = "a0000000-0000-4000-8000-000000000021", DOC = "a0000000-0000-4000-8000-000000000031", LINK = "a0000000-0000-4000-8000-000000000041", WORD = "a0000000-0000-4000-8000-000000000051";
const hours = (n) => new Date(Date.now() + n * 3_600_000).toISOString();
const BOXES = [{ id: "b1", kind: "start", when: "time", every: "week", weekday: 1, at: "08:00" }, { id: "b2", kind: "ai", instruction: "Γράψε την αναφορά" }, { id: "b3", kind: "approval" }, { id: "b4", kind: "action", do: "save_to_library" }];
const run = (id, more) => ({ id, flow_id: FLOW, user_id: ME, started_by: "time", status: "waiting_approval", steps: [{ box: "b2", status: "ok" }, { box: "b3", status: "waiting", note: "approval_waiting" }], state: { at: 3, text: "Η εβδομάδα έκλεισε με 1.240 €.", credits: 2 }, credits_charged: 2, error: null, approval_expires_at: hours(20), started_at: hours(-1), finished_at: null, event_ref: null, ...more });
const fresh = () => ({
  automation_flows: [{ id: FLOW, user_id: ME, name: "Η εβδομαδιαία αναφορά", said: "", boxes: BOXES, version: 1, is_active: true, time_zone: "Europe/Athens", next_run_at: null, last_run_at: null, cost_limit: 100, busy_since: null, mode: "auto", created_at: hours(-90) }],
  automation_runs: [run(YES), run(NO, { approval_expires_at: hours(30), state: { at: 3, text: "Δεύτερη αναφορά.", credits: 2 } }), run("a0000000-0000-4000-8000-000000000013", { approval_expires_at: hours(-1) }), run("a0000000-0000-4000-8000-000000000014", { user_id: ELSE })],
  automation_flow_versions: [], user_notifications: [], work_versions: [], assistant_tasks: [], chat_conversations: [], chat_messages: [],
  generated_posts: [{ id: SET, user_id: ME, brief: "Κουλούρια", created_at: hours(-2), posts: { locale: "el", posts: [{ platform: "instagram", text: "Φρέσκα κουλούρια από τις επτά.", hashtags: ["#φούρνος"], at: hours(5) }, { platform: "facebook", text: "Από τις επτά ανοιχτά.", hashtags: [], at: hours(6), approvedAt: hours(-1) }] } }],
  user_documents: [{ id: DOC, user_id: ME, title: "Προσφορά", content: { html: "<h1>Προσφορά</h1><p>Κείμενο</p>" }, created_at: hours(-9), updated_at: hours(-9) }],
  client_links: [{ id: LINK, user_id: ME, kind: "document", item_id: DOC, token: "t".repeat(32), approved_at: null, approved_by: "", approved_mark: "" }],
  client_comments: [{ id: WORD, user_id: ME, link_id: LINK, part: "0", part_name: "Τιμές", author: "Μαρία", body: "Βάλε και μεταφορικά", done_at: null, created_at: hours(-1) }],
});
const store = fresh();
const app = await startStage({ store, defaults: { assistant_tasks: { done: false, url: null, reminded_at: null } } });

try {
  app.setFlags({ "waiting-list": "staff", "client-link": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, fresh());
    const items = page.getByTestId("waiting-item"), one = (kind) => page.locator(`[data-testid="waiting-item"][data-kind="${kind}"]`), first = (kind, what) => one(kind).first().getByTestId(what), count = (n) => until(async () => (await items.count()) === n, 20_000);

    console.log(`\n== ${tag}: a number beside Settings ==`);
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    const number = page.getByTestId("waiting-number");
    await number.first().waitFor({ state: "attached", timeout: 15_000 });
    const four = WORDS.waiting.number.match(/other \{#([^}]*)\}/)[1].trim();
    check("it says how many, in words on the page and in the name of the link", (await number.allInnerTexts()).some((t) => t === `4 ${four}`) && (await number.first().getAttribute("aria-label")) === `4 ${four}`, await number.allInnerTexts());
    await p.shot(`waiting-${tag}-settings`);
    if (device === DESKTOP) { check("beside Settings in the rail, and a finger's width", (await page.getByTestId("sidebar").getByTestId("waiting-number").innerText()) === "4" && (await page.getByTestId("sidebar").getByTestId("waiting-number").boundingBox()).width >= 44); await p.press(page.getByTestId("sidebar").getByTestId("waiting-number")); }
    else await p.press(page.locator("main").getByTestId("waiting-number"));
    await page.waitForURL("**/dashboard/waiting", { timeout: 15_000 });
    await page.getByTestId("waiting").waitFor({ timeout: 15_000 });

    console.log(`\n== ${tag}: what waits, and what each answer does ==`);
    check("the post first, then the two reports by their end, then the customer's word", (await items.evaluateAll((all) => all.map((e) => e.dataset.kind).join())) === "post,run,run,comment", await items.allInnerTexts());
    const report = await one("run").first().innerText();
    check("a report: its name, its words, what comes after, and until when", /Η εβδομαδιαία αναφορά/.test(report) && /1\.240 €/.test(report) && report.includes(T.then.replace("{what}", WORDS.dashboard.automations.actions.save_to_library)) && /ακυρώνεται χωρίς άλλη χρέωση/.test(report), report);
    check("the post as it will be posted, and that it does not go up by itself", /Φρέσκα κουλούρια από τις επτά\.\s+#φούρνος/.test(await first("post", "waiting-words").innerText()) && (await one("post").innerText()).includes(T.rings));
    check("the customer's word opens the document it is about", (await first("comment", "waiting-open").getAttribute("href")) === `/dashboard/documents?record=${DOC}` && /Τιμές: Βάλε και μεταφορικά/.test(await one("comment").innerText()));
    await p.shot(`waiting-${tag}`);
    await p.press(first("post", "waiting-yes"));
    await count(3);
    const posts = store.generated_posts[0].posts.posts;
    check("yes to the post: approved, its words as they were, and a reminder at its hour", Boolean(posts[0].approvedAt) && posts[0].text === "Φρέσκα κουλούρια από τις επτά." && posts[1].text === "Από τις επτά ανοιχτά." && store.assistant_tasks.length === 1 && store.assistant_tasks[0].due_at === posts[0].at, { posts, tasks: store.assistant_tasks });
    await p.press(first("run", "waiting-yes"));
    await count(2);
    const ran = store.automation_runs.find((r) => r.id === YES), made = store.user_documents.filter((d) => d.id !== DOC);
    check("yes to the report: what was shown is what was kept, once, and no model was asked", ran.status === "done" && made.length === 1 && JSON.stringify(made[0]).includes("1.240") && app.model.length === 0, { ran, made });
    await p.press(first("run", "waiting-no"));
    await count(1);
    check("no to the other: cancelled, and nothing was made of it", store.automation_runs.find((r) => r.id === NO).status === "cancelled" && store.user_documents.length === 2);
    if (device === DESKTOP) check("the number went down with them", Boolean(await until(async () => (await page.getByTestId("sidebar").getByTestId("waiting-number").innerText()) === "1", 8_000)));
    store.client_comments[0].done_at = hours(0);
    await p.press(first("comment", "waiting-yes"));
    await page.getByTestId("waiting-none").waitFor({ timeout: 10_000 });
    check("answered in another window meanwhile, it leaves and nothing failed", (await page.getByText(T.failed).count()) === 0 && (await number.count()) === 0);
    await p.shot(`waiting-${tag}-none`);
    check("nothing stands past the edge, and no error", (await p.sideways()) <= 1 && p.errors.length === 0, p.errors);
    app.setFlags({ "waiting-list": "off" });
    Object.assign(store, fresh());
    const gone = await page.goto(`${origin}/dashboard/waiting`, { waitUntil: "networkidle" });
    check("with the switch closed there is no page and no number", (gone.status() === 404 || (await page.getByTestId("waiting").count()) === 0) && (await number.count()) === 0 && (await page.evaluate(() => fetch("/api/waiting").then((r) => r.status))) === 404);
    app.setFlags({ "waiting-list": "staff", "client-link": "staff" });
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
