#!/usr/bin/env node
/*
 * READY ANSWERS, EACH PERSON'S OWN (docs/BUILD-SPECS.md 2.14 Α, Δ, Ε, ΣΤ; docs/QUEUE.md E.7; the switch "ready-answers").
 *
 * Run: node scripts/tests/ready-answers.test.mjs
 *
 * What can go wrong here is somebody being given what is not true any more, what is another's, or a price that is not the quarter that was said. So the key is run over what must
 * and must not be the same question, the store over two people, and the giving over every way that it can fail. That a row is one account's is asked of a real database
 * in ready-answers.dbtest.mjs, and the two screens in ready-answers.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTsLinked } from "./load-ts.mjs";
import { runWith, smallTables } from "./lib/run-with.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const K = await loadTsLinked("src/lib/ready/key.ts"), code = (f) => stripComments(readFileSync(f, "utf8"));

console.log("\nthe same question");
const key = (o = {}) => K.readyKey({ question: "Τι είναι η φωτοσύνθεση;", locale: "el", model: "m1", told: "be kind", ...o }), same = key();
ok("capitals, accents, spaces and the mark at the end are nothing", ["τι ειναι η φωτοσυνθεση", "  ΤΙ  ΕΙΝΑΙ Η ΦΩΤΟΣΥΝΘΕΣΗ ;", "Τι είναι η φωτοσύνθεση?!"].every((question) => key({ question }) === same));
ok("another word is another question", key({ question: "Τι είναι η χημειοσύνθεση;" }) !== same && key({ question: "Τι είναι η φωτοσύνθεση στα φύκια;" }) !== same);
ok("another language, another model, other instructions: another question (scenario 9)", key({ locale: "en" }) !== same && key({ model: "m2" }) !== same && key({ told: "be brief" }) !== same);
ok("it is a hash, and says nothing of what was asked", /^[0-9a-f]{64}$/.test(same));

console.log("\nwhat it is kept for");
ok("a thing that is so next week as well", ["Τι είναι η φωτοσύνθεση;", "How do I boil an egg?", "Εξήγησέ μου τη βαρύτητα", "Πώς γράφω ένα βιογραφικό;"].every(K.staysTrue));
ok("not what is about today", ["Τι καιρό κάνει σήμερα;", "What's the latest news?", "Ποιος είναι ο τρέχων πρωθυπουργός;", "¿Qué pasa hoy?", "今天天气怎么样", "今日のニュース", "ما أخبار اليوم"].every((q) => !K.staysTrue(q)));
ok("not another one of something", ["Πες μου ένα αστείο", "Give me a slogan", "Δώσε μου ιδέες για δώρο", "another one please"].every((q) => !K.staysTrue(q)));
ok("not what is theirs: their figures are others tomorrow", ["Πόσα έσοδα είχα;", "πόσους πελάτες έχουμε", "What are my sales?", "Quelles sont mes ventes ?", "Wie laufen meine Verkäufe?"].every((q) => !K.staysTrue(q)));
ok("«πες μου» and «how do I» are not theirs", !K.asksOfOwn("Πες μου τι είναι το DNA") && !K.asksOfOwn("How do I boil an egg?") && K.asksOfOwn("Πες μου τα έσοδά μου"));
const whole = { whole: true, searched: false, tool: false, chart: false, memories: 0, told: true, used: 0 };
ok("a whole answer that stood on nothing that changes", K.mayKeep(whole) && K.mayKeep({ ...whole, memories: 5 }));
ok("...and not a cut one, a searched one, one with a tool, with a chart, or that named something remembered", [{ whole: false }, { searched: true }, { tool: true }, { chart: true }, { memories: 3, used: 1 }].every((o) => !K.mayKeep({ ...whole, ...o })));
ok("...nor one that was not asked what it used, when there was something", !K.mayKeep({ ...whole, memories: 3, told: false }) && K.mayKeep({ ...whole, memories: 0, told: false }));
ok("a quarter, rounded up, and one at the least", [[1, 1], [4, 1], [5, 2], [8, 2], [9, 3], [100, 25], [0, 1]].every(([n, c]) => K.readyCredits(n) === c));

console.log("\neach person's own");
const store = {}, small = smallTables(store), told = [];
let broken = null, logged = 0;
const admin = { from: (t) => { if (broken) { const q = new Proxy({}, { get: (_, k) => (k === "then" ? (yes) => yes({ data: null, error: broken }) : k === "maybeSingle" ? async () => ({ data: null, error: broken }) : () => q) }); return q; } return small.from(t); }, rpc: async (name, args) => (broken ? { data: null, error: broken } : (told.push([name, args]), { data: true, error: null })) };
const S = await runWith("src/lib/ready/store.ts", { "@/lib/supabase/admin": { createAdminClient: () => admin }, "@/lib/health/classify": await loadTsLinked("src/lib/health/classify.ts"), "@/lib/log-error": { logApiError: () => { logged += 1; } }, "@/lib/ready/key": K });
const keep = (o = {}) => S.keepReady({ userId: "a", key: same, messageId: "m1", answer: "Τα φυτά φτιάχνουν τροφή.", credits: 8, costUsd: 0.01, ...o });
await keep();
ok("asked again by the same person, it is there (scenario 5)", (await S.findReady("a", same))?.answer === "Τα φυτά φτιάχνουν τροφή." && (await S.findReady("a", same))?.credits === 8);
ok("...and never by another (scenario 2)", (await S.findReady("b", same)) === null);
ok("for seven days, and not one more (scenario 13)", Math.round((Date.parse(store.ready_answers[0].expires_at) - Date.now()) / 86_400_000) === 7);
store.ready_answers[0].expires_at = new Date(Date.now() - 1000).toISOString();
ok("...then it is not given", (await S.findReady("a", same)) === null);
await keep({ answer: "Η νέα.", messageId: "m2" });
ok("a newer one takes its place: there is never two", store.ready_answers.length === 1 && (await S.findReady("a", same)).answer === "Η νέα.");
await keep({ answer: "   ", key: "x" }); await keep({ answer: "α".repeat(20_001), key: "y" });
ok("nothing, and a book, are not kept", store.ready_answers.length === 1);
await S.forgetReady("b", { messageId: "m2" });
ok("another's thumb takes nothing of theirs", store.ready_answers.length === 1);
await S.forgetReady("a", { messageId: "m2" });
ok("the thumb down takes the first one away (scenario 8)", store.ready_answers.length === 0 && told.at(-1)[1].p_disliked === 1);
await keep(); const id = store.ready_answers[0].id; await S.forgetReady("a", { messageId: "another", readyId: id });
ok("...and a ready one, by what its line says it was", store.ready_answers.length === 0);
broken = { code: "PGRST205" }; logged = 0;
ok("before the migration nothing is found, nothing fails and it is no fault", (await S.findReady("a", same)) === null && (await keep()) === undefined && (await S.sweepReady()) === null && logged === 0);
broken = { code: "XX000" }; await S.findReady("a", same); ok("a fault is written down, and the question goes on", logged === 1); broken = null;

console.log("\ngiven");
const rows = {}, t2 = smallTables(rows); let paid = [], back = [], can = true, fails = null;
const G = await runWith("src/lib/ready/give.ts", {
  "@/lib/billing/credits": { deductCredits: async (...a) => { paid.push(a); return { ok: can, remaining: 5 }; }, grantCredits: async (...a) => { back.push(a); return { granted: true }; } },
  "@/lib/billing/usage-receipt": await loadTsLinked("src/lib/billing/usage-receipt.ts"), "@/lib/chat/conversation-title": await loadTsLinked("src/lib/chat/conversation-title.ts"),
  "@/lib/log-error": { logApiError: () => undefined }, "@/lib/ready/key": K, "@/lib/ready/store": { countReady: async (...a) => told.push(a) },
});
const db = { from: (t) => { const q = t2.from(t); if (fails === t) { const bad = { select: () => bad, single: async () => ({ data: null, error: { code: "x" } }), then: (yes) => yes({ data: null, error: { code: "x" } }) }; return { ...q, insert: () => bad }; } return q; } };
const give = async (o = {}) => { const r = await G.giveReady({ supabase: db, userId: "a", message: "Τι είναι η φωτοσύνθεση;", ready: { id: "r1", answer: "Τροφή από φως.", credits: 9 }, plan: { slug: "pro" }, free: false, freeRemaining: null, ...o }); return r ? (await r.text()).trim().split("\n").map((l) => JSON.parse(l)) : null; };
const lines = await give();
ok("in the lines that any answer comes in, all at once", lines.map((l) => l.type).join() === "meta,delta,done" && lines[1].text === "Τροφή από φως." && lines[0].isNewConversation === true);
ok("for a quarter, and its receipt says that", paid[0][1] === 3 && lines[2].usage.creditsCharged === 3 && lines[2].ready.charged === 3 && lines[2].ready.credits === 9);
ok("the question and the answer are in the conversation, with what it was", rows.chat_messages.length === 2 && rows.chat_messages.map((m) => m.role).join() === "user,assistant" && rows.chat_messages[1].provenance.ready.id === "r1" && rows.chat_messages.every((m) => m.user_id === "a"));
paid = []; const free = await give({ free: true, freeRemaining: 4 });
ok("nothing, when a free message would have been used or nothing is charged", paid.length === 0 && free[2].usage.creditsCharged === 0 && free[2].ready.charged === 0 && free[0].freeRemaining === 4);
can = false; const before = rows.chat_messages.length; ok("no credits for it: nothing is begun, and the question goes on as it always did", (await give()) === null && rows.chat_messages.length === before && back.length === 0); can = true;
fails = "chat_messages"; const talks = rows.chat_conversations.length;
ok("it could not be saved: what was taken is given back, and nothing of it stays", (await give()) === null && back.length === 1 && back[0][1] === 3 && rows.chat_conversations.length === talks); fails = null;

console.log("\nin Chat");
const chat = code("src/app/api/chat/route.ts"), readyOn = /const readyOn = ([^;]+);/.exec(chat)[1];
for (const [what, word] of [["a conversation with anything above it (scenario 6)", "(!conversationId || again)"], ["the mentor", "!mentorMode"], ["a helper", "!helper"], ["the assistant's voice", "!assistantVoice"], ["a file", "!carriesFiles"], ["a project", "!activeProjectId"], ["an account or an app that is named", "!asksOneOfThem"], ["something of theirs that is named, other than the talk it was asked in before", "mentionedEntities.every((e) => e.table === CONVERSATIONS_TABLE)"], ["a deep read of their own", "deepDive.reads.length === 0"], ["their code", "!codingContext"], ["a question about today", "staysTrue(message)"], ["the switch", 'isFeatureOn("ready-answers", user)']]) ok(`not with ${what}`, readyOn.includes(word));
ok("the key has the instructions, the business, the skills and the way of working in it", /const told = business \+ aboutIonexa \+ skillsText \+ workModeInstruction\(workMode\);/.test(chat) && /told: systemStaticPrefix \+ told \}/.test(chat) && /model: `\$\{MODEL\}:\$\{next\}`/.test(chat));
ok("«Ξαναρώτα» is not looked for, is counted, and is asked without what stands above it (scenario 7)", /const ready = readyFor && !askedAgain \? await findReady\(user\.id, readyFor\) : null;/.test(chat) && /if \(askedAgain\) await countReady\(user\.id, "again"\);/.test(chat) && /askedAgain \? \{ data: \[\], error: null \} : await readHistory/.test(chat));
ok("a free message that was taken for it goes back, and is taken again if it could not be given", /if \(ready\) \{\s*if \(isFreeMessage\) await releaseFreeChatMessage\(user\.id\);[\s\S]{0,400}if \(given\) return given;\s*if \(isFreeMessage\) await consumeFreeChatMessage/.test(chat));
ok("it is asked before anything is held or made", chat.indexOf("await giveReady(") < chat.indexOf("hasEnoughCredits(user.id, estimate") && chat.indexOf("await giveReady(") < chat.indexOf('.from("chat_conversations")\n        .insert({ user_id: user.id, title: newConversationTitle'));
ok("what is kept is what the person read, at what it took them, after it was saved", /if \(readyFor && assistantRow\?\.id && mayKeep\(\{ whole: wholeAtOnce, searched: webSearchCount > 0, tool: waits\.ask !== null, chart: chart !== null, memories: memories\.length, told: citeMemories, used: memoriesUsed\.length \}\)\)/.test(chat) && /answer: finalText, credits: settlement\.wouldHaveChargedCredits \?\? settlement\.creditsCharged/.test(chat));
ok("whole is one round that ended by itself", /wholeAtOnce = round === 0 && finalResponse\.stop_reason === "end_turn";/.test(chat));
const rating = code("src/app/api/chat/messages/[id]/rating/route.ts");
ok("the thumb down is what takes it away, and not the thumb up", /if \(parsed\.rating === -1 && \(await isFeatureOn\("ready-answers", user\)\)\)/.test(rating) && /forgetReady\(user\.id, \{ messageId: id, readyId:/.test(rating));
ok("what has passed its days goes every night", /const deletedReady = await sweepReady\(\);/.test(code("src/app/api/cron/nav-retention/route.ts")));
const L = await loadTsLinked("src/lib/ready/line.ts");
ok("the line under it is read and never trusted", L.readReady({ id: "r", credits: 8, charged: 2 })?.credits === 8 && [null, {}, { id: 1, credits: 8, charged: 2 }, { id: "r", credits: "8x", charged: 2 }, "r"].every((x) => L.readReady(x) === null));

console.log("\nthe owner's");
const clear = code("src/app/api/system-health/ready/route.ts");
ok("all of them go with one press, and it is his alone", /if \(!isAdminEmail\(user\.email\)\) return[^;]+status: 404/.test(clear) && clear.indexOf("isAdminEmail(user.email)") < clear.indexOf("forgetAllReady()"));
const sql = readFileSync("supabase/migrations/20270125000000_ready_answers.sql", "utf8");
ok("there is no shared space: every row is somebody's", /user_id uuid not null references auth\.users\(id\) on delete cascade/.test(sql) && /unique \(user_id, key\)/.test(sql));
ok("...and there is no query of it in the code without an account, but for the owner's and the night's", (code("src/lib/ready/store.ts").match(/from\("ready_answers"\)/g) ?? []).length === 7 && (code("src/lib/ready/store.ts").match(/eq\("user_id",|user_id: p\.userId/g) ?? []).length === 4);
const counts = /create table if not exists public\.ready_counts \(([\s\S]+?)\n\);/.exec(sql)[1];
ok("the counts say nothing of anybody (scenario 12)", !/uuid|user|text/.test(counts));

process.exit(end() > 0 ? 1 : 0);
