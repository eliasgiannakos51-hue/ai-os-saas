/*
 * THE IONEXA API, IN THE BUILT APP (docs/QUEUE.md PAR-28; the switch "public-api").
 *
 * Run: node scripts/tests/public-api.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/public-api.prodtest.mjs
 *
 * On a computer and on a phone: in Settings a key is made, seen once, copied and kept; a program asks with it, with no browser and no session, and
 * gets the answer and what it took; the credits go; what the business wrote is in the answer's instructions only when the program asks for it;
 * a second press takes the key back and the program is refused from that moment; and with the switch closed there is no section and no answer.
 */
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const ME = MOCK_USER.id, GOOD = "Το Σάββατο ανοίγουμε στις εννιά.";
const asked = [];
const store = { api_keys: [], business_profiles: [{ user_id: ME, profile: { name: "Φούρνος Παππάς", kind: "Φούρνος", phone: "", email: "", address: "", timezone: "Europe/Athens", currency: "EUR", hours: Array.from({ length: 7 }, () => []), products: [], faq: [{ q: "Ανοίγετε το Σάββατο;", a: "Ναι, στις εννιά." }], colours: [], tone: "", languages: ["el"] }, card_slug: null, card_published: false, desk: {} }], user_notifications: [] };
const app = await startStage({
  store,
  answer: (body) => { const system = JSON.stringify(body.system ?? ""); if (!system.includes("inside another program")) return null; asked.push(system); return { text: GOOD }; },
  handle: ({ url, json }) => (url.pathname.startsWith("/auth/v1/admin/users/") ? (json(200, { ...MOCK_USER, user_metadata: { ...MOCK_USER.user_metadata } }), true) : false),
  defaults: { api_keys: { last_used_at: null, revoked_at: null } },
  // The plan that has it (lib/billing/plans.ts, publicApi).
  metadata: { subscription_tier: "professional" },
});

try {
  app.setFlags({ "public-api": "staff", "business-profile": "staff" });
  const origin = await app.start("staff");
  const ask = (key, body = { question: "Τι ώρα ανοίγετε το Σάββατο;" }, path = "/api/v1/ask") => fetch(`${origin}${path}`, { method: path.endsWith("ask") ? "POST" : "GET", headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) }, ...(path.endsWith("ask") ? { body: JSON.stringify(body) } : {}) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    store.api_keys.length = 0;
    console.log(`\n== ${tag}: a key in Settings ==`);
    await page.goto(`${origin}/dashboard/settings#api`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    const box = page.getByTestId("api-keys");
    await box.waitFor({ timeout: 15_000 });
    check(`${tag}: there is no key until one is made, and the button waits for a name`, (await page.getByTestId("api-line").count()) === 0 && (await page.getByTestId("api-make").isDisabled()));
    await page.getByTestId("api-name").fill("Το μαγαζί μου");
    await p.press("api-make");
    await page.getByTestId("api-key").waitFor({ timeout: 10_000 });
    const key = (await page.getByTestId("api-key").textContent()).trim();
    check(`${tag}: the key is shown, and what is kept is not it`, /^ion_[A-Za-z0-9_-]{43}$/.test(key) && store.api_keys.length === 1 && !JSON.stringify(store.api_keys).includes(key) && store.api_keys[0].starts === key.slice(0, 8), key.slice(0, 8));
    check(`${tag}: the focus is on it, so that a reader hears it`, await page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "api-fresh"));
    await box.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await p.shot(`api-${tag}-key`);
    await p.press("api-copy");
    check(`${tag}: one press copies it whole`, await until(async () => (await page.evaluate(() => navigator.clipboard.readText())) === key));
    await p.press("api-kept");
    check(`${tag}: then it is nowhere on the page, and its first letters are in the list`, (await page.content()).includes(key) === false && ((await page.getByTestId("api-line").textContent()) ?? "").includes(`${key.slice(0, 8)}…`));

    console.log(`\n== ${tag}: a program asks ==`);
    const before = app.credits[0].credits_remaining, seen = asked.length;
    const got = await ask(key);
    check(`${tag}: it is answered, and told what it took`, got.status === 200 && got.body.answer === GOOD && got.body.complete === true && got.body.credits > 0, JSON.stringify(got));
    check(`${tag}: ...and that is what left the account`, before - app.credits[0].credits_remaining === got.body.credits);
    check(`${tag}: what the business wrote is not in it`, asked.length === seen + 1 && !asked.at(-1).includes("Φούρνος Παππάς"));
    await ask(key, { question: "Τι ώρα;", business: true });
    check(`${tag}: ...until the program asks for it`, asked.at(-1).includes("Φούρνος Παππάς"));
    const left = await ask(key, undefined, "/api/v1/account");
    check(`${tag}: the account says its plan and the credits that are left, and nothing else`, left.status === 200 && left.body.credits === app.credits[0].credits_remaining && Object.keys(left.body).sort().join() === "credits,plan", JSON.stringify(left));
    const wrong = await ask(key, { question: "α", model: "x" }), nobody = await ask(null), other = await ask(`ion_${"A".repeat(43)}`);
    check(`${tag}: what is wrong is said, and no key is nobody`, wrong.status === 400 && /model/.test(wrong.body.error.message) && nobody.status === 401 && other.status === 401, JSON.stringify([wrong, nobody.status, other.status]));
    await page.reload({ waitUntil: "networkidle" });
    check(`${tag}: the list says that it was used, in Greek`, /Τελευταία χρήση/.test((await page.getByTestId("api-line").textContent()) ?? ""));
    await p.press(page.getByTestId("api-how").locator("summary"));
    await page.getByTestId("api-how").evaluate((e) => e.scrollIntoView({ block: "center" }));
    check(`${tag}: how it is used: an example with this address, and nothing runs off the screen`, ((await page.getByTestId("api-how").textContent()) ?? "").includes(`${origin}/api/v1/ask`) && (await p.sideways()) <= 0);
    await p.shot(`api-${tag}-how`);

    console.log(`\n== ${tag}: taken back ==`);
    await p.press("api-stop");
    check(`${tag}: the first press only asks`, (await page.getByTestId("api-stop-yes").isVisible()) && (await ask(key, undefined, "/api/v1/account")).status === 200);
    await p.shot(`api-${tag}-stop`);
    await p.press("api-stop-yes");
    check(`${tag}: the second one takes it back, and the program is refused from that moment`, (await until(async () => (await page.getByTestId("api-line").count()) === 0)) && (await ask(key)).status === 401);
    check(`${tag}: nothing broke on the page`, p.errors.length === 0, p.errors.join(" | "));
    await p.context.close();
  }

  console.log("\n== the switch is closed ==");
  app.setFlags({ "public-api": "staff" });
  const closed = await app.start("customer"), q = await app.open(closed, DESKTOP);
  await q.page.goto(`${closed}/dashboard/settings`, { waitUntil: "networkidle" });
  check("there is no section, and its address is not there", (await q.page.getByTestId("api-keys").count()) === 0 && (await q.page.evaluate(() => fetch("/api/keys").then((r) => r.status))) === 404);
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
