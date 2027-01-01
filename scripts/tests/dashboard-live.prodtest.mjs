/*
 * A DASHBOARD THAT IS READ AGAIN, AND A NUMBER THAT IS WATCHED, IN THE BUILT APP (docs/QUEUE.md DB49.2 and
 * DB49.4; the switch "dashboard-live").
 *
 * Run: node scripts/tests/dashboard-live.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/dashboard-live.prodtest.mjs
 *
 * On a computer and on a phone: a dashboard from Finances, its number of this month; a new expense, and the
 * number is the new one when it opens again; «tell me when it goes above 1000», and the run that looks every
 * quarter of an hour tells once. Then the same from a saved sheet.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const W = JSON.parse(readFileSync("messages/el.json", "utf8")), T = W.dashboardLive, M = W.financeMonth, ME = MOCK_USER.id, SECRET = "cron-secret-of-the-walk";
const id = (n) => `d1000000-0000-4000-8000-0000000000${n}`, SHEET = id(70);
const noon = (back, day) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() - back, day, 12).toISOString(); };
const line = (n, description, type, amount, back = 0) => ({ id: id(n), user_id: ME, description, type, amount, occurred_at: noon(back, 1), created_at: noon(back, 1), updated_at: noon(back, 1), category: null, source_ref: null });
const fresh = () => ({
  finance_entries: [line(11, "Ενοίκιο", "expense", 600), line(12, "ΔΕΗ", "expense", 142.5), line(13, "Πώληση", "income", 2000), line(14, "Ενοίκιο", "expense", 600, 1)],
  leads: [{ id: id(31), user_id: ME, lead_name: "Άννα", stage: "won", created_at: noon(0, 1), stage_changed_at: noon(0, 1), updated_at: noon(0, 1) }],
  user_sheets: [{ id: SHEET, user_id: ME, title: "Αποθήκη", books: { 1: { A1: "Είδος", B1: "Κομμάτια", A2: "Καρέκλες", B2: "40", A3: "Τραπέζια", B3: "12" } }, created_at: noon(1, 1), updated_at: noon(0, 1) }],
  user_canvases: [], dashboard_alerts: [], user_notifications: [], push_subscriptions: [],
});
const store = fresh();
let plan = null, asked = null;
const app = await startStage({
  store, env: { CRON_SECRET: SECRET },
  answer: (body) => { if (body.tool_choice?.name !== "plan_dashboard") return { text: "NONE" }; asked = body; return { tool: "plan_dashboard", input: plan }; },
});

try {
  const on = { "dashboards-tool": "staff", "dashboard-live": "staff", "sheets-tool": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff"), run = async (secret = SECRET) => { const r = await fetch(`${origin}/api/cron/dashboard-alerts`, { headers: secret ? { authorization: `Bearer ${secret}` } : {} }); return { status: r.status, ...(await r.json()) }; };
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, value = () => page.getByTestId("dashboards-value").first().innerText(), shown = (what) => until(async () => (await value().catch(() => "")) === what, 10_000);
    Object.assign(store, fresh()); app.setFlags(on);
    plan = { title: "Έξοδα", tiles: [{ id: "t1", kind: "number", title: "Έξοδα αυτόν τον μήνα", measure: M.file.amount, agg: "sum", filter: { column: M.file.kind, equals: M.expense }, within: { column: M.file.day, period: "month" } }, { id: "t2", kind: "bar", title: "Ανά κατηγορία", measure: M.file.amount, agg: "sum", by: M.file.category }] };
    const say = async (words) => { await page.locator("textarea").first().fill(words); await page.locator("textarea").first().press("Enter"); };
    console.log(`\n== ${tag}: from Finances ==`);
    await page.goto(`${origin}/dashboard/dashboards`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await page.getByTestId("dashboards-finance").waitFor({ timeout: 15_000 });
    await p.shot(`dashboard-live-start-${tag}`);
    check("as big as a finger", (await page.getByTestId("dashboards-finance").boundingBox()).height >= 44);
    await p.press("dashboards-finance");
    await page.getByText("Έτοιμα τα δεδομένα", { exact: false }).first().waitFor({ timeout: 10_000 });
    await say("Τα έξοδα αυτού του μήνα");
    check("the number of this month, worked out from every entry, and not last month's", Boolean(await shown("742,5")), await value().catch(() => "nothing"));
    const sent = JSON.stringify(asked);
    check("the model was offered «this month» and saw no row of the table", sent.includes('"within"') && !sent.includes("142.5,600") && /4 rows/.test(sent), sent.slice(0, 200));
    check("the tile says that it is only this month", (await page.getByTestId("dashboards-tile").first().innerText()).includes(T.withinMonth));
    await until(() => store.user_canvases[0]?.content?.from?.kind === "finance", 10_000);
    check("kept with where it is read from", store.user_canvases.length === 1 && store.user_canvases[0].content.from.locale === "el", store.user_canvases[0]?.content?.from);

    console.log(`\n== ${tag}: tell me when it goes above 1000 ==`);
    await until(async () => (await page.getByTestId("dashboards-watch").count()) === 1, 8_000);
    check("only a big number can be watched", (await page.getByTestId("dashboards-watch").count()) === 1);
    await page.getByTestId("dashboards-tile").first().hover();
    await p.press("dashboards-watch");
    await p.press("number-alert-set");
    check("with no number it asks for one", (await page.getByTestId("number-alert-said").innerText()) === T.wrongLimit && store.dashboard_alerts.length === 0);
    await page.getByTestId("number-alert-limit").fill("1.000");
    await p.shot(`dashboard-live-alert-${tag}`);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.press("number-alert-set");
    await page.getByTestId("number-alert-on").waitFor({ timeout: 8_000 });
    check("set: what it waits for is on the screen, and it is not past it yet", store.dashboard_alerts.length === 1 && Number(store.dashboard_alerts[0].limit_value) === 1000 && store.dashboard_alerts[0].passed === false && (await page.getByTestId("number-alert-on").innerText()) === T.onAbove.replace("{limit}", "1.000"), store.dashboard_alerts);
    const nobody = await run(null), quiet = await run();
    check("the run is the server's own, and with nothing past nobody is told", nobody.status === 401 && quiet.checked === 1 && quiet.told === 0 && store.user_notifications.length === 0, [nobody, quiet]);
    store.finance_entries.push(line(15, "Επισκευή φούρνου", "expense", 300));
    const first = await run(), second = await run();
    check("an expense takes it past: told once, and not again a quarter later", first.told === 1 && second.told === 0 && store.user_notifications.length === 1, [first, second]);
    const note = store.user_notifications[0];
    check("the note says which number, the limit, what it is now, and opens the dashboard", /Έξοδα αυτόν τον μήνα/.test(note?.title) && /1[.,]000/.test(note?.title) && /1[.,]042[.,]5/.test(note?.body) && note?.url === `/dashboard/dashboards?record=${store.user_canvases[0].id}`, note);

    console.log(`\n== ${tag}: opened again ==`);
    await page.goto(`${origin}/dashboard/dashboards?record=${store.user_canvases[0].id}`, { waitUntil: "networkidle" });
    check("the new expense is in the number, with nothing uploaded", Boolean(await shown("1.042,5")), await value().catch(() => "nothing"));
    check("and when it was read is said", /\d{1,2}:\d{2}/.test(await page.getByTestId("dashboards-grid").innerText()));
    await p.shot(`dashboard-live-again-${tag}`);
    store.finance_entries.push(line(16, "ΔΕΗ", "expense", 10));
    await p.press("dashboards-again");
    check("read again with one press", Boolean(await shown("1.052,5")));
    await until(() => store.user_canvases[0].content.table.rows.length === 6, 8_000);
    check("what was read is what is stored, so a link of it shows the same", store.user_canvases[0].content.table.rows.length === 6);
    await page.getByTestId("dashboards-tile").first().hover();
    await p.press("dashboards-watch");
    await p.press("number-alert-stop");
    await until(() => store.dashboard_alerts.length === 0, 8_000);
    check("the alert is stopped with one press", store.dashboard_alerts.length === 0);

    console.log(`\n== ${tag}: from a saved sheet ==`);
    plan = { title: "Αποθήκη", tiles: [{ id: "t1", kind: "number", title: "Κομμάτια", measure: "Κομμάτια", agg: "sum" }] };
    store.user_canvases.length = 0;
    await page.goto(`${origin}/dashboard/dashboards`, { waitUntil: "networkidle" });
    await p.press(page.getByTestId("dashboards-sheets").getByRole("button").first());
    await page.getByText("Έτοιμα τα δεδομένα", { exact: false }).first().waitFor({ timeout: 10_000 });
    await say("Πόσα κομμάτια έχω");
    check("the sheet's number", Boolean(await shown("52")));
    await until(() => store.user_canvases[0]?.content?.from?.kind === "sheet", 10_000);
    store.user_sheets[0].books[1].B2 = "5";
    await page.goto(`${origin}/dashboard/dashboards?record=${store.user_canvases[0].id}`, { waitUntil: "networkidle" });
    check("the sheet changed, and the dashboard with it", Boolean(await shown("17")), await value().catch(() => "nothing"));
    store.user_sheets.length = 0;
    await p.press("dashboards-again");
    check("a sheet that is gone: what it had stays, and it is said", Boolean(await until(async () => (await page.getByText(T.notRead).count()) > 0, 8_000)) && (await value()) === "17");

    app.setFlags({ ...on, "dashboard-live": "off" });
    await page.goto(`${origin}/dashboard/dashboards`, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    check("closed, Dashboards are as they were", (await page.getByTestId("dashboards-own").count()) === 0 && (await page.request.get(`${origin}/api/dashboards/live?kind=finance&locale=el`)).status() === 404);
    const noise = p.errors.filter((e) => !/404/.test(String(e)));
    check("no error on the page", noise.length === 0, noise);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
