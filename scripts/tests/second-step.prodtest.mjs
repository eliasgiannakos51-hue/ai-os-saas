/*
 * A SECOND CODE AT THE SIGN-IN, IN THE BUILT APP (docs/QUEUE.md SA3; the switch "second-step").
 *
 * Run: node scripts/tests/second-step.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/second-step.prodtest.mjs
 *
 * On a computer and on a phone, the whole of it: turned on in Settings with the app's digits, the ten codes shown once; signed out and in again, where the password alone opens
 * neither a page nor a route; the digits wrong and then right; the phone lost, a recovery code, and in; and turned off. The sign-in server here is a stand-in that says what
 * Supabase's says (its own answers, in the shapes of its library); the app's digits are 246810.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const W = JSON.parse(readFileSync("messages/el.json", "utf8")), T = W.secondStep, ME = MOCK_USER.id, GOOD = "246810", FACTOR = "f0000000-0000-4000-8000-000000000001";
const store = { recovery_codes: [], chat_conversations: [], chat_messages: [], user_documents: [], user_files: [], known_devices: [] };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), now = () => Math.floor(Date.now() / 1000);
const token = (aal) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: ME, aud: "authenticated", role: "authenticated", email: MOCK_USER.email, aal, amr: [{ method: "password", timestamp: now() }], iat: now(), exp: now() + 3600 })}.x`;
const session = (aal) => ({ access_token: token(aal), token_type: "bearer", expires_in: 3600, expires_at: now() + 3600, refresh_token: `refresh-${aal}`, user: MOCK_USER });
let factors = [];
const app = await startStage({
  store,
  rpc: { recovery_use: (a) => { const row = store.recovery_codes.find((r) => r.user_id === a.p_user && r.hash === a.p_hash && !r.used_at); if (row) row.used_at = "now"; return Boolean(row); } },
  defaults: { recovery_codes: { used_at: null } },
  handle: ({ req, url, body, json }) => {
    const data = () => { try { return JSON.parse(body || "{}"); } catch { return {}; } }, at = url.pathname.replace("/auth/v1", "");
    if (at === "/user" && req.method === "GET") return json(200, { ...MOCK_USER, factors }), true;
    if (at === "/token") { const level = data().refresh_token === "refresh-aal2" && factors.length > 0 ? "aal2" : "aal1"; if (url.searchParams.get("grant_type") === "password" && data().password !== "right-password-1") return json(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }), true; return json(200, session(url.searchParams.get("grant_type") === "password" ? "aal1" : level)), true; }
    if (at === "/factors" && req.method === "POST") { factors = [...factors.filter((f) => f.status === "verified"), { id: FACTOR, factor_type: "totp", status: "unverified", friendly_name: "IONEXA", created_at: "2027-01-02T00:00:00Z", updated_at: "2027-01-02T00:00:00Z" }]; return json(200, { id: FACTOR, type: "totp", friendly_name: "IONEXA", totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path fill="black" d="M0 0h3v3H0zM6 0h3v3H6zM0 6h3v3H0zM4 4h1v1H4zM6 6h1v2H6zM8 5h1v1H8z"/></svg>', secret: "JBSWY3DPEHPK3PXP", uri: "otpauth://totp/IONEXA" } }), true; }
    if (/^\/factors\/[^/]+\/challenge$/.test(at)) return json(200, { id: "c1", type: "totp", expires_at: now() + 300 }), true;
    if (/^\/factors\/[^/]+\/verify$/.test(at)) { if (data().code !== GOOD) return json(422, { code: 422, error_code: "mfa_verification_failed", msg: "Invalid TOTP code entered" }), true; factors = factors.map((f) => ({ ...f, status: "verified" })); return json(200, session("aal2")), true; }
    if (/\/factors\/[^/]+$/.test(at) && req.method === "DELETE") { factors = []; return json(200, { id: FACTOR }), true; }
    if (at === "/logout") return json(204, {}), true;
    return false;
  },
});

try {
  app.setFlags({ "second-step": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, body = () => page.locator("body").innerText();
    factors = []; store.recovery_codes.length = 0;
    const box = page.getByTestId("second-step-settings");

    console.log(`\n== ${tag}: turned on ==`);
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await box.waitFor({ timeout: 15_000 });
    check("it is off, and says what it would do", (await box.getAttribute("data-on")) === "false" && (await box.innerText()).includes(T.settings.isOff));
    await p.press("second-step-begin");
    await page.getByTestId("second-step-secret").waitFor({ timeout: 10_000 });
    check("a picture for the app, and letters for whoever cannot scan it", (await page.getByTestId("second-step-secret").innerText()) === "JBSWY3DPEHPK3PXP" && (await box.locator("img").evaluate((i) => i.naturalWidth > 0 || i.complete)) && store.recovery_codes.length === 0);
    check("...on white ground, or no phone reads it", (await box.locator("img").evaluate((i) => getComputedStyle(i).backgroundColor)) === "rgb(255, 255, 255)");
    await box.scrollIntoViewIfNeeded();
    await p.shot(`step-${tag}-scan`);
    await page.getByTestId("second-step-digits").fill("111111");
    await p.press("second-step-confirm");
    await page.getByTestId("second-step-settings-wrong").waitFor({ timeout: 8_000 });
    check("the wrong digits do not turn it on", factors[0]?.status === "unverified" && (await page.getByTestId("second-step-settings-wrong").innerText()) === T.wrong);
    await page.getByTestId("second-step-digits").fill("246 810");
    await p.press("second-step-confirm");
    await page.getByTestId("second-step-codes").waitFor({ timeout: 10_000 });
    const codes = await page.getByTestId("second-step-codes").locator("li").allInnerTexts();
    check("the right ones do: ten codes to keep, and none of them is in the table", codes.length === 10 && store.recovery_codes.length === 10 && !JSON.stringify(store.recovery_codes).includes(codes[0]) && factors[0].status === "verified", codes);
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.shot(`step-${tag}-codes`);
    await p.press("second-step-kept");
    await until(async () => (await box.getAttribute("data-on")) === "true", 8_000);
    check("put away, they are not shown again", (await page.getByTestId("second-step-codes").count()) === 0 && (await box.innerText()).includes("Έμειναν 10 κωδικοί"), await box.innerText());

    console.log(`\n== ${tag}: signed in again ==`);
    await page.context().clearCookies();
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "el", url: origin }]);
    const enter = async () => { await page.goto(`${origin}/login`, { waitUntil: "networkidle" }); await page.locator("#email").fill(MOCK_USER.email); await page.locator("#password").fill("right-password-1"); await page.locator("#password").press("Enter"); await page.waitForURL(/second-step|dashboard/, { timeout: 25_000 }); await page.waitForLoadState("networkidle"); };
    await enter();
    check("after the password it asks for the code", page.url().endsWith("/second-step") && (await body()).includes(T.hint), page.url());
    await p.shot(`step-${tag}-enter`);
    check("the button that goes on is drawn as one", !/^rgba\(0, 0, 0, 0\)$/.test(await page.getByTestId("second-step-send").evaluate((b) => getComputedStyle(b).backgroundColor)));
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    const api = await page.evaluate(async () => { const r = await fetch("/api/helpers", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); return [r.status, (await r.json()).code]; });
    check("with the password alone no page opens and no route answers", page.url().endsWith("/second-step") && api.join() === "403,second_step_needed", [page.url(), api]);
    await page.getByTestId("second-step-code").fill("000000");
    await p.press("second-step-send");
    await page.getByTestId("second-step-wrong").waitFor({ timeout: 8_000 });
    check("the wrong digits are said to be wrong, in words", (await page.getByTestId("second-step-wrong").innerText()) === T.wrong && page.url().endsWith("/second-step"));
    await page.getByTestId("second-step-code").fill(GOOD);
    await p.press("second-step-send");
    await page.waitForURL(/dashboard/, { timeout: 20_000 });
    check("the right ones, and it is in", page.url().includes("/dashboard/"));

    console.log(`\n== ${tag}: the phone is lost ==`);
    await page.context().clearCookies();
    await page.context().addCookies([{ name: "NEXT_LOCALE", value: "el", url: origin }]);
    await enter();
    await p.press("second-step-lost");
    await page.getByTestId("second-step-code").fill("ABCD-EFGH-JKLM-NPQR");
    await p.press("second-step-send");
    await page.getByTestId("second-step-wrong").waitFor({ timeout: 8_000 });
    check("a recovery code that is not one is wrong", (await page.getByTestId("second-step-wrong").innerText()) === T.wrongRecovery && factors.length === 1);
    await p.shot(`step-${tag}-lost`);
    await page.getByTestId("second-step-code").fill(codes[4].toLowerCase());
    await p.press("second-step-send");
    await page.waitForURL(/dashboard/, { timeout: 20_000 });
    check("a right one, in small letters too: in, and the second code is off", factors.length === 0 && store.recovery_codes.length === 0);
    await page.goto(`${origin}/dashboard/settings`, { waitUntil: "networkidle" });
    await box.waitFor({ timeout: 15_000 });
    check("Settings says so, and it can be set again", (await box.getAttribute("data-on")) === "false" && (await page.getByTestId("second-step-begin").count()) === 1);

    console.log(`\n== ${tag}: turned off by its person ==`);
    await p.press("second-step-begin");
    await page.getByTestId("second-step-digits").fill(GOOD);
    await p.press("second-step-confirm");
    await p.press("second-step-kept");
    app.setFlags({ "second-step": "off" });
    await page.reload({ waitUntil: "networkidle" });
    await box.waitFor({ timeout: 15_000 });
    check("with the switch closed whoever has it still has it, and can turn it off", (await box.getAttribute("data-on")) === "true");
    await p.press("second-step-off");
    await page.getByTestId("second-step-digits").fill(GOOD);
    await p.press("second-step-confirm");
    await until(() => factors.length === 0, 8_000);
    check("off, with the digits again", factors.length === 0 && store.recovery_codes.length === 0);
    await page.reload({ waitUntil: "networkidle" });
    check("and with the switch closed nobody new is offered it", (await box.count()) === 0);
    app.setFlags({ "second-step": "staff" });
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
