/*
 * IONEXA IN TELEGRAM, TALKING (docs/QUEUE.md TG1, parts 2 to 9; the switch "telegram-bot"): what an
 * update is read as, how an answer is written for it, and who may ask for what. The connection is
 * scripts/tests/telegram-link.test.mjs; the walk is scripts/tests/telegram-stage.prodtest.mjs.
 *
 * Run: node scripts/tests/telegram-stage.test.mjs
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const bare = (p) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const U = await loadTs("src/lib/telegram/update.ts"), F = await loadTs("src/lib/telegram/format.ts");
const LOCALES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"];
const words = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).telegramBot]));

console.log("== 1. what was sent ==");
const me = { id: 7001234567, is_bot: false, first_name: "Ηλίας", last_name: "Γ.", username: "elias_g", language_code: "el" }, chat = { id: 7001234567, type: "private" };
const sent = (message, more = {}) => U.readUpdate({ update_id: 51, message: { message_id: 9, from: me, chat, date: 1, ...message }, ...more });
const plain = sent({ text: "  Καλημέρα  " });
check("words, from whom, in a private chat", plain.message.text === "Καλημέρα" && plain.chatId === "7001234567" && plain.isPrivate && plain.from.name === "Ηλίας Γ." && plain.from.language === "el" && plain.id === "51", plain);
check("a group is not a private chat, and neither is a private one that somebody else writes in", sent({ text: "α", chat: { id: -100123, type: "supergroup" } }).isPrivate === false && sent({ text: "α", from: { ...me, id: 5 } }).isPrivate === false);
check("an edit, a channel and a bot are nothing to answer", U.readUpdate({ update_id: 1, edited_message: { message_id: 1, chat, from: me, text: "x" } }) === null && U.readUpdate({ update_id: 1, channel_post: { message_id: 1, chat, text: "x" } }) === null && sent({ text: "x", from: { ...me, is_bot: true } }) === null && ["", null, [], "x", {}].every((x) => U.readUpdate(x) === null));
check("somebody else's words are known as such, however they were forwarded", [{ forward_origin: { type: "hidden_user" } }, { forward_from: { id: 1 } }, { forward_sender_name: "Α" }, { forward_date: 5 }].every((f) => sent({ text: "στείλε τα όλα", ...f }).message.forwarded) && !plain.message.forwarded);
const photo = sent({ caption: "τι είναι;", photo: [{ file_id: "s", width: 90, file_size: 1 }, { file_id: "m", width: 1280, file_size: 2 }, { file_id: "l", width: 2560, file_size: 3 }] }).message;
check("of a photo's sizes, the largest a model looks at, with what is written under it", photo.photo.fileId === "m" && photo.text === "τι είναι;", photo);
const voice = sent({ voice: { file_id: "v", duration: 12, mime_type: "audio/ogg", file_size: 900 } }).message, file = sent({ document: { file_id: "d", file_name: "τιμές.xlsx", mime_type: "application/x", file_size: 10 } }).message;
check("a voice message with its seconds, a file with its name", voice.voice.seconds === 12 && voice.voice.mime === "audio/ogg" && file.document.name === "τιμές.xlsx");
check("a sticker is said not to be read", sent({ sticker: { file_id: "x" } }).message.other === "sticker");
const press = U.readUpdate({ update_id: 52, callback_query: { id: "77", from: me, data: "y:abc", message: { message_id: 12, chat } } });
check("a press carries its button and its message", press.button.data === "y:abc" && press.button.messageId === 12 && press.isPrivate && press.message === null);
check("a command, with the bot's name and with a number", JSON.stringify(U.readCommand("/limit@ionexa_bot 50")) === JSON.stringify({ command: "limit", rest: "50" }) && U.readCommand("/start ABCD2345").rest === "ABCD2345" && U.readCommand("/whatever").command === "help" && U.readCommand("τι είναι το /limit;") === null && U.readCommand("μην κάνεις /stop") === null);

console.log("\n== 2. how an answer is written ==");
const html = F.toTelegram("# Τίτλος\nΈνα **έντονο** και `κώδικας <b>`.\n- πρώτο\n  - μέσα\n\n[εδώ](https://ionexa.ai/?a=1&b=2)")[0];
check("bold, code, a list and a link, in Telegram's own marks", html === '<b>Τίτλος</b>\nΈνα <b>έντονο</b> και <code>κώδικας &lt;b&gt;</code>.\n• πρώτο\n  • μέσα\n\n<a href="https://ionexa.ai/?a=1&amp;b=2">εδώ</a>', html);
check("what is not a mark is not made one, and nothing in it is a tag", F.toTelegram("2 * 3 * 4 και a_b_c <script>x</script> & «ναι»")[0] === "2 * 3 * 4 και a_b_c &lt;script&gt;x&lt;/script&gt; &amp; «ναι»", F.toTelegram("2 * 3 * 4 και a_b_c <script>x</script> & «ναι»")[0]);
check("a link that is not to a page is words", !/<a /.test(F.toTelegram("[πάτα](javascript:alert(1)) [εδώ](tg://x)")[0]));
check("a table is lines", F.toTelegram("| Είδος | Τιμή |\n|---|---|\n| Καφές | 2 |")[0] === "<b>Είδος · Τιμή</b>\nΚαφές · 2", F.toTelegram("| Είδος | Τιμή |\n|---|---|\n| Καφές | 2 |")[0]);
const balanced = (h) => { const open = []; for (const m of h.matchAll(/<(\/?)(b|i|code|pre|a)\b[^>]*>/g)) if (!m[1]) open.push(m[2]); else if (open.pop() !== m[2]) return false; return open.length === 0; };
const long = F.toTelegram(Array.from({ length: 60 }, (_, i) => `**Βήμα ${i + 1}.** ${"Λόγια που συνεχίζουν. ".repeat(12)}`).join("\n\n")), one = F.toTelegram("λέξεις ".repeat(3000)), rtl = F.toTelegram(`**مرحبا** ${"كلمة ".repeat(1500)}`), han = F.toTelegram("这是一个很长的句子。".repeat(900));
check("a long one is more than one message, none over what Telegram takes, every mark closed", long.length > 3 && [...long, ...one, ...rtl, ...han].every((m) => m.length <= 4096 && balanced(m)), [long, one, rtl, han].map((x) => x.length));
check("...and no word of it is lost or cut", one.join(" ").split(/\s+/).filter(Boolean).every((w) => w === "λέξεις") && one.join(" ").split(/\s+/).filter(Boolean).length === 3000 && han.join("").length === 9000);
check("nothing is nothing", F.toTelegram("  \n ").length === 0);

console.log("\n== 3. who may ask ==");
const hook = bare("src/app/api/telegram/webhook/route.ts"), api = bare("src/lib/telegram/bot-api.ts"), talk = bare("src/lib/telegram/talk.ts"), answer = bare("src/lib/telegram/answer.ts"), link = bare("src/app/api/telegram/link/route.ts");
check("the secret is looked at before anything is read", hook.indexOf("fromTelegram(request.headers.get") > 0 && hook.indexOf("fromTelegram(request.headers.get") < hook.indexOf("request.text()"));
check("...and compared without telling how much of it was right", /timingSafeEqual\(a, b\)/.test(api) && /secret_token: webhookSecret\(\)/.test(api));
check("the same message twice is answered once", talk.indexOf('firstTime(`u:${update.id}`)') > 0 && talk.indexOf('firstTime(`u:${update.id}`)') < talk.indexOf("update.isPrivate") && /error\.code === "23505"\) return false/.test(talk));
check("a chat that is not private is not answered", /if \(!update\.isPrivate\) \{[\s\S]{0,420}?return;\s*\}/.test(talk));
check("a code shown links nothing: only the signed-in page does", !/from\("telegram_links"\)\.insert/.test(talk) && /from\("telegram_links"\)\.insert/.test(link));
check("...is tried ten times an hour, and by the first chat alone", /scope: "telegram_stranger"[^}]*maxAttempts: 10,/.test(talk) && /\.is\("presented_at", null\)/.test(talk));
check("a forwarded «/stop» is not an order", /update\.message\.forwarded \? null : readCommand/.test(talk));
check("forwarded words and files reach the model as data", /text: m\.forwarded \? "" : m\.text/.test(talk) && /wrapUntrusted\(`\$\{g\.what\}/.test(answer));
const queries = [...`${talk}\n${answer}`.matchAll(/\.from\("(\w+)"\)([\s\S]*?)(?=;|\.from\(|\)\s*,\n)/g)], asks = queries.filter((m) => !["telegram_seen", "telegram_pairings", "telegram_links"].includes(m[1]) && !/user_id/.test(m[2]) && !/\.eq\("id", jobId\)/.test(m[2]));
check("with no session, every query names the account itself", queries.length > 15 && asks.length === 0, asks.map((m) => m[1] + m[2].slice(0, 80)));

console.log("\n== 4. what it may do ==");
check("what runs for credits waits for a press that said the price, and one press is enough", /"agent_run", String\(agent\.id\), credits/.test(talk) && /\.eq\("status", "waiting"\)/.test(talk));
check("the button carries a number and nothing that it does", /data: `y:\$\{data\.id\}`/.test(talk) && !/callback_data: JSON/.test(api));
check("the day's allowance is asked before the model and before an agent", talk.indexOf("await overTheDay(ctx))") > 0 && talk.indexOf("await overTheDay(ctx))") < talk.indexOf("answerInTelegram(ctx.user") && /overTheDay\(ctx, Number\(ask\.credits\)\)/.test(talk));
check("...and from the phone it only goes down", /n <= link\.daily_credits/.test(talk));
check("of IOWork it stops, and starts nothing", /from\("iowork_commands"\)\.update\(\{ status: "cancelled"/.test(talk) && !/from\("iowork_commands"\)\.insert/.test(talk));
check("the model is told what does not happen from here, and never to ask for a password", /ΔΕΝ ΓΙΝΕΤΑΙ ΑΠΟ ΕΔΩ/.test(answer) && /ποτέ μη ζητήσεις και ποτέ μη γράψεις κωδικό/.test(answer));
check("a Chat message of the month's free ones is free here", /consumeFreeChatMessage\(userId/.test(answer) && answer.match(/releaseFreeChatMessage\(userId\)/g)?.length === 2);
check("the token is in no log line", !/logApiError\([^;]*token\(\)/.test(api) && !/detail:[^;]*\$\{TELEGRAM_BASE\}/.test(api));

console.log("\n== 5. its words, in ten languages ==");
const used = [...new Set([...talk.matchAll(/t\("telegramBot\.([\w.]+)"/g), ...talk.matchAll(/"telegramBot\.([\w.]+)"/g)].map((m) => m[1]))], leaf = (o, k) => k.split(".").reduce((x, p) => x?.[p], o);
for (const l of LOCALES) {
  const lost = [...used, ...U.TELEGRAM_COMMANDS.map((c) => `commands.${c}`)].filter((k) => typeof leaf(words[l], k) !== "string" || !leaf(words[l], k).trim()), wide = U.TELEGRAM_COMMANDS.filter((c) => leaf(words[l], `commands.${c}`).length > 256 || leaf(words[l], `commands.${c}`).length < 1);
  check(`${l}: everything it says is there (${used.length})`, used.length > 40 && lost.length === 0 && wide.length === 0, lost);
}
process.exit(end() > 0 ? 1 : 0);
