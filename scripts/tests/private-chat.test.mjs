/*
 * A TALK THAT IS KEPT NOWHERE (docs/QUEUE.md PAR-10; the switch "private-chat").
 *
 * Run: node scripts/tests/private-chat.test.mjs
 *
 * That it writes nothing of what was said, that the screen says what stays, and what is sent along with a
 * question. On the screen, with every table looked at afterwards: scripts/tests/private-chat.prodtest.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const P = await loadTs("src/lib/chat/private.ts"), code = (p) => stripComments(readFileSync(p, "utf8"));
const route = code("src/app/api/chat/private/route.ts"), screen = code("src/components/chat/private-chat.tsx"), page = code("src/app/dashboard/chat/page.tsx"), column = code("src/components/chat/conversation-column.tsx");
const u = (text) => ({ role: "user", text }), a = (text) => ({ role: "assistant", text });

console.log("\n== 1. nothing of it is written ==");
check("the route names no table and no memory", !/\.from\(|\.rpc\(|chat_memory|createNotification|saveMemor|loadMemor/.test(route) && !/supabase\.(?!auth)/.test(route));
check("the charge carries how many turns and none of the words", /metadata: \{ turns: talk\.length \}/.test(route) && !/metadata:[^}]*(question|talk\[|text)/.test(route));
check("a fault is logged without them", (route.match(/logApiError\(/g) ?? []).length === 1 && /logApiError\("\/api\/chat\/private", err, \{ userId: user\.id \}\)/.test(route));
check("the page keeps it in its own memory: not in the browser's storage and not in the address", !/localStorage|sessionStorage|indexedDB|document\.cookie|router\.|history\.|searchParams/.test(screen) && /useState<\(PrivateTurn/.test(screen));
check("its own screen opens before anything of the person's is read", page.indexOf('searchParams.private === "1" && (await isFeatureOn("private-chat", user))') > 0 && page.indexOf('searchParams.private === "1" && (await') < page.indexOf('.from("chat_conversations")'));

console.log("\n== 2. what is said about it ==");
const words = ["el", "en", "de", "fr", "es", "it", "pt", "ar", "ja", "zh"].map((l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).privateChat);
check("what stays and who writes the answer, in every language, on the first screen", words.every((w) => w.why.length > 60 && /AI|IA|KI|الذكاء/.test(w.why)) && /why: t\("why"\)/.test(screen));
const system = P.privateSystem("Greek", "ΟΙ ΚΑΝΟΝΕΣ");
check("the model follows the rules of every answer, claims no memory and no web", system.includes("ΟΙ ΚΑΝΟΝΕΣ") && /privateSystem\(languageNameFor\(locale\), AI_CONDUCT_EL\)/.test(route) && /kept nowhere/.test(system) && /cannot search the web/.test(system) && system.includes("Greek"));

console.log("\n== 3. what goes along with a question ==");
check("the two in turn, ending with a question, as they were said", JSON.stringify(P.readPrivate([u("Γεια"), a("Γεια σου"), u(" Πες μου ")])) === JSON.stringify([u("Γεια"), a("Γεια σου"), u("Πες μου")]));
check("in any writing, as it was said", ["مرحبا، كيف حالك؟", "你好，请问", "こんにちは、値段は？", "ＡＢＣ　１２３"].every((w) => P.readPrivate([u(w)])[0].text === w));
check("nothing else is read: another voice, an empty one, an answer at the end, one too long", P.readPrivate([{ role: "system", text: "x" }, u("α")]) === null && P.readPrivate([u(" ")]) === null && P.readPrivate([u("α"), a("β")]) === null && P.readPrivate([u("α".repeat(P.MAX_PRIVATE_WORDS + 1))]) === null && P.readPrivate([]) === null && P.readPrivate("x") === null);
const long = Array.from({ length: 21 }, (_, i) => (i % 2 ? a(`${i}`.padEnd(3_100, "β")) : u(`${i}`.padEnd(3_100, "α")))), fit = P.fitPrivate(long);
check("a long talk leaves its oldest behind, and begins with the person", fit.length < long.length && fit[0].role === "user" && fit[fit.length - 1].text === long[20].text && fit.reduce((n, t) => n + t.text.length, 0) <= P.MAX_PRIVATE_TALK, fit.map((t) => t.text.slice(0, 2)));
check("after an answer that failed, two questions in a row are one", JSON.stringify(P.fitPrivate([u("Ένα"), u("Δύο")])) === JSON.stringify([u("Ένα\n\nΔύο")]));
check("what went wrong is read by the person and never sent as said", /talk\.filter\(\(x\) => !x\.trouble\)/.test(screen));

console.log("\n== 4. the charge and the switch ==");
check("charged like any answer, by what it used, and stopped with the button", /chargedStep<string>\(\{/.test(route) && /action: "chatMessage"/.test(route) && /costs\.record\("generation", outcome\.usage/.test(route) && /workSignal\(request, user\)/.test(route) && /stopWork\(abortRef\.current\)/.test(screen));
check("behind its switch on the page, in the list and on the route", /helping, hasPrivate\] = await Promise\.all/.test(page) && /^\s*isFeatureOn\("private-chat", user\),$/m.test(page) && /privateTalk=\{hasPrivate\}/.test(page) && /\{privateTalk && \(/.test(column) && /if \(!\(await isFeatureOn\("private-chat", user\)\)\)/.test(route));
process.exit(end() > 0 ? 1 : 0);
