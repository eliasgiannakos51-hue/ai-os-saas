/*
 * MY STUFF AND PROJECTS ON THE SCREENS THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/01-MyStuff.png, M01-MyStuff.png, 24-Projects.png; the switches
 * "stuff-stage" and "projects-stage").
 *
 * Run: node scripts/tests/stuff-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/stuff-stage.prodtest.mjs
 *
 * One person's things of every kind, a picture and a film made here with ffmpeg (it must be
 * installed), and both screens walked with a mouse and with a finger. The rows, the credits
 * and the answers of the routes are the real ones; the model is answered on this machine.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const work = mkdtempSync(join(tmpdir(), "stuff-")), me = MOCK_USER.id;
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "gradients=s=640x480:c0=0xd9b98a:c1=0x8a5a2b:d=1", "-frames:v", "1", join(work, "bread.png")]);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "gradients=s=640x360:c0=0x9fc6d6:c1=0xf2e0c6:d=3:r=12", "-pix_fmt", "yuv420p", "-c:v", "libvpx", "-b:v", "400k", join(work, "film.webm")]);
const objects = new Map([[`${me}/img/0.png`, [readFileSync(join(work, "bread.png")), "image/png"]], [`${me}/footage/v/1.webm`, [readFileSync(join(work, "film.webm")), "video/webm"]]]);
const id = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const day = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 24, 0, 0); return d.toISOString(); };
const SITE = `<!doctype html><html><head><style>body{margin:0;background:#16110b;color:#f3e2c7;font-family:sans-serif}h1{font-size:72px;padding:120px 80px 0}p{padding:0 80px;font-size:28px}</style></head><body><h1>Φούρνος της Γειτονιάς</h1><p>Ζεστό ψωμί κάθε πρωί από τις έξι.</p><script>parent.document.title="broken"</script></body></html>`;
const DOC = "<h1>Προσφορά catering</h1><p>Γάμος 14 Ιουνίου · 120 άτομα</p><h2>1. Τι περιλαμβάνει</h2><ul><li>Κουλούρια και κρουασάν</li><li>Καφές και χυμοί</li></ul><h2>2. Τιμή</h2><p>1.450 ευρώ με ΦΠΑ.</p><h2>3. Όροι</h2><p>Προκαταβολή 30% έως τις 20 Μαΐου.</p>";
const DECK = { version: 1, locale: "el", slides: [{ layout: "title", title: "Καλοκαίρι στον φούρνο", bullets: ["Το σχέδιο για τον Ιούλιο"] }, { layout: "bullets", title: "Δύο", bullets: ["α", "β"] }] };
const seed = () => ({
  user_documents: [{ id: id(1), user_id: me, title: "Προσφορά catering γάμου", content: { html: DOC, locale: "el" }, created_at: day(0), updated_at: day(0) }],
  generated_images: [{ id: id(2), user_id: me, prompt: "Κουλούρι σε μαρμάρινο πάγκο", aspect: "4:5", status: "done", credits_charged: 0, variants: [{ index: 0, path: `${me}/img/0.png`, mime: "image/png", previous: [] }], created_at: day(1), updated_at: day(1) }],
  user_files: [{ id: id(3), user_id: me, filename: "Πωλήσεις 2026.xlsx", file_type: "xlsx", size_bytes: 48_200, page_count: 2, char_count: 90, storage_path: `${me}/f.xlsx`, extracted_text: "[[PAGE 1|Φύλλο1]]\nΜήνας, Έσοδα\nΙανουάριος, 12400\nΦεβρουάριος, 11800", processing_status: "ready", uploaded_at: day(3), updated_at: day(3) }],
  meetings: [{ id: id(4), user_id: me, title: "Σύσκεψη με προμηθευτή αλεύρων", transcript: "A: Καλημέρα.", summary: "Ο τιμοκατάλογος αλλάζει τον Νοέμβριο.", language: "el", duration_seconds: 1934, proposed_actions: [], lines: [{ who: 0, start: 1, end: 2, text: "Καλημέρα." }], speakers: [], told: true, analysis_error: null, analysed_at: day(3), created_at: day(3, 9), updated_at: day(3) }],
  user_websites: [{ id: id(5), user_id: me, name: "Φούρνος της Γειτονιάς", status: "complete", html_content: SITE, created_at: day(5), updated_at: day(5) }],
  footage_projects: [
    { id: id(6), user_id: me, kind: "video", title: "Καλοκαίρι, Reels 30''", plan: { kind: "video", scenes: [{ says: "Καλημέρα" }, { title: "Ο πάγκος" }] }, created_at: day(6), updated_at: day(6) },
    { id: id(7), user_id: me, kind: "podcast", title: "Ο φούρνος μιλάει", plan: { kind: "podcast", lines: [{ text: "Καλώς ήρθατε." }, { text: "Χαίρομαι που είμαι εδώ." }] }, created_at: day(7), updated_at: day(7) },
  ],
  footage_takes: [{ id: id(61), user_id: me, project_id: id(6), scene: "s1", rev: 1, kind: "clip", status: "ready", path: `${me}/footage/v/1.webm`, created_at: day(6) }],
  ai_presentations: [{ id: id(8), user_id: me, title: "Σχέδιο Ιουλίου", description: "", error: null, slides: DECK, created_at: day(8), updated_at: day(8) }],
  code_sessions: [{ id: id(9), user_id: me, title: "Υπολογισμός συνταγής", operation: "generate", status: "done", source: "run", input: "φτιάξε", output: "export const dose = (kg) => kg * 1.8;\n", created_at: day(9), updated_at: day(9) }],
  user_sheets: [{ id: id(10), user_id: me, title: "Έσοδα και έξοδα", books: { 1: { A1: "Μήνας", B1: "Ποσό", A2: "Ιούνιος", B2: "4200" } }, created_at: day(10), updated_at: day(10) }],
  user_translations: [{ id: id(11), user_id: me, title: "Τιμοκατάλογος 2026", kind: "text", file_id: null, from_language: "el", style: "source", pieces: [{ text: "Ψωμί" }], results: { en: ["Bread"] }, created_at: day(11), updated_at: day(11) }],
  chat_conversations: [{ id: id(12), user_id: me, title: "Προσφορά για γάμο", created_at: day(12), updated_at: day(12) }],
  chat_messages: [{ id: id(121), user_id: me, conversation_id: id(12), role: "user", content: "Πόσα κουλούρια για 120 άτομα;", created_at: day(12, 9) }, { id: id(122), user_id: me, conversation_id: id(12), role: "assistant", content: "Περίπου 180.", created_at: day(12, 10) }],
  research_reports: [], generated_posts: [], data_analyses: [], user_apps: [], user_games: [], finance_entries: [], leads: [], trades: [], my_stuff_sessions: [], project_flows: [], user_agents: [],
  work_versions: [{ id: id(90), user_id: me, tool: "document", item_id: id(1), title: "x", content: {}, created_at: day(0, 8) }],
  projects: [
    { id: id(70), user_id: me, name: "Καλοκαίρι 2026", goal: "Περισσότεροι πελάτες τα πρωινά του Ιουλίου", notes: "Κοινό: τουρίστες και κάτοικοι της γειτονιάς\nΧρώματα και λογότυπο από το Brand Kit", status: "active", primary_colour: null, secondary_colour: null, share_token: null, created_at: day(20), updated_at: day(1) },
    { id: id(71), user_id: me, name: "Γάμος Ιουνίου", goal: "", notes: null, status: "active", primary_colour: null, secondary_colour: null, share_token: null, created_at: day(21), updated_at: day(0) },
  ],
  entity_links: [["generated_images", 2, 70, 1], ["user_websites", 5, 70, 5], ["footage_projects", 6, 70, 6], ["user_files", 3, 70, 3], ["user_documents", 1, 71, 0]].map(([table, n, to, d], i) => ({ id: id(80 + i), user_id: me, source_table: table, source_id: id(n), target_table: "projects", target_id: id(to), relationship_type: "in_project", created_at: day(d) })),
});
const store = Object.fromEntries(Object.keys(seed()).map((k) => [k, []]));
const fresh = () => { for (const [k, rows] of Object.entries(seed())) store[k].splice(0, store[k].length, ...rows); };
fresh();

const app = await startStage({
  store,
  answer: (body) => (/OWN data in this product/.test(JSON.stringify(body.system ?? "")) ? { text: "Η προσφορά λέει 1.450 ευρώ με ΦΠΑ [1]." } : { text: "Εντάξει." }),
  defaults: { entity_links: {}, my_stuff_sessions: { turns: [] }, projects: { status: "active", notes: null, goal: "", primary_colour: null, secondary_colour: null, share_token: null } },
  env: { BFL_API_KEY: "" },
  handle: ({ req, res, url, raw, json }) => {
    if (url.pathname === "/storage/v1/object/sign/ai-images" && req.method === "POST") return json(200, JSON.parse(raw.toString()).paths.map((path) => (objects.has(path) ? { path, signedURL: `/object/sign/ai-images/${path}?token=t`, error: null } : { path, signedURL: null, error: "not found" }))), true;
    const at = url.pathname.match(/^\/storage\/v1\/object\/sign\/ai-images\/(.+)$/);
    if (at && req.method === "GET") { const o = objects.get(decodeURIComponent(at[1])); if (!o) return json(404, {}), true; res.writeHead(200, { "Content-Type": o[1], "Content-Length": o[0].length, "Access-Control-Allow-Origin": "*" }); return res.end(o[0]), true; }
    return false;
  },
});

try {
  const origin = await app.start("customer");
  const flags = (more = {}) => app.setFlags({ ...Object.fromEntries(["stuff-stage", "projects-stage", "slides-stage", "translate-stage", "meeting-stage", "coding-stage", "document-stage", "translate-tool", "sheets-tool", "video-tool", "audio-tool", "films-tool", "avatars-tool", "editor-shell"].map((k) => [k, "everyone"])), ...more });
  for (const device of [DESKTOP, PHONE]) {
    console.log(`\n== ${device.label}: My Stuff ==`);
    flags();
    fresh();
    app.credits[0].credits_remaining = 3000;
    const p = await app.open(origin, device), { page, press } = p;
    const row = (n) => page.getByTestId("stuff-item").filter({ hasText: n });
    const panelFor = async (name, as) => { await press(row(name)); return until(async () => (await page.getByTestId("stuff-preview").getAttribute("data-as")) === as, 15_000); };
    const leave = async () => { if (device.touch && (await page.getByTestId("stuff-back").count())) await press("stuff-back"); };
    await page.goto(`${origin}/dashboard/my-stuff`, { waitUntil: "networkidle" });
    const all = (await page.getByTestId("stuff-item").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
    check("everything of every tool is there, the code too", all.length === 12 && all.some((x) => x.includes("Υπολογισμός συνταγής")), all);
    check("with its tool, its project and its day", /Προσφορά catering γάμου.*Έγγραφο.*Γάμος Ιουνίου.*Σήμερα/.test(all[0]) && /Κουλούρι.*Εικόνα.*Καλοκαίρι 2026.*Χθες/.test(all[1]) && /Πωλήσεις 2026\.xlsx.*Ανέβηκε/.test(all.find((x) => x.includes("xlsx")) ?? ""), all.slice(0, 3));
    if (!device.touch) {
      await until(async () => (await page.getByTestId("stuff-preview").getAttribute("data-as")) === "paper", 15_000);
      check("the newest is open beside the list: its page, its versions, who sees it", (await page.getByTestId("stuff-preview").innerText()).includes("Τι περιλαμβάνει") && (await page.getByTestId("stuff-facts").innerText()).includes("έκδοση 2") && (await page.getByTestId("stuff-shared").innerText()) === "Μόνο εσύ" && (await page.getByTestId("stuff-used-in").innerText()).includes("Γάμος Ιουνίου"), await page.getByTestId("stuff-facts").innerText());
    } else check("on a phone the list has the whole screen", (await page.getByTestId("stuff-panel").count()) === 0);
    if (!device.touch) check("All tools is lit in the sidebar: this is one of them", (await page.locator('a[href="/dashboard/tools"]').first().getAttribute("aria-current")) === "page");
    await p.shot(`stuff-${device.label}`);
    check("a picture is the picture", await panelFor("Κουλούρι", "picture") && await until(() => page.getByTestId("stuff-preview").locator("img").evaluate((e) => e.complete && e.naturalWidth === 640), 10_000));
    await p.shot(`stuff-picture-${device.label}`);
    await leave();
    check("a film plays", await panelFor("Reels", "clip") && await until(() => page.getByTestId("stuff-preview").locator("video").evaluate((e) => e.readyState >= 1 && e.videoWidth === 640), 10_000) && (await page.getByTestId("stuff-facts").innerText()).includes("2 σκηνές"));
    await leave();
    check("a site is its page, small, with no scripts of its own", await panelFor("Φούρνος της Γειτονιάς", "page") && (await page.getByTestId("stuff-preview").locator("iframe").getAttribute("sandbox")) === "" && !(await page.title()).includes("broken"));
    await p.shot(`stuff-site-${device.label}`);
    await leave();
    check("slides are their first slide", await panelFor("Σχέδιο Ιουλίου", "slide") && await until(async () => (await page.getByTestId("stuff-preview").innerText()).includes("Καλοκαίρι στον φούρνο"), 10_000));
    await leave();
    check("a sheet is the corner of it, a conversation is what was said, code is code", await panelFor("Έσοδα και έξοδα", "table") && (await page.getByTestId("stuff-preview").innerText()).includes("4200") && (await leave(), await panelFor("Προσφορά για γάμο", "talk")) && (await leave(), await panelFor("Υπολογισμός", "code")));
    await leave();

    console.log("-- found --");
    await press(page.locator('[data-testid="stuff-filter-more"]'));
    await press(page.locator('[data-testid="stuff-filter"][data-bucket="video"]'));
    check("only the videos", await until(async () => (await page.getByTestId("stuff-item").count()) === 1 && (await row("Reels").count()) === 1, 10_000));
    await press(page.locator('[data-testid="stuff-filter"][data-bucket="audio"]'));
    check("only the sound", await until(async () => (await page.getByTestId("stuff-item").count()) === 1 && (await row("Ο φούρνος μιλάει").count()) === 1, 10_000));
    await press(page.locator('[data-testid="stuff-filter"][data-bucket="all"]'));
    await until(async () => (await page.getByTestId("stuff-item").count()) === 12, 10_000);
    if (!device.touch) {
      await page.getByTestId("stuff-project").selectOption(id(70));
      check("only what is in a project", await until(async () => (await page.getByTestId("stuff-item").count()) === 4, 10_000), await page.getByTestId("stuff-item").count());
      await page.getByTestId("stuff-project").selectOption("");
      await until(async () => (await page.getByTestId("stuff-item").count()) === 12, 10_000);
      await page.getByTestId("stuff-sort").selectOption("az");
      const names = await page.getByTestId("stuff-item").locator("span.block").first().innerText();
      check("by name, as Greek is sorted", names === "Έσοδα και έξοδα", names);
      await page.getByTestId("stuff-sort").selectOption("newest");
    }
    await page.getByTestId("stuff-search").fill("προκαταβολη");
    check("found by what it says, accents or not", await until(async () => (await page.getByTestId("stuff-item").count()) === 1 && (await row("Προσφορά catering").innerText()).includes("Προκαταβολή"), 10_000));
    await page.getByTestId("stuff-search").fill("Πόσο λέει η προσφορά;");
    const ask = page.getByTestId("stuff-ask");
    check("asked with its price on it", /~\d+ credits?/.test(await ask.innerText()), await ask.innerText());
    await press(ask);
    check("answered from their own things, with where it was read", Boolean(await until(async () => (await page.getByTestId("stuff-answer").innerText()).includes("1.450"), 20_000)) && (await page.getByTestId("stuff-source").count()) === 1 && app.credits[0].credits_remaining < 3000, await page.getByTestId("stuff-answer").innerText());
    await p.shot(`stuff-answer-${device.label}`);
    await press("stuff-answer-away");
    await page.getByTestId("stuff-search").fill("");
    await until(async () => (await page.getByTestId("stuff-item").count()) === 12, 10_000);
    await press("stuff-history-open");
    await press(page.getByTestId("stuff-history").getByText("Πόσο λέει η προσφορά;"));
    check("an earlier question is opened again", Boolean(await until(async () => (await page.getByTestId("stuff-answer").innerText()).includes("1.450"), 5_000)));
    await press("stuff-answer-away");

    console.log("-- done with it --");
    await press(row("Σχέδιο Ιουλίου"));
    await press("stuff-to-project");
    await press(page.getByRole("dialog").getByRole("button", { name: /Καλοκαίρι 2026/ }).first());
    check("put in a project, and the list says so", await until(() => store.entity_links.length === 6, 10_000) && Boolean(await until(async () => (await page.getByTestId("stuff-used-in").innerText().catch(() => "")).includes("Καλοκαίρι 2026"), 15_000)), store.entity_links.length);
    await leave();
    await press(row("Προσφορά catering"));
    await press("stuff-send");
    await p.shot(`stuff-send-${device.label}`);
    await press(page.locator('[data-testid="stuff-send-slides"]:visible').first());
    await page.waitForURL(/presentations/, { timeout: 20_000 });
    const words = await until(async () => { const v = await page.locator("textarea").first().inputValue().catch(() => ""); return v.includes("Προκαταβολή 30%") ? v : null; }, 15_000);
    check("sent to Slides: all its words in the field, and nothing made or paid", Boolean(words) && words.startsWith("Προσφορά catering γάμου") && store.ai_presentations.length === 1, words?.slice(0, 60));
    await p.shot(`stuff-sent-${device.label}`);
    await page.reload({ waitUntil: "networkidle" });
    check("once: after a reload the field is empty", (await page.locator("textarea").first().inputValue()) === "");
    for (const [kind, n, seen] of [["meetings", 4, "Ο τιμοκατάλογος αλλάζει"], ["sheets", 10, "Ιούνιος"], ["translate", 11, "Bread"], ["coding", 9, "dose"]]) {
      await page.goto(`${origin}/dashboard/${kind}?record=${id(n)}`, { waitUntil: "networkidle" });
      const there = await until(async () => `${await page.locator("body").innerText()} ${(await page.locator("input, textarea").evaluateAll((all) => all.map((e) => e.value).join(" ")))}`.includes(seen), 15_000);
      check(`Open goes to the very one: ${kind}`, Boolean(there), (await page.locator("main").last().innerText().catch(() => "")).slice(0, 200));
      if (!there) await p.shot(`stuff-open-${kind}-${device.label}`);
    }

    console.log(`\n== ${device.label}: Projects ==`);
    fresh();
    await page.goto(`${origin}/dashboard/projects`, { waitUntil: "networkidle" });
    const list = (await page.getByTestId("project-row").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    check("the projects, how much is in each and when it last moved", list.length === 2 && /Καλοκαίρι 2026 4 πράγματα · Χθες/.test(list[0]) && /Γάμος Ιουνίου 1 πράγμα · Σήμερα/.test(list[1]), list);
    await p.shot(`projects-${device.label}`);
    await press(page.getByTestId("project-row").first());
    await page.waitForURL(/id=/);
    const card = (c) => page.locator(`[data-testid="project-card"][data-card="${c}"]`);
    await card("images").waitFor({ timeout: 15_000 });
    await until(async () => (await card("images").getByTestId("project-picture").getAttribute("data-as")) === "picture" && (await card("video").getByTestId("project-picture").getAttribute("data-as")) === "clip" && (await card("site").getByTestId("project-picture").getAttribute("data-as")) === "page", 15_000);
    const count = async (c) => (await card(c).innerText()).replace(/\s+/g, " ").trim();
    check("what is in it, counted, with a picture of the newest", (await count("site")).endsWith("1") && (await count("images")).endsWith("1") && (await count("video")).endsWith("1") && (await count("documents")).endsWith("1") && (await card("posts").isDisabled()) && (await card("images").locator("img").count()) === 1, [await count("site"), await count("images"), await count("video"), await count("documents")]);
    const recent = (await page.getByTestId("project-recent").locator("li").allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
    check("what was made lately, by day, a file of theirs too", recent.length === 4 && recent[0].startsWith("Χθες Εικόνα · Κουλούρι") && recent.some((x) => x.includes("Πωλήσεις 2026.xlsx")), recent);
    await p.shot(`project-open-${device.label}`);

    console.log("-- what it knows --");
    await page.getByTestId("project-fact-new").fill("Προσφορά: 2+1 κουλούρια μέχρι τις 10:00");
    await press("project-fact-add");
    check("something is added", Boolean(await until(() => store.projects[0].notes.endsWith("10:00"), 10_000)) && (await page.getByTestId("project-fact").count()) === 3);
    await press(page.getByTestId("project-fact-edit").first());
    await page.getByTestId("project-fact-field").fill("Κοινό: μόνο τουρίστες");
    await press("project-fact-keep");
    await until(() => store.projects[0].notes.startsWith("Κοινό: μόνο τουρίστες"), 10_000);
    await press(page.getByTestId("project-fact-forget").nth(1));
    check("one changed, one forgotten, the others as they were", Boolean(await until(() => store.projects[0].notes === "Κοινό: μόνο τουρίστες\nΠροσφορά: 2+1 κουλούρια μέχρι τις 10:00", 10_000)), store.projects[0].notes);
    await page.getByTestId("project-goal").fill("Γεμάτος φούρνος κάθε πρωί");
    await page.getByTestId("project-goal").press("Enter");
    check("the goal is written over where it stands", Boolean(await until(() => store.projects[0].goal === "Γεμάτος φούρνος κάθε πρωί", 10_000)));
    await press("project-share");
    await press("project-share-make");
    check("a link that only shows, and ends with a press", Boolean(await until(() => store.projects[0].share_token, 10_000)) && /\/shared\//.test(await page.getByTestId("project-share-url").inputValue()) && (await press("project-share-stop"), Boolean(await until(() => store.projects[0].share_token === null, 10_000))));
    await press("project-share");
    await press(card("documents"));
    await press("project-take-out");
    check("taken out of the project, and still theirs", Boolean(await until(() => store.entity_links.length === 4, 10_000)) && store.user_files.length === 1);

    console.log("-- the field --");
    await page.getByTestId("project-flow-said").fill("Φτιάξε εικόνες και αναρτήσεις για τα καλοκαιρινά κουλούρια");
    await press("project-flow-plan");
    check("the plan with its price, before anything runs", Boolean(await until(async () => /credit/.test(await page.getByTestId("project-flow-field").innerText()), 10_000)) && store.project_flows.length === 0, (await page.getByTestId("project-flow-field").innerText()).slice(0, 200));
    await p.shot(`project-plan-${device.label}`);
    await page.getByTestId("project-flow-said").fill("Πόσους πελάτες θέλουμε;");
    await press("project-flow-plan");
    await page.waitForURL(/\/dashboard\/chat\?/, { timeout: 15_000 });
    check("a question goes to the Chat of this project, written and not sent", page.url().includes(`project=${id(70)}`) && Boolean(await until(async () => (await page.locator("textarea").first().inputValue().catch(() => "")) === "Πόσους πελάτες θέλουμε;", 15_000)), page.url());

    await page.goto(`${origin}/dashboard/projects`, { waitUntil: "networkidle" });
    await press("project-new");
    await page.getByTestId("project-form-name").fill("Δεύτερο κατάστημα");
    await page.getByTestId("project-form-goal").fill("Να ανοίξει τον Μάρτιο");
    await p.shot(`project-new-${device.label}`);
    await press("project-form-create");
    check("a new project, and it is open", Boolean(await until(() => store.projects.length === 3, 10_000)) && Boolean(await until(async () => (await page.getByTestId("project-name").inputValue().catch(() => "")) === "Δεύτερο κατάστημα", 15_000)));
    await press("project-more");
    await press(page.locator('[data-testid="project-delete"]:visible').first());
    check("deleting asks first", store.projects.length === 3 && (await page.getByTestId("project-sure").count()) === 1);
    await press("project-delete-yes");
    check("and then it is gone, and nothing that was in any", Boolean(await until(() => store.projects.length === 2, 10_000)) && store.generated_images.length === 1);
    check("nothing past the edge", (await p.sideways()) <= 0, await p.sideways());
    check("no errors on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== other languages, and the switches off ==");
  fresh();
  for (const locale of ["ar", "ja"]) {
    const p = await app.open(origin, PHONE, locale);
    await p.page.goto(`${origin}/dashboard/my-stuff`, { waitUntil: "networkidle" });
    await p.page.getByTestId("stuff-item").first().waitFor();
    const one = await p.sideways();
    await p.shot(`stuff-${locale}`);
    await p.page.goto(`${origin}/dashboard/projects?id=${id(70)}`, { waitUntil: "networkidle" });
    await p.page.getByTestId("project-cards").waitFor();
    await p.shot(`project-${locale}`);
    check(`${locale}: both in their own words, inside the screen`, one <= 0 && (await p.sideways()) <= 0 && p.errors.length === 0, [one, await p.sideways(), p.errors]);
    await p.context.close();
  }
  {
    flags({ "stuff-stage": "staff", "projects-stage": "staff" });
    const p = await app.open(origin, DESKTOP);
    await p.page.goto(`${origin}/dashboard/my-stuff`, { waitUntil: "networkidle" });
    check("off: My Stuff as it was, and the code in its list as well", (await p.page.getByTestId("my-stuff-workspace").count()) === 1 && (await p.page.getByTestId("stuff-stage").count()) === 0 && (await p.page.locator('[data-testid="my-stuff-list-item"][data-kind="coding"]').count()) === 1);
    const closed = await p.page.evaluate(async (x) => fetch(`/api/my-stuff/preview?kind=document&id=${x}`).then((r) => r.status), id(1));
    check("…and what is new behind it does not answer", closed === 404, closed);
    await p.page.goto(`${origin}/dashboard/projects?id=${id(70)}`, { waitUntil: "networkidle" });
    check("off: Projects as it was", (await p.page.getByTestId("projects-shell").count()) === 1 && (await p.page.getByTestId("projects-stage").count()) === 0);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
