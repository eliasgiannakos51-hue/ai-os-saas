/*
 * THE GAMES SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/10-Games.png, the switch "games-stage").
 *
 * Run: node scripts/tests/games-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/games-stage.prodtest.mjs
 *
 * A game from a sentence to an address a stranger plays it at: its plan, the
 * game, twenty plays by itself (one that breaks is caught and put right, one
 * that shows nothing is caught), one part changed with the game, a picture of
 * the person's own drawn in it, Restart, an earlier version, Publish and its
 * withdrawal. On a computer and on a phone, with the real hand in a real frame.
 */
import { deflateSync, crc32 } from "node:zlib";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();

// ---- a picture: 400 x 200, all of one colour, written here byte by byte
function png(w, h, [r, g, b]) {
  const part = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(w).fill(Buffer.from([r, g, b])))]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), part("IEND", Buffer.alloc(0))]);
}

const boxes = (over = {}) => Object.entries({ rules: "Πιάσε κουλούρια, απόφυγε τα καμένα.", levels: "Τρεις, κάθε μία πιο γρήγορη.", characters: "Καλάθι, κουλούρια, καμένο κουλούρι.", controls: "Βελάκια ή δάχτυλο.", win: "Είκοσι πόντοι.", ...over }).map(([kind, text]) => ({ kind, text }));
/** A game that draws every frame and moves with the keys; `trouble` is what is wrong with it. */
const game = (mark, trouble = "") => `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{margin:0;height:100%;background:#14213a;color:#fff;font-family:sans-serif}canvas{display:block}</style></head><body><p id="s">Πόντοι 0</p><canvas id="c" width="300" height="200"></canvas><button id="left">◀</button><button id="right">▶</button><script>
var x=150,score=0,c=document.getElementById("c").getContext("2d"),pic=null;
if(window.GAME_ART&&GAME_ART.pic1&&"${mark}"==="με εικόνα"){var i=new Image();i.onload=function(){pic=i;document.body.dataset.pic=i.naturalWidth+"x"+i.naturalHeight};i.src=GAME_ART.pic1}
function go(d){${trouble === "blank" ? "return;" : ""}x=Math.max(0,Math.min(300,x+d));score++;document.getElementById("s").textContent="Πόντοι "+score;${trouble === "throws" ? "undefinedThing.move();" : ""}}
addEventListener("keydown",function(e){if(e.key==="ArrowLeft")go(-9);if(e.key==="ArrowRight")go(9)});
document.getElementById("left").onclick=function(){go(-9)};document.getElementById("right").onclick=function(){go(9)};
document.body.dataset.mark="${mark}";
${trouble === "blank" ? "document.getElementById('s').remove();document.getElementById('left').remove();document.getElementById('right').remove();" : `(function loop(){c.fillStyle="#14213a";c.fillRect(0,0,300,200);c.fillStyle="#e2a65c";pic?c.drawImage(pic,x-20,150,40,20):c.fillRect(x-20,160,40,20);requestAnimationFrame(loop)})();`}
</script></body></html>`;

const store = { user_games: [], jobs: [] };
let next = { mark: "πρώτο", trouble: "" };
const asked = [];
const app = await startStage({
  store,
  defaults: { user_games: { html: null, versions: [], art: [], public_slug: null, updated_at: "2027-01-02T09:00:00.000Z" } },
  answer: (b) => {
    const tool = b.tools?.[0]?.name;
    const q = JSON.stringify(b.messages);
    asked.push(q);
    if (tool === "plan_game") return { tool, input: { title: "Πιάσε το κουλούρι", boxes: boxes() } };
    if (tool === "rewrite_box") return { tool, input: { text: "Πέντε, η τελευταία με βροχή." } };
    if (tool === "write_game") return { tool, input: { html: game(next.mark, next.trouble), text: "Έξι πίστες, κάθε μία με δικό της χρώμα." } };
    return { text: "OK" };
  },
});

try {
  const STAFF = await app.start("staff");
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    const tag = `${device.label}${editor ? "" : "-old"}`;
    console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
    store.user_games.length = 0;
    app.setFlags({ "editor-shell": editor ? "staff" : "off" });
    const p = await app.open(STAFF, device);
    const { page, press } = p;
    const row = () => store.user_games[0];
    const box = (kind) => page.locator(`[data-testid="game-box"][data-kind="${kind}"]`);
    const show = async () => { if (device.touch && editor) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const main = (inOld) => press(!editor ? inOld : device.touch ? "editor-primary-phone" : "editor-primary");
    const test = async (state) => Boolean(await until(async () => (await page.getByTestId("game-test").getAttribute("data-state").catch(() => null)) === state, 60_000));

    await page.goto(`${STAFF}/dashboard/games`, { waitUntil: "networkidle" });
    await p.say("Ένα παιχνίδι που πιάνεις κουλούρια με ένα καλάθι");
    await until(() => row());
    await show();
    await box("levels").waitFor({ timeout: 20_000 });
    check("the plan comes first, five parts, and no game yet", (await page.getByTestId("game-box").count()) === 5 && (await page.getByTestId("game-frame").count()) === 0);
    await press(box("levels"));
    await p.say("πέντε πίστες");
    check("one part of the plan changes, the others stay", Boolean(await until(() => row().plan.boxes[1].text.startsWith("Πέντε"))) && JSON.stringify(row().plan.boxes.filter((b) => b.kind !== "levels")) === JSON.stringify(boxes().filter((b) => b.kind !== "levels")));
    await show();
    if (await box("levels").getAttribute("aria-pressed") === "true") await press(box("levels"));

    // ---- written, and it breaks
    next = { mark: "πρώτο", trouble: "throws" };
    await main("game-build");
    await page.getByTestId("game-frame").waitFor({ timeout: 30_000 });
    const frame = () => page.frameLocator('[data-testid="game-frame"]');
    check("the game is there to be played", (await frame().locator("body").getAttribute("data-mark")) === "πρώτο");
    check("played by itself, it was caught breaking, with the error it gave", (await test("bad")) && (await page.getByTestId("game-test").innerText()).includes("undefinedThing"), await page.getByTestId("game-test").innerText().catch(() => "no line"));
    next = { mark: "διορθωμένο", trouble: "" };
    await press("game-repair");
    check("put right with one press: the model was told what happened, and the next one plays clean", Boolean(await until(() => asked.at(-1).includes("undefinedThing") && row().html.includes("διορθωμένο"), 30_000)) && (await test("ok")) && (await page.getByTestId("game-test").innerText()).includes("20 φορές"), await page.getByTestId("game-test").innerText().catch(() => "no line"));
    check("no hidden frame is left behind", (await page.locator("iframe").count()) === 1);
    await p.shot(`games-stage-${tag}`);

    // ---- played by hand
    const points = () => frame().locator("#s").innerText();
    if (device.touch) { await frame().locator("#right").tap(); await frame().locator("#right").tap(); } else { await frame().locator("#c").click(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight"); }
    check("it is played by hand, with what the device has", (await points()) === "Πόντοι 2", await points());
    await press("game-restart");
    check("Restart begins it again", Boolean(await until(async () => (await points()) === "Πόντοι 0")));
    if (!device.touch) { await page.keyboard.press("ArrowRight"); check("...and the keys are the game's at once", Boolean(await until(async () => (await points()) === "Πόντοι 1"))); }

    // ---- one part, with the game
    await press(box("levels"));
    check("the pressed part is the one that is picked", (await box("levels").getAttribute("aria-pressed")) === "true");
    await p.shot(`games-stage-${tag}-picked`);
    next = { mark: "έξι", trouble: "" };
    const settled = app.ledger.settled.length;
    await p.say("έξι πίστες με χρώματα");
    check("the part and the game change together, and nothing else of the plan", Boolean(await until(() => row().html.includes('mark="έξι"') && row().plan.boxes[1].text.startsWith("Έξι"), 30_000)) && row().plan.boxes[0].text === boxes()[0].text && asked.at(-1).includes("its levels") && app.ledger.settled.length === settled + 1);
    await show();
    await test("ok");

    // ---- a picture of one's own
    if (await box("levels").getAttribute("aria-pressed") === "true") await press(box("levels"));
    await page.locator('[data-testid="composer-attach-input"]').last().setInputFiles({ name: "καλάθι.png", mimeType: "image/png", buffer: png(400, 200, [226, 166, 92]) });
    check("the picture is kept small, at its own proportions", Boolean(await until(() => row().art.length === 1)) && row().art[0].width === 320 && row().art[0].height === 160 && row().art[0].label === "καλάθι.png" && (await page.getByTestId("game-art").count()) === 1, row().art.map((a) => [a.width, a.height]));
    next = { mark: "με εικόνα", trouble: "" };
    await p.say("το καλάθι να είναι η εικόνα μου");
    await until(() => row().html.includes('mark="με εικόνα"'), 30_000);
    check("the model is told its name and size and never its bytes", asked.at(-1).includes("GAME_ART.pic1 (320x160") && !asked.at(-1).includes("base64"), [asked.at(-1).includes("GAME_ART.pic1 (320x160"), asked.at(-1).match(/.{80}base64.{20}/)?.[0]]);
    await show();
    check("and the game draws it, sealed as it is", Boolean(await until(async () => (await frame().locator("body").getAttribute("data-pic")) === "320x160")) && (await test("ok")));
    const file = await p.download("game-download");
    check("the file that is taken away has the picture in it", (await import("node:fs")).readFileSync(file.path, "utf8").includes("window.GAME_ART="));

    // ---- an earlier version
    await press(page.getByTestId("game-versions").locator("summary"));
    await press(page.getByTestId("game-restore").first());
    check("an earlier version comes back", Boolean(await until(() => row().html.includes('mark="έξι"'))));

    // ---- its own address
    await main("game-publish");
    await press("public-address-on");
    check("published, it has an address of its own", Boolean(await until(() => /^[a-z0-9]{12}$/.test(row().public_slug ?? ""))) && (await page.getByTestId("public-address-link").innerText()).endsWith(`/g/${row().public_slug}`));
    const slug = row().public_slug;
    await press("public-address-copy");
    check("copied", Boolean(await until(async () => (await page.getByTestId("public-address-copy").innerText()).includes("Αντιγράφηκε"))));
    const stranger = await p.context.browser().newContext({ viewport: device.viewport });
    const visit = await stranger.newPage();
    const answer = await visit.goto(`${STAFF}/g/${slug}`, { waitUntil: "networkidle" });
    check("a stranger with no account plays it, and it is not for search engines", answer.status() === 200 && (await visit.frameLocator('[data-testid="public-game"]').locator("body").getAttribute("data-mark")) === "έξι" && (await visit.locator('meta[name="robots"]').getAttribute("content")).includes("noindex"));
    check("the page around it says nothing of whose it is", !(await visit.content()).includes(row().user_id));
    await p.shot(`games-stage-${tag}-published`);
    await press("public-address-off");
    await press("public-address-off");
    await until(() => row().public_slug === null);
    check("taken offline, the address answers no more", (await visit.goto(`${STAFF}/g/${slug}`)).status() === 404);
    await stranger.close();
    await page.keyboard.press("Escape");

    // ---- one that shows nothing
    next = { mark: "άδειο", trouble: "blank" };
    await p.say("κάνε το πιο δύσκολο");
    await until(() => row().html.includes("άδειο"), 30_000);
    await show();
    check("a game on which nothing ever appears is caught too", (await test("bad")) && (await page.getByTestId("game-test").innerText()).includes("Δεν φάνηκε τίποτα"), await page.getByTestId("game-test").innerText().catch(() => "no line"));
    check("nothing past the edge, nothing broken", (await p.sideways()) <= 0 && p.errors.every((e) => e.includes("undefinedThing")), p.errors.filter((e) => !e.includes("undefinedThing")));
    await p.context.close();
  }

  console.log("\n== what is refused ==");
  {
    const p = await app.open(STAFF);
    await p.page.goto(`${STAFF}/dashboard/games`, { waitUntil: "networkidle" });
    const id = store.user_games[0].id;
    const post = (path, data) => p.page.request.post(`${STAFF}/api/games/${id}${path}`, { data }).then((r) => r.status());
    check("a picture that is no picture, or one too large", (await post("/art", { data: "data:text/html;base64,AAAA", width: 10, height: 10 })) === 400 && (await post("/art", { data: `data:image/png;base64,${"A".repeat(150_000)}`, width: 10, height: 10 })) === 400 && (await post("/art", { data: "data:image/png;base64,AAAA", width: 9000, height: 10 })) === 400);
    store.user_games[0].html = null;
    check("a game that is not written has no address", (await post("/publish", { on: true })) === 409);
    app.setFlags({ "games-stage": "off", "editor-shell": "off" });
    check("with the switch off the new addresses are not there", (await post("/publish", { on: true })) === 404 && (await post("/art", {})) === 404 && (await post("", { action: "part", kind: "rules", instruction: "πιο απλοί" })) === 404);
    await p.page.goto(`${STAFF}/dashboard/games?record=${id}`, { waitUntil: "networkidle" });
    check("...and the screen is the one of before", (await p.page.getByTestId("games-stage").count()) === 0 && (await p.page.getByTestId("game-box").count()) === 5);
    await p.context.close();
  }
} catch (err) {
  check("the run reached its end", false, String(err?.stack ?? err).slice(0, 1500));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
