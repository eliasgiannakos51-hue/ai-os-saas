/*
 * A MEMORY THAT KNOWS WHAT MAY HAVE CHANGED, IN THE BUILT APP (docs/BUILD-SPECS.md 2.2, scenarios 6 and 7; docs/QUEUE.md 1.2; the switch "memory-care").
 *
 * Run: node scripts/tests/memory-care.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/memory-care.prodtest.mjs
 *
 * On a computer and on a phone: what nobody said for half a year says so and is confirmed with one press; each line says which tools were told it; what was replaced is under the
 * list, with what took its place, and comes back; in Chat something newer puts the older line aside by itself. Which line a model would name is not tested here.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).aiMemory.care, ME = MOCK_USER.id, ago = (d) => new Date(Date.now() - d * 86_400_000).toISOString(), id = (n) => `a0000000-0000-4000-8000-0000000000${n}`;
const store = {};
const fresh = () => Object.assign(store, {
  chat_memory: [[71, "Μένει στην Αθήνα", 300], [72, "Έχει δύο καταστήματα", 20], [73, "Προτιμά σύντομες απαντήσεις", 2]].map(([n, memory_text, d]) => ({ id: id(n), user_id: ME, memory_text, normalized_text: memory_text, times_seen: 2, created_at: ago(d), last_seen_at: ago(d), confirmed_at: null, source: "chat", surface: null, conversation_id: null })),
  chat_memory_past: [{ id: id(81), user_id: ME, memory_text: "Έχει ένα κατάστημα", times_seen: 3, source: "chat", surface: null, learned_at: ago(400), last_seen_at: ago(200), replaced_by: id(72), put_aside_at: ago(20) }],
  chat_memory_uses: [{ memory_id: id(72), user_id: ME, surface: "website", last_used_at: ago(1) }, { memory_id: id(72), user_id: ME, surface: "posts", last_used_at: ago(3) }],
  chat_conversations: [], chat_messages: [], user_helpers: [], user_files: [], user_documents: [], user_sheets: [], ai_presentations: [], work_versions: [],
});
fresh();
const calls = [];
const app = await startStage({
  store,
  answer: (body) => {
    const system = JSON.stringify(body.system ?? ""), said = String(body.messages?.at(-1)?.content ?? "");
    if (body.stream) return { text: "Ωραία, Θεσσαλονίκη λοιπόν." };
    if (system.includes("CANNOT hold any more")) return { text: /(\d)\. Μένει στην Αθήνα/.exec(said)?.[1] ?? "NONE" };
    return { text: system.includes("Εξάγεις σημαντικά") ? "Μετακόμισε στη Θεσσαλονίκη" : "[]" };
  },
  defaults: { chat_conversations: { title: null, pinned_at: null, project_id: null, helper_id: null }, chat_messages: { attachments: null, provenance: null, rating: null } },
  rpc: {
    chat_memory_record: (a) => { const row = { id: id(79), user_id: ME, memory_text: a.p_memory_text, normalized_text: a.p_memory_fold, times_seen: 1, created_at: ago(0), last_seen_at: ago(0), confirmed_at: null, source: "chat", surface: null, conversation_id: null }; store.chat_memory.push(row); return row.id; },
    memory_confirm: (a) => { calls.push(["confirm", a]); const row = store.chat_memory.find((m) => m.id === a.p_id); return row ? (row.confirmed_at = new Date().toISOString()) : null; },
    memory_put_aside: (a) => { calls.push(["aside", a]); for (const old of a.p_old) { const at = store.chat_memory.findIndex((m) => m.id === old); if (at >= 0) { const [m] = store.chat_memory.splice(at, 1); store.chat_memory_past.push({ id: m.id, user_id: ME, memory_text: m.memory_text, times_seen: m.times_seen, source: m.source, surface: null, learned_at: m.created_at, last_seen_at: m.last_seen_at, replaced_by: a.p_new, put_aside_at: ago(0) }); } } return a.p_old.length; },
    memory_bring_back: (a) => { calls.push(["back", a]); const at = store.chat_memory_past.findIndex((m) => m.id === a.p_id); if (at < 0) return null; const [m] = store.chat_memory_past.splice(at, 1), over = store.chat_memory.findIndex((x) => x.id === m.replaced_by); store.chat_memory.push({ id: m.id, user_id: ME, memory_text: m.memory_text, normalized_text: m.memory_text, times_seen: m.times_seen, created_at: m.learned_at, last_seen_at: m.last_seen_at, confirmed_at: new Date().toISOString(), source: "chat", surface: null, conversation_id: null }); if (over >= 0) { const [n] = store.chat_memory.splice(over, 1); store.chat_memory_past.push({ id: n.id, user_id: ME, memory_text: n.memory_text, times_seen: n.times_seen, source: "chat", surface: null, learned_at: n.created_at, last_seen_at: n.last_seen_at, replaced_by: m.id, put_aside_at: ago(0) }); } return m.id; },
    memory_told: () => 1,
  },
  metadata: { subscription_tier: "professional" },
});

try {
  app.setFlags({ "memory-care": "staff" });
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, body = () => page.locator("main, body").last().innerText();
    fresh(); calls.length = 0;
    const open = () => page.goto(`${origin}/dashboard/ai-memory`, { waitUntil: "networkidle" });

    console.log(`\n== ${tag}: the page ==`);
    await open();
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    check("what nobody said for half a year says so, and nothing else does", (await page.getByTestId("memory-may-have-changed").count()) === 1 && (await page.getByTestId("memory-may-have-changed").innerText()).includes(T.mayHaveChanged), await body());
    const told = (await page.getByTestId("memory-told").allInnerTexts()).join(" ");
    check("the line that two tools were told says which", (await page.getByTestId("memory-told").count()) === 1 && /διάβασαν/.test(told), told);
    check("what was replaced is under it, with what took its place", (await page.getByTestId("memory-past-line").count()) === 1 && /Στις \d.+ πήρε τη θέση του το «Έχει δύο καταστήματα»/.test(await page.getByTestId("memory-past").innerText()), await page.getByTestId("memory-past").innerText());
    check("as wide as the screen", (await p.sideways()) <= 0);
    await p.shot(`memory-${tag}`);
    await page.getByTestId("memory-past").scrollIntoViewIfNeeded();
    await p.shot(`memory-${tag}-past`);
    await p.press("memory-holds");
    await until(async () => (await page.getByTestId("memory-may-have-changed").count()) === 0, 8_000);
    check("«ισχύει ακόμα»: confirmed, and not said any more", calls[0]?.[0] === "confirm" && calls[0][1].p_id === id(71) && (await page.getByTestId("memory-may-have-changed").count()) === 0, calls);
    await p.press("memory-back");
    await until(() => store.chat_memory.some((m) => m.memory_text === "Έχει ένα κατάστημα"), 8_000);
    await page.waitForLoadState("networkidle"); await page.waitForTimeout(800);
    await open();
    check("the older one comes back, and the newer one steps aside for it", store.chat_memory.some((m) => m.id === id(81)) && store.chat_memory_past.length === 1 && store.chat_memory_past[0].id === id(72) && (await page.getByTestId("memory-past").innerText()).includes("Έχει δύο καταστήματα"));

    console.log(`\n== ${tag}: in Chat ==`);
    fresh(); calls.length = 0;
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    const field = page.locator("form textarea").last();
    await field.fill("Μετακόμισα στη Θεσσαλονίκη, βρες μου τι αλλάζει στα χαρτιά μου");
    await field.press("Enter");
    await until(() => calls.some(([what]) => what === "aside"), 20_000);
    check("something newer: the older line steps aside by itself", calls.some(([what, a]) => what === "aside" && a.p_old.join() === id(71)) && !store.chat_memory.some((m) => m.memory_text === "Μένει στην Αθήνα"), { calls, memory: store.chat_memory.map((m) => m.memory_text) });
    await open();
    check("and the page has it among what was replaced", (await page.getByTestId("memory-past").innerText()).includes("Μένει στην Αθήνα"));

    app.setFlags({ "memory-care": "off" });
    fresh();
    await open();
    check("with the switch closed the page is the one it was", (await page.getByTestId("memory-past").count()) === 0 && (await page.getByTestId("memory-may-have-changed").count()) === 0 && (await body()).includes("Μένει στην Αθήνα"));
    app.setFlags({ "memory-care": "staff" });
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} finally {
  await app.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
