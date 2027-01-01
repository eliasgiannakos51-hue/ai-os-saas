/*
 * THE CONNECT SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/02-Connect.png, the switch "connect-stage").
 *
 * Run: node scripts/tests/connect-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/connect-stage.prodtest.mjs
 *
 * Gmail connected and used, an app connected by signing in on its own page
 * (a real round trip to scripts/tests/lib/mock-oauth-mcp.mjs: registration,
 * PKCE, the way back, access renewed when it runs out), asked and pressed for,
 * its activity, and its end, told to the app. What a link prepared by somebody else
 * does: nothing. On a computer and on a phone.
 */
import { DESKTOP, PHONE, MOCK_USER, scorer, startStage, until } from "./lib/stage-app.mjs";
import { startOAuthMcp } from "./lib/mock-oauth-mcp.mjs";

const { check, done } = scorer();
const notes = await startOAuthMcp();
const MAIL = "44444444-4444-4444-8444-444444444444";
const now = Date.now();
const ago = (hours) => new Date(now - hours * 3_600_000).toISOString();
const store = { user_integrations: [], integration_sync_log: [], mcp_servers: [], telegram_links: [], jobs: [] };
function reset() {
  for (const t of Object.values(store)) t.length = 0;
  store.user_integrations.push({ id: MAIL, user_id: MOCK_USER.id, provider: "gmail", status: "connected", scopes: ["https://www.googleapis.com/auth/gmail.readonly"], connected_at: ago(900), last_sync_at: ago(1), metadata: { account_email: "maria@example.com" }, access_token_encrypted: "v1.x" });
  const log = (h, items, source, status = "success") => store.integration_sync_log.push({ id: crypto.randomUUID(), integration_id: MAIL, user_id: MOCK_USER.id, synced_at: ago(h), items_synced: items, status, source });
  log(0.01, 12, "chat"); log(50, 1, "agent"); log(51, 0, "chat", "failed"); log(80, 3, "chat"); log(90, 4, "chat"); log(100, 5, "chat"); log(110, 6, "chat");
}
reset();
const app = await startStage({
  store,
  defaults: { mcp_servers: { oauth_encrypted: null, activity: [], auth_token_encrypted: null } },
  env: { MCP_ALLOW_INSECURE_LOCAL: "1", MCP_LOCAL_APP: notes.url, INTEGRATION_ENCRYPTION_KEY: "0123456789abcdef".repeat(4), GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "secret", TELEGRAM_BOT_TOKEN: "" },
  answer: (b) => {
    const tool = b.tools?.[0];
    if (!tool) return { text: "OK" };
    const write = JSON.stringify(b.messages).includes("γράψε");
    return { tool: tool.name, input: { kind: "call", tool: write ? "write_page" : "read_page", arguments: { title: "Ψώνια" }, arguments_json: JSON.stringify({ title: "Ψώνια" }), say: write ? "Θα γράψω τη σελίδα." : "Διαβάζω τη σελίδα." } };
  },
});

try {
  const STAFF = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== ${device.label} ==`);
    reset();
    notes.log.revoked.length = 0;
    const p = await app.open(STAFF, device);
    const { page, press } = p;
    const row = (key) => page.locator(`[data-testid="connect-row"][data-app="${key}"]:visible`).first();
    const offer = (key) => page.locator(`[data-testid="connect-offer"][data-app="${key}"]:visible`).first();
    const list = (id) => page.getByTestId(id).locator("li").allInnerTexts();
    const toList = async () => { if (device.touch) await press("connect-back"); };
    await page.goto(`${STAFF}/dashboard/integrations`, { waitUntil: "networkidle" });

    // ---- what is connected, and what can be
    await row("gmail").waitFor({ timeout: 20_000 });
    check("the connected app is listed apart from the ones that can be", (await page.getByTestId("connect-row").count()) === 1 && (await page.getByText("Συνδεδεμένες · 1").count()) === 1 && (await offer("google_drive").count()) === 1 && (await offer("gmail").count()) === 0 && (await offer("local").count()) === 1);
    check("an app that cannot be connected on this deployment is not offered", (await offer("slack").count()) === 0);
    await page.getByTestId("connect-find").fill("ημερ");
    check("the search narrows both lists", (await page.getByTestId("connect-row").count()) === 0);
    await page.getByTestId("connect-find").fill("calen");
    check("...and finds by name", (await offer("google_calendar").count()) === 1 && (await offer("google_drive").count()) === 0);
    await page.getByTestId("connect-find").fill("");

    // ---- one of them
    await press(row("gmail"));
    check("the panel says who it is connected as", (await page.getByTestId("connect-panel").innerText()).includes("maria@example.com"));
    check("what Ionexa can and cannot do there, side by side", (await list("connect-can")).length === 2 && (await list("connect-cannot")).some((l) => l.includes("Να στείλει, να σβήσει")), await list("connect-cannot"));
    const activity = await list("connect-activity");
    check("the last reads: when, how many, for what — and one that failed", activity.length === 5 && activity[0].includes("σήμερα") && activity[0].includes("Διάβασε 12 στοιχεία για ερώτηση") && activity[1].includes("1 στοιχείο για έναν βοηθό") && activity[2].includes("δεν έγινε"), activity);
    await press("connect-all");
    check("all of it, asked for", (await list("connect-activity")).length === 7);
    await press("connect-permissions");
    check("the exact permissions, as they were asked for", (await list("connect-exact"))[0] === "https://www.googleapis.com/auth/gmail.readonly");
    await p.shot(`connect-stage-${device.label}`);
    await toList();

    // ---- Google's own round trip is only begun here
    await press(offer("google_drive"));
    check("one that is not connected says what it will read before anything else", (await page.getByTestId("connect-go").getAttribute("href")) === "/api/integrations/google_drive/connect" && (await list("connect-exact"))[0].endsWith("drive.readonly"));
    await toList();

    // ---- an app with its own sign-in
    await press(offer("local"));
    await press("connect-go");
    await page.waitForURL(/\/authorize\?/, { waitUntil: "commit", timeout: 20_000 });
    const asked = notes.log.authorized.at(-1);
    check("the browser is on the app's own page, asked for the least it offers, with a proof", asked.scope === "pages:read" && asked.code_challenge.length >= 43 && asked.redirect_uri === `${STAFF}/api/mcp/oauth/callback` && notes.log.registered.at(-1).client_name === "Ionexa");
    check("nothing is stored before it is allowed", store.mcp_servers.length === 0);
    await page.locator("#deny").click();
    await page.waitForURL(/dashboard\/integrations/, { waitUntil: "networkidle" });
    check("said no over there: said so here, nothing stored", Boolean(await until(async () => (await page.locator("body").innerText()).includes("ακυρώθηκε"))) && store.mcp_servers.length === 0, (await page.locator("body").innerText()).slice(0, 200));
    await press(offer("local"));
    await press("connect-go");
    await page.waitForURL(/\/authorize\?/, { waitUntil: "commit", timeout: 20_000 });
    await page.locator("#allow").click();
    await page.waitForURL(/dashboard\/integrations/, { waitUntil: "networkidle" });
    await until(() => store.mcp_servers.length === 1);
    const server = () => store.mcp_servers[0];
    check("allowed: connected, with its tools", server()?.tools.length === 2 && server().status === "connected");
    const secrets = JSON.stringify(notes.log.tokens) + [...JSON.stringify(server()).matchAll(/(?:at|rt)-[0-9a-f]{24}/g)].join();
    check("neither its access nor what renews it is stored as it is, or sent to the page", !/(?:at|rt)-[0-9a-f]{24}/.test(JSON.stringify(server())) && !/(?:at|rt)-[0-9a-f]{24}/.test(await page.content()) && !(await page.content()).includes("oauth_encrypted") && secrets.length > 0);
    await row(server().id).waitFor({ timeout: 20_000 });
    if (!(await page.getByTestId("mcp-ask-input").isVisible().catch(() => false))) await press(row(server().id));
    check("what it may do by itself and what waits for a press", (await list("connect-can"))[0] === "read_page — Reads one page." && (await list("connect-waits"))[0].startsWith("write_page"), [await list("connect-can"), await list("connect-waits")]);

    // ---- asked, and pressed for; its access runs out in between
    await page.getByTestId("mcp-ask-input").fill("διάβασε τη λίστα με τα ψώνια");
    await press("mcp-ask");
    check("a reading runs when it is asked", Boolean(await until(async () => (await page.getByTestId("mcp-result").innerText().catch(() => "")).includes("Έγινε: read_page"), 20_000)));
    const renewals = notes.log.tokens.filter((x) => x.grant_type === "refresh_token").length;
    notes.life.seconds = 30; // under the minute at which it is renewed
    await page.evaluate(() => 0);
    await page.getByTestId("mcp-ask-input").fill("γράψε μια σελίδα");
    await press("mcp-ask");
    await page.getByTestId("mcp-approval").waitFor({ timeout: 20_000 });
    check("a writing waits", notes.log.calls.every((c) => c.name !== "write_page" || device.touch) && (await page.getByTestId("mcp-approve").isVisible()));
    const writes = () => notes.log.calls.filter((c) => c.name === "write_page").length;
    const before = writes();
    await press("mcp-approve");
    check("pressed, it is done once", Boolean(await until(() => writes() === before + 1, 20_000)));
    check("both are in its activity, and only the tool's name", Boolean(await until(() => server().activity.length === 2)) && server().activity[0].tool === "write_page" && server().activity[0].pressed === true && server().activity[1].pressed === false && !JSON.stringify(server().activity).includes("Ψώνια"), server().activity);
    void renewals;

    // ---- its end
    await page.goto(`${STAFF}/dashboard/integrations`, { waitUntil: "networkidle" });
    await press(row(server().id));
    check("its activity is on the screen", (await list("connect-activity"))[0].includes("write_page") && (await list("connect-activity"))[0].includes("αφού πάτησες"), await list("connect-activity"));
    await p.shot(`connect-stage-${device.label}-app`);
    await press("connect-end");
    check("the first press only asks", store.mcp_servers.length === 1 && (await page.getByTestId("connect-end").innerText()).includes("Σίγουρα"));
    await press("connect-end");
    check("the second ends it: the app was told, and nothing of it is left here", Boolean(await until(() => store.mcp_servers.length === 0)) && notes.log.revoked.length === 1 && notes.log.revoked[0].startsWith("rt-"), notes.log.revoked);
    check("nothing past the edge, nothing broken", (await p.sideways()) <= 0 && p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== access that runs out, and links somebody else prepared ==");
  {
    reset();
    notes.life.seconds = 30;
    const p = await app.open(STAFF);
    const go = async () => (await p.page.request.post(`${STAFF}/api/mcp/oauth/start`, { data: { name: "Σημειωματάριο", url: notes.url } })).json();
    await p.page.goto(`${STAFF}/dashboard/integrations`, { waitUntil: "networkidle" });
    const first = await go();
    await p.page.goto(first.address);
    const way = await p.page.locator("#allow").getAttribute("href");
    await p.page.goto(way, { waitUntil: "commit" });
    await until(() => store.mcp_servers.length === 1);
    const id = store.mcp_servers[0].id;
    const renewed = notes.log.tokens.filter((x) => x.grant_type === "refresh_token").length;
    const sealed = store.mcp_servers[0].auth_token_encrypted;
    check("access about to run out is renewed before it is used, and the new one kept", (await p.page.request.post(`${STAFF}/api/mcp/${id}/refresh`)).status() === 200 && notes.log.tokens.filter((x) => x.grant_type === "refresh_token").length === renewed + 1 && store.mcp_servers[0].auth_token_encrypted !== sealed);
    store.mcp_servers.length = 0;

    const again = await go();
    await p.page.goto(again.address);
    const good = new URL(await p.page.locator("#allow").getAttribute("href"));
    const other = await app.open(STAFF);
    await other.page.goto(good.toString(), { waitUntil: "commit" });
    await other.page.waitForURL(/dashboard\/integrations/, { waitUntil: "commit" }).catch(() => {});
    check("the way back opened in another browser connects nothing", store.mcp_servers.length === 0);
    await other.context.close();
    const bent = new URL(good); bent.searchParams.set("iss", "https://evil.example");
    await p.page.goto(bent.toString(), { waitUntil: "commit" });
    await p.page.waitForTimeout(500);
    check("an answer from another sign-in connects nothing", store.mcp_servers.length === 0);
    await p.page.goto(good.toString(), { waitUntil: "commit" });
    await p.page.waitForTimeout(800);
    check("...and uses the cookie up: the right one after it is refused too", store.mcp_servers.length === 0);
    const refused = async (url) => (await p.page.request.post(`${STAFF}/api/mcp/oauth/start`, { data: { name: "x", url } })).status();
    check("an address inside a network is refused before it is knocked on", (await refused("https://169.254.169.254/latest")) === 400 && (await refused("http://example.com/mcp")) === 400);
    const doc = await (await p.page.request.get(`${STAFF}/api/mcp/oauth/client`)).json();
    check("who Ionexa is can be read by an app that prefers that", doc.client_id === `${STAFF}/api/mcp/oauth/client` && doc.redirect_uris[0] === `${STAFF}/api/mcp/oauth/callback`);
    app.setFlags({ "connect-stage": "off", "editor-shell": "off" });
    check("with the switch off there is no such sign-in, and the page is the one of before", (await refused(notes.url)) === 404 && ((await p.page.goto(`${STAFF}/dashboard/integrations`, { waitUntil: "networkidle" })), (await p.page.getByTestId("connect-board").count()) === 0 && (await p.page.getByTestId("mcp-apps").count()) === 1));
    await p.context.close();
  }
} catch (err) {
  check("the run reached its end", false, String(err?.stack ?? err).slice(0, 1500));
} finally {
  await app.close();
  notes.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
