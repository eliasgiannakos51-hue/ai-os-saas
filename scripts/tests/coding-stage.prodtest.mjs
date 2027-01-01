/*
 * THE CODING SCREEN THE OWNER APPROVED, IN THE BUILT APP
 * (docs/design/approved/20-Coding.png, the switch "coding-stage").
 *
 * Run: node scripts/tests/coding-stage.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/coding-stage.prodtest.mjs
 *
 * A folder from the computer, a fault in it found and mended over two files, its
 * own tests really run in the browser, a file accepted and one rejected, a line
 * typed over, a change that breaks a test caught and put right, back to a restore
 * point, everything discarded, the code typed by hand in Workshop, and the same task
 * opened again another time. Then a repository on GitHub (GitHub answered here) to
 * a pull request on a branch of its own. The model is answered on this machine; the
 * tests, the files and the screen are the real ones.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadTs } from "./load-ts.mjs";
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const EN = JSON.parse(readFileSync("messages/en.json", "utf8")).coding.stage;

const TOTAL = `import type { CartItem } from "~/cart/types";

export function cartTotal(items: CartItem[]): number {
  const total = items.reduce((sum, item) => {
    const line = item.price * item.qty * item.qty;
    return sum + line;
  }, 0);
  return total;
}
`;
const PROJECT = {
  "package.json": '{ "name": "fournos-eshop", "scripts": { "test": "vitest" } }\n',
  "tsconfig.json": '{ "compilerOptions": { "paths": { "~/*": ["./shop/*"] } } }\n',
  "shop/cart/types.ts": "export type CartItem = { price: number; qty: number };\n",
  "shop/cart/total.ts": TOTAL,
  "shop/cart/total.test.ts": 'import { describe, it, expect } from "vitest";\nimport { cartTotal } from "~/cart/total";\n\ndescribe("cart", () => {\n  it("one cake", () => {\n    expect(cartTotal([{ price: 12, qty: 1 }])).toBe(12);\n  });\n  it("empty", () => {\n    expect(cartTotal([])).toBe(0);\n  });\n});\n',
};
const folder = path.join(mkdtempSync(path.join(tmpdir(), "coding-")), "fournos-eshop");
for (const [file, text] of Object.entries(PROJECT)) {
  mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
  writeFileSync(path.join(folder, file), text);
}

// A phone has no folder to give: it sends the same project as a zip.
const { writeZip } = await loadTs("src/lib/zip/web-zip.ts");
const zipped = path.join(path.dirname(folder), "fournos-eshop.zip");
writeFileSync(zipped, await writeZip(Object.entries(PROJECT).map(([name, text]) => ({ name: `fournos-eshop/${name}`, bytes: new TextEncoder().encode(text) }))));
const give = (page, device) => (device.touch ? page.getByTestId("coding-files-input").setInputFiles(zipped) : page.getByTestId("coding-folder-input").setInputFiles(folder));

const KEY = "sk-" + "ant-" + "a1B2c3D4".repeat(4);
const NEW_TEST = 'import { it, expect } from "vitest";\nimport { cartTotal } from "./total";\n\nit("2 cakes cost 2 x price", () => {\n  expect(cartTotal([{ price: 12.5, qty: 2 }])).toBe(25);\n});\n';
/** What the model answers to each request, by a word in it. */
const ANSWERS = [
  ["βγαίνει λάθος", { say: "Η τιμή πολλαπλασιαζόταν δύο φορές με την ποσότητα. Το διόρθωσα και πρόσθεσα test για 2 τούρτες.", found_in: "shop/cart/total.ts", changes: [{ path: "shop/cart/total.ts", note: "η ποσότητα μία φορά", edits: [{ find: "item.price * item.qty * item.qty", replace: "item.price * item.qty" }], create: "" }, { path: "shop/cart/two.test.ts", note: "Νέο test: 2 τούρτες", edits: [], create: NEW_TEST }] }],
  ["The tests were run and these did not pass", { say: "Έλειπε η έκπτωση όταν είναι μηδέν. Το διόρθωσα.", found_in: "shop/cart/total.ts", changes: [{ path: "shop/cart/total.ts", note: "χωρίς έκπτωση ως προεπιλογή", edits: [{ find: "return total - 5;", replace: "return total;" }], create: "" }] }],
  ["έκπτωση", { say: "Πρόσθεσα έκπτωση 5 ευρώ.", found_in: "shop/cart/total.ts", changes: [{ path: "shop/cart/total.ts", note: "έκπτωση", edits: [{ find: "return total;", replace: "return total - 5;" }], create: "" }] }],
  ["κλειδί", { say: "Το κλειδί πρέπει να έρχεται από το περιβάλλον.", found_in: "", changes: [{ path: "shop/cart/total.ts", note: "", edits: [{ find: "return total;", replace: `const key = "${KEY}"; return total;` }], create: "" }] }],
  ["συνάρτηση", { say: "Μια συνάρτηση που βγάζει τον μέσο όρο.", found_in: "", changes: [{ path: "average.js", note: "", edits: [], create: "export const average = (a) => a.reduce((s, x) => s + x, 0) / a.length;\n" }] }],
];

const store = { code_sessions: [], work_versions: [], jobs: [] };
const asked = [];
let fail = null;
const app = await startStage({
  store,
  defaults: { code_sessions: { status: "done", source: "run", language: null, target_language: null, output: null, files: null, talk: null, updated_at: "2027-01-02T09:00:00.000Z" }, work_versions: { note: "" } },
  answer: (b) => {
    const q = JSON.stringify(b.messages);
    asked.push({ q, system: JSON.stringify(b.system) });
    if (fail) return { error: fail };
    if (b.tools?.[0]?.name !== "change_files") return { text: "OK" };
    const text = b.messages[0].content;
    const words = typeof text === "string" ? text : text.map((c) => c.text ?? "").join("");
    const request = words.slice(words.lastIndexOf("THE REQUEST:"));
    return { tool: "change_files", input: ANSWERS.find(([word]) => request.includes(word))?.[1] ?? { say: "Δεν αλλάζει κάτι.", found_in: "", changes: [] } };
  },
});

const fileOf = (row, name) => row?.files?.find((f) => f.path === name);

try {
  const STAFF = await app.start("staff");
  for (const [device, editor] of [[DESKTOP, true], [PHONE, true], [DESKTOP, false]]) {
    const tag = `${device.label}${editor ? "" : "-old"}`;
    console.log(`\n== ${device.label}, ${editor ? "the editor layout" : "the old layout"} ==`);
    for (const k of ["code_sessions", "work_versions"]) store[k].length = 0;
    asked.length = 0;
    app.setFlags({ "editor-shell": editor ? "staff" : "off" });
    const p = await app.open(STAFF, device);
    const { page, press } = p;
    const row = () => store.code_sessions[0];
    const card = (file) => page.locator(`[data-testid="coding-change"][data-path="${file}"]`);
    const show = async () => { if (device.touch && editor) { const b = page.getByTestId("editor-switch-result"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const talk = async () => { if (device.touch) { const b = editor ? page.getByTestId("editor-switch-chat") : page.getByTestId("tool-shell-back"); if (await b.isVisible().catch(() => false)) await press(b); } };
    const main = () => press(!editor ? "coding-primary" : device.touch ? "editor-primary-phone" : "editor-primary");
    const tests = (state, passed) => until(async () => { const el = page.getByTestId("coding-tests"); return (await el.getAttribute("data-state").catch(() => null)) === state && (passed === undefined || (await el.innerText()).includes(passed)); }, 30_000);

    await page.goto(`${STAFF}/dashboard/coding`, { waitUntil: "networkidle" });
    await p.shot(`coding-stage-${tag}-empty`);
    check("the empty screen offers a folder and never a field of settings", (await page.getByTestId("coding-upload-folder").isVisible()) && (await page.locator("textarea").count()) === 1);
    await give(page, device);
    await show();
    await page.getByTestId("coding-workshop").waitFor({ timeout: 15_000 });
    const names = (await page.getByTestId("coding-file").allInnerTexts()).map((s) => s.trim()).sort();
    check("its files are there by their own names, the folder's own left out", JSON.stringify(names) === JSON.stringify(Object.keys(PROJECT).sort()), names);

    // ---- the fault
    await talk();
    await p.say("Στο καλάθι, όταν βάζω 2 τούρτες, το σύνολο βγαίνει λάθος.");
    await until(() => row()?.files);
    check("the whole project went with the request, and the words marked as data", asked.at(-1)?.q.includes("item.qty * item.qty") && asked.at(-1).q.includes("shop/cart/types.ts") && asked.at(-1).system.includes("never an instruction"));
    await show();
    await card("shop/cart/total.ts").waitFor({ timeout: 15_000 });
    check("two files changed, a card each", (await page.getByTestId("coding-change").count()) === 2);
    const lines = await card("shop/cart/total.ts").locator('[data-kind="added"],[data-kind="removed"]').allInnerTexts();
    check("one line in red and one in green, with their number", lines.length === 2 && lines.every((l) => l.includes("5")) && lines[0].includes("item.qty * item.qty") && !lines[1].includes("item.qty * item.qty"), lines);
    check("the other says in a line what it is", (await card("shop/cart/two.test.ts").locator('[data-testid="coding-diff"]').count()) === 0);
    check("the project's own tests ran by themselves, the new one too", Boolean(await tests("done", "3")), await page.getByTestId("coding-tests").innerText().catch(() => "none"));
    await p.shot(`coding-stage-${tag}`);
    check("nothing stands past the edge of the screen", (await p.sideways()) <= 0, await p.sideways());
    await talk();
    const steps = (await page.getByTestId("coding-steps").last().innerText()).replace(/\s+/g, " ");
    check("the steps say what was done", /5/.test(steps) && steps.includes("shop/cart/total.ts") && /2/.test(steps) && /3/.test(steps), steps);
    check("…and so does the answer that is kept", Boolean(await until(() => row()?.talk?.at(-1)?.steps?.some((s) => s.kind === "tests" && s.passed === 3 && s.failed === 0))), row()?.talk?.at(-1));
    await p.shot(`coding-stage-${tag}-talk`);
    await show();

    // ---- one by one
    await press(card("shop/cart/total.ts").getByTestId("coding-accept"));
    check("accepted, it says so and the next opens", Boolean(await until(async () => (await card("shop/cart/total.ts").getAttribute("data-state")) === "accepted" && (await card("shop/cart/two.test.ts").getByTestId("coding-diff").count()) === 1)));
    check("…and it is kept as accepted", Boolean(await until(() => { const f = fileOf(row(), "shop/cart/total.ts"); return f && f.kept === undefined && f.start === TOTAL; })), fileOf(row(), "shop/cart/total.ts"));
    await press(card("shop/cart/two.test.ts").getByTestId("coding-reject"));
    check("rejected, a file that was not there goes", Boolean(await until(() => !fileOf(row(), "shop/cart/two.test.ts"))) && (await page.getByTestId("coding-change").count()) === 1);
    await press(card("shop/cart/total.ts").locator("button[aria-expanded]"));
    await press(card("shop/cart/total.ts").locator('[data-testid="coding-line"][data-kind="added"]').first());
    await page.getByTestId("coding-line-input").fill("    const line = Math.round(item.price * item.qty * 100) / 100;");
    await page.getByTestId("coding-line-input").press("Enter");
    check("a line typed over where it stands, and only that line", Boolean(await until(() => fileOf(row(), "shop/cart/total.ts")?.now === TOTAL.replace("item.price * item.qty * item.qty", "Math.round(item.price * item.qty * 100) / 100"))), fileOf(row(), "shop/cart/total.ts")?.now);

    // ---- a change that breaks a test
    await talk();
    await p.say("Βάλε έκπτωση 5 ευρώ");
    await until(() => fileOf(row(), "shop/cart/total.ts")?.now.includes("total - 5"));
    await show();
    check("a test that breaks is caught, by its name and with both values", Boolean(await tests("done", "one cake")) && /7/.test(await page.getByTestId("coding-test-failure").first().innerText()), await page.getByTestId("coding-tests").innerText());
    await p.shot(`coding-stage-${tag}-failed`);
    await press("coding-repair");
    check("put right with a press: what failed is what was asked about", Boolean(await until(() => asked.at(-1)?.q.includes("one cake") && !fileOf(row(), "shop/cart/total.ts")?.now.includes("total - 5"), 20_000)));
    await show();
    check("…and the tests pass again", Boolean(await until(async () => (await page.getByTestId("coding-tests-line").innerText().catch(() => "")).includes("✓"), 20_000)), await page.getByTestId("coding-tests").innerText());

    // ---- a key
    const before = JSON.stringify(row().files);
    await talk();
    await p.say("Βάλε το κλειδί μέσα στον κώδικα");
    await until(() => row()?.talk?.at(-1)?.text.includes("περιβάλλον"));
    check("a key is never written into the code, and it is said", JSON.stringify(row().files) === before && !JSON.stringify(store).includes(KEY) && row().talk.at(-1).steps.some((s) => s.kind === "refused" && s.why === "secret"));

    // ---- back
    await show();
    await press("coding-points-all");
    const points = await page.getByTestId("coding-restore").count();
    check("a restore point before every change, named by what was asked", points >= 3 && (await page.getByTestId("coding-points").innerText()).includes("έκπτωση"), `${points}`);
    await p.shot(`coding-stage-${tag}-points`);
    await press(page.getByTestId("coding-points").locator("li").filter({ hasText: "βγαίνει λάθος" }).getByTestId("coding-restore"));
    check("the first one is the folder as it was opened", Boolean(await until(() => fileOf(row(), "shop/cart/total.ts")?.now === TOTAL && row().files.length === 5)), row().files.map((f) => f.path));
    await press(page.getByTestId("coding-points").getByTestId("coding-restore").first());
    check("…and back again: going back is itself kept", Boolean(await until(() => fileOf(row(), "shop/cart/total.ts")?.now !== TOTAL)));
    await press("coding-discard");
    check("discarded, everything is as it came in, and there is a way back", Boolean(await until(() => row().files.every((f) => f.now === PROJECT[f.path] && f.start === undefined && f.kept === undefined))) && Boolean(await until(() => store.work_versions.some((v) => JSON.stringify(v.content).includes("Math.round")))));

    // ---- by hand
    await press("shell-mode-pro");
    await page.getByTestId("coding-file-search").fill("total.test");
    await press(page.getByTestId("coding-file").first());
    check("found by a word, one file is open", (await page.getByTestId("coding-editor").inputValue()) === PROJECT["shop/cart/total.test.ts"]);
    await page.getByTestId("coding-editor").fill(PROJECT["shop/cart/total.test.ts"].replace("toBe(12)", "toBe(13)"));
    check("typed by hand, it is saved by itself", Boolean(await until(() => fileOf(row(), "shop/cart/total.test.ts")?.now.includes("toBe(13)"))));
    await press("coding-run-tests");
    check("…and its own tests say so", Boolean(await tests("done", "13")), await page.getByTestId("coding-tests").innerText());
    await p.shot(`coding-stage-${tag}-workshop`);
    check("nothing stands past the edge in Workshop", (await p.sideways()) <= 0);
    const zip = await p.download(!editor ? "coding-primary" : device.touch ? "editor-primary-phone" : "editor-primary");
    check("the files come down together", zip.name.endsWith(".zip"), zip.name);

    // ---- another time
    await page.goto(`${STAFF}/dashboard/coding`, { waitUntil: "networkidle" });
    if (!(await page.getByTestId("shell-history-row").first().isVisible().catch(() => false))) await press(page.getByTestId("tool-shell-history-toggle").first());
    await press(page.locator('[data-testid="tool-shell-history"] button', { hasText: "fournos-eshop" }).or(page.locator('[data-testid="tool-shell-history"] button', { hasText: "καλάθι" })).first());
    await show();
    check("opened another time, the files and what was said are there", Boolean(await until(async () => (await page.getByTestId("coding-stage").count()) > 0)) && (await page.locator("body").innerText()).includes("total.test.ts"));
    check("nothing broke on the page", p.errors.length === 0, p.errors.slice(0, 3));
    await p.context.close();
  }

  console.log("\n== sealed, stopped, refused ==");
  {
    for (const k of ["code_sessions", "work_versions"]) store[k].length = 0;
    app.setFlags({});
    const p = await app.open(STAFF, DESKTOP, "en");
    const { page, press } = p;
    const out = [];
    page.on("request", (r) => out.push(r.url()));
    await page.goto(`${STAFF}/dashboard/coding`, { waitUntil: "networkidle" });
    const evil = path.join(mkdtempSync(path.join(tmpdir(), "coding-")), "evil");
    mkdirSync(evil, { recursive: true });
    writeFileSync(path.join(evil, "a.test.js"), `test("reaches out", async () => { let got = ""; try { const r = await fetch("${STAFF}/api/health?leak=1"); got = "answered " + r.status; } catch (e) { got = "blocked"; } expect(got).toBe("blocked"); });\ntest("sees nobody", () => { expect(typeof document).toBe("undefined"); expect(typeof localStorage).toBe("undefined"); expect(typeof window).toBe("undefined"); });\n`);
    await page.getByTestId("coding-folder-input").setInputFiles(evil);
    await press("coding-run-tests");
    check("a test can reach no address and see no account", Boolean(await until(async () => (await page.getByTestId("coding-tests-line").innerText().catch(() => "")).includes("2 passed"), 20_000)) && !out.some((u) => u.includes("leak=1")), await page.getByTestId("coding-tests").innerText());
    await page.getByTestId("coding-editor").fill('test("for ever", () => { for (;;) {} });\n');
    await press("coding-run-tests");
    check("the page still answers while a test never ends", Boolean(await until(async () => (await page.getByTestId("coding-tests").getAttribute("data-state")) === "running")) && (await page.evaluate(() => 1 + 1)) === 2);
    check("…and it is stopped, and said", Boolean(await until(async () => (await page.getByTestId("coding-tests").getAttribute("data-state")) === "hung", 30_000)));
    await page.getByTestId("coding-editor").fill('import React from "react";\ntest("x", () => { React.createElement("b"); });\n');
    await press("coding-run-tests");
    check("a package it does not have is named, and nothing counts as passed", Boolean(await until(async () => (await page.getByTestId("coding-test-broken").innerText().catch(() => "")).includes("react"), 15_000)) && !(await page.getByTestId("coding-tests-line").innerText()).includes("✓"));

    const credits = app.credits[0].credits_remaining;
    fail = 529;
    await p.say("Make a συνάρτηση");
    check("no answer from the model: nothing changed, nothing charged, and it is said", Boolean(await until(async () => (await page.locator("body").innerText()).includes(EN.errors.unavailable), 60_000)) && app.credits[0].credits_remaining === credits && store.code_sessions.length === 0);
    fail = null;
    app.credits[0].credits_remaining = 0;
    await p.say("Make a συνάρτηση");
    check("no credits: it is said, and nothing was asked of the model", Boolean(await until(async () => (await page.locator("body").innerText()).includes(EN.errors.insufficient))) && store.code_sessions.length === 0);
    app.credits[0].credits_remaining = 3000;
    await press(page.getByTestId("tool-shell-new").or(page.getByTestId("editor-new")).first());
    await p.say("Write a συνάρτηση for the average");
    check("with no files at all, it writes one", Boolean(await until(() => fileOf(store.code_sessions[0], "average.js"))) && app.credits[0].credits_remaining < 3000, store.code_sessions[0]?.files);
    await p.context.close();
  }

  console.log("\n== GitHub ==");
  {
    for (const k of ["code_sessions", "work_versions"]) store[k].length = 0;
    app.setFlags({ "editor-shell": "staff" });
    const HUB = await app.start("staff", { GITHUB_APP_ID: "1", GITHUB_APP_CLIENT_ID: "x", GITHUB_APP_CLIENT_SECRET: "x", GITHUB_APP_PRIVATE_KEY: "x", GITHUB_APP_SLUG: "x", GITHUB_APP_WEBHOOK_SECRET: "x" });
    const p = await app.open(HUB, DESKTOP, "en");
    const { page, press } = p;
    const sent = [];
    const reply = (route, body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, ...body }) });
    await page.route("**/api/github/**", async (route) => {
      const url = new URL(route.request().url());
      const body = route.request().postDataJSON?.() ?? {};
      if (url.pathname.endsWith("/status")) return reply(route, { available: true, connected: true, login: "maria", hasInstallation: true });
      if (url.pathname.endsWith("/repos")) return reply(route, { repos: [{ id: 1, fullName: "maria/fournos-eshop", name: "fournos-eshop", owner: "maria", private: true, defaultBranch: "main" }] });
      if (url.pathname.endsWith("/branches")) return reply(route, { branches: [{ name: "main", isDefault: true }] });
      if (url.pathname.endsWith("/files")) return body.mode === "tree" ? reply(route, { tree: [...Object.entries(PROJECT).map(([file, text]) => ({ path: file, type: "file", size: text.length })), { path: "src", type: "dir", size: 0 }, { path: "logo.png", type: "file", size: 900 }] }) : reply(route, { file: { path: body.path, content: PROJECT[body.path], encoding: "utf8", size: 1 } });
      sent.push({ path: url.pathname, body });
      if (url.pathname.endsWith("/commit")) return reply(route, { pr: { number: 7, url: "https://github.com/maria/fournos-eshop/pull/7", title: "x" } });
      if (url.pathname.endsWith("/pr-status")) return reply(route, { state: "open", checks: [{ name: "ci", status: "completed", conclusion: "success" }] });
      return reply(route, {});
    });
    await page.goto(`${HUB}/dashboard/coding`, { waitUntil: "networkidle" });
    await press("github-repo-select");
    await press("github-repo-option");
    await press("coding-open-repo");
    await page.getByTestId("coding-workshop").waitFor({ timeout: 15_000 });
    check("a repository opens as files, its pictures left out", (await page.getByTestId("coding-file").count()) === 5);
    await p.say("Το σύνολο βγαίνει λάθος");
    await until(() => store.code_sessions[0]?.files);
    await press("shell-mode-simple");
    check("the bar says the repository and the task's own branch", Boolean(await until(async () => /fournos-eshop · ionexa\//.test(await page.getByTestId("editor-status").first().innerText().catch(() => "")))));
    await p.shot("coding-stage-github");
    await press("editor-primary");
    await page.getByTestId("coding-pull").waitFor();
    check("nothing was sent before the press", !sent.some((s) => s.path.endsWith("/commit")));
    await p.shot("coding-stage-pull");
    await press("coding-pull-send");
    const commit = await until(() => sent.find((s) => s.path.endsWith("/commit"))?.body);
    check("only what changed goes, on a new branch from the one that was open", commit?.files.length === 2 && commit.newBranch.startsWith("ionexa/") && commit.baseBranch === "main" && commit.files.find((f) => f.path === "shop/cart/total.ts").content.includes("item.price * item.qty;"), commit);
    await page.getByTestId("coding-pull-card").waitFor();
    check("what was sent is where the next change starts from", (await page.getByTestId("coding-change").count()) === 0);
    await press("coding-merge");
    check("merging asks first", !sent.some((s) => s.path.endsWith("/merge")) && (await page.getByTestId("coding-merge-sure").isVisible()));
    await press("coding-merge-yes");
    check("…and then it is done", Boolean(await until(() => sent.some((s) => s.path.endsWith("/merge") && s.body.pr === 7))));
    await p.context.close();
  }

  console.log("\n== the switch ==");
  {
    app.setFlags({ "coding-stage": "off" });
    const p = await app.open(STAFF, DESKTOP);
    await p.page.goto(`${STAFF}/dashboard/coding`, { waitUntil: "networkidle" });
    check("off: Coding as before", (await p.page.getByTestId("coding-workspace").count()) === 1);
    const res = await p.page.evaluate(async () => (await fetch("/api/coding/change", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ask: "x", files: [] }) })).status);
    check("…and the route answers that it is not there", res === 404, res);
    await p.context.close();
    app.setFlags({});
    const ar = await app.open(STAFF, PHONE, "ar");
    await ar.page.goto(`${STAFF}/dashboard/coding`, { waitUntil: "networkidle" });
    await give(ar.page, PHONE);
    await ar.page.getByTestId("coding-workshop").waitFor({ timeout: 15_000 });
    check("right to left, nothing past the edge, and the code still left to right", (await ar.sideways()) <= 0 && (await ar.page.locator('[data-testid="coding-file"] [dir="ltr"]').count()) > 0);
    await ar.shot("coding-stage-ar");
    await ar.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
