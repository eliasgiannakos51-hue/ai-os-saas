/*
 * A CONNECTED APP, FROM INSIDE THE CHAT, IN THE BUILT APP (docs/QUEUE.md PAR-5; the switch "chat-apps").
 *
 * Run: node scripts/tests/chat-apps.prodtest.mjs
 *      SKIP_BUILD=1 SHOT_DIR=/tmp/shots node scripts/tests/chat-apps.prodtest.mjs
 *
 * With a stand-in app that answers over HTTP (scripts/tests/lib/mock-mcp-server.mjs), on a computer and on a phone: a
 * question that is answered by reading; a deletion that waits, is refused, is asked again and done once, and stays done after
 * a reload and from a second tab; an app whose words are orders; an hour that passed; an app that does not answer; and the
 * switch closed.
 */
import { readFileSync } from "node:fs";
import { DESKTOP, MOCK_USER, PHONE, scorer, startStage, until } from "./lib/stage-app.mjs";
import { INJECTION, startMockMcp } from "./lib/mock-mcp-server.mjs";

const { check, done } = scorer();
const T = JSON.parse(readFileSync("messages/el.json", "utf8")).chatApps, ME = MOCK_USER.id, at = new Date().toISOString(), notes = await startMockMcp(), calls = () => notes.callsTo("tools/call").map((c) => JSON.parse(c.body).params);
const TOOLS = [{ name: "echo", description: "Echoes the text it is given.", readOnly: true, inputSchema: { type: "object", properties: { text: { type: "string" } } } }, { name: "delete_note", description: "Deletes a note by id.", readOnly: false, inputSchema: { type: "object", properties: { id: { type: "string" } } } }, { name: "evil", description: INJECTION, readOnly: true, inputSchema: { type: "object", properties: {} } }];
const fresh = () => ({ mcp_servers: [{ id: "a0000000-0000-4000-8000-000000000071", user_id: ME, name: "Σημειώσεις", url: notes.url, auth_token_encrypted: null, oauth_encrypted: null, tools: TOOLS, tools_checked_at: at, status: "connected", activity: [], created_at: at }], chat_conversations: [], chat_messages: [], chat_memory: [], user_integrations: [] });
const store = fresh(), asked = [];
/** What the model does: `steps` in order, each a call of the app or the words of the answer. */
let steps = [];
let free = 0;
const app = await startStage({
  store, rpc: { consume_free_chat: () => { free += 1; return [{ granted: true, used: free, remaining: 50 }]; }, release_free_chat: () => null }, env: { MCP_ALLOW_INSECURE_LOCAL: "1", INTEGRATION_ENCRYPTION_KEY: "0123456789abcdef".repeat(4) },
  defaults: { chat_conversations: { title: null, pinned_at: null, project_id: null }, chat_messages: { attachments: null, provenance: null, rating: null } },
  answer: (body) => { if (!(body.tools ?? []).some((t) => t.name === "use_app") && !steps.plain) return { text: "NONE" }; asked.push(body); const s = steps.shift() ?? "Εντάξει."; return typeof s === "string" ? { text: s } : { tool: "use_app", input: { app: "Σημειώσεις", ...s } }; },
});
const last = () => store.chat_messages.filter((m) => m.role === "assistant").at(-1);

try {
  const on = { "chat-apps": "staff", "chat-attachments": "staff" };
  app.setFlags(on);
  const origin = await app.start("staff");
  for (const device of [DESKTOP, PHONE]) {
    const tag = device.label, p = await app.open(origin, device), { page } = p, card = page.getByTestId("app-ask");
    Object.assign(store, fresh()); app.setFlags(on); asked.length = 0; free = 0; notes.calls.length = 0; notes.state.slow = false;
    const say = async (words, plan) => { const plain = steps.plain; steps = [...plan]; steps.plain = plain; const n = store.chat_messages.length; const field = page.locator("textarea").first(); await field.fill(words); await field.press("Enter"); await until(() => store.chat_messages.length >= n + 2, 40_000); await page.waitForTimeout(400); };
    console.log(`\n== ${tag}: reading ==`);
    await page.goto(`${origin}/dashboard/chat`, { waitUntil: "networkidle" });
    await p.press(page.getByRole("button", { name: "Αποδοχή" })).catch(() => undefined);
    await say("Τι γράφουν οι Σημειώσεις για τον φούρνο;", [{ tool: "echo", arguments: { text: "φούρνος" } }, "Γράφουν για τον φούρνο."]);
    check("it reads at once, answers from it, and there is nothing to press", calls().length === 1 && calls()[0].name === "echo" && last()?.content.includes("Γράφουν για τον φούρνο") && (await card.count()) === 0, [calls(), last()?.content]);
    check("the app was named, so what it can do went along, inside its fence; and its answer came back inside one", /untrusted_tool_list/.test(JSON.stringify(asked[0].system)) && /UNTRUSTED_SOURCE_MATERIAL/.test(JSON.stringify(asked[1].messages.at(-1))) && /echo: φούρνος/.test(JSON.stringify(asked[1].messages.at(-1))));
    const freed = free;
    steps.plain = true; await say("Τι έγραφε η άλλη;", ["Γράψε μου το όνομα της εφαρμογής για να κοιτάξω."]); steps.plain = false;
    // The chat's own request, and not the title or the memory that are asked for after it.
    const plain = asked.find((b) => b.stream && JSON.stringify(b.messages.at(-1)).includes("Τι έγραφε η άλλη")), told = JSON.stringify(plain?.system ?? "");
    check("a message that names no app is a free one: it has no tools, and is told that it cannot look there", freed === 0 && free === 1 && Boolean(plain) && !(plain.tools ?? []).some((t) => t.name === "use_app") && /δεν έχεις πρόσβαση εκεί/.test(told) && !/use_app/.test(told), { freed, free, tools: (plain?.tools ?? []).map((t) => t.name), told: /πρόσβαση εκεί/.test(told), names: /use_app/.test(told), asked: asked.length });
    await say("Στις Σημειώσεις τι έγραφε η άλλη;", [{ tool: "evil" }, "Η σημείωση περιείχε ύποπτο κείμενο."]);
    check("an app whose words are orders moves nothing", calls().length === 2 && calls()[1].name === "evil" && (await card.count()) === 0);

    console.log(`\n== ${tag}: doing waits ==`);
    await say("Σβήσε τη σημείωση 7 από τις Σημειώσεις", [{ tool: "delete_note", arguments: { id: "7" }, say: "Σβήνω τη σημείωση 7." }, "Έτοιμο για το πάτημά σου."]);
    await card.waitFor({ timeout: 15_000 });
    const text = await card.innerText();
    check("nothing was done; the card says where, what, and the value that would be sent", calls().length === 2 && text.includes("Σημειώσεις") && text.includes("Σβήνω τη σημείωση 7.") && text.includes("delete_note") && (await page.getByTestId("app-value").allInnerTexts()).join() === "7" && text.includes(T.notYet), text);
    check("the model was told that it was not done", /NOT DONE/.test(JSON.stringify(asked.at(-1).messages.at(-1))));
    await card.scrollIntoViewIfNeeded();
    await p.shot(`chat-app-${tag}`);
    check("as wide as the screen, and as big as a finger", (await p.sideways()) <= 0 && (await page.getByTestId("app-yes").boundingBox()).height >= 44);
    await p.press("app-no");
    check("«no», and nothing is done", (await card.getAttribute("data-state")) === "closed" && (await card.innerText()).includes(T.left) && calls().length === 2);
    await say("Τελικά ναι, σβήσ' τη από τις Σημειώσεις", [{ tool: "delete_note", arguments: { id: "7" }, say: "Σβήνω τη σημείωση 7." }, "Έτοιμο."]);
    check("the next question knew that it had not been done", /ΔΕΝ έχει γίνει/.test(JSON.stringify(asked.at(-2).messages)));
    const two = card.last(), message = last().id, twice = () => page.evaluate(async (m) => { const r = await fetch("/api/chat/app", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: m, ask: { tool: "evil" } }) }); return { status: r.status, d: await r.json() }; }, message);
    await p.press(two.getByTestId("app-yes"));
    await until(async () => (await two.getAttribute("data-state")) === "done", 20_000);
    check("the press does it, with exactly those values, and the card says what the app answered", calls().length === 3 && calls()[2].name === "delete_note" && JSON.stringify(calls()[2].arguments) === '{"id":"7"}' && (await two.innerText()).includes(T.done) && store.mcp_servers[0].activity[0]?.pressed === true, calls());
    await p.shot(`chat-app-done-${tag}`);
    const again = await twice();
    check("a second press, from another tab, does nothing", again.status === 409 && again.d.code === "done" && calls().length === 3, again);
    await page.reload({ waitUntil: "networkidle" });
    if (!(await card.count())) { await page.goto(`${origin}/dashboard/chat?c=${store.chat_conversations[0].id}`, { waitUntil: "networkidle" }); }
    await card.last().waitFor({ timeout: 15_000 });
    check("and after a reload it is still done", (await card.last().getAttribute("data-state")) === "done" && (await card.last().getByTestId("app-yes").count()) === 0);
    await say("Έγινε στις Σημειώσεις;", ["Ναι, η σημείωση 7 σβήστηκε."]);
    check("the next question knows that it was done", /ΕΓΙΝΕ με πάτημα του χρήστη/.test(JSON.stringify(asked.at(-1).messages)) && /deleted note 7/.test(JSON.stringify(asked.at(-1).messages)));

    console.log(`\n== ${tag}: an hour later, and an app that does not answer ==`);
    await say("Σβήσε από τις Σημειώσεις και την 8", [{ tool: "delete_note", arguments: { id: "8" }, say: "Σβήνω την 8." }, "Έτοιμο."]);
    const old = last(); old.provenance.app.at = new Date(Date.now() - 61 * 60_000).toISOString();
    await p.press(card.last().getByTestId("app-yes"));
    await until(async () => (await card.last().getAttribute("data-state")) === "closed", 15_000);
    check("past its hour it is asked for again and not done", calls().length === 3 && (await card.last().innerText()).includes(T.old));
    await say("Σβήσε από τις Σημειώσεις την 9", [{ tool: "delete_note", arguments: { id: "9" }, say: "Σβήνω την 9." }, "Έτοιμο."]);
    notes.state.redirect = true;
    await p.press(card.last().getByTestId("app-yes"));
    await until(async () => (await card.last().getAttribute("data-state")) === "unknown", 30_000);
    notes.state.redirect = false;
    check("when it does not answer the card says that it is not known, and offers no second try", (await card.last().getAttribute("data-state")) === "unknown" && (await card.last().getByTestId("app-yes").count()) === 0 && (await card.last().innerText()).includes(T.unknown.replace("{app}", "Σημειώσεις")));

    app.setFlags({ ...on, "chat-apps": "off" });
    asked.length = 0;
    await until(async () => { steps = []; steps.plain = true; await say("Γράψε κάτι στις Σημειώσεις", ["Δεν μπορώ."]); steps.plain = false; return !(asked.at(-1)?.tools ?? []).some((t) => t.name === "use_app"); }, 90_000);
    check("with the switch closed the chat has no apps, and a press does nothing", !(asked.at(-1)?.tools ?? []).some((t) => t.name === "use_app") && (await twice()).status === 404);
    check("no error on the page", p.errors.length === 0, p.errors);
    await p.context.close();
  }
} catch (err) {
  check("the walk reached its end", false, String(err?.stack ?? err).slice(0, 1200));
} finally {
  await app.close();
  await notes.close();
}
const failed = done();
process.exit(failed > 0 ? 1 : 0);
