/*
 * Mutation tests for card-desk.test.mjs.
 *
 * Run: node scripts/tests/card-desk.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const DESK = "src/lib/business/desk.ts", STORE = "src/lib/business/desk-store.ts", ASK = "src/app/api/business/desk/ask/route.ts", BOOK = "src/app/api/business/desk/book/route.ts", OWN = "src/app/api/business/desk/route.ts", ANSWER = "src/app/api/business/desk/bookings/route.ts", MODEL = "src/lib/business/desk-answer.ts", MAIL = "src/lib/business/desk-mail.ts", CARD = "src/components/business/card-desk.tsx", PAGE = "src/app/b/[slug]/page.tsx", THEIRS = "src/app/b/[slug]/r/[token]/page.tsx", SQL = "supabase/migrations/20270113000000_card_desk.sql";
const MUTANTS = [
  { name: "answers are on by themselves", file: DESK, from: "answers: d.answers === true", to: "answers: d.answers !== false", expect: "nothing is on by itself" },
  { name: "as many a day as somebody writes", file: DESK, from: "(DAILY as readonly unknown[]).includes(d.daily) ? (d.daily as number) : NO_DESK.daily", to: "(d.daily as number) || NO_DESK.daily", expect: "nothing is on by itself" },
  { name: "any words are a way to answer", file: DESK, from: 'if (!isContact(contact)) return no("contact");', to: "", expect: "an email or a phone" },
  { name: "a day that is gone", file: DESK, from: "day < here.date || ", to: "", expect: "a day that is gone" },
  { name: "the thirtieth of February", file: DESK, from: " && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s", to: "", expect: "a day that is gone" },
  { name: "a booking on a closed day", file: DESK, from: 'if (spans && !spans.length) return no("closed");', to: "", expect: "a day it is closed" },
  { name: "a holiday of its own is not a closed day", file: DESK, from: "if (p.closed.includes(day)) return [];", to: "", expect: "a day it is closed" },
  { name: "an hour when nobody is there", file: DESK, from: "(spans && !isIn(spans, hour)) || ", to: "", expect: "an hour outside its own" },
  { name: "an hour that has passed", file: DESK, from: "(day === here.date && hour <= here.time)", to: "false", expect: "an hour outside its own" },
  { name: "past midnight is closed", file: DESK, from: "(hour < s.to || s.to <= s.from)", to: "hour < s.to", expect: "open past midnight" },
  { name: "half a person", file: DESK, from: "!Number.isInteger(people) || ", to: "", expect: "how many, or not at all" },
  { name: "the closing hour is offered", file: DESK, from: "m < end; m += 30", to: "m <= end; m += 30", expect: "the half hours of a day" },
  { name: "hours that have passed are offered", file: DESK, from: ".filter((h) => day > here.date || h > here.time)", to: "", expect: "today only those to come" },
  { name: "it may guess", file: DESK, from: '"Answer ONLY from the facts below.', to: '"Answer from the facts below.', expect: "the facts, the day and the hour" },
  { name: "the word for «unknown» is shown", file: DESK, from: "if (SAYS_UNKNOWN.test(text)) return null;", to: "", expect: "the word is never shown" },
  { name: "any address goes to the customer", file: DESK, from: ".every(isOurs)", to: ".every(() => true)", expect: "no address the business did not write" },
  { name: "half a sentence is an answer", file: MODEL, from: "readAnswer(answer.text, o.profile, answer.truncated)", to: "readAnswer(answer.text, o.profile)", expect: "an answer that was cut" },
  { name: "the question goes in as an order", file: MODEL, from: "`<question>\\n${o.question}\\n</question>`", to: "o.question", expect: "a question is not an order" },
  { name: "how it speaks to its tools goes out", file: ASK, from: '{ ...front.profile, tone: "", colours: [] }', to: "front.profile", expect: "stays out of it" },
  { name: "answers where they are off", file: ASK, from: 'if (!front?.desk.answers) return no("not_found", 404);', to: 'if (!front) return no("not_found", 404);', expect: "a question: only where" },
  { name: "bookings where they are off", file: BOOK, from: 'if (!front?.desk.bookings) return no("not_found", 404);', to: 'if (!front) return no("not_found", 404);', expect: "a booking: only where" },
  { name: "a card that was taken back still answers", file: STORE, from: '.eq("card_published", true)', to: "", expect: "the card has to be published" },
  { name: "a paused account pays", file: STORE, from: " || (await isPaused(admin, owner.id))", to: "", expect: "the card has to be published" },
  { name: "no end to a day's questions", file: ASK, from: "maxAttempts: front.desk.daily", to: "maxAttempts: 100_000", expect: "the owner pays" },
  { name: "the customer hears about the credits", file: ASK, from: 'if (!step.ok) return no("ask_shop", 503);', to: "if (!step.ok) return step.response;", expect: "a visitor is not told" },
  { name: "the same question fifty times", file: ASK, from: "if ((data ?? []).some((r) => String(r.question) === question)) return;", to: "", expect: "what it did not know is kept once" },
  { name: "a program fills in the form", file: BOOK, from: "if (body.website) return NextResponse.json({ ok: true, token: null });", to: "", expect: "a field that only a program" },
  { name: "anybody's booking is answered", file: ANSWER, from: '.eq("id", w.id).eq("user_id", w.user.id).select(', to: '.eq("id", w.id).select(', expect: "an account answers, takes away" },
  { name: "a booking of another card opens here", file: STORE, from: '.eq("token", token).eq("user_id", front.owner.id)', to: '.eq("token", token)', expect: "who asked opens their own page" },
  { name: "search engines keep it", file: THEIRS, from: "robots: { index: false, follow: false }, ", to: "", expect: "who asked opens their own page" },
  { name: "kept for good", file: STORE, from: "KEPT_DAYS = 90", to: "KEPT_DAYS = 9000", expect: "gone ninety days after" },
  { name: "a stranger's words in our mail", file: MAIL, from: "text: [subject, b.reply,", to: "text: [subject, b.note, b.reply,", expect: "the mail says nothing" },
  { name: "nobody is told that it is a machine", file: CARD, from: '{t("askWhy")}', to: "", expect: "it is said that a machine answers" },
  { name: "a fault of the desk closes the card", file: PAGE, from: ".slug).catch(() => null))?.desk", to: ".slug))?.desk", expect: "the card opens whatever happens" },
  { name: "an account writes its own bookings", file: SQL, from: "revoke all on public.business_bookings from anon, authenticated;", to: "", expect: "only the server writes" },
];

runMutations({ name: "card-desk", gate: "scripts/tests/card-desk.test.mjs", targets: [DESK, STORE, ASK, BOOK, OWN, ANSWER, MODEL, MAIL, CARD, PAGE, THEIRS, SQL], mutants: MUTANTS });
