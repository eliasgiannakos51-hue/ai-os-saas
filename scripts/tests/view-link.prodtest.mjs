/*
 * A LINK THAT IS ONLY SEEN, IN THE BUILT APP (docs/QUEUE.md PAR-20 and DB49.5; the switch "view-link").
 *
 * Run: node scripts/tests/view-link.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/view-link.prodtest.mjs
 *
 * On a computer and on a phone, two people: the owner makes a link to a talk, a dashboard and a sheet;
 * somebody with no account opens each. What was written after the link is not there until it is added;
 * the rows behind a dashboard and the formulas of a sheet are nowhere in the page that is sent; nothing can be written there;
 * taken back, the address is gone.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
/** How far each thing stands from what is under it: a word from its ground, a line or a bar from the page. */
const faint = (q) => q.evaluate(() => {
  const rgb = (c) => (c.match(/[\d.]+/g) ?? []).map(Number), lum = (c) => { const [r, g, b] = rgb(c).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const solid = (c) => { const v = rgb(c); return v.length >= 3 && (v.length < 4 || v[3] > 0.9); }, under = (e) => { for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; if (solid(c)) return c; } return "rgb(255, 255, 255)"; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const words = [...document.querySelectorAll("[data-testid=shared-view] *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.getClientRects().length && !e.closest("svg")).map((e) => [e.textContent.trim().slice(0, 30), ratio(getComputedStyle(e).color, under(e)), 4.5]);
  const drawn = [...document.querySelectorAll("[data-testid=shared-view] svg[role=img] polyline")].map((e) => ["line", ratio(getComputedStyle(e).stroke, under(e.closest("svg").parentElement)), 3]).concat([...document.querySelectorAll("[data-testid=shared-view] li span span")].filter((e) => e.style.background).map((e) => ["bar", ratio(getComputedStyle(e).backgroundColor, under(e.parentElement.parentElement)), 2.5]));
  return words.concat(drawn).filter(([, r, least]) => r < least);
});
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).clientLink, ME = MOCK_USER.id;
const TALK = "a0000000-0000-4000-8000-000000000031", DASH = "a0000000-0000-4000-8000-000000000032", SHEET = "a0000000-0000-4000-8000-000000000033";
const ago = (min) => new Date(Date.now() - min * 60_000).toISOString();
const message = (n, role, content, min) => ({ id: `99999999-9999-4999-8999-9999999999${n}`, conversation_id: TALK, user_id: ME, role, content, created_at: ago(min), attachments: role === "user" && n === 10 ? [{ kind: "image", path: `${ME}/secret.png`, name: "μυστικό.png" }] : null, provenance: null, rating: null });
const CARD = { kind: "steps", title: "Πώς ανοίγουμε", steps: [{ title: "Άνοιξε τον φούρνο", text: "Στους 220." }, { title: "Βγάλε το ψωμί" }] };
const fresh = () => ({
  client_links: [], client_comments: [], generated_posts: [], user_documents: [], ai_presentations: [], user_files: [], work_versions: [],
  chat_conversations: [{ id: TALK, user_id: ME, title: "Το άνοιγμα του μαγαζιού", created_at: ago(60), updated_at: ago(40), pinned_at: null, project_id: null }],
  chat_messages: [message(10, "user", "Πώς ανοίγουμε το πρωί;", 50), message(11, "assistant", `Σε **δύο** βήματα.\n\n\`\`\`ionexa\n${JSON.stringify(CARD)}\n\`\`\`\n\n- Πρώτα ο \`φούρνος\`\n- Μετά το ψωμί`, 49)],
  user_canvases: [{ id: DASH, user_id: ME, kind: "dashboard", title: "Πωλήσεις", updated_at: ago(5), created_at: ago(5), content: { dashboard: { title: "Πωλήσεις", tiles: [{ id: "t1", kind: "number", title: "Σύνολο", measure: "Ποσό", agg: "sum", by: null, period: null, filter: null, limit: 12 }, { id: "t2", kind: "bar", title: "Ανά πόλη", measure: "Ποσό", agg: "sum", by: "Πόλη", period: null, filter: null, limit: 12 }, { id: "t3", kind: "line", title: "Ανά μήνα", measure: "Ποσό", agg: "sum", by: "Μήνας", period: "month", filter: null, limit: 12 }] }, table: { headers: ["Πελάτης", "Πόλη", "Μήνας", "Ποσό"], rows: [["Ζαφειρίου Ξ.", "Λάρισα", "2026-10-03", "1100,50"], ["Ζαφειρίου Ψ.", "Βόλος", "2026-11-09", "20"]] }, tableCut: false } }],
  user_sheets: [{ id: SHEET, user_id: ME, title: "Τιμές", updated_at: ago(5), created_at: ago(5), books: { 1: { A1: "Είδος", B1: "Τιμή", A2: "Ψωμί", B2: "1.2", A3: "Κουλούρι", B3: "0.7", A4: "Σύνολο", B4: "=SUM(B2:B3)*1000" } } }],
});
const store = fresh();
const app = await startStage({ store, answer: () => ({ text: "Ναι." }), defaults: { client_links: { approved_at: null, approved_by: "", approved_mark: "" }, chat_messages: { attachments: null, provenance: null, rating: null } } });

try {
  app.setFlags({ "view-link": "staff", "sheets-tool": "everyone", "dashboards-tool": "everyone", "sheets-stage": "staff", "client-link": "off" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, fresh());
    const panel = page.getByTestId("client-link-panel"), url = async () => (await page.getByTestId("client-link-url").innerText()).replace(/^https?:\/\/[^/]+/, origin);
    const make = async () => { await p.press("client-link"); await page.getByTestId("client-link-make").waitFor({ timeout: 15_000 }); const why = await page.getByTestId("client-link-why").innerText(); await p.press("client-link-make"); await page.getByTestId("client-link-url").waitFor({ timeout: 15_000 }); return why; };
    const stranger = async (address) => { const context = await p.context.browser().newContext({ viewport: page.viewportSize(), locale: "el-GR" }), q = await context.newPage(); const errors = []; q.on("pageerror", (e) => errors.push(String(e))); const r = await q.goto(address, { waitUntil: "networkidle" }); return { q, status: r.status(), html: await r.text(), text: await q.locator("body").innerText(), errors, sideways: await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), close: () => context.close() }; };

    console.log(`\n== ${tag}: a talk ==`);
    await page.goto(`${origin}/dashboard/chat?c=${TALK}`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    check("it says who will read it and what, before it is made", (await make()) === T.view.whyChat && store.client_links.length === 1 && store.client_links[0].kind === "chat");
    await p.shot(`view-link-${tag}-panel`);
    const talk = await url(), first = await stranger(talk);
    check("somebody with no account reads it, drawn as it was", first.status === 200 && first.text.includes("Το άνοιγμα του μαγαζιού") && first.text.includes("Πώς ανοίγουμε το πρωί;") && (await first.q.getByTestId("view-answer").locator("strong").innerText()) === "δύο" && (await first.q.getByTestId("answer-block").count()) === 1);
    await first.q.screenshot({ path: `${process.env.SHOT_DIR ?? "/tmp"}/view-link-${tag}-talk.png` });
    check("no file, no number of the account and no form is in the page", !first.html.includes("secret.png") && !first.html.includes(ME) && (await first.q.locator("main form, main textarea, main input").count()) === 0 && first.sideways <= 0 && first.errors.length === 0, first.errors);
    check("every word of it can be read on a light page", (await faint(first.q)).length === 0, await faint(first.q));
    await first.close();
    store.chat_messages.push({ ...message(12, "user", "Κάτι μόνο δικό μου", 0), created_at: new Date(Date.now() + 1_000).toISOString() });
    await page.waitForTimeout(1_200);
    const second = await stranger(talk);
    check("what was written after is not there", second.text.includes("Πώς ανοίγουμε το πρωί;") && !second.html.includes("Κάτι μόνο δικό μου"));
    await second.close();
    const was = store.client_links[0].created_at;
    await p.press("client-link-now");
    await until(() => store.client_links[0].created_at !== was, 8_000);
    const third = await stranger(talk);
    check("until it is added by a press, at the same address", third.text.includes("Κάτι μόνο δικό μου") && (await url()) === talk);
    await third.close();
    const wrote = await fetch(`${origin}/api/client-links/public`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: talk.split("/c/")[1], what: "comment", part: "", author: "Ξένος", body: "Γειά" }) });
    check("nobody writes there", wrote.status === 404 && store.client_comments.length === 0);
    await p.press("client-link-remove");
    await p.press("client-link-remove");
    await until(() => store.client_links.length === 0, 8_000);
    const gone = await stranger(talk);
    check("taken back, the address is like one that never was", gone.status === 404 && !gone.html.includes("Πώς ανοίγουμε"));
    await gone.close();

    console.log(`\n== ${tag}: a dashboard and a sheet ==`);
    await page.goto(`${origin}/dashboard/dashboards?record=${DASH}`, { waitUntil: "networkidle" });
    await page.getByTestId("dashboards-tile").first().waitFor({ timeout: 15_000 });
    check("a dashboard opens by its address, and its link is made", (await make()) === T.view.whyDashboard && store.client_links.at(-1).kind === "dashboard");
    const numbers = await stranger(await url());
    check("the same numbers as on its own page", (await numbers.q.getByTestId("view-number").innerText()) === (await page.getByTestId("dashboards-value").innerText()) && numbers.text.includes("Λάρισα") && (await numbers.q.locator("main svg[role=img]").count()) === 1, [await numbers.q.getByTestId("view-number").innerText(), await page.getByTestId("dashboards-value").innerText()]);
    check("and nowhere the rows behind them", !numbers.html.includes("Ζαφειρίου") && numbers.sideways <= 0 && numbers.errors.length === 0, numbers.errors);
    await numbers.q.screenshot({ path: `${process.env.SHOT_DIR ?? "/tmp"}/view-link-${tag}-dashboard.png` });
    check("and every line and bar can be seen", (await numbers.q.locator("polyline").count()) === 1 && (await faint(numbers.q)).length === 0, await faint(numbers.q));
    await numbers.close();
    await page.goto(`${origin}/dashboard/sheets?record=${SHEET}`, { waitUntil: "networkidle" });
    check("a sheet too", (await make()) === T.view.whySheet && store.client_links.at(-1).kind === "sheet");
    const cells = await stranger(await url());
    check("what each cell comes to, and never its formula", (await cells.q.getByTestId("view-cells").innerText()).replace(/\s+/g, " ").includes("1.900") && !cells.html.includes("SUM(") && cells.sideways <= 0 && cells.errors.length === 0, (await cells.q.getByTestId("view-cells").innerText()).slice(0, 200));
    await cells.q.screenshot({ path: `${process.env.SHOT_DIR ?? "/tmp"}/view-link-${tag}-sheet.png` });

    check("and its cells can be read", (await faint(cells.q)).length === 0, await faint(cells.q));
    app.setFlags({ "view-link": "off", "sheets-tool": "everyone", "dashboards-tool": "everyone", "sheets-stage": "staff", "client-link": "off" });
    const shut = await cells.q.goto(cells.q.url(), { waitUntil: "networkidle" });
    await page.goto(`${origin}/dashboard/chat?c=${TALK}`, { waitUntil: "networkidle" });
    check("with the switch closed no address opens and there is no button", shut.status() === 404 && (await page.getByTestId("client-link").count()) === 0);
    await cells.close();
    app.setFlags({ "view-link": "staff", "sheets-tool": "everyone", "dashboards-tool": "everyone", "sheets-stage": "staff", "client-link": "off" });
    check("nothing past the edge, and no error", (await p.sideways()) <= 0 && p.errors.length === 0, p.errors);
    void panel;
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
