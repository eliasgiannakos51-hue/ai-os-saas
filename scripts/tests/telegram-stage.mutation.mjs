#!/usr/bin/env node
/*
 * CAN THE GATE OF THE BOT SEE AN ORDER THAT SOMEBODY ELSE WROTE, A CHAT THAT IS NOT ITS OWNER'S, OR CREDITS SPENT WITHOUT A PRESS?
 *
 * Run: node scripts/tests/telegram-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const UPDATE = "src/lib/telegram/update.ts";
const FORMAT = "src/lib/telegram/format.ts";
const API = "src/lib/telegram/bot-api.ts";
const TALK = "src/lib/telegram/talk.ts";
const ANSWER = "src/lib/telegram/answer.ts";
const HOOK = "src/app/api/telegram/webhook/route.ts";

const MUTANTS = [
  { name: "a group is a private chat", file: UPDATE, from: 'const isPrivate = str(chat.type) === "private" && idOf(from.id) === chatId;', to: "const isPrivate = true;", expect: "a group is not a private chat" },
  { name: "a bot is answered", file: UPDATE, from: " || from.is_bot === true", to: "", expect: "an edit, a channel and a bot are nothing to answer" },
  { name: "a hidden sender is not a forward", file: UPDATE, from: "m.forward_origin ?? m.forward_from ?? m.forward_from_chat ?? m.forward_sender_name ?? m.forward_date", to: "m.forward_from", expect: "somebody else's words are known as such" },
  { name: "the largest photo is taken", file: UPDATE, from: "sizes.filter((p) => count(obj(p).width) <= 1600).at(-1) ?? sizes.at(-1)", to: "sizes.at(-1)", expect: "of a photo's sizes, the largest a model looks at" },
  { name: "a command inside a sentence is one", file: UPDATE, from: 'const m = /^\\/([A-Za-z_]{1,32})', to: 'const m = /\\/([A-Za-z_]{1,32})', expect: "a command, with the bot's name and with a number" },
  { name: "what was written is a tag", file: FORMAT, from: "return escapeTelegramHtml(out)\n", to: "return out\n", expect: "what is not a mark is not made one, and nothing in it is a tag" },
  { name: "any address is a link", file: FORMAT, from: "\\]\\((https?:\\/\\/[^\\s)]{1,1500})\\)", to: "\\]\\(([^\\s)]{1,1500})\\)", expect: "a link that is not to a page is words" },
  { name: "a message is as long as it comes", file: FORMAT, from: "if (now.length + p.length + 1 > MAX_TELEGRAM_MESSAGE) close(); ", to: "", expect: "none over what Telegram takes" },
  { name: "a word is cut", file: FORMAT, from: "end > most * 0.5 ? end : space > most * 0.5 ? space : ", to: "", expect: "no word of it is lost or cut" },
  { name: "what was sent is read before the secret", file: HOOK, from: 'if (!fromTelegram(request.headers.get("x-telegram-bot-api-secret-token"))) return new NextResponse(null, { status: 404 });\n  const raw = await request.text().catch(() => "");', to: 'const raw = await request.text().catch(() => "");\n  if (!fromTelegram(request.headers.get("x-telegram-bot-api-secret-token"))) return new NextResponse(null, { status: 404 });', expect: "the secret is looked at before anything is read" },
  { name: "the secret is compared letter by letter", file: API, from: "timingSafeEqual(a, b)", to: "a.equals(b)", expect: "compared without telling how much of it was right" },
  { name: "the same message twice is answered twice", file: TALK, from: 'if (error.code === "23505") return false;', to: 'if (error.code === "23505") return true;', expect: "the same message twice is answered once" },
  { name: "a code is tried without end", file: TALK, from: 'scope: "telegram_stranger", identifier: mark, maxAttempts: 10', to: 'scope: "telegram_stranger", identifier: mark, maxAttempts: 100_000', expect: "is tried ten times an hour" },
  { name: "a second chat takes a code that was shown", file: TALK, from: '.is("presented_at", null)', to: "", expect: "by the first chat alone" },
  { name: "a forwarded stop is an order", file: TALK, from: "update.message.forwarded ? null : readCommand(update.message.text)", to: "readCommand(update.message.text)", expect: "a forwarded «/stop» is not an order" },
  { name: "forwarded words are its person's", file: TALK, from: 'text: m.forwarded ? "" : m.text', to: "text: m.text", expect: "forwarded words and files reach the model as data" },
  { name: "a file speaks to the model", file: ANSWER, from: "wrapUntrusted(`${g.what}:\\n${g.text.slice(0, GIVEN_CHARS)}`)", to: "`${g.what}:\\n${g.text.slice(0, GIVEN_CHARS)}`", expect: "forwarded words and files reach the model as data" },
  { name: "anybody's agent is run by its number", file: TALK, from: '.select("id, name").eq("id", m[2]).eq("user_id", user.id)', to: '.select("id, name").eq("id", m[2])', expect: "every query names the account itself" },
  { name: "anybody's conversation is read", file: ANSWER, from: '.eq("conversation_id", link.conversationId).eq("user_id", userId)', to: '.eq("conversation_id", link.conversationId)', expect: "every query names the account itself" },
  { name: "one press is enough twice", file: TALK, from: '.eq("status", "waiting")', to: "", expect: "one press is enough" },
  { name: "the day's allowance is asked after", file: TALK, from: "  if (await overTheDay(ctx)) return;\n", to: "", expect: "the day's allowance is asked before the model" },
  { name: "the phone gives itself more", file: TALK, from: "Number.isFinite(n) && n <= link.daily_credits", to: "Number.isFinite(n)", expect: "from the phone it only goes down" },
  { name: "a password may be asked for", file: ANSWER, from: "ποτέ μη ζητήσεις και ποτέ μη γράψεις κωδικό, κλειδί ή αριθμό κάρτας. ", to: "", expect: "never to ask for a password" },
  { name: "a free message that failed is spent", file: ANSWER, from: "if (!out.ok) { await releaseFreeChatMessage(userId); logApiError", to: "if (!out.ok) { logApiError", expect: "a Chat message of the month's free ones is free here" },
  { name: "the token is written to a log", file: API, from: "detail: `${method}: HTTP ${res.status}", to: "detail: `${TELEGRAM_BASE}/bot${token()}/${method}: HTTP ${res.status}", expect: "the token is in no log line" },
];

runMutations({ name: "telegram-stage", gate: "scripts/tests/telegram-stage.test.mjs", targets: [UPDATE, FORMAT, API, TALK, ANSWER, HOOK], mutants: MUTANTS });
