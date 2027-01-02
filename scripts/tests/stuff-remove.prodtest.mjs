/*
 * WHAT CAN BE MADE CAN BE DELETED, IN THE BUILT APP (2027-01-02; lib/my-stuff/remove.ts).
 *
 * Run: node scripts/tests/stuff-remove.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/stuff-remove.prodtest.mjs
 *
 * A customer with no new screen open, on a computer and on a phone: a site, a board and an analysis deleted from My Stuff, asked
 * once more each time; a delete that fails says so and leaves the thing where it is; a site deleted from the Site tool's own
 * list, where a finger sees the button; and a site that the safety review held, made again at the price on the button.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";
import { APPROVED_STAGES } from "../lib/mock-supabase.mjs";

const { check, done } = scorer();
const WORDS = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard, T = WORDS.myStuff.remove, W = WORDS.websiteBuilder, ME = MOCK_USER.id, at = "2027-01-01T09:00:00Z", id = (n) => `b0000000-0000-4000-8000-0000000000${n}`;
const page_ = "<!DOCTYPE html><html><head><title>Φούρνος</title></head><body><h1>Φούρνος</h1><p>Ψωμί κάθε πρωί.</p></body></html>";
const site = (n, name, more = {}) => ({ id: id(n), user_id: ME, name, description: "Site για τον φούρνο μας", status: "completed", html_content: page_, pages: null, generation_notes: null, error_message: null, created_at: at, updated_at: at, ...more });
const fresh = () => ({
  user_websites: [site(11, "Ο φούρνος"), site(12, "Το παλιό"), site(13, "Κρατημένο", { status: "flagged", error_message: "This website was flagged by our safety review and can't be published as-is: External script tag pointing to an unknown domain (https://x.example/a.js). You can regenerate it; the button shows what that costs." })],
  user_canvases: [{ id: id(21), user_id: ME, kind: "whiteboard", title: "Ιδέες για το μενού", content: { items: [] }, created_at: at, updated_at: at }],
  data_analyses: [{ id: id(31), user_id: ME, name: "Πωλήσεις Ιουνίου", file_name: "pwliseis.csv", status: "ready", created_at: at }],
  website_versions: [], published_sites: [], site_versions: [], website_reference_images: [], entity_links: [], projects: [], my_stuff_sessions: [], user_files: [], user_documents: [], ai_presentations: [], generated_posts: [], research_reports: [], generated_images: [], work_versions: [],
});
const store = fresh();
let refuse = false;
const app = await startStage({
  store, answer: () => ({ text: "NONE" }),
  handle: ({ req, url, json }) => (refuse && req.method === "DELETE" && url.pathname === "/rest/v1/data_analyses" ? (json(500, { code: "XX000", message: "the database is away" }), true) : false),
});

try {
  // As everybody has it: none of the new screens.
  app.setFlags(Object.fromEntries(APPROVED_STAGES.map((key) => [key, "off"])));
  const origin = await app.start("customer");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, list = () => page.getByTestId("my-stuff-list-item").allInnerTexts().then((all) => all.join("\n"));
    Object.assign(store, fresh());
    console.log(`\n== ${tag}: from My Stuff ==`);
    await page.goto(`${origin}/dashboard/my-stuff`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    const choose = async (name) => { const row = page.getByTestId("my-stuff-list-item").filter({ hasText: name }).first(); await row.waitFor({ timeout: 15_000 }); await p.press(row.locator("button, a").first().or(row)); await page.getByTestId("stuff-delete").waitFor({ timeout: 10_000 }); };
    await choose("Ο φούρνος");
    await p.press("stuff-delete");
    const sure = page.getByTestId("stuff-delete-sure");
    check("asked once more, by its name, with what goes with a site", (await sure.innerText()).includes(T.sure.replace("{title}", "Ο φούρνος")) && (await sure.innerText()).includes(T.site) && store.user_websites.length === 3);
    await p.shot(`stuff-delete-${tag}`);
    check("as big as a finger, and as wide as the screen", (await page.getByTestId("stuff-delete-yes").boundingBox()).height >= 44 && (await p.sideways()) <= 0);
    await p.press("stuff-delete-yes");
    await until(() => !store.user_websites.some((s) => s.id === id(11)), 10_000);
    check("gone, from the account and from the list", !store.user_websites.some((s) => s.id === id(11)) && Boolean(await until(async () => !(await list()).includes("Ο φούρνος"), 8_000)));
    await choose("Ιδέες για το μενού");
    await p.press("stuff-delete");
    await p.press("stuff-delete-yes");
    check("a board, by its tool's own road", Boolean(await until(() => store.user_canvases.length === 0, 10_000)));
    await choose("pwliseis.csv");
    refuse = true;
    await p.press("stuff-delete");
    await p.press("stuff-delete-yes");
    await page.getByTestId("stuff-delete-failed").waitFor({ timeout: 10_000 });
    check("one that does not go says so, and is still there", (await page.getByTestId("stuff-delete-failed").innerText()) === T.failed && store.data_analyses.length === 1 && (await sure.count()) === 1);
    refuse = false;
    await p.press("stuff-delete-yes");
    check("and goes the next time", Boolean(await until(() => store.data_analyses.length === 0, 10_000)));

    console.log(`\n== ${tag}: from the Site tool ==`);
    await page.goto(`${origin}/dashboard/website-builder`, { waitUntil: "networkidle" });
    await p.press(page.locator('[data-testid="tool-shell-history-toggle"]:visible').first());
    const row = page.locator('[data-testid="shell-history-column"]:visible li').filter({ hasText: "Το παλιό" }), trash = row.getByTestId("shell-history-delete");
    await row.waitFor({ timeout: 10_000 });
    if (!device.touch) await row.hover();
    // The button comes in over a tenth of a second.
    await until(async () => (await trash.evaluate((e) => getComputedStyle(e).opacity)) === "1", 2_000);
    const seen = await trash.evaluate((e) => ({ opacity: getComputedStyle(e).opacity, height: e.getBoundingClientRect().height }));
    check(device.touch ? "a finger has no hover: the button is seen, and is as big as one" : "under the mouse the button is seen", seen.opacity === "1" && (!device.touch || seen.height >= 44), seen);
    await p.shot(`site-list-${tag}`);
    let asked = "";
    page.once("dialog", (d) => { asked = d.message(); void d.accept(); });
    await p.press(trash);
    await until(() => !store.user_websites.some((s) => s.id === id(12)), 10_000);
    check("what goes with it is said first, and then it goes", asked === WORDS.toolShell.site.deleteQuestion.replace("{title}", "Το παλιό") && !store.user_websites.some((s) => s.id === id(12)) && Boolean(await until(async () => (await row.count()) === 0, 8_000)), asked);

    console.log(`\n== ${tag}: a site that was held ==`);
    const started = [];
    await page.route("**/api/websites/generate/process", (r) => { started.push(r.request().postDataJSON()); return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) }); });
    await page.goto(`${origin}/dashboard/website-builder?project=${id(13)}`, { waitUntil: "networkidle" });
    const held = page.getByTestId("flagged-site");
    await held.waitFor({ timeout: 15_000 });
    await p.press(held.getByText(W.flaggedDetails, { exact: true }));
    const words = await held.innerText();
    check("what happened, what was found, and a price before the press", words.includes(W.flaggedBody) && words.includes(W.flaggedFound.script) && words.includes("https://x.example/a.js") && !/You can regenerate|External script/.test(words) && /\d/.test(await page.getByTestId("flagged-again").innerText()), words);
    await p.shot(`site-held-${tag}`);
    await p.press("flagged-again");
    await until(() => started.length === 1, 10_000);
    check("pressed, the same brief is made again", started.length === 1 && started[0].websiteId === id(13) && started[0].description === "Site για τον φούρνο μας" && store.user_websites.find((s) => s.id === id(13))?.status === "pending", started);
    check("and the page follows it", Boolean(await until(async () => (await held.count()) === 0, 10_000)));
    check("no error on the page, and nothing past its edge", p.errors.length === 0 && (await p.sideways()) <= 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
