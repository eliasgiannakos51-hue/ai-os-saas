/*
 * CHAT KNOWS THE APP IT IS IN (docs/QUEUE.md H41.2; the switch "self-knowledge").
 *
 * Run: node scripts/tests/self-knowledge.test.mjs
 *
 * The articles are the real ones, read from their own migrations. Here: which question brings which of
 * them, that somebody's own work brings none, and what the model may say. That they reach the model and
 * only then, in the built app: scripts/tests/self-knowledge.prodtest.mjs.
 */
import { readFileSync, readdirSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const S = await loadTs("src/lib/support/self-knowledge.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const sql = readdirSync("supabase/migrations").filter((f) => /help_articles/.test(f)).map((f) => readFileSync(`supabase/migrations/${f}`, "utf8")).join("\n");
const TEXT = "'((?:[^']|'')*)'", un = (s) => s.replace(/''/g, "'");
const articles = [...sql.matchAll(new RegExp(`\\(${TEXT},\\s*'(el|en)',\\s*${TEXT},\\s*${TEXT},\\s*${TEXT},\\s*\\d+,\\s*true,\\s*array\\[([^\\]]*)\\]::text\\[\\],\\s*(?:${TEXT}|null)\\)`, "g"))]
  .map((m) => ({ slug: m[1], locale: m[2], title: un(m[3]), body: un(m[4]), category: m[5], triggers: [...m[6].matchAll(new RegExp(TEXT, "g"))].map((t) => un(t[1])), href: m[7] ?? null }));
const EL = articles.filter((a) => a.locale === "el"), EN = articles.filter((a) => a.locale === "en"), near = (q, of = EL) => S.articlesFor(q, of).map((a) => a.slug);

console.log("\n== 1. which question brings which pages ==");
check(`the articles were read from their migrations (${EL.length} Greek, ${EN.length} English)`, EL.length >= 27 && EN.length >= 27);
const ABOUT = [
  ["Μπορώ να συνδέσω το Gmail μου στο Ionexa και να διαβάζει μόνο όσα θέλω;", "connect-gmail"], ["Πώς δημοσιεύω το site μου στο Ionexa και σε ποια διεύθυνση ανοίγει;", "publish-website"],
  ["Τι γίνεται στο Ionexa αν μου τελειώσουν τα credits στη μέση μιας δουλειάς;", "credits-ran-out"], ["Κρατάει το Ionexa τα δεδομένα μου αν διαγράψω τον λογαριασμό μου;", "delete-account"],
];
const missed = ABOUT.filter(([q, slug]) => !near(q).includes(slug)).map(([q]) => `${q} → ${near(q).join()}`);
check("a question about it brings the page that answers", ABOUT.length === 4 && missed.length === 0, missed);
check("in English too", near("Can Ionexa publish my website and where does it open?", EN).includes("publish-website") && near("If I delete my account does Ionexa keep my data?", EN).includes("delete-account"), near("Can Ionexa publish my website and where does it open?", EN));
check("«what can you do?» brings what Ionexa is, in any language", ["Τι μπορείς να κάνεις;", "τι μπορεισ να κανεισ", "What can you do?", "Was kannst du alles?", "¿Qué puedes hacer?", "你能做什么？", "何ができますか？", "ماذا يمكنك أن تفعل؟"].every((q) => near(q, EN).length > 0), ["Was kannst du alles?", "你能做什么？"].map((q) => near(q, EN)));
check("never more than four, the nearest first", near("Ionexa: τιμές, συνδρομή, credits, ακύρωση, site, αρχεία, γλώσσες, ομάδα, ειδοποιήσεις").length === 4);

console.log("\n== 2. somebody's own work brings none ==");
const WORK = ["Γράψε μου ένα email για έναν πελάτη που ζητά επιστροφή χρημάτων", "Φτιάξε μου πλάνο διατροφής για την εβδομάδα", "Πόσο κάνει 15% πάνω στα 240 ευρώ;", "Έγραψα ένα site για το camping μου, δες το κείμενο", "Μετάφρασε: the plan changed", "Τι καιρό θα κάνει στη Λάρισα;", "Βοήθησέ με με την ομάδα ποδοσφαίρου του γιου μου", "Ποια είναι η διαφορά ΑΕ και ΙΚΕ;"];
const caught = WORK.filter((q) => near(q).length > 0).map((q) => `${q} → ${near(q).join()}`);
check("a message about their own work carries no page of ours", WORK.length >= 8 && caught.length === 0, caught);
check("nor an English one", ["Write an email about our refund policy", "Plan my week", "Translate this website copy to German"].every((q) => near(q, EN).length === 0), ["Write an email about our refund policy", "Plan my week"].map((q) => near(q, EN)));
check("nothing said is nothing brought", near("").length === 0 && near("   ").length === 0 && S.selfKnowledge([]) === "");

console.log("\n== 3. what it may say ==");
const block = S.selfKnowledge(EL.slice(0, 9));
check("only what is in the pages, and where to ask for the rest", /answer only from the pages below/.test(block) && /Never make up a button, a page, a price, a limit or a feature/.test(block) && /you do not know: say so plainly/.test(block) && /\/help/.test(block));
check("each with its words and the address where it is done", (block.match(/^## /gm) ?? []).length === 4 && block.includes(EL[0].title) && block.includes(EL[0].body.slice(0, 80)) && /\(address: \/[a-z/]+\)/.test(block) && /as a link: → \[the page\'s title\]\(\/address\)/.test(block));
check("it does not turn the talk to itself", /If the question is not about Ionexa itself, do not mention any of this/.test(block));
check("as long as four short pages and no longer", S.selfKnowledge(Array.from({ length: 9 }, () => ({ ...EL[0], body: "α".repeat(5_000) }))).length < 4 * (S.MOST_ARTICLE_CHARS + 120) + 1_200);
const chat = code("src/app/api/chat/route.ts");
check("in Chat: behind its switch, not in the mentor's talk, and outside what is cached", /const aboutIonexa = !mentorMode && !helper && \(await isFeatureOn\("self-knowledge", user\)\) \? await ionexaPages\(message, locale\) : "";/.test(chat) && /assistantVoiceInstruction\(assistantVoice\) \+\s*aboutIonexa \+/.test(chat) && !/aboutIonexa/.test(chat.slice(chat.indexOf("const systemPerUser ="), chat.indexOf("const systemDynamicSuffix ="))));
check("an article that answers by itself is still the answer, and asks no model", chat.indexOf("return await answerFromKnowledgeBase(") < chat.indexOf("const aboutIonexa ="));

console.log("\n== 4. the address in the answer, and the read behind it ==");
check("an article's address is a link behind the switch, and the words it was without it", /params\.pressable \? `\[\$\{match\.article\.title\}\]\(\$\{match\.article\.href\}\)` : match\.article\.href/.test(chat) && /pressable: await isFeatureOn\("self-knowledge", user\)/.test(chat));
check("a page of ours opens where the person is, another site in a tab of its own", /\/\^\\\/\(\?!\\\/\)\/\.test\(href \?\? ""\) \? \(\s*<a href=\{href\} className="[^"]*">/.test(code("src/components/chat/message-content.tsx")) && (code("src/components/chat/message-content.tsx").match(/target="_blank" rel="noopener noreferrer"/g) ?? []).length === 1);
const read = code("src/lib/support/help-articles.ts");
check("a read that failed is not kept for the hour", /if \(articles\.length === 0\) throw/.test(read) && /return cachedArticles\(locale\)\.catch\(\(\) => \[\]\);/.test(read));
process.exit(end() > 0 ? 1 : 0);
