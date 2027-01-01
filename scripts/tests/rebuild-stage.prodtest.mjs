/*
 * REBUILD ON THE SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/07-Rebuild.png; the switch "rebuild-stage").
 *
 * Run: node scripts/tests/rebuild-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/rebuild-stage.prodtest.mjs
 *
 * The model is answered on this machine with an app that works, one that breaks when a
 * button of it is pressed and one that never answers; the trial of each (lib/rebuild/try-out.ts)
 * is the real one, in the real sealed frame. The rows and the credits are the real ones.
 */
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const LABELS = ["Ημερομηνίες και διαθεσιμότητα", "Σελίδα για κάθε δωμάτιο", "Κράτηση με ημερολόγιο", "Πίνακας για σένα", "Email επιβεβαίωσης", "Ακύρωση από τον πελάτη", "Δύο γλώσσες", "Κριτικές επισκεπτών"];
const NOTES = ["Ποιες μέρες είναι ελεύθερες", "Φωτογραφίες, παροχές, τιμή", "Όνομα, email, ημερομηνίες", "Κρατήσεις, πληρότητα, έσοδα", "Στον πελάτη και σε σένα", "Με τους δικούς σου όρους", "Ελληνικά και αγγλικά", "Αστέρια και λόγια"];
const PLAN = { title: "Δωμάτια Αλκυόνη", boxes: [{ kind: "screens", text: "Ημερολόγιο, δωμάτιο, κράτηση." }, { kind: "data", text: "Δωμάτια και κρατήσεις." }, { kind: "actions", text: "Νέα κράτηση, ακύρωση." }, { kind: "look", text: "Γαλάζιο της θάλασσας, λευκό." }] };
const DEFINITION = { title: "Δωμάτια", collections: [{ key: "bookings", label: "Κρατήσεις", visibility: "own", fields: [{ key: "name", label: "Όνομα", type: "text", required: true }] }], screens: [{ key: "new", label: "Νέα κράτηση", kind: "form", collection: "bookings", role: "customer" }], notifications: [] };
/** Two screens, a form, a list: nine buttons, the last two seen only once something is booked. `extra` goes into its code. */
const appOf = (version, extra = "") => `<!DOCTYPE html><html lang="el"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Αλκυόνη</title>
<style>body{margin:0;font-family:sans-serif;background:#eef6fa;color:#12303f}header{display:flex;gap:8px;padding:16px;background:#1d5b79;color:#fff}button{min-height:44px;border:0;border-radius:10px;padding:0 16px;background:#1d5b79;color:#fff}main{padding:24px}input{min-height:40px;margin:6px 6px 6px 0}.room{background:#fff;border-radius:14px;padding:16px;margin:10px 0}</style></head>
<body data-version="${version}"><header><strong>Δωμάτια Αλκυόνη</strong><button type="button" id="go-rooms">Δωμάτια</button><button type="button" id="go-list">Κρατήσεις</button></header><main id="main"></main>
<script>
var ROOMS=["Θάλασσα","Κήπος","Σοφίτα"],booked=[],main=document.getElementById("main");
function button(text,f){var b=document.createElement("button");b.type="button";b.textContent=text;b.addEventListener("click",f);return b}
function rooms(){main.innerHTML="<h1>Διάλεξε δωμάτιο</h1>";ROOMS.forEach(function(r){var d=document.createElement("div");d.className="room";d.innerHTML="<h2>"+r+"</h2>";d.appendChild(button("Κράτηση: "+r,function(){form(r)}));main.appendChild(d)})}
function form(r){main.innerHTML="<h1>"+r+"</h1><section id='book'><input name='who' aria-label='Όνομα'><input name='mail' type='email' aria-label='Email'><input name='day' type='date' aria-label='Ημέρα'></section>";var s=document.getElementById("book");s.appendChild(button("Κλείσε το",function(){var v=s.querySelectorAll("input");if(!v[0].value||v[1].value.indexOf("@")<0||!v[2].value)return;booked.push({r:r,who:v[0].value});list()}))}
function list(){main.innerHTML="<h1>Κρατήσεις</h1>"+(booked.length?"":"<p>Καμία ακόμα</p>");booked.forEach(function(b,i){var d=document.createElement("div");d.className="room";d.textContent=b.r+" — "+b.who+" ";d.appendChild(button("Ακύρωση",function(){booked.splice(i,1);list()}));main.appendChild(d)})}
document.getElementById("go-rooms").addEventListener("click",rooms);document.getElementById("go-list").addEventListener("click",list);rooms();
${extra}
</script></body></html>`;
let next = appOf("1");
const asked = [];
const answer = (body) => {
  const tool = body.tools?.[0]?.name, text = JSON.stringify(body.messages);
  asked.push({ tool, text, schema: JSON.stringify(body.tools?.[0]?.input_schema ?? {}) });
  if (tool === "list_features") return { tool, input: { features: LABELS, notes: NOTES } };
  if (tool === "plan_app") return { tool, input: /"collections"/.test(JSON.stringify(body.tools[0].input_schema)) ? DEFINITION : PLAN };
  if (tool === "rewrite_box") return { tool, input: { text: "Βαθύ μπλε και χρυσό." } };
  if (tool === "write_app") return { tool, input: { html: next } };
  return { text: "OK" };
};
const store = { rebuild_projects: [] };
const app = await startStage({ store, answer, defaults: { rebuild_projects: { html: null, versions: [], has_app_phase: false, app_definition: null, subdomain: null, is_active: false, published_at: null, reference: null } } });

try {
  const origin = await app.start("customer");
  const flags = (more = {}) => app.setFlags({ "rebuild-stage": "everyone", "editor-shell": "everyone", ...more });
  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== ${device.label} ==`);
    flags();
    store.rebuild_projects.length = 0;
    asked.length = 0;
    app.credits[0].credits_remaining = 3000;
    next = appOf("1");
    const p = await app.open(origin, device), { page, press } = p;
    const primary = () => page.locator(`[data-testid="${device.touch ? "editor-primary-phone" : "editor-primary"}"]:visible`).first();
    const row = () => store.rebuild_projects[0];
    const quiet = () => until(async () => (await page.getByTestId("rebuild-working").count()) === 0, 60_000);
    await page.goto(`${origin}/dashboard/rebuild`, { waitUntil: "networkidle" });
    await p.say("Κρατήσεις για τα δωμάτιά μου, κάτι σαν τα μεγάλα sites αλλά δικό μου");
    await page.getByTestId("rebuild-features").waitFor({ timeout: 30_000 });
    await quiet();
    const card = (n) => page.getByTestId("rebuild-feature").nth(n);
    check("what such apps do, each with what it gives", (await page.getByTestId("rebuild-feature").count()) === 8 && (await card(0).innerText()).includes("Ποιες μέρες είναι ελεύθερες"));
    await press(card(7).locator("input"));
    const phase = async (n) => (await page.locator(`[data-testid="rebuild-phase"][data-phase="${n}"]`).innerText()).replace(/\s+/g, " ");
    check("in phases, with their price, and what was not ticked is for later", (await phase(1)).includes("Πίνακας για σένα") && /~\d+ credits?/.test(await phase(1)) && (await phase(2)).includes("Δύο γλώσσες") && /~\d+ credits?/.test(await phase(2)) && (await phase(0)).includes("Κριτικές") && (await card(7).getAttribute("data-on")) === "false", [await phase(1), await phase(2), await phase(0)]);
    const calls = asked.length, credits = app.credits[0].credits_remaining;
    await press(card(6).getByTestId("rebuild-feature-edit"));
    await p.say("Ελληνικά, αγγλικά και γερμανικά");
    await p.say("Χάρτης με την παραλία");
    check("a function changed and one added with words, and nothing charged", (await card(6).innerText()).includes("γερμανικά") && (await page.getByTestId("rebuild-feature").count()) === 9 && asked.length === calls && app.credits[0].credits_remaining === credits);
    await p.shot(`rebuild-plan-${device.label}`);

    console.log("-- approved --");
    await press(primary());
    await page.getByTestId("rebuild-frame").waitFor({ timeout: 60_000 });
    await quiet();
    check("one approval: the plan, its data, and the app", asked.map((a) => a.tool).join() === "list_features,plan_app,plan_app,write_app" && row().html.includes('data-version="1"') && Boolean(row().app_definition), asked.map((a) => a.tool));
    const planning = asked[1].text;
    check("planned for the first phase alone", planning.includes("Πίνακας για σένα") && !planning.includes("Ακύρωση από τον πελάτη") && !planning.includes("Κριτικές"));
    check("and it is written down which are made", row().plan.functions.filter((f) => f.done).length === 4 && row().plan.functions.length === 9, row().plan.functions);
    const status = () => page.getByTestId(device.touch ? "rebuild-tested" : "editor-status").first().innerText();
    const tested = await until(async () => (/Δοκιμάστηκαν/.test(await status().catch(() => "")) ? status() : null), 40_000);
    check("tried by itself: every button it has, those behind others too, and its form", /Δοκιμάστηκαν [7-9] κουμπιά, 1 φόρμα/.test(tested ?? ""), tested ?? await page.locator("body").innerText().then((x) => x.slice(0, 400)));
    const frame = page.frameLocator('[data-testid="rebuild-frame"]');
    await press(frame.getByRole("button", { name: "Κράτηση: Κήπος" }));
    await frame.getByLabel("Όνομα").fill("Ελένη");
    check("the one that is seen is as it began: the trial was of another", (await frame.locator("body").innerText()).includes("Κήπος") && (await page.locator('iframe[aria-hidden="true"]').count()) === 0);
    await p.shot(`rebuild-app-${device.label}`);

    console.log("-- the second phase --");
    next = appOf("2");
    const before = app.credits[0].credits_remaining;
    await press("rebuild-add-phase");
    await until(() => row().html.includes('data-version="2"'), 30_000);
    await quiet();
    check("the second phase is added to the app that is there", /Everything the app does now stays/.test(asked.at(-1).text) && asked.at(-1).text.includes("Ακύρωση από τον πελάτη") && asked.at(-1).text.includes("γερμανικά") && !asked.at(-1).text.includes("- Κριτικές") && row().plan.functions.filter((f) => f.done).length === 8 && app.credits[0].credits_remaining < before, row().plan.functions.filter((f) => !f.done));
    next = appOf("3");
    await press(page.getByTestId("rebuild-add-one").filter({ hasText: "Κριτικές" }));
    await until(() => row().html.includes('data-version="3"'), 30_000);
    await quiet();
    check("one that was for later, with a press", row().plan.functions.every((f) => f.done));
    await press("rebuild-more");
    await press(page.locator('[data-testid="rebuild-undo"]:visible').first());
    await until(() => row().html.includes('data-version="2"'), 15_000);
    await quiet();
    check("a step back takes it out again", row().plan.functions.filter((f) => !f.done).map((f) => f.label).join() === "Κριτικές επισκεπτών", row().plan.functions.filter((f) => !f.done));

    console.log("-- when it breaks --");
    next = appOf("4", 'document.getElementById("go-list").addEventListener("click",function(){undefinedThing.go()});');
    await p.say("Βάλε έναν μετρητή στις κρατήσεις");
    await until(() => row().html.includes('data-version="4"'), 30_000);
    const trouble = await until(async () => ((await page.getByTestId("rebuild-trouble").count()) ? page.getByTestId("rebuild-trouble").innerText() : null), 40_000);
    check("an app that breaks when it is used is said so, with what broke", /undefinedThing/.test(trouble ?? "") && /~\d+ credits?/.test(trouble ?? ""), trouble);
    await p.shot(`rebuild-trouble-${device.label}`);
    next = appOf("5");
    await quiet();
    await press("rebuild-fix");
    await until(() => row().html.includes('data-version="5"'), 30_000);
    check("and is put right with a press: what happened is what is asked", asked.at(-1).text.includes("undefinedThing") && Boolean(await until(async () => (await page.getByTestId("rebuild-trouble").count()) === 0 && /Δοκιμάστηκαν/.test(await status().catch(() => "")), 40_000)));
    await quiet();

    console.log("-- at its own address --");
    await press(primary());
    check("where it will be, before it is", (await page.getByTestId("public-address").innerText()).includes("http"));
    await press("rebuild-address");
    await p.say("alkyoni-rooms");
    await press("public-address-on");
    const opened = await until(() => (row().is_active ? row().subdomain : null), 15_000);
    check("published at the address that was asked for", opened === "alkyoni-rooms", [opened, await page.getByTestId("public-address").innerText().catch(() => "")]);
    await p.shot(`rebuild-address-${device.label}`);
    await page.keyboard.press("Escape");
    await page.reload({ waitUntil: "networkidle" });
    await page.goto(`${origin}/dashboard/rebuild?record=${row().id}`, { waitUntil: "networkidle" });
    check("opened again it is as it was left, and tried again for nothing", (await page.getByTestId("rebuild-frame").count()) === 1 && Boolean(await until(async () => /Δοκιμάστηκαν/.test(await status().catch(() => "")), 40_000)));
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page, but the one that was put into the app", p.errors.every((e) => String(e).includes("undefinedThing")), p.errors);
    await p.context.close();
  }

  console.log("\n== the plan alone, an app that hangs, other languages, and the switch off ==");
  {
    store.rebuild_projects.length = 0;
    const p = await app.open(origin, DESKTOP), { page, press } = p;
    await page.goto(`${origin}/dashboard/rebuild`, { waitUntil: "networkidle" });
    await p.say("Κρατήσεις για δωμάτια");
    await page.getByTestId("rebuild-features").waitFor({ timeout: 30_000 });
    await press("rebuild-plan-only");
    await page.getByTestId("rebuild-plan").waitFor({ timeout: 30_000 });
    check("only the plan, when that is what was asked", store.rebuild_projects[0].html === null);
    await press(page.getByTestId("rebuild-box").last());
    await p.say("Πιο σκούρο, με χρυσό");
    check("a part of it changed with words", Boolean(await until(() => store.rebuild_projects[0].plan.boxes[3].text === "Βαθύ μπλε και χρυσό.", 20_000)) && store.rebuild_projects[0].plan.functions.length === 8);
    await p.shot("rebuild-details");
    next = appOf("h", 'document.getElementById("go-list").addEventListener("click",function(){for(;;){}});');
    await until(async () => (await page.getByTestId("rebuild-working").count()) === 0, 20_000);
    await press(page.getByTestId("editor-primary"));
    const hung = await until(async () => ((await page.getByTestId("rebuild-trouble").count()) ? page.getByTestId("rebuild-trouble").innerText() : null), 90_000);
    check("an app that stops answering is found too, and the page is not held by it", /σταμάτησε να απαντά/.test(hung ?? ""), hung);
    await p.context.close();
  }
  next = appOf("1");
  for (const locale of ["ar", "zh"]) {
    const p = await app.open(origin, PHONE, locale);
    await p.page.goto(`${origin}/dashboard/rebuild`, { waitUntil: "networkidle" });
    await p.say("Rooms");
    await p.page.getByTestId("rebuild-features").waitFor({ timeout: 30_000 });
    await p.shot(`rebuild-${locale}`);
    check(`${locale}: in its own words, inside the screen`, (await p.sideways()) <= 0 && p.errors.length === 0, [await p.sideways(), p.errors]);
    await p.context.close();
  }
  {
    flags({ "rebuild-stage": "staff" });
    const p = await app.open(origin, DESKTOP);
    await p.page.goto(`${origin}/dashboard/rebuild`, { waitUntil: "networkidle" });
    await p.say("Κρατήσεις");
    await p.page.getByTestId("rebuild-features-continue").waitFor({ timeout: 30_000 });
    check("off: Rebuild as it was", (await p.page.getByTestId("rebuild-stage").count()) === 0);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
