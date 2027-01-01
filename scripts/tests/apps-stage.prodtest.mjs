/*
 * APPS ON THE SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/09-Apps.png; the switch "apps-stage").
 *
 * Run: node scripts/tests/apps-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/apps-stage.prodtest.mjs
 *
 * The model is answered on this machine with the plan of a bakery's app. The phone, the
 * trial of every button (src/lib/apps/try-app.ts), the rows, the Excel file, the public
 * address with a visitor's own key and the credits are the real ones.
 */
import { readFileSync } from "node:fs";
import jsqr from "jsqr";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const jsQR = jsqr.default ?? jsqr;
const { check, done } = scorer();
const field = (key, label, type, required = false, options) => ({ key, label, type, required, ...(options ? { options } : {}) });
const PLAN = {
  title: "Φούρνος της γειτονιάς",
  look: "warm",
  collections: [
    { key: "orders", label: "Παραγγελίες", visibility: "own", fields: [field("taste", "Διάλεξε γεύση", "choice", true, ["Σοκολάτα", "Φράουλα", "Πραλίνα"]), field("people", "Για πόσα άτομα", "choice", true, ["8", "12", "20"]), field("when", "Πότε", "date", true), field("phone", "Τηλέφωνο", "phone", true)] },
    { key: "cakes", label: "Τούρτες", visibility: "owner", fields: [field("name", "Όνομα", "text", true), field("price", "Τιμή", "number"), field("ready", "Έτοιμη κάθε μέρα", "checkbox"), field("about", "Λίγα λόγια", "longText")] },
  ],
  screens: [
    { key: "order", label: "Παράγγειλε τούρτα", kind: "form", collection: "orders", role: "customer" },
    { key: "mine", label: "Οι παραγγελίες μου", kind: "list", collection: "orders", role: "customer" },
    { key: "cake", label: "Νέα τούρτα", kind: "form", collection: "cakes", role: "owner" },
    { key: "cakes", label: "Οι τούρτες", kind: "list", collection: "cakes", role: "owner" },
  ],
  notifications: [{ key: "n", label: "Νέα παραγγελία", collection: "orders", to: "owner" }],
};
const CHANGED = { ...PLAN, look: undefined, collections: [{ ...PLAN.collections[0], fields: [...PLAN.collections[0].fields, field("time", "Ώρα παραλαβής", "time", true)] }, PLAN.collections[1]] };
const WIDER = { ...CHANGED, collections: [...CHANGED.collections, { key: "ideas", label: "Ιδέες", visibility: "owner", fields: [field("idea", "Η ιδέα", "text", true)] }], screens: [...PLAN.screens, { key: "idea", label: "Πες μια ιδέα", kind: "form", collection: "ideas", role: "customer" }] };
const LESS = { ...PLAN, collections: [{ ...PLAN.collections[0], fields: PLAN.collections[0].fields.slice(0, 3) }, PLAN.collections[1]] };
let next = PLAN;
const asked = [];
const answer = (body) => {
  const tool = body.tools?.[0]?.name;
  asked.push({ tool, text: JSON.stringify(body.messages) });
  if (tool === "plan_app") return { tool, input: next };
  if (tool === "rewrite_box") return { tool, input: { notifications: [{ key: "n", label: "Ήρθε παραγγελία", collection: "orders", to: "owner" }] } };
  return { text: "OK" };
};
const store = { user_apps: [], app_records: [], app_visitors: [] };
const app = await startStage({ store, answer, defaults: { user_apps: { versions: [], status: "planned", public_slug: null }, app_records: { visitor_id: null }, app_visitors: { last_seen: new Date().toISOString() } } });

try {
  const origin = await app.start("customer");
  const flags = (more = {}) => app.setFlags({ "apps-tool": "everyone", "apps-stage": "everyone", "apps-public": "everyone", "editor-shell": "everyone", ...more });
  const clean = () => { for (const t of Object.values(store)) t.length = 0; asked.length = 0; next = PLAN; app.credits[0].credits_remaining = 3000; };
  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== ${device.label} ==`);
    flags();
    clean();
    const p = await app.open(origin, device), { page, press } = p;
    const row = () => store.user_apps[0];
    const quiet = () => until(async () => (await page.getByTestId("app-working").count()) === 0, 60_000);
    const primary = () => page.locator(`[data-testid="${device.touch ? "editor-primary-phone" : "editor-primary"}"]:visible`).first();
    const phone = page.getByTestId("app-phone");
    const send = () => press(phone.getByRole("button", { name: "Αποστολή" }));
    const menu = async (id) => { await press("app-more"); await press(page.locator(`[data-testid="${id}"]:visible`).first()); };
    await page.goto(`${origin}/dashboard/app-builder`, { waitUntil: "networkidle" });
    await p.say("Παραγγελίες τούρτας για τον φούρνο μου");
    await phone.waitFor({ timeout: 30_000 });
    await quiet();
    check("the app itself, with its name, its screen and its choices", ["Φούρνος της γειτονιάς", "Παράγγειλε τούρτα", "Σοκολάτα", "Πότε"].every(async (x) => (await phone.innerText()).includes(x)) && /φουρνοσ|φούρνος/i.test(await phone.innerText()) && (await phone.getByRole("radio").count()) === 6);
    check("in its own colours, not in ours", (await page.getByTestId("app-face").first().evaluate((el) => getComputedStyle(el).backgroundColor)) === "rgb(255, 247, 240)");
    const screens = page.getByTestId("app-screen");
    check("its screens, numbered, and which are the person's own", (await screens.count()) === 4 && /^1\s*Παράγγειλε τούρτα/.test(await screens.nth(0).innerText()) && /Για σένα: Οι τούρτες/.test(await screens.nth(3).innerText()), await screens.allInnerTexts());
    check("the chosen one is what the next words are about", /Οθόνη 1/.test(await page.locator('[data-testid="editor-field"], form').last().innerText().catch(() => "")) || (await page.getByText("Οθόνη 1", { exact: false }).count()) > 0);
    const facts = async () => (await page.getByTestId("app-facts").innerText()).replace(/\s+/g, " ");
    check("who sees what, from the plan", /Μόνο τα δικά του: Παραγγελίες/.test(await facts()) && !/Συμπληρώνει/.test(await facts()), await facts());
    const tested = () => page.getByText(/Δοκιμάστηκαν \d+ κουμπιά, 2 φόρμες/).locator("visible=true").first();
    const said = await until(async () => ((await tested().count()) ? tested().innerText() : null), 30_000);
    check("every button of it and both its forms tried by themselves", /Δοκιμάστηκαν (1[4-9]|2\d) κουμπιά, 2 φόρμες/.test(said ?? ""), said ?? await page.locator("body").innerText());
    check("out of sight, and it left nothing behind", (await page.getByTestId("app-trial").count()) === 0 && store.app_records.length === 0);
    await p.shot(`apps-${device.label}`);

    console.log("-- used --");
    await send();
    check("sent empty, it says what is missing", (await phone.locator('[data-app="wrong"]').count()) === 1 && /χρειάζεται/i.test(await phone.locator('[data-app="wrong"]').innerText()), await phone.innerText());
    const fill = async (root) => {
      await press(root.getByRole("radio", { name: "Φράουλα" }));
      await press(root.getByRole("radio", { name: "12" }));
      await root.getByLabel(/Πότε/).fill("2027-02-14");
      await root.getByLabel(/Τηλέφωνο/).fill("0030 210 1234567");
    };
    await fill(phone);
    await page.waitForTimeout(300);
    await p.shot(`apps-filled-${device.label}`);
    await send();
    check("sent, and said so", Boolean(await until(async () => (await phone.locator('[data-app="done"]').count()) === 1, 10_000)));
    await press(phone.locator('[data-app-tab="mine"]'));
    const line = async () => (await phone.locator('[data-app="row"]').first().innerText()).replace(/\s+/g, " ");
    check("it is in the other screen, with its day as people say it", (await phone.locator('[data-app="row"]').count()) === 1 && /Φράουλα/.test(await line()) && /14 Φεβρουαρίου/.test(await line()), await line().catch(() => ""));
    check("a trial keeps nothing, and the screen says so", store.app_records.length === 0 && /δεν κρατιέται/.test(await page.getByTestId("app-mode").innerText()) && (await page.getByTestId("app-count").first().innerText()) === "1");

    console.log("-- kept --");
    await press("app-keep");
    await until(() => row().status === "approved", 15_000);
    await quiet();
    check("from now on it keeps, from zero", /κρατιέται/.test(await page.getByTestId("app-mode").innerText()) && Boolean(await until(async () => (await page.getByTestId("app-count").first().innerText()) === "0", 10_000)));
    await press(screens.nth(0));
    await fill(phone);
    await send();
    await until(() => store.app_records.length === 1, 10_000);
    check("a real entry, of this app and this person", store.app_records[0]?.user_id === MOCK_USER.id && store.app_records[0]?.data.phone === "0030 210 1234567" && Boolean(await until(async () => (await page.getByTestId("app-count").first().innerText()) === "1", 10_000)), store.app_records);
    await press("app-view-data");
    await page.getByTestId("app-entry").waitFor({ timeout: 10_000 });
    check("its data as tables, one for each thing it keeps", (await page.getByTestId("app-collection").count()) === 2 && /Φράουλα/.test(await page.getByTestId("app-entry").innerText()));
    await p.shot(`apps-data-${device.label}`);
    await press("app-more");
    const file = await p.download(page.locator('[data-testid="app-excel-all"]:visible').first());
    const text = readFileSync(file.path).toString("utf8");
    check("and all of it as an Excel file, with the phone as it was written", text.startsWith("PK") && text.includes('name="Παραγγελίες"') && text.includes("0030 210 1234567") && text.includes("Γράφτηκε"), [file.name, text.slice(0, 80)]);

    console.log("-- changed --");
    await press("app-view-preview");
    await press(screens.nth(0));
    const before = app.credits[0].credits_remaining;
    next = CHANGED;
    await p.say("Βάλε και ώρα παραλαβής");
    await until(() => row().definition.collections[0].fields.length === 5, 20_000);
    await quiet();
    check("the words were about the screen that is looked at", /the screen order/.test(asked.at(-1).text) && asked.at(-1).text.includes("Βάλε και ώρα παραλαβής") && /same key/.test(asked.at(-1).text));
    check("it asks for it, it is the same app in the same look, and it was charged", (await phone.getByLabel(/Ώρα παραλαβής/).count()) === 1 && row().definition.look === "warm" && app.credits[0].credits_remaining < before && store.app_records.length === 1);
    check("and every button was tried again", Boolean(await until(async () => (await tested().count()) > 0, 30_000)));
    await press("app-add-screen");
    next = WIDER;
    await p.say("Να μου γράφουν ιδέες");
    await until(() => row().definition.screens.length === 5, 20_000);
    await quiet();
    check("one more screen, and it is the one that is seen", /ONE MORE screen/.test(asked.at(-1).text) && (await screens.nth(4).getAttribute("aria-pressed")) === "true" && (await phone.getByLabel(/Η ιδέα/).count()) === 1);
    check("who sees what follows it", /Συμπληρώνει: Ιδέες/.test(await facts()), await facts());
    next = { ...LESS, screens: PLAN.screens };
    await p.say("Βγάλε τις ιδέες, την ώρα και το τηλέφωνο");
    await until(() => row().definition.screens.length === 4, 20_000);
    await quiet();
    const calls = asked.length, paid = app.credits[0].credits_remaining;
    await menu("app-undo");
    await until(() => row().definition.screens.length === 5, 15_000);
    await quiet();
    await press(page.getByTestId("app-look").nth(1));
    await until(() => row().definition.look === "sea", 15_000);
    await quiet();
    check("a step back and another look, for nothing", asked.length === calls && app.credits[0].credits_remaining === paid && row().definition.look === "sea" && (await page.getByTestId("app-face").first().getAttribute("data-look")) === "sea" && row().versions.length >= 5, row().versions?.length);
    await p.shot(`apps-sea-${device.label}`);
    await press("app-view-plan");
    await press(page.getByTestId("app-box").nth(3));
    await p.say("Πες «ήρθε παραγγελία»");
    check("a box of the plan changed with words, and the rest as it was", Boolean(await until(() => row().definition.notifications[0]?.label === "Ήρθε παραγγελία", 20_000)) && row().definition.look === "sea" && row().definition.screens.length === 5);
    await quiet();
    await p.shot(`apps-plan-${device.label}`);

    console.log("-- at its own address --");
    await press(primary());
    check("what a stranger will see is said first", /Κανείς απ' έξω δεν βλέπει/.test(await page.getByTestId("public-address").innerText()), await page.getByTestId("public-address").innerText());
    await press("public-address-on");
    const slug = await until(() => row().public_slug, 15_000);
    await page.getByTestId("public-address-link").waitFor({ timeout: 10_000 });
    check("it has an address", /^[a-z0-9]{12}$/.test(slug ?? "") && (await page.getByTestId("public-address-link").innerText()).endsWith(`/app/${slug}`));
    await page.getByTestId("public-address-qr").waitFor({ timeout: 10_000 });
    const pixels = await page.getByTestId("public-address-qr").evaluate((img) => { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext("2d"); g.drawImage(img, 0, 0); return { w: c.width, h: c.height, data: [...g.getImageData(0, 0, c.width, c.height).data] }; });
    check("and a code that a phone reads as that address", jsQR(new Uint8ClampedArray(pixels.data), pixels.w, pixels.h)?.data.endsWith(`/app/${slug}`));
    await p.shot(`apps-address-${device.label}`);
    const visitor = await p.context.browser().newContext({ viewport: { width: 390, height: 844 }, locale: "el" }), v = await visitor.newPage();
    await v.goto(`${origin}/app/${slug}`, { waitUntil: "networkidle" });
    const face = v.getByTestId("app-face");
    check("a stranger opens it in its own look, with the customer's screens alone", (await face.getAttribute("data-look")) === "sea" && (await v.locator("[data-app-tab]").count()) === 3 && !(await face.innerText()).includes("Οι τούρτες"), await v.locator("[data-app-tab]").allInnerTexts());
    await v.getByRole("radio", { name: "Πραλίνα" }).click();
    await v.getByRole("radio", { name: "20" }).click();
    await v.getByLabel(/Πότε/).fill("2027-03-01");
    await v.getByLabel(/Τηλέφωνο/).fill("6900000000");
    await v.getByLabel(/Ώρα παραλαβής/).fill("18:30");
    await v.locator('[data-app="send"]').click();
    await v.locator('[data-app="done"]').waitFor({ timeout: 10_000 });
    check("they get their own link once something is written", (await v.getByTestId("public-app-key").count()) === 1);
    await v.locator('[data-app-tab="mine"]').click();
    await until(async () => (await v.locator('[data-app="row"]').count()) > 0, 10_000);
    check("and see their own entry only", (await v.locator('[data-app="row"]').count()) === 1 && /Πραλίνα/.test(await v.locator('[data-app="row"]').innerText()) && store.app_records.length === 2);
    if (process.env.SHOT_DIR) await v.screenshot({ path: `${process.env.SHOT_DIR}/apps-public-${device.label}.png` });
    await visitor.close();
    await page.keyboard.press("Escape");
    await page.goto(`${origin}/dashboard/app-builder/${row().id}`, { waitUntil: "networkidle" });
    check("on a page of its own, for its owner", (await page.getByTestId("app-open-page").count()) === 1 && (await page.locator("[data-app-tab]").count()) === 5);
    await p.shot(`apps-open-${device.label}`);
    await page.goto(`${origin}/dashboard/app-builder?record=${row().id}`, { waitUntil: "networkidle" });
    check("opened by its address in Ionexa, as it was left", (await phone.count()) === 1 && Boolean(await until(async () => (await page.getByTestId("app-count").first().innerText()) === "2", 10_000)));
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== without the public address, in other languages, and the switch off ==");
  for (const locale of ["ar", "ja"]) {
    flags({ "apps-public": "staff" });
    clean();
    const p = await app.open(origin, locale === "ar" ? PHONE : DESKTOP, locale), { page } = p;
    await page.goto(`${origin}/dashboard/app-builder`, { waitUntil: "networkidle" });
    await p.say("Cakes");
    await page.getByTestId("app-phone").waitFor({ timeout: 30_000 });
    await p.shot(`apps-${locale}`);
    check(`${locale}: in its own words, inside the screen`, (await p.sideways()) <= 0 && p.errors.length === 0, [await p.sideways(), p.errors]);
    await p.press(page.locator('[data-testid="editor-primary"]:visible, [data-testid="editor-primary-phone"]:visible').first());
    check(`${locale}: its one white button starts keeping, and there is no address to give`, Boolean(await until(() => store.user_apps[0].status === "approved", 15_000)) && (await page.getByTestId("public-address").count()) === 0);
    await p.context.close();
  }
  {
    flags({ "apps-stage": "staff" });
    clean();
    const p = await app.open(origin, DESKTOP);
    await p.page.goto(`${origin}/dashboard/app-builder`, { waitUntil: "networkidle" });
    await p.say("Τούρτες");
    await p.page.getByTestId("app-tab").first().waitFor({ timeout: 30_000 });
    check("off: Apps as it was", (await p.page.getByTestId("app-stage").count()) === 0 && (await p.page.getByTestId("app-phone").count()) === 0);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
