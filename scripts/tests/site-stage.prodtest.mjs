/*
 * SITE'S LAST PIECES ON ITS APPROVED SCREEN, IN THE BUILT APP
 * (docs/design/approved/08-Site.png; the switch "site-stage").
 *
 * Run: node scripts/tests/site-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/site-stage.prodtest.mjs
 *
 * Two sites of a bakery: one that is well, and one with a table wider than a phone, grey
 * words on white and a link to nowhere. The look-over, the movement (read back from the
 * browser that draws it), the signed link and the page it opens are the real ones; the
 * model that puts the second site right is answered on this machine.
 */
import { createHmac } from "node:crypto";
import jsqr from "jsqr";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const jsQR = jsqr.default ?? jsqr;
const { check, done } = scorer();
const KEY = "0123456789abcdef".repeat(4);
const page = (body, css = "") => `<!DOCTYPE html><html lang="el"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Φούρνος της Γειτονιάς</title><style>*{box-sizing:border-box}body{margin:0;background:#16110b;color:#f6ecdf;font-family:Georgia,serif}header,section,footer{padding:28px 32px}header{display:flex;gap:20px;flex-wrap:wrap;justify-content:space-between}nav a{color:#d9c5ac;margin-inline-end:16px}h1{font-size:44px;margin:0 0 12px}.cta{display:inline-block;background:#c98a4b;color:#16110b;padding:14px 22px;border-radius:8px;text-decoration:none}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px}.card{background:#2a1d14;border-radius:12px;padding:18px}${css}</style></head><body>${body}</body></html>`;
const HEAD = '<header><strong>Φούρνος της Γειτονιάς</strong><nav><a href="#pswmia">Ψωμιά</a><a href="#ores">Ώρες</a><a href="about">Για εμάς</a></nav></header>';
const MAIN = '<main><section id="hero"><h1>Ζεστό ψωμί από τις 6:00</h1><p>Ψήνουμε κάθε πρωί με προζύμι που φτιάχνουμε εμείς, στη γωνία της γειτονιάς σου.</p><a class="cta" href="#pswmia">Δες τι ψήνουμε</a></section><section id="pswmia"><h2>Τι ψήνουμε</h2><div class="grid"><article class="card"><h3>Χωριάτικο ψωμί</h3><p>Με προζύμι</p></article><article class="card"><h3>Κουλούρι Θεσσαλονίκης</h3><p>Με σουσάμι</p></article><article class="card"><h3>Τυρόπιτα χωριάτικη</h3><p>Με φέτα</p></article></div></section><section id="ores"><h2>Ώρες</h2><p>Καθημερινά 6:00 με 15:00.</p></section></main><footer>Γειτονιά 12</footer>';
const GOOD = page(HEAD + MAIN);
const ABOUT = page(`${HEAD}<main><section><h1>Για εμάς</h1><p>Ο φούρνος του παππού.</p></section></main>`);
const BAD = page(`${HEAD}<main><section id="hero"><h1>Ζεστό ψωμί</h1><a href="#timi">Τιμές</a></section><section id="pswmia"><h2>Τιμοκατάλογος</h2><div class="wide">Χωριάτικο, κουλούρι, τυρόπιτα, σταρένιο, ολικής</div><p class="pale">Οι τιμές αλλάζουν χωρίς ειδοποίηση</p></section><section id="ores"><h2>Ώρες</h2></section></main>`, ".wide{width:760px;background:#2a1d14;padding:12px}.pale{color:#4a3a2a}#hero a{color:#d9c5ac}");

const asked = [];
const answer = (body) => {
  const tool = body.tools?.[0]?.name;
  asked.push({ tool, text: JSON.stringify(body.messages) });
  return tool === "apply_website_edit" ? { text: "not a simple one" } : { text: GOOD };
};
const store = { user_websites: [], website_versions: [], published_sites: [], site_versions: [] };
const app = await startStage({ store, answer, env: { INTEGRATION_ENCRYPTION_KEY: KEY }, defaults: { published_sites: { view_count: 0, status: "live", is_active: true } } });
const site = (name, html, more = {}) => ({ id: crypto.randomUUID(), user_id: MOCK_USER.id, name, description: "Φούρνος", status: "completed", html_content: html, pages: null, error_message: null, generation_notes: null, editing_started_at: null, created_at: new Date().toISOString(), ...more });
const seed = () => {
  for (const t of Object.values(store)) t.length = 0;
  store.user_websites.push(site("Φούρνος της Γειτονιάς", GOOD, { pages: [{ slug: "about", label: "Για εμάς", html: ABOUT }] }), site("Ο άλλος φούρνος", BAD));
  for (const w of store.user_websites) store.website_versions.push({ id: crypto.randomUUID(), user_id: MOCK_USER.id, website_id: w.id, version_number: 1, html_content: w.html_content, pages: w.pages, change_description: null, created_at: new Date(Date.now() - 60_000).toISOString() });
  asked.length = 0;
  app.credits[0].credits_remaining = 3000;
};

try {
  const origin = await app.start("customer");
  const flags = (more = {}) => app.setFlags({ "site-stage": "everyone", "editor-shell": "everyone", ...more });
  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== ${device.label} ==`);
    flags();
    seed();
    const [good, bad] = store.user_websites;
    const p = await app.open(origin, device), { page, press } = p;
    const note = (state) => page.locator(`[data-testid="site-check"][data-state="${state}"]:visible`).first();
    const frame = page.frameLocator('[data-testid="site-live-preview"]');
    const close = async () => { for (let i = 0; i < 4 && (await page.locator('[role="menu"]:visible').count()) > 0; i++) { await page.keyboard.press("Escape"); await page.waitForTimeout(120); } };
    const menu = async (id) => { await close(); await press(page.locator('[data-testid="editor-more"]:visible').first()); await press(page.locator(`[data-testid="${id}"]:visible`).first()); };
    await page.goto(`${origin}/dashboard/website-builder?project=${good.id}`, { waitUntil: "networkidle" });
    await page.getByTestId("site-live-preview").waitFor({ timeout: 30_000 });
    check("the address where it will be, in the frame", (await page.getByTestId("site-browser-address").innerText()).endsWith("/s/fournos-tis-geitonias"), await page.getByTestId("site-browser-address").innerText());
    check("looked over by itself, and all is well", Boolean(await until(() => note("fine").count(), 30_000)), await page.locator("body").innerText());
    // The front page shows this photograph (scripts/generate-home-shots.mjs): the celebration of a first site is over by then.
    if (process.env.SHOT_DIR) await page.waitForTimeout(7_000);
    await p.shot(`site-${device.label}`);

    console.log("-- how it moves --");
    await menu("motion-button");
    await press(page.locator('[data-motion-style="slideUp"]:visible').first());
    await until(() => (good.html_content.match(/data-ionexa-motion="slideUp"/g) ?? []).length === 5, 15_000);
    check("the whole site, its other page too, and for nothing", good.pages[0].html.includes('data-ionexa-motion="slideUp"') && asked.length === 0 && app.credits[0].credits_remaining === 3000 && store.website_versions.filter((v) => v.website_id === good.id).length === 2);
    const moving = await until(async () => { const n = await frame.locator("#hero").evaluate((el) => getComputedStyle(el).animationName).catch(() => "none"); return n === "none" ? null : n; }, 15_000);
    check("and the browser really moves it", moving === "ionexa-up", moving);
    check("nothing of it stays hidden once it is reached", Boolean(await until(async () => Number(await frame.locator("#hero").evaluate((el) => getComputedStyle(el).opacity).catch(() => 0)) > 0.95, 10_000)));
    await close();
    await press(frame.locator("#ores"));
    await menu("motion-button");
    check("with a part chosen, the list speaks of that part", /Ώρες/.test(await page.locator('[role="menu"]:visible').first().innerText()), await page.locator('[role="menu"]:visible').first().innerText());
    await press(page.locator('[data-motion-style="holographic"]:visible').first());
    await until(() => good.html_content.includes('data-ionexa-motion="holographic"'), 15_000);
    check("one part its own way, and the others as they were", (good.html_content.match(/<\w+ data-ionexa-motion="slideUp"/g) ?? []).length === 4 && (good.html_content.match(/<\w+ data-ionexa-motion="holographic"/g) ?? []).length === 1);
    await p.shot(`site-motion-${device.label}`);
    await menu("site-undo");
    check("Undo takes it back", Boolean(await until(() => !good.html_content.includes("holographic"), 15_000)));

    console.log("-- before it is published --");
    await press(page.locator('[data-testid="site-preview-link"]:visible').first());
    const link = page.getByTestId("public-address-link");
    await link.waitFor({ timeout: 15_000 });
    const url = (await link.innerText()).trim();
    check("a link of its own, with the day it stops and nothing to turn off", /\/preview\/[\w-]{51}$/.test(url) && /μέχρι/.test(await page.getByTestId("public-address").innerText()) && (await page.getByTestId("public-address-off").count()) === 0, url);
    await page.getByTestId("public-address-qr").waitFor({ timeout: 10_000 });
    const px = await page.getByTestId("public-address-qr").evaluate((img) => { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext("2d"); g.drawImage(img, 0, 0); return { w: c.width, h: c.height, data: [...g.getImageData(0, 0, c.width, c.height).data] }; });
    check("and a code that a phone reads as the same link", jsQR(new Uint8ClampedArray(px.data), px.w, px.h)?.data === url);
    await p.shot(`site-preview-${device.label}`);
    const strangers = await p.context.browser().newContext({ viewport: { width: 390, height: 844 } }), v = await strangers.newPage();
    const opened = await v.goto(url, { waitUntil: "load" });
    check("somebody with no account sees the site as it is now", opened.status() === 200 && (await v.locator("h1").innerText()).includes("Ζεστό ψωμί") && (await v.content()).includes('data-ionexa-motion="slideUp"'));
    const h = opened.headers();
    check("sealed like a published page, and kept by nobody", /sandbox allow-scripts/.test(h["content-security-policy"]) && !/allow-same-origin/.test(h["content-security-policy"]) && h["cache-control"] === "private, no-store" && /noindex/.test(h["x-robots-tag"]), h);
    await v.getByRole("link", { name: "Για εμάς" }).click();
    await v.waitForLoadState("load");
    check("its other pages open from it", v.url() === `${url}/about` && (await v.locator("h1").innerText()) === "Για εμάς", v.url());
    const token = url.split("/").pop(), raw = Buffer.from(token, "base64url");
    const forged = Buffer.from(raw); forged[19] ^= 1;
    const body = Buffer.from(raw.subarray(0, 20)); body.writeUInt32BE(Math.floor(Date.now() / 1000) - 60, 16);
    const sign = (b) => createHmac("sha256", createHmac("sha256", Buffer.from(KEY, "hex")).update("ionexa/site/preview-link/v1").digest()).update(b).digest().subarray(0, 18);
    const ask = async (t) => (await v.request.get(`${origin}/preview/${t}`)).status();
    check("a link that was changed, is over, or is somebody's guess, opens nothing", (await ask(forged.toString("base64url"))) === 404 && (await ask(Buffer.concat([body, sign(body)]).toString("base64url"))) === 404 && (await ask("x".repeat(51))) === 404 && (await ask(Buffer.concat([raw.subarray(0, 20), sign(raw.subarray(0, 20))]).toString("base64url"))) === 200);
    await strangers.close();
    await page.keyboard.press("Escape");

    console.log("-- a site with trouble --");
    await page.goto(`${origin}/dashboard/website-builder?project=${bad.id}`, { waitUntil: "networkidle" });
    await until(() => note("found").count(), 30_000);
    const kinds = await note("found").locator("li").evaluateAll((all) => all.map((li) => li.dataset.kind));
    check("what runs past the edge, what cannot be read, and the link to nowhere are found", kinds.join() === "sideways,contrast,links", [kinds, await note("found").innerText()]);
    const text = await note("found").innerText();
    check("each said with its own words, and where it was seen", /Χωριάτικο, κουλούρι/.test(text) && /Οι τιμές αλλάζουν/.test(text) && /Τιμές/.test(text) && /Σε κινητό/.test(text) && /~\d+/.test(text), text);
    await p.shot(`site-trouble-${device.label}`);
    await press(page.locator(`[data-testid="${device.touch ? "editor-primary-phone" : "editor-primary"}"]:visible`).first());
    check("and said again where it is published", (await page.locator('[role="dialog"] [data-testid="site-check"]').count()) === 1);
    await p.shot(`site-publish-${device.label}`);
    await page.keyboard.press("Escape");
    const before = app.credits[0].credits_remaining;
    await press(page.locator('[data-testid="site-check-fix"]:visible').first());
    await until(() => bad.html_content.includes("Δες τι ψήνουμε"), 40_000);
    check("one press puts it right: what was found is what is asked, of the whole page", asked.some((a) => /Put these right and change nothing else/.test(a.text) && /390px/.test(a.text)) && app.credits[0].credits_remaining < before, asked.map((a) => a.tool));
    check("and it is looked over again", Boolean(await until(() => note("fine").count(), 40_000)));
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== who asked for less movement, other languages, and the switch off ==");
  for (const locale of ["ar", "ja"]) {
    flags();
    seed();
    const p = await app.open(origin, PHONE, locale);
    await p.page.goto(`${origin}/dashboard/website-builder?project=${store.user_websites[1].id}`, { waitUntil: "networkidle" });
    await p.page.locator('[data-testid="site-check"][data-state="found"]:visible').first().waitFor({ timeout: 30_000 });
    await p.shot(`site-${locale}`);
    check(`${locale}: in its own words, inside the screen`, (await p.sideways()) <= 0 && p.errors.length === 0, [await p.sideways(), p.errors]);
    await p.context.close();
  }
  {
    flags();
    seed();
    const p = await app.open(origin, DESKTOP);
    await p.page.emulateMedia({ reducedMotion: "reduce" });
    const [good] = store.user_websites;
    await p.page.goto(`${origin}/dashboard/website-builder?project=${good.id}`, { waitUntil: "networkidle" });
    await p.press("editor-more");
    await p.press(p.page.locator('[data-testid="motion-button"]:visible').first());
    await p.press(p.page.locator('[data-motion-style="slideUp"]:visible').first());
    await until(() => good.html_content.includes("slideUp"), 15_000);
    await p.page.waitForTimeout(800);
    check("for whoever asked for less movement nothing moves, and everything is there", (await p.page.frameLocator('[data-testid="site-live-preview"]').locator("#hero").evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el).opacity].join())) === "none,1");
    await p.context.close();
  }
  {
    flags({ "site-stage": "staff" });
    seed();
    const p = await app.open(origin, DESKTOP), id = store.user_websites[0].id;
    await p.page.goto(`${origin}/dashboard/website-builder?project=${id}`, { waitUntil: "networkidle" });
    await p.page.getByTestId("site-live-preview").waitFor({ timeout: 30_000 });
    const answers = await p.page.evaluate((i) => Promise.all([["motion", { way: "glass" }], ["preview-link", {}]].map(([r, b]) => fetch(`/api/websites/${i}/${r}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then((x) => x.status))), id);
    check("off: Site as it was, and its doors are shut", (await p.page.getByTestId("site-check").count()) === 0 && (await p.page.getByTestId("site-preview-link").count()) === 0 && answers.join() === "403,403", answers);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
