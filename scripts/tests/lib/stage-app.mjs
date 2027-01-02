// THE BUILT APP WITH A SIGNED-IN PERSON, for the browser checks of the
// approved tool screens (docs/design/approved/, 2027-01-01): one production
// build, the stand-in database whose tables remember
// (scripts/tests/lib/stand-in-tables.mjs), the model answered on this machine,
// and a page opened as a mouse or as a finger opens it.
//
// Every file that uses it shares one database port, so one .next serves all of
// them: SKIP_BUILD=1 after the first.
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { APPROVED_STAGES, startMockSupabase, MOCK_USER } from "../../lib/mock-supabase.mjs";
import { statefulTables } from "./stand-in-tables.mjs";

export { MOCK_USER };
export const DESKTOP = { label: "desktop", viewport: { width: 1440, height: 900 }, touch: false };
export const PHONE = { label: "phone", viewport: { width: 390, height: 844 }, touch: true };

/** PASS and FAIL lines; done() says how many failed, and the file exits with it. */
export function scorer() {
  const failed = [];
  let passed = 0;
  return {
    check(name, ok, detail) {
      if (ok) { passed++; console.log(`  PASS  ${name}`); }
      else { failed.push(name); console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`); }
    },
    done() {
      console.log(failed.length ? `\nFAILURES: ${passed} passed, ${failed.length} failed` : `\nALL PASS: ${passed} passed, 0 failed`);
      return failed.length;
    },
  };
}

const freePort = () => new Promise((resolve) => {
  const probe = http.createServer();
  probe.listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

/** The provider's non-streaming answer to whatever `answer(body)` returns: { tool, input } or { text } or { error: status }. { content } is its blocks as the provider writes them, for an answer that searched. A `text` that is a list is streamed piece by piece, `pause` milliseconds apart. */
async function startModel(answer) {
  const asked = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      let body = {};
      try { body = JSON.parse(raw || "{}"); } catch {}
      const reply = (code, data) => { res.writeHead(code, { "Content-Type": "application/json", "request-id": "req_stage" }); res.end(JSON.stringify(data)); };
      if (req.url.includes("/count_tokens")) return reply(200, { input_tokens: 900 });
      asked.push(body);
      const out = (await answer(body)) ?? { text: "OK" };
      const pieces = Array.isArray(out.text) ? out.text : [out.text];
      if (Array.isArray(out.text)) out.text = pieces.join("");
      if (out.error) return reply(out.error, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } });
      const content = out.content ?? (out.tool ? [{ type: "tool_use", id: "t", name: out.tool, input: out.input }] : [{ type: "text", text: out.text }]);
      const usage = { input_tokens: 900, output_tokens: 300, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
      const head = { id: "msg_stage", type: "message", role: "assistant", model: body.model ?? "claude-sonnet-4-6", stop_sequence: null, usage };
      if (!body.stream) return reply(200, { ...head, content, stop_reason: out.tool ? "tool_use" : "end_turn" });
      res.writeHead(200, { "Content-Type": "text/event-stream", "request-id": "req_stage" });
      const sse = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
      sse("message_start", { message: { ...head, content: [], stop_reason: null } });
      sse("content_block_start", { index: 0, content_block: out.tool ? { type: "tool_use", id: "t", name: out.tool, input: {} } : { type: "text", text: "" } });
      if (out.tool) sse("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(out.input) } });
      else for (const text of pieces) { sse("content_block_delta", { index: 0, delta: { type: "text_delta", text } }); if (pieces.length > 1) await new Promise((r) => setTimeout(r, out.pause ?? 50)); }
      sse("content_block_stop", { index: 0 });
      sse("message_delta", { delta: { stop_reason: out.tool ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 300 } });
      sse("message_stop", {});
      res.end();
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { asked, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/**
 * @param {{ store: Record<string, object[]>, answer?: (body: any) => any, handle?: Function, env?: object, rpc?: object, defaults?: object, metadata?: object, browserArgs?: string[] }} o
 *   `store`: tables that remember. `answer`: the model. `handle`: the test's own database answers, asked first.
 */
export async function startStage({ store, answer = () => null, handle = null, env = {}, rpc = {}, defaults = {}, triggers = {}, metadata = { subscription_tier: "growth" }, browserArgs = [] }) {
  const flags = APPROVED_STAGES.map((key) => ({ key, audience: "staff" }));
  const credits = [{ user_id: MOCK_USER.id, credits_remaining: 3000, credits_total: 3000 }];
  MOCK_USER.user_metadata = { ...metadata };
  // THE CREDITS ARE REAL HERE: a hold needs the balance, a finished piece of work takes from it, a failed one gives the hold back.
  const ledger = { reserved: [], settled: [], released: [] };
  const money = {
    reserve_credits: (a) => {
      if (credits[0].credits_remaining < a.p_credits) return [{ reservation_id: null, available: credits[0].credits_remaining }];
      ledger.reserved.push(a);
      return [{ reservation_id: `r${ledger.reserved.length}`, available: credits[0].credits_remaining }];
    },
    settle_reservation: (a) => { ledger.settled.push(a); credits[0].credits_remaining -= Number(a.p_credits_to_charge) || 0; return null; },
    release_reservation: (a) => { ledger.released.push(a); return null; },
  };
  const tables = statefulTables(store, { rpc: { consume_rate_limit: () => true, ...money, ...rpc }, defaults, triggers });
  const supa = await startMockSupabase({
    port: 54599,
    tableRows: { feature_flags: flags, user_credits: credits },
    handle: (ctx) => Boolean((handle && handle(ctx)) || tables(ctx)),
  });
  const model = await startModel(answer);
  const servers = [];
  let browser = null;
  const base = {
    ...process.env,
    NODE_ENV: "production",
    NEXT_PUBLIC_SUPABASE_URL: supa.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: supa.anonKey,
    SUPABASE_SERVICE_ROLE_KEY: supa.serviceKey,
    ADMIN_EMAILS: "",
    ANTHROPIC_API_KEY: "placeholder-answered-locally",
    ANTHROPIC_BASE_URL: model.url,
    UNSPLASH_ACCESS_KEY: "",
    ...env,
  };
  const close = async () => {
    if (browser) await browser.close().catch(() => {});
    for (const s of servers) { try { process.kill(-s.pid, "SIGKILL"); } catch {} }
    try { supa.close(); } catch {}
    model.close();
  };
  if (process.env.SKIP_BUILD) console.log("SKIP_BUILD=1 — reusing the existing .next");
  else {
    console.log("running `next build` (production) ...");
    const build = spawn("npx", ["next", "build"], { env: base, stdio: ["ignore", "pipe", "pipe"] });
    let log = "";
    build.stdout.on("data", (d) => (log += d));
    build.stderr.on("data", (d) => (log += d));
    if ((await new Promise((r) => build.on("close", r))) !== 0) { console.log(`  FAIL  next build failed\n${log.slice(-3000)}`); await close(); process.exit(1); }
  }

  /** One server; `who` is "staff" (the test account), "owner" or "customer". */
  async function start(who = "staff", more = {}) {
    const port = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    const mail = who === "customer" ? {} : who === "owner" ? { ADMIN_EMAILS: MOCK_USER.email } : { TEST_ACCOUNT_EMAILS: MOCK_USER.email };
    const server = spawn("npx", ["next", "start", "-p", String(port)], { env: { ...base, ...mail, ...more, PORT: String(port), NEXT_PUBLIC_SITE_URL: origin }, stdio: ["ignore", process.env.SERVER_LOG ? "inherit" : "ignore", process.env.SERVER_LOG ? "inherit" : "ignore"], detached: true });
    servers.push(server);
    for (let i = 0; i < 90; i++) {
      const up = await new Promise((r) => { const q = http.get(`${origin}/api/health`, () => r(true)); q.on("error", () => r(false)); });
      if (up) return origin;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error("the production server did not start");
  }

  async function open(origin, device = DESKTOP, locale = "el") {
    browser ??= await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || "/opt/pw-browsers/chromium",
      args: browserArgs,
      // With no language of its own this machine cannot write a Greek file name, and Chromium calls every such download «download».
      env: { ...process.env, LANG: "C.UTF-8", LC_ALL: "C.UTF-8" },
    });
    const context = await browser.newContext({ viewport: device.viewport, hasTouch: device.touch, isMobile: device.touch, acceptDownloads: true });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin }).catch(() => {});
    await context.addCookies([
      { name: supa.authCookie.name, value: supa.authCookie.value, url: origin, httpOnly: false, secure: false, sameSite: "Lax" },
      { name: "NEXT_LOCALE", value: locale, url: origin },
    ]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e?.message ?? e)));
    const cdp = device.touch ? await context.newCDPSession(page) : null;
    async function press(locator) {
      // The editor layout draws a tool's actions twice, for a wide screen and a narrow one: the one that is seen.
      const one = typeof locator === "string" ? page.locator(`[data-testid="${locator}"]:visible`).first() : locator;
      await one.waitFor({ timeout: 15_000 });
      await one.evaluate((e) => e.scrollIntoView({ block: "center" }));
      if (!cdp) return one.click();
      // A menu that is still opening moves under the finger: it is pressed once it stands still.
      let box = await one.boundingBox();
      for (let i = 0; i < 20; i++) {
        await page.waitForTimeout(60);
        // The page may bring its own piece into sight meanwhile: this one is brought back.
        await one.evaluate((e) => e.scrollIntoView({ block: "center" }));
        const now = await one.boundingBox();
        if (now && box && now.x === box.x && now.y === box.y) break;
        box = now;
      }
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    async function say(text) {
      const field = page.getByTestId("composer-field").or(page.locator("form textarea")).last();
      await field.fill(text);
      await press(page.locator('button[type="submit"]').last());
    }
    async function download(what, ms = 60_000) {
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: ms }), press(what)]);
      return { name: file.suggestedFilename(), path: await file.path() };
    }
    async function shot(name) {
      if (!process.env.SHOT_DIR) return;
      mkdirSync(process.env.SHOT_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.SHOT_DIR, `${name}.png`) });
    }
    /** What stands past the right edge of the screen, or nothing. */
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    return { context, page, errors, press, say, download, shot, sideways };
  }

  return { start, open, close, store, credits, ledger, supa, model: model.asked, tables, setFlags: (a) => flags.splice(0, flags.length, ...Object.entries({ ...Object.fromEntries(APPROVED_STAGES.map((key) => [key, "staff"])), ...a }).map(([key, audience]) => ({ key, audience }))) };
}

/** Waits until `test()` is truthy, or says it never was. */
export async function until(test, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await test();
    if (v) return v;
    if (Date.now() > end) return null;
    await new Promise((r) => setTimeout(r, 100));
  }
}
