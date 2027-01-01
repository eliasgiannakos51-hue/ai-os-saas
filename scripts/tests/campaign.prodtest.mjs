/*
 * THE CAMPAIGN, IN THE BUILT APP (docs/MASTER.md, Part 18 §5.10; the switch "campaign").
 *
 * Run: node scripts/tests/campaign.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/campaign.prodtest.mjs
 *
 * On a computer and on a phone: a project whose goal is a campaign has the sentence in its field and
 * nothing has started; the plan is posts, a poster and an email with one total, and says that
 * pictures need a key that is not here; one press makes all three from the same sentence, the
 * poster with the business's name as it is spelled, and puts them in the project. Nothing is sent
 * to anybody. With the switch closed the same sentence is read as it always was.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.flows, ME = MOCK_USER.id, PROJECT = "a0000000-0000-4000-8000-000000000061";
const SAID = "Καμπάνια για τα Χριστούγεννα: 20% σε όλα τα γλυκά μέχρι τις 24 Δεκεμβρίου";
const fresh = () => ({
  projects: [{ id: PROJECT, user_id: ME, name: "Χριστούγεννα", goal: SAID, status: "active", primary_colour: null, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z" }],
  project_flows: [], entity_links: [], generated_posts: [], generated_images: [], user_documents: [], user_websites: [], ai_presentations: [], work_versions: [],
  business_profiles: [{ user_id: ME, card_slug: null, card_published: false, desk: {}, profile: { name: "Ζαχαροπλαστείο η Κανέλα", address: "Κύπρου 12", phone: "2310 555 123", timezone: "Europe/Athens", currency: "EUR", products: [], colours: ["#b5622b"] } }],
});
const store = fresh(), asked = [], files = new Map();
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="#b5622b"/><text x="40" y="120" font-size="40" fill="#ffffff">-20%</text></svg>';
const app = await startStage({
  store,
  answer: (body) => {
    const tool = body.tool_choice?.name ?? body.tools?.[0]?.name ?? "", words = JSON.stringify(body.messages);
    asked.push({ tool, words });
    if (tool === "write_posts") return { tool, input: { posts: ["linkedin", "x", "instagram", "facebook", "threads"].map((platform) => ({ platform, text: `−20% στα γλυκά (${platform})`, hashtags: ["χριστούγεννα"] })) } };
    if (tool === "write_document") return { tool, input: { title: "−20% μέχρι τις 24", blocks: [{ kind: "paragraph", text: "Καλημέρα, όλα τα γλυκά με 20% λιγότερο." }] } };
    if (tool === "draw_svg") return { tool, input: { svg: SVG, title: "Αφίσα" } };
    return { text: "NONE" };
  },
  handle: ({ req, res, url, raw, json }) => {
    if (url.pathname === "/storage/v1/object/sign/ai-images" && req.method === "POST") return json(200, JSON.parse(raw.toString()).paths.map((path) => ({ path, signedURL: `/object/sign/ai-images/${path}?token=t`, error: null }))), true;
    const at = url.pathname.match(/^\/storage\/v1\/object\/(sign\/|authenticated\/|public\/)?(ai-images|create-attachments)\/(.+)$/);
    if (!at || req.method === "OPTIONS") return false;
    const key = `${at[2]}/${decodeURIComponent(at[3])}`;
    if (at[1] === "sign/" && req.method === "POST") return json(200, { signedURL: `/object/sign/${key}?token=t` }), true;
    if (req.method === "POST" || req.method === "PUT") { files.set(key, raw ?? Buffer.from(SVG)); return json(200, { Key: key, Id: key }), true; }
    if (!files.has(key)) return json(404, { message: "not found" }), true;
    res.writeHead(200, { "Content-Type": "image/png" });
    res.end(files.get(key));
    return true;
  },
  defaults: { generated_images: { status: "done", favourite: false }, generated_posts: { status: "done" } },
});

try {
  app.setFlags({ campaign: "staff", "business-profile": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p;
    Object.assign(store, fresh()); asked.length = 0;

    console.log(`\n== ${tag}: one sentence ==`);
    await page.goto(`${origin}/dashboard/my-business`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    const hrefs = await page.getByTestId("business-make").evaluateAll((all) => all.map((a) => decodeURIComponent(a.getAttribute("href"))));
    check("«Η επιχείρησή μου» offers one, and it opens Projects with the words", hrefs.some((h) => h.startsWith("/dashboard/projects?ask=Καμπάνια")), hrefs);
    await page.goto(`${origin}/dashboard/projects?id=${PROJECT}`, { waitUntil: "networkidle" });
    const field = page.getByTestId("project-flow-said");
    await field.waitFor({ timeout: 15_000 });
    check("its goal is in the field already, and nothing has started", (await field.inputValue()) === SAID && store.project_flows.length === 0 && asked.length === 0, await field.inputValue());
    await p.press("project-flow-plan");
    const plan = page.getByTestId("flow-plan");
    await plan.waitFor({ timeout: 10_000 });
    const steps = await page.getByTestId("flow-plan-step").evaluateAll((all) => all.map((e) => e.dataset.kind));
    check("the plan: a poster, posts and an email, each with its price, and one total", steps.join() === "poster,posts,letter" && /\d/.test(await page.getByTestId("flow-total").innerText()) && (await page.getByTestId("flow-plan-step").allInnerTexts()).every((t) => /έως \d+ credit/.test(t)), steps);
    check("the pictures need a key that is not here, and it says so", (await page.getByTestId("flow-unavailable").innerText()).includes(T.kinds.images));
    check("in the business's own colour", (await page.getByTestId("flow-colour").inputValue()) === "#b5622b");
    await plan.evaluate((e) => e.scrollIntoView({ block: "start" }));
    await p.shot(`campaign-${tag}-plan`);
    await p.press("flow-approve");
    if (await page.locator('[role="dialog"] .bg-button').count()) await p.press(page.locator('[role="dialog"] .bg-button'));
    await until(() => store.generated_posts.length + store.user_documents.length + store.generated_images.length === 3, 60_000);
    const ready = await until(() => store.project_flows[0]?.status === "done", 30_000);
    check("one press makes all three, and each is in the project", Boolean(ready) && store.entity_links.filter((l) => l.target_id === PROJECT).map((l) => l.source_table).sort().join() === "generated_images,generated_posts,user_documents", { steps: store.project_flows[0]?.steps, links: store.entity_links.map((l) => l.source_table), images: store.generated_images.map((i) => [i.status, i.id]), said: await page.getByTestId("flow-step").allInnerTexts() });
    const of = (tool) => asked.filter((a) => a.tool === tool);
    check("all from the same sentence", ["write_posts", "write_document", "draw_svg"].every((tool) => of(tool).length > 0 && of(tool).every((a) => a.words.includes("20% σε όλα τα γλυκά"))), asked.map((a) => a.tool));
    check("the poster names the business as it is spelled, in its colour; the email is only the email", of("draw_svg").every((a) => a.words.includes("Ζαχαροπλαστείο η Κανέλα · Κύπρου 12 · 2310 555 123") && a.words.includes("#b5622b")) && of("write_document").every((a) => /only the email/.test(a.words)));
    await p.shot(`campaign-${tag}-done`);
    await page.reload({ waitUntil: "networkidle" });
    const inside = await page.locator("main a[href^='/dashboard/']").evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute("href").split("?")[0]))].sort());
    check("and opens there in its own tool, with the field empty for the next thing", ["/dashboard/documents", "/dashboard/images", "/dashboard/posts"].every((h) => inside.some((x) => x.startsWith(h))) && (await field.inputValue()) === "", inside);
    check("nothing stands past the edge, and no error", (await p.sideways()) <= 1 && p.errors.length === 0, p.errors);

    app.setFlags({ campaign: "off", "business-profile": "staff" });
    Object.assign(store, fresh());
    await page.goto(`${origin}/dashboard/projects?id=${PROJECT}`, { waitUntil: "networkidle" });
    await field.waitFor({ timeout: 15_000 });
    check("with the switch closed the field is empty, as it was", (await field.inputValue()) === "");
    app.setFlags({ campaign: "staff", "business-profile": "staff" });
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
