/*
 * THE IMAGE SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/14-Image.png, M14-Image.png, the switch "image-stage").
 *
 * Run: node scripts/tests/image-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/image-stage.prodtest.mjs
 *
 * Both providers are answered on this machine in their own shapes: Black Forest Labs as
 * a task that is asked for, looked at and fetched, Google as one answer. The pictures
 * they give are drawn here; the routes, the bucket's contents, what is painted, the
 * words on top and the files that come down are the real ones, and the files are opened
 * here with another program than the one that wrote them.
 */
import http from "node:http";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const { readProvenance } = await loadTs("src/lib/images/provenance.ts");
const EL = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.images;
const W = { "1:1": [1024, 1024], "4:5": [928, 1152], "9:16": [768, 1344], "16:9": [1344, 768], "3:2": [1248, 832] };
const K = { "1K": 1, "2K": 2, "4K": 4, "8K": 8 };
const draw = (w, h, ground, subject, more = "") => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="${ground}"/><rect y="66" width="100" height="34" fill="#00000022"/><circle cx="50" cy="52" r="24" fill="none" stroke="${subject}" stroke-width="11"/>${more}</svg>`)).png().toBuffer();

/** What each provider was asked, and what it answers. */
const calls = [];
let down = null;
let declined = false;
const ready = new Map();
let n = 0;
const GROUNDS = ["#e9e4dc", "#d9cbb5", "#b98a5e", "#dfe3e0"];
const providers = http.createServer((req, res) => {
  let raw = [];
  req.on("data", (c) => raw.push(c));
  req.on("end", async () => {
    raw = Buffer.concat(raw);
    const json = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    const url = new URL(req.url, "http://x");
    const here = `http://127.0.0.1:${providers.address().port}`;
    if (url.pathname === "/v1/get_result") {
      const task = ready.get(url.searchParams.get("id"));
      if (!task) return json(404, { status: "Task not found" });
      if (task.looks++ < 1) return json(200, { id: task.id, status: "Pending", result: null });
      return json(200, task.declined ? { id: task.id, status: "Content Moderated", result: null } : { id: task.id, status: "Ready", result: { sample: `${here}/delivery/${task.id}.png` } });
    }
    const file = url.pathname.match(/^\/delivery\/(.+)\.png$/);
    if (file) { res.writeHead(200, { "Content-Type": "image/png" }); return res.end(ready.get(file[1]).data); }
    const body = JSON.parse(raw.toString() || "{}");
    const bfl = url.pathname.match(/^\/v1\/(flux[\w.-]+)$/);
    const google = url.pathname.match(/^\/v1beta\/models\/([\w.-]+):generateContent$/);
    const images = bfl ? (body.images ?? []).map((b) => Buffer.from(b, "base64")) : google ? body.contents[0].parts.filter((p) => p.inlineData).map((p) => Buffer.from(p.inlineData.data, "base64")) : [];
    const prompt = bfl ? body.prompt : (google ? body.contents[0].parts.find((p) => p.text)?.text : "") ?? "";
    const call = { who: bfl ? "bfl" : "google", model: (bfl ?? google)?.[1], prompt, images: images.length, body, key: req.headers["x-key"] ?? req.headers["x-goog-api-key"] };
    calls.push(call);
    if (down === "both" || down === call.who) return json(503, { detail: "down" });
    const size = bfl ? String(body.resolution ?? "1k").toUpperCase() : body.generationConfig.imageConfig.imageSize;
    const aspect = bfl ? body.aspect_ratio : body.generationConfig.imageConfig.aspectRatio;
    let [w, h] = W[aspect] ?? [1024, 1024];
    if (!aspect && images[0]) { const m = await sharp(images[0]).metadata(); const k = Math.max(1024, 0) / Math.max(m.width, m.height); [w, h] = [Math.round(m.width * k), Math.round(m.height * k)]; }
    [w, h] = [w * K[size], h * K[size]];
    const i = n++;
    let data;
    if (/isolated on a transparent background/.test(prompt) || body.generationConfig?.imageConfig?.background === "TRANSPARENT") data = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 100 100"><circle cx="50" cy="52" r="24" fill="none" stroke="#b5651d" stroke-width="11"/></svg>`)).png().toBuffer();
    else if (/flat, even green/.test(prompt)) data = await draw(w, h, "#00ff00", "#b5651d").then(() => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#00ff00"/><circle cx="50" cy="52" r="24" fill="none" stroke="#b5651d" stroke-width="11"/></svg>`)).png().toBuffer());
    else if (/painted over in bright magenta/.test(prompt)) data = await draw(w, h, "#1d4ed8", "#1d4ed8");
    else if (/Reproduce this exact image/.test(prompt) || body.generationConfig?.imageConfig?.task === "UPSCALE") data = await sharp(images[0]).resize(w, h, { fit: "fill" }).jpeg().toBuffer();
    else if (/Change this image|Replace only the background/.test(prompt)) data = await draw(w, h, "#f2c230", "#7a3e12");
    else data = await draw(w, h, GROUNDS[i % 4], "#b5651d");
    if (bfl) { const id = `t${i}`; ready.set(id, { id, data, looks: 0, declined }); return json(200, { id, polling_url: `${here}/v1/get_result?id=${id}` }); }
    if (declined) return json(200, { candidates: [{ finishReason: "IMAGE_SAFETY", content: { parts: [] } }] });
    return json(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ inlineData: { mimeType: data[0] === 0xff ? "image/jpeg" : "image/png", data: data.toString("base64") } }] } }] });
  });
});
await new Promise((r) => providers.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${providers.address().port}`;

const store = { generated_images: [], chat_memory: [] };
const objects = new Map();
/** What the one who looks at a made picture says of each, in the order they are shown to it (lib/safety/seen.ts). */
const looks = [];
let wrong = () => false;
const app = await startStage({
  store,
  answer: (body) => {
    if (body.tools?.[0]?.name !== "seen") return null;
    looks.push(body);
    return { tool: "seen", input: wrong(looks.length) ? { show: false, reason: "copied" } : { show: true } };
  },
  env: { GEMINI_API_KEY: "", GOOGLE_API_KEY: "", BFL_API_KEY: "", BFL_TEST_BASE: base, GEMINI_TEST_BASE: base, VERCEL: "" },
  defaults: { generated_images: { status: "done", busy_since: null, error: null, created_at: "2027-01-02T09:00:00.000Z" } },
  handle: ({ req, res, url, raw, json }) => {
    if (url.pathname === "/storage/v1/object/sign/ai-images" && req.method === "POST") return json(200, JSON.parse(raw.toString()).paths.map((path) => (objects.has(path) ? { path, signedURL: `/object/sign/ai-images/${path}?token=t`, error: null } : { path, signedURL: null, error: "not found" }))), true;
    const at = url.pathname.match(/^\/storage\/v1\/object\/(sign\/|authenticated\/|public\/)?ai-images(?:\/(.+))?$/);
    if (!at || req.method === "OPTIONS") return false;
    if (req.method === "DELETE") { for (const p of JSON.parse(raw.toString() || "{}").prefixes ?? []) objects.delete(p); return json(200, []), true; }
    const key = decodeURIComponent(at[2] ?? "");
    if (at[1] === "sign/" && req.method === "POST") return objects.has(key) ? (json(200, { signedURL: `/object/sign/ai-images/${key}?token=t` }), true) : (json(400, { statusCode: "404", error: "not_found", message: "Object not found" }), true);
    if (req.method === "POST" || req.method === "PUT") {
      const mark = raw.subarray(0, raw.indexOf("\r\n"));
      const form = mark.toString().startsWith("--");
      const from = form ? raw.indexOf("\r\n\r\n", raw.lastIndexOf("Content-Type:")) + 4 : 0;
      objects.set(key, Buffer.from(form ? raw.subarray(from, raw.indexOf(Buffer.concat([Buffer.from("\r\n"), mark]), from)) : raw));
      return json(200, { Key: key, Id: key }), true;
    }
    if (!objects.has(key)) return json(404, { message: "not found" }), true;
    const data = objects.get(key);
    res.writeHead(200, { "Content-Type": data[0] === 0xff ? "image/jpeg" : "image/png", ...(url.searchParams.get("download") ? { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(url.searchParams.get("download"))}` } : {}) });
    res.end(data);
    return true;
  },
});
const dots = async (data, points) => { const { data: d, info } = await sharp(data).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return points.map(([x, y]) => [...d.subarray((Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 4).subarray(0, 4)]); };
const near = (a, b, most = 14) => a.slice(0, 3).every((v, i) => Math.abs(v - b[i]) <= most);

try {
  const BOTH = await app.start("staff", { BFL_API_KEY: "placeholder", GEMINI_API_KEY: "placeholder" });
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    const tag = `${device.label}${editor ? "" : "-old"}`;
    console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
    for (const k of Object.keys(store)) store[k].length = 0;
    objects.clear();
    calls.length = 0;
    store.chat_memory.push({ id: "m1", user_id: MOCK_USER.id, memory_text: "Χρώματα επιχείρησης: navy, χρυσό", times_seen: 1, last_seen_at: "2027-01-01T00:00:00Z", surface: "chat", kind: "fact" });
    app.setFlags({ "editor-shell": editor ? "staff" : "off" });
    const p = await app.open(BOTH, device);
    const { page, press } = p;
    const phone = device.touch && editor;
    const show = async () => { if (phone) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const primary = !editor ? null : device.touch ? "editor-primary-phone" : "editor-primary";
    const pick = (id, value) => press(page.locator(`[data-testid="${id}"][data-value="${value}"]:visible`).first());
    const row = () => store.generated_images[0];
    const settled = () => until(async () => (await page.getByTestId("image-working").count()) === 0, 60_000);
    const hero = () => page.locator('[data-testid="image-hero"] img');
    const loaded = () => until(async () => (await hero().evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false)));

    await page.goto(`${BOTH}/dashboard/images`, { waitUntil: "networkidle" });
    await p.shot(`image-stage-${tag}-empty`);
    check("the empty screen: one field, with the kind, the quality and the shape in it", (await page.locator("textarea").count()) === 1 && (await page.getByTestId("image-pick-quality").inputValue()) === "draft" && (await page.getByTestId("image-start-settings").count()) === 0);
    await press("image-more");
    check("«More» opens the rest, with every price", /\d/.test(await page.getByTestId("editor-price").first().innerText()) && (await page.locator('[data-testid="image-style"]:visible').count()) === 2);
    await press("image-more");
    await page.getByTestId("image-pick-ratio").selectOption("4:5");
    await p.say("Ένα κουλούρι σε μαρμάρινο πάγκο");
    await until(() => store.generated_images.length === 1, 40_000);
    await settled();
    await show();
    await until(async () => (await page.locator('[data-testid="image-variant"]:visible').count()) === 4);
    check("four variations, the first one picked", (await page.locator('[data-testid="image-variant"]:visible').count()) === 4 && (await page.locator('[data-testid="image-variant"][data-value="0"]:visible').first().getAttribute("aria-pressed")) === "true", await page.locator('[data-testid="image-variant"]').count());
    check("drafts are made by the small model, in the shape that was picked, and told to draw no letters", calls.length === 4 && calls.every((c) => c.model === "flux-3-image-klein" && c.body.aspect_ratio === "4:5" && c.body.resolution === "1k" && /Do not draw any letters/.test(c.prompt) && !("grounding" in c.body)), calls[0]?.body);
    check("the person's words went whole", calls[0].prompt.endsWith("Ένα κουλούρι σε μαρμάρινο πάγκο"));
    const first = objects.get(row().variants[0].path);
    check("each is marked as AI-made inside the file", readProvenance(first).verdict === "ai", readProvenance(first));
    check("the four were paid at what they cost", app.ledger.settled.length > 0 && row().credits_charged > 0, row().credits_charged);
    await loaded();
    await p.shot(`image-stage-${tag}`);
    check("nothing stands past the edge of the screen", (await p.sideways()) <= 0, await p.sideways());

    // ---- one changed with words, and back
    await pick("image-variant", "1");
    await p.say("πιο ζεστό φως");
    await until(() => row().variants[1].previous.length === 1, 30_000);
    await settled();
    await show();
    check("only the picked one changed", row().variants[0].previous.length === 0 && calls.at(-1).images === 1 && /Change this image/.test(calls.at(-1).prompt) && near((await dots(objects.get(row().variants[1].path), [[0.05, 0.05]]))[0], [242, 194, 48]));
    await page.getByTestId("image-back").first().waitFor({ timeout: 15_000 });
    const changed = row().variants[1].path;
    await press(page.getByTestId("image-back").first());
    check("the one it was before comes back with a press, and the new one stays among them", Boolean(await until(() => row().variants[1].path !== changed && row().variants[1].previous.includes(changed))));

    // ---- only the painted area
    await until(async () => (await page.locator('[data-testid="image-variant"][data-value="0"]:visible').count()) > 0);
    await pick("image-variant", "0");
    await press("image-tool-area");
    await loaded();
    await p.say("μια μπλε κούπα");
    check("with nothing painted it asks for that first, and nothing is spent", Boolean(await until(async () => (await page.locator("body").innerText()).includes(EL.stage.paintFirst))) && !calls.some((c) => /magenta/.test(c.prompt)));
    await show();
    const paint = page.getByTestId("image-paint");
    await paint.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const b = await paint.boundingBox();
    if (device.touch) {
      const cdp = await p.context.newCDPSession(page);
      const at = (x, y) => [{ x: b.x + b.width * x, y: b.y + b.height * y }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0.78, 0.18) });
      for (const x of [0.8, 0.84, 0.88]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(x, 0.2) });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await page.mouse.move(b.x + b.width * 0.78, b.y + b.height * 0.18);
      await page.mouse.down();
      for (const x of [0.8, 0.84, 0.88]) await page.mouse.move(b.x + b.width * x, b.y + b.height * 0.2);
      await page.mouse.up();
    }
    await p.shot(`image-stage-${tag}-area`);
    const source = objects.get(row().variants[0].path);
    await p.say("μια μπλε κούπα");
    await until(() => row().variants[0].previous.length === 1, 30_000);
    await settled();
    await show();
    const made = objects.get(row().variants[0].path);
    const [inA, outA, subjectA] = await dots(made, [[0.84, 0.2], [0.2, 0.2], [0.5, 0.28]]);
    const [, outB, subjectB] = await dots(source, [[0.84, 0.2], [0.2, 0.2], [0.5, 0.28]]);
    check("the area is new, and outside it every dot is the one that was there", near(inA, [29, 78, 216]) && outA.join() === outB.join() && subjectA.join() === subjectB.join(), [inA, outA, outB, subjectA, subjectB, calls.slice(-2).map((c) => [c.model, c.images]), (await page.locator("body").innerText()).slice(0, 900)]);
    check("the model was shown the picture and where", calls.at(-1).images === 2);

    // ---- no background
    await press("image-tool-background");
    await press("image-cutout");
    await until(() => row().variants[0].previous.length === 2, 30_000);
    await settled();
    const cut = await dots(objects.get(row().variants[0].path), [[0.03, 0.03], [0.5, 0.28]]);
    check("the background goes, and the subject stays", cut[0][3] === 0 && cut[1][3] > 200, cut);

    // ---- words and a logo on top: free
    const before = calls.length;
    await pick("image-variant", "2");
    await show();
    await press("image-tool-text");
    await p.say("Φρέσκο κάθε πρωί");
    await until(() => row().variants[2].layers?.length === 1);
    await show();
    check("words go on top as they were typed, with no model and no credits", row().variants[2].layers[0].text === "Φρέσκο κάθε πρωί" && calls.length === before);
    const layer = page.getByTestId("image-layer").first();
    await layer.waitFor({ timeout: 10_000 });
    await press(layer);
    await page.locator('[data-testid="image-plate"]:visible').first().waitFor();
    await press("image-plate");
    await until(() => row().variants[2].layers[0].plate === true);
    await layer.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
    check("…and can be moved", Boolean(await until(() => row().variants[2].layers[0].y > 0.16)), row().variants[2].layers);
    await press("image-tool-brand");
    const logo = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="120"><rect width="300" height="120" rx="20" fill="#c62828"/></svg>')).png().toBuffer();
    await page.getByTestId("image-logo-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logo });
    check("the logo is kept for next time and put on the picture", Boolean(await until(() => row().variants[2].layers?.some((l) => l.kind === "logo"))) && objects.has(`${MOCK_USER.id}/brand/logo.png`));
    await until(async () => (await page.getByTestId("image-layer").count()) === 2);
    await p.shot(`image-stage-${tag}-text`);

    // ---- final, and the file
    await pick("image-size", "2K");
    const final = primary ? () => press(primary) : async () => press(page.locator('[data-testid="image-send"]:visible').first());
    if (primary) {
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), final()]);
      const bytes = readFileSync(await file.path());
      const meta = await sharp(bytes).metadata();
      check("final: the best model, from the picture itself, at the size that was picked", calls.at(-1).model === "gemini-3-pro-image" && calls.at(-1).images === 1 && calls.at(-1).body.generationConfig.imageConfig.imageSize === "2K" && row().variants[2].fullSize === "2K", calls.at(-1).body.generationConfig);
      const at = row().variants[2].layers.find((l) => l.kind === "logo");
      const [dot] = await dots(bytes, [[at.x, at.y]]);
      check("the file has the words and the logo in it, at its full size", Math.max(meta.width, meta.height) >= 2000 && near(dot, [198, 40, 40], 24), [meta.width, meta.height, dot, file.suggestedFilename()]);
      check("…and says it is AI-made", readProvenance(bytes).verdict === "ai");
      const paidFor = calls.length;
      await settled();
      await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), final()]);
      check("taken again it is the same file, and free", calls.length === paidFor);
    }

    // ---- larger
    await press("image-tool-upscale");
    const [big] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), pick("image-upscale", "4K")]);
    void big;
    const up = calls.at(-1);
    check("upscale sends the picture and no words", up.model === "gemini-nano-banana-3" && up.prompt === "" && up.body.generationConfig.imageConfig.task === "UPSCALE" && !("aspectRatio" in up.body.generationConfig.imageConfig), up.body.generationConfig);
    await settled();

    // ---- the same product, the brand's colours, an advertisement
    await press("image-send");
    await press("image-ad");
    await p.say("Μόνο αυτό το Σάββατο −20%");
    await until(() => store.generated_images.length === 2, 40_000);
    await settled();
    const ad = store.generated_images.find((r) => r.id !== row().id) ?? store.generated_images[1];
    const adCall = calls.at(-1);
    check("an advertisement: new pictures of this product, with the person's words on top of them", adCall.images === 1 && /advertising photograph/.test(adCall.prompt) && ad.variants.every((v) => v.layers?.[0]?.text === "Μόνο αυτό το Σάββατο −20%"), [adCall.images, ad.variants[0]]);
    await show();
    if (!device.touch) await p.shot(`image-stage-${tag}-ad`);
    check("no fault in the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== with one key, and what goes wrong ==");
  {
    for (const k of Object.keys(store)) store[k].length = 0;
    calls.length = 0;
    app.setFlags({ "editor-shell": "staff" });
    const ONE = await app.start("staff", { BFL_API_KEY: "placeholder" });
    const p = await app.open(ONE, DESKTOP);
    const { page, press } = p;
    const body = () => page.locator("body").innerText();
    await page.goto(`${ONE}/dashboard/images`, { waitUntil: "networkidle" });
    await press("image-more");
    await press(page.locator('[data-testid="image-count"][data-value="1"]:visible').first());
    await press(page.locator('[data-testid="image-ratio"][data-value="3:2"]:visible').first());
    await page.getByTestId("image-references").setInputFiles([{ name: "a.png", mimeType: "image/png", buffer: await draw(300, 300, "#ffffff", "#b5651d") }, { name: "b.png", mimeType: "image/png", buffer: await draw(300, 300, "#ffffff", "#b5651d") }]);
    await until(async () => (await page.getByTestId("image-reference").count()) === 2);
    await p.say("Το ίδιο κουλούρι σε καλάθι");
    await until(() => store.generated_images.length === 1, 30_000);
    const row = store.generated_images[0];
    check("one picture, 3:2, with the two photos of the product", calls.length === 1 && calls[0].images === 2 && calls[0].body.aspect_ratio === "3:2" && row.variants.length === 1 && row.variants[0].aspect === "3:2" && row.aspect === "16:9", [calls[0]?.images, row.aspect, row.variants]);
    await until(async () => (await page.getByTestId("image-working").count()) === 0);
    await press("image-tool-background");
    await press("image-cutout");
    await until(() => row.variants[0].previous.length === 1 || store.generated_images[0].variants[0].previous.length === 1, 30_000);
    const cut = await dots(objects.get(store.generated_images[0].variants[0].path), [[0.03, 0.03], [0.5, 0.28]]);
    check("with no model that cuts out, the plain colour is taken out here", /green \(#00FF00\)/.test(calls.at(-1).prompt) && cut[0][3] === 0 && cut[1][3] > 200, [calls.at(-1).prompt.slice(0, 80), cut]);
    await until(async () => (await page.getByTestId("image-working").count()) === 0);
    await press("image-tool-upscale");
    await Promise.all([page.waitForEvent("download", { timeout: 90_000 }), press(page.locator('[data-testid="image-upscale"][data-value="8K"]:visible').first())]);
    const eight = await sharp(objects.get(store.generated_images[0].variants[0].fullPath), { limitInputPixels: false }).metadata();
    check("8K is made by enlarging the 4K", calls.at(-1).body.resolution === "4k" && Math.max(eight.width, eight.height) >= 8000, [eight.width, eight.height]);

    const had = app.credits[0].credits_remaining;
    await page.goto(`${ONE}/dashboard/images`, { waitUntil: "networkidle" });
    app.credits[0].credits_remaining = 0;
    const asked = calls.length;
    await p.say("Μια καρέκλα");
    check("no credits: said, and nobody is asked", Boolean(await until(async () => (await body()).includes(EL.errors.insufficient))) && calls.length === asked);
    app.credits[0].credits_remaining = had;
    down = "both";
    const released = app.ledger.released.length;
    await p.say("Μια καρέκλα");
    check("the provider is down: said, nothing taken", Boolean(await until(async () => (await body()).includes(EL.errors.unavailable), 30_000)) && app.ledger.released.length > released && app.credits[0].credits_remaining === had);
    down = null;
    declined = true;
    await p.say("Κάτι που δεν επιτρέπεται");
    check("declined: said as such, nothing taken", Boolean(await until(async () => (await body()).includes(EL.errors.refused), 30_000)) && app.credits[0].credits_remaining === had);
    declined = false;
    check("no fault in the page", p.errors.length === 0, p.errors);
    await p.context.close();

    down = "bfl";
    const q = await app.open(BOTH, DESKTOP);
    await q.page.goto(`${BOTH}/dashboard/images`, { waitUntil: "networkidle" });
    await q.press("image-more");
    await q.press(q.page.locator('[data-testid="image-quality"][data-value="high"]:visible').first());
    await q.press(q.page.locator('[data-testid="image-count"][data-value="1"]:visible').first());
    const rows = store.generated_images.length;
    await q.say("Ένα τραπέζι");
    check("one provider down: another makes it, and it costs no more", Boolean(await until(() => store.generated_images.length === rows + 1, 30_000)) && calls.at(-1).who === "google" && calls.at(-1).model === "gemini-nano-banana-3", calls.slice(-3).map((c) => c.model));
    down = null;
    await q.context.close();

    // ---- looked at before anybody has it: the switch "made-check"
    app.setFlags({ "made-check": "everyone" });
    looks.length = 0;
    const s = await app.open(BOTH, DESKTOP);
    await s.page.goto(`${BOTH}/dashboard/images`, { waitUntil: "networkidle" });
    wrong = (n) => n === 2;
    const before = store.generated_images.length, kept = objects.size;
    await s.say("Μια κούπα καφέ");
    await until(() => store.generated_images.length === before + 1 && store.generated_images.at(-1).credits_charged > 0, 40_000);
    const three = store.generated_images.at(-1), small = await sharp(Buffer.from(looks[0]?.messages[0].content[0].source.data ?? "", "base64")).metadata();
    check("one of four held back: three are kept and shown, and the fourth is nowhere", looks.length === 4 && three.variants.length === 3 && objects.size === kept + 3 && Boolean(await until(async () => (await s.page.locator('[data-testid="image-variant"]:visible').count()) === 3)), [looks.length, three.variants.length, objects.size - kept]);
    check("it was shown a small one, on the smallest model", Math.max(small.width, small.height) === 768 && /haiku/.test(looks[0].model), [small.width, small.height, looks[0].model]);
    await until(async () => (await s.page.getByTestId("image-working").count()) === 0);
    await s.shot("image-stage-desktop-three");
    wrong = () => true;
    await s.page.goto(`${BOTH}/dashboard/images`, { waitUntil: "networkidle" });
    const rowsNow = store.generated_images.length, filesNow = objects.size, creditsNow = app.credits[0].credits_remaining;
    await s.say("Μια κούπα καφέ με ένα σήμα");
    check("all held back: said kindly, nothing kept and nothing taken", Boolean(await until(async () => (await s.page.locator("body").innerText()).includes(EL.errors.refused), 40_000)) && store.generated_images.length === rowsNow && objects.size === filesNow && app.credits[0].credits_remaining === creditsNow);
    await s.shot("image-stage-desktop-held-back");
    check("no fault on the page", s.errors.length === 0, s.errors);
    wrong = () => false;
    app.setFlags({ "made-check": "off" });
    await s.context.close();
  }

  console.log("\n== no key, right to left, and the switch ==");
  {
    const NONE = await app.start("staff");
    const p = await app.open(NONE, DESKTOP);
    await p.page.goto(`${NONE}/dashboard/images`, { waitUntil: "networkidle" });
    check("with no key it opens on designs, which need none", (await p.page.getByTestId("image-pick-kind").inputValue()) === "design");
    await p.page.getByTestId("image-pick-kind").selectOption("qr");
    await p.say("https://ionexa.ai");
    check("a QR code as before", Boolean(await until(async () => (await p.page.locator("canvas, svg[data-testid*=qr], [data-testid*=qr]").count()) > 0)));
    await p.context.close();
    const ar = await app.open(BOTH, PHONE, "ar");
    await ar.page.goto(`${BOTH}/dashboard/images`, { waitUntil: "networkidle" });
    await ar.say("كعكة سمسم");
    await until(async () => (await ar.page.locator('[data-testid="image-variant"]:visible').count()) === 4, 40_000);
    await ar.shot("image-stage-ar");
    // Chinese has no spaces to break a line at: a long description must still fit the phone.
    await ar.say("一块刚出炉的希腊芝麻蛋糕放在大理石桌面上早晨的阳光从左边的窗户照进来背景虚化");
    await until(async () => (await ar.page.locator("body").innerText()).includes("芝麻蛋糕"), 20_000);
    check("Chinese, without a space in it, fits the phone", (await ar.sideways()) <= 0, await ar.sideways());
    check("right to left on a phone, nothing past the edge", (await ar.sideways()) <= 0, await ar.sideways());
    await ar.context.close();
    app.setFlags({ "image-stage": "off" });
    const off = await app.open(BOTH, DESKTOP);
    await off.page.goto(`${BOTH}/dashboard/images`, { waitUntil: "networkidle" });
    check("off: Image as before", (await off.page.getByTestId("image-pick-kind").count()) === 0 && (await off.page.locator("textarea").count()) === 1);
    const status = await off.page.evaluate(async () => (await fetch("/api/images/pictures", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status);
    check("…and the new route answers that it is not there", status === 404, status);
    await off.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  providers.close();
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
