/*
 * THE NEWER MODELS IN THE BUILT APP: Chat word by word, a tool that is asked for and not forced, and
 * the ones of today when the newer ones do not answer (the switch "next-models").
 *
 * Run: node scripts/tests/next-models.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/next-models.prodtest.mjs
 */
import { DESKTOP, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const NEWER = /^claude-(sonnet|opus|haiku)-5-/;
let refusing = false;
const store = { chat_conversations: [], chat_messages: [], chat_memory: [], user_skills: [], ai_cost_log: [], credit_transactions: [] };
const SKILL = { name: "Προσφορά", whenUsed: "Όταν ζητάω προσφορά.", steps: ["Ρώτα τι θέλει ο πελάτης.", "Γράψε την τιμή με ΦΠΑ."] };
const app = await startStage({
  store,
  answer: (body) => {
    if (refusing && NEWER.test(body.model)) return { error: 404 };
    const tool = body.tools?.find((t) => t.input_schema?.properties?.steps);
    if (tool) return { tool: tool.name, input: SKILL };
    return { text: [`Καλημέρα `, `από το ${body.model}`], pause: 40 };
  },
});

try {
  const origin = await app.start("staff");
  app.setFlags({ "next-models": "staff" });
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, asked = () => app.model.filter((b) => new RegExp(`^"?γεια-${tag}-\\d"?$`).test(JSON.stringify(b.messages?.at(-1)?.content ?? "")));
    refusing = false;
    console.log(`\n== ${tag}: Chat ==`);
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    await p.say(`γεια-${tag}-1`);
    check("the newer one answers, and its words are on the page", Boolean(await until(async () => (await page.locator("main").innerText()).includes("από το claude-sonnet-5-6"), 15_000)), (await page.locator("main").innerText()).slice(-300));
    const sent = asked()[0];
    check("it is asked the way it takes it", sent?.model === "claude-sonnet-5-6" && sent.temperature === undefined && sent.thinking === undefined && sent.output_config?.effort !== undefined && sent.tool_choice?.type !== "tool", sent && { model: sent.model, max: sent.max_tokens, c: sent.output_config, t: sent.tool_choice });
    await p.shot(`next-${tag}`);

    console.log(`\n== ${tag}: a tool ==`);
    app.model.length = 0;
    const draft = await page.evaluate(async () => { const r = await fetch("/api/skills/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ words: "Μάθε πώς γράφω προσφορά: ρωτάω τι θέλει ο πελάτης, γράφω την τιμή με ΦΠΑ, και τη στέλνω." }) }); return { status: r.status, body: await r.json().catch(() => null) }; });
    const call = app.model.find((b) => b.tools?.some((t) => t.input_schema?.properties?.steps));
    check("the tool comes back without being forced", draft.status === 200 && JSON.stringify(draft.body).includes("Προσφορά") && NEWER.test(call?.model ?? "") && (call.model.includes("haiku") || call.tool_choice.type === "auto"), [draft, call && { m: call.model, t: call.tool_choice }]);

    console.log(`\n== ${tag}: the newer ones are not there ==`);
    refusing = true; app.model.length = 0;
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    await p.say(`γεια-${tag}-2`);
    check("whoever asks is answered by the one of today, once, and sees no error", Boolean(await until(async () => (await page.locator("main").innerText()).includes("από το claude-sonnet-4-6"), 15_000)) && ((await page.locator("main").innerText()).match(/Καλημέρα από το/g) ?? []).length === 1 && asked().map((b) => b.model).join() === "claude-sonnet-5-6,claude-sonnet-4-6", [asked().map((b) => [b.model, JSON.stringify(b.messages.at(-1).content).slice(-80)]), store.chat_messages.map((m) => `${m.role}: ${m.content}`).slice(-6)]);
    check("nothing went wrong on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }

  console.log("\n== with the switch off, and for the owner ==");
  refusing = false; app.model.length = 0;
  app.setFlags({ "next-models": "off" });
  const plain = await app.start("customer"), c = await app.open(plain);
  await c.page.goto(`${plain}/dashboard/chat`, { waitUntil: "networkidle" });
  await c.say("μια ερώτηση");
  check("today's model, as it was", Boolean(await until(async () => (await c.page.locator("main").innerText()).includes("από το claude-sonnet-4-6"), 15_000)) && !app.model.some((b) => NEWER.test(b.model)), app.model.map((b) => b.model));
  await c.context.close();
  const owner = await app.start("owner"), o = await app.open(owner);
  await o.page.goto(`${owner}/dashboard/system-health`, { waitUntil: "networkidle" });
  check("the owner is told which of today's may be turned off, and when", (await o.page.locator("main").innerText()).includes("claude-sonnet-4-6 may be turned off from 2027-02-17"));
  await o.context.close();
} catch (err) {
  check("the walk reached its end", false, err?.stack ?? String(err));
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
