/*
 * FROM THE FRONT PAGE TO THE FIRST ANSWER, IN THE BUILT APP (docs/QUEUE.md PS1; the switch "public-home").
 *
 * Run: node scripts/tests/public-home.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/public-home.prodtest.mjs
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const W = (l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")), T = W("el").landing.home;
const store = { user_onboarding: [], chat_conversations: [], chat_messages: [] };
const app = await startStage({ store, answer: () => ({ text: "Έτοιμο." }) });

try {
  const origin = await app.start("staff");
  app.setFlags({ "public-home": "everyone" });
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    store.user_onboarding.length = 0;
    console.log(`\n== ${tag}: somebody without an account ==`);
    const mine = await page.context().cookies(); await page.context().clearCookies(); await page.context().addCookies([{ name: "NEXT_LOCALE", value: "el", url: origin }]);
    const began = Date.now(); await page.goto(origin, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: W("el").cookies.banner.accept }));
    check("the promise, the field and six tools", (await page.locator("h1").innerText()) === W("el").promise.oneSentence && (await page.getByTestId("home-tool").count()) === 6 && (await page.locator("#build-ask").isVisible()), Date.now() - began);
    await page.locator("footer").scrollIntoViewIfNeeded();
    const pictures = await until(() => page.locator('[data-testid="home-tool"] img').evaluateAll((all) => all.length === 6 && all.every((i) => i.complete && i.naturalWidth > 300) && all.length), 10_000);
    check("every picture is there", pictures === 6);
    check("nothing stands past the edge", (await p.sideways()) <= 0);
    await page.evaluate(() => window.scrollTo(0, 0)); await p.shot(`home-${tag}`);
    await page.locator("#tools-title").evaluate((e) => e.scrollIntoView({ block: "start" })); await page.waitForTimeout(400); await p.shot(`home-${tag}-tools`);
    await p.press(page.getByTestId("build-example").nth(1));
    check("an example fills the field and sends nothing", (await page.locator("#build-ask").inputValue()) === T.example2 && new URL(page.url()).pathname === "/");
    await page.locator("#build-ask").fill("Φτιάξε μου ένα μενού για καφετέρια"); await page.locator("#build-ask").press("Enter");
    await page.waitForURL(/\/signup\?ask=/);
    check("the sign-up says what they will make", Boolean(await until(async () => (await page.getByTestId("signup-ask").innerText().catch(() => "")).includes("Φτιάξε μου ένα μενού για καφετέρια"), 8_000)));
    await p.shot(`home-${tag}-signup`);

    console.log(`\n== ${tag}: with an account, it is waiting ==`);
    await page.context().addCookies(mine);
    await page.goto(`${origin}/onboarding`, { waitUntil: "networkidle" });
    check("in the welcome, for their press", Boolean(await until(async () => (await page.getByTestId("first-task-own").inputValue().catch(() => "")) === "Φτιάξε μου ένα μενού για καφετέρια", 8_000)));
    app.model.length = 0;
    await p.press("first-task-skip"); await page.waitForURL(/\/dashboard\/chat/);
    const field = page.getByTestId("composer-field").or(page.locator("form textarea")).last();
    check("and past it, in Chat, written and not sent", Boolean(await until(async () => (await field.inputValue()) === "Φτιάξε μου ένα μενού για καφετέρια", 10_000)) && !app.model.some((b) => JSON.stringify(b.messages).includes("καφετέρια")));
    check("and once", (await page.evaluate(() => localStorage.getItem("ionexa.firstAsk"))) === null);
    check("nothing went wrong on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
  const ar = await app.open(origin, PHONE, "ar"); await ar.page.goto(origin, { waitUntil: "networkidle" });
  check("in Arabic it is read from the right, and fits", (await ar.page.locator("html").getAttribute("dir")) === "rtl" && (await ar.sideways()) <= 0 && (await ar.page.locator("main").innerText()).includes(W("ar").landing.home.toolsTitle));
  await ar.shot("home-ar"); await ar.context.close();

  console.log("\n== before it is opened ==");
  app.setFlags({ "public-home": "staff" });
  const later = await app.start("staff"), q = await app.open(later);
  await q.page.goto(later, { waitUntil: "networkidle" });
  check("its owner sees it, signed in", (await q.page.getByTestId("home-tool").count()) === 6, MOCK_USER.email);
  await q.page.context().clearCookies(); await q.page.goto(later, { waitUntil: "networkidle" });
  check("everybody else the page of before", (await q.page.getByTestId("home-tool").count()) === 0 && (await q.page.locator('a[href="/signup"]').count()) >= 1);
  await q.context.close();
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
