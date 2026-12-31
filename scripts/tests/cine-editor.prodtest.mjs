/*
 * THE AUTO EDIT, IN THE BUILT APP (the owner, 2026-12-30, «Iron Man edit»).
 *
 * Run: node scripts/tests/cine-editor.prodtest.mjs
 *      SKIP_BUILD=1 node scripts/tests/cine-editor.prodtest.mjs
 *
 * Two generated clips are added on the device; the test checks that the
 * timeline is cut into shots, that the preview canvas actually paints
 * (a blank canvas is a few hundred bytes of PNG; a graded frame is not),
 * that the playhead moves, and that «Make the video» yields a file to
 * download — the whole edit happening in the browser, nothing uploaded.
 * The engine's decisions are cine.test.mjs; this is the wiring and the look.
 */
import http from "node:http";
import { writeFileSync, mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromium } from "playwright";
import { startMockSupabase, MOCK_USER } from "../lib/mock-supabase.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CLIP_A = join(here, "fixtures", "cine-a.webm");
const CLIP_B = join(here, "fixtures", "cine-b.webm");
const PHOTO_1 = join(here, "fixtures", "cine-photo1.png");
const PHOTO_2 = join(here, "fixtures", "cine-photo2.png");

// A folder as it really is on a computer: photos, a clip, and files that must
// NEVER be touched (a note, an installer). pickMedia keeps only the first three.
const folder = mkdtempSync(join(tmpdir(), "cine-folder-"));
copyFileSync(PHOTO_1, join(folder, "holiday-1.png"));
copyFileSync(PHOTO_2, join(folder, "holiday-2.png"));
copyFileSync(CLIP_A, join(folder, "clip.webm"));
writeFileSync(join(folder, "notes.txt"), "not media");
writeFileSync(join(folder, "setup.exe"), "not media either");
// The whole folder is handed to the webkitdirectory input, junk and all —
// exactly what the browser's folder pick yields; pickMedia keeps the media.
const FOLDER = folder;

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

MOCK_USER.user_metadata = { subscription_tier: "growth" };
const supa = await startMockSupabase({ port: 54392, tableRows: { user_credits: [{ user_id: MOCK_USER.id, credits_remaining: 3000, credits_total: 3000 }] } });
const freePort = () => new Promise((r) => { const p = http.createServer(); p.listen(0, "127.0.0.1", () => { const { port } = p.address(); p.close(() => r(port)); }); });
const base = { ...process.env, NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: supa.url, NEXT_PUBLIC_SUPABASE_ANON_KEY: supa.anonKey, SUPABASE_SERVICE_ROLE_KEY: supa.serviceKey, ADMIN_EMAILS: "" };
const servers = [];
let browser = null;
const cleanup = () => { for (const server of servers) { try { if (server?.pid) process.kill(-server.pid, "SIGKILL"); } catch {} } try { supa.close(); } catch {} };
async function start(env) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn("npx", ["next", "start", "-p", String(port)], { env: { ...env, PORT: String(port), NEXT_PUBLIC_SITE_URL: origin }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  servers.push(server);
  for (let i = 0; i < 90; i++) { try { await new Promise((res, rej) => { const r = http.get(`${origin}/api/health`, () => res()); r.on("error", rej); }); return origin; } catch { await new Promise((r) => setTimeout(r, 1000)); } }
  throw new Error("server did not start");
}
const cookiesFor = (origin) => [{ ...supa.authCookie, url: origin, httpOnly: false, secure: false, sameSite: "Lax" }, { name: "NEXT_LOCALE", value: "el", url: origin }].map(({ domain, path, ...c }) => c);

try {
  if (process.env.SKIP_BUILD) console.log("SKIP_BUILD=1 — reusing .next");
  else {
    console.log("running `next build` ...");
    const build = spawn("npx", ["next", "build"], { env: base, stdio: ["ignore", "pipe", "pipe"] });
    let log = ""; build.stdout.on("data", (d) => (log += d)); build.stderr.on("data", (d) => (log += d));
    if ((await new Promise((r) => build.on("close", r))) !== 0) { console.log("  FAIL  next build\n" + log.slice(-3000)); cleanup(); process.exit(1); }
  }
  const ON = await start({ ...base, TEST_ACCOUNT_EMAILS: MOCK_USER.email });
  const OFF = await start({ ...base, TEST_ACCOUNT_EMAILS: "" });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium", args: ["--autoplay-policy=no-user-gesture-required"] });

  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addCookies(cookiesFor(ON));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e?.message ?? e)));
  await page.goto(`${ON}/dashboard/editing`, { waitUntil: "load" });

  // Open «Αυτόματο μοντάζ» from the tools rail.
  await page.locator('[data-testid="editing-tool-cine"]').click();
  await page.locator('[data-testid="cine-editor"]').waitFor({ timeout: 15000 });
  check("the auto-edit opens from the Editing rail", await page.locator('[data-testid="cine-editor"]').isVisible());

  // Add two clips (on the device — a file input, never an upload).
  await page.locator('[data-testid="cine-add"] input[type=file]').setInputFiles([CLIP_A, CLIP_B]);
  await page.locator('[data-testid="cine-timeline"]').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="cine-timeline"] > span').length > 3, null, { timeout: 15000 });
  const shots = await page.locator('[data-testid="cine-timeline"] > span').count();
  check(`the timeline is cut into several shots (${shots})`, shots >= 6, String(shots));

  // Give it a title; it should appear on the timeline.
  await page.locator('[data-testid="cine-title"]').fill("TONY");
  await page.waitForTimeout(400);
  check("a title marker shows on the timeline", (await page.locator('[data-testid="cine-timeline"]').innerText()).includes("TONY"));

  // THE PREVIEW ACTUALLY PAINTS — a graded frame, not a blank canvas.
  await page.locator('[data-testid="cine-playpause"]').click();
  await page.waitForTimeout(1500);
  const shot = await page.locator('[data-testid="cine-canvas"]').screenshot();
  check(`the preview paints a real frame (${Math.round(shot.length / 1024)} KB)`, shot.length > 15000, `${shot.length} bytes`);
  if (process.env.SHOT_DIR) {
    writeFileSync(`${process.env.SHOT_DIR}/cine-frame.png`, shot);
    writeFileSync(`${process.env.SHOT_DIR}/cine-editor.png`, await page.screenshot({ fullPage: false }));
  }

  // THE PLAYHEAD MOVES while playing.
  const posA = await page.locator('[data-testid="cine-playhead"]').evaluate((el) => el.style.left);
  await page.waitForTimeout(1200);
  const posB = await page.locator('[data-testid="cine-playhead"]').evaluate((el) => el.style.left);
  check("the playhead advances while playing", posA !== posB, `${posA} -> ${posB}`);
  await page.locator('[data-testid="cine-playpause"]').click();

  // Switching the look changes the plan's flashes but keeps the shots.
  await page.locator('[data-testid="cine-style-clean"]').click();
  await page.waitForTimeout(300);
  check("a different look keeps the timeline", (await page.locator('[data-testid="cine-timeline"] > span').count()) >= 6);
  await page.locator('[data-testid="cine-style-tech"]').click();

  // MAKE THE VIDEO → a file to download.
  await page.locator('[data-testid="cine-render"]').click();
  await page.locator('[data-testid="cine-download"]').waitFor({ timeout: 60000 });
  const href = await page.locator('[data-testid="cine-download"]').getAttribute("href");
  const size = await page.evaluate(async (u) => (await (await fetch(u)).blob()).size, href);
  check(`the rendered video is a real file (${Math.round(size / 1024)} KB)`, size > 20000, `${size} bytes`);

  // A PHOTO can be added alongside the clips (owner, 2026-12-30: «εικόνες»).
  await page.locator('[data-testid="cine-add-more"] input[type=file]').setInputFiles([PHOTO_1]);
  await page.waitForTimeout(600);
  check("a photo adds and the timeline keeps cutting", (await page.locator('[data-testid="cine-timeline"] > span').count()) >= 6);

  check("no page error", errors.length === 0, errors.join(" | "));
  await context.close();

  // FROM A FOLDER ON THE COMPUTER: open ?cine=1&from=computer, pick a folder
  // that holds photos, a clip AND junk; only the media become the montage.
  const comp = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await comp.addCookies(cookiesFor(ON));
  const compPage = await comp.newPage();
  const compErrors = [];
  compPage.on("pageerror", (e) => compErrors.push(String(e?.message ?? e)));
  await compPage.goto(`${ON}/dashboard/editing?cine=1&from=computer`, { waitUntil: "load" });
  await compPage.locator('[data-testid="cine-editor"]').waitFor({ timeout: 15000 });
  check("the Auto Edit opens straight into from-the-computer mode", await compPage.locator('[data-testid="cine-pick-folder"]').isVisible());
  const dirInput = compPage.locator('[data-testid="cine-pick-folder"] input[type=file]');
  check("the folder picker is a real directory input (reads a whole folder)", await dirInput.evaluate((el) => el.webkitdirectory === true || el.hasAttribute("webkitdirectory")));
  await dirInput.setInputFiles(FOLDER);
  await compPage.locator('[data-testid="cine-timeline"]').waitFor({ timeout: 15000 });
  await compPage.waitForFunction(() => document.querySelectorAll('[data-testid="cine-timeline"] > span').length > 3, null, { timeout: 15000 });
  check("the folder's photos and clip became a montage (junk dropped, nothing broke)", (await compPage.locator('[data-testid="cine-timeline"] > span').count()) >= 6);
  // the montage paints — the Ken-Burns photo path draws a real frame
  await compPage.locator('[data-testid="cine-playpause"]').click();
  await compPage.waitForTimeout(1200);
  const compShot = await compPage.locator('[data-testid="cine-canvas"]').screenshot();
  check(`the photo montage paints a real frame (${Math.round(compShot.length / 1024)} KB)`, compShot.length > 15000, `${compShot.length} bytes`);
  check("no page error in from-computer mode", compErrors.length === 0, compErrors.join(" | "));
  await comp.close();

  // Behind the switch: without it, no auto-edit button.
  const off = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await off.addCookies(cookiesFor(OFF));
  const offPage = await off.newPage();
  await offPage.goto(`${OFF}/dashboard/editing`, { waitUntil: "load" });
  await offPage.waitForTimeout(1200);
  check("switched off: the auto-edit button is absent", (await offPage.locator('[data-testid="editing-tool-cine"]').count()) === 0);
  await off.close();

  // ON A PHONE (390x844), driven by real touch — the auto edit must work on a
  // phone too, not only a 1280 desktop, and the style chips must be tappable.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.addCookies(cookiesFor(ON));
  const phonePage = await phone.newPage();
  const phoneErrors = [];
  phonePage.on("pageerror", (e) => phoneErrors.push(String(e?.message ?? e)));
  await phonePage.goto(`${ON}/dashboard/editing`, { waitUntil: "load" });
  await phonePage.locator('[data-testid="editing-tool-cine"]').tap();
  await phonePage.locator('[data-testid="cine-editor"]').waitFor({ timeout: 15000 });
  check("on a phone, the auto edit opens and fits (no sideways scroll)", await phonePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await phonePage.locator('[data-testid="cine-add"] input[type=file]').setInputFiles([CLIP_A, CLIP_B]);
  await phonePage.locator('[data-testid="cine-timeline"]').waitFor({ timeout: 15000 });
  await phonePage.waitForFunction(() => document.querySelectorAll('[data-testid="cine-timeline"] > span').length > 3, null, { timeout: 15000 });
  await phonePage.locator('[data-testid="cine-style-clean"]').tap();
  await phonePage.waitForTimeout(300);
  check("on a phone, a tapped look keeps the timeline", (await phonePage.locator('[data-testid="cine-timeline"] > span').count()) >= 6);
  check("no page error on the phone", phoneErrors.length === 0, phoneErrors.join(" | "));
  await phone.close();
} catch (err) {
  failures.push(`harness: ${err?.message ?? err}`);
  console.log(`  FAIL  harness: ${err?.stack ?? err}`);
} finally {
  await browser?.close().catch(() => {});
  cleanup();
}

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
