/*
 * Mutation tests for morning.test.mjs.
 *
 * Run: node scripts/tests/morning.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const NOTE = "src/lib/morning/note.ts", COLLECT = "src/lib/morning/collect.ts", SEND = "src/lib/morning/send.ts", CRON = "src/app/api/cron/morning/route.ts", ROUTE = "src/app/api/morning/route.ts", EL = "messages/el.json", AR = "messages/ar.json", SQL = "supabase/migrations/20270112000000_morning_notes.sql";
const MUTANTS = [
  { name: "in the order it was written", file: NOTE, from: '(a.at ?? "99").localeCompare(b.at ?? "99") || ', to: "", expect: "today by its hour" },
  { name: "a list of everything", file: NOTE, from: "today.slice(0, MOST_TODAY)", to: "today", expect: "never a list" },
  { name: "what waits leads nowhere", file: NOTE, from: "{ count: f.waiting.comments }), f.waiting.commentsAt)", to: "{ count: f.waiting.comments }), null)", expect: "what waits, each where it is answered" },
  { name: "a zero is said", file: NOTE, from: "f.money.income && f.money.expense ?", to: "f.money ?", expect: "yesterday's money, and no zero said" },
  { name: "a week beside nothing", file: NOTE, from: "f.week && f.week.income && f.week.before", to: "f.week && f.week.income", expect: "a week beside the one before it" },
  { name: "what was not made is counted", file: NOTE, from: ".filter((k) => f.made![k] > 0)", to: "", expect: "what was made in a month" },
  { name: "a page that is not there", file: NOTE, from: 'lead: "/dashboard/sales"', to: 'lead: "/dashboard/leads-page"', expect: "every line opens a page that exists" },
  { name: "the morning at noon", file: NOTE, from: " && now < row.hour + 2", to: "", expect: "at their hour, and up to two hours late" },
  { name: "twice a day", file: NOTE, from: "row.last_day !== local.date && ", to: "", expect: "once a day" },
  { name: "sent to who turned it off", file: NOTE, from: "return row.wanted && ", to: "return ", expect: "once a day" },
  { name: "any hour", file: NOTE, from: "(v as number) >= 5 && ", to: "", expect: "a morning hour and nothing else" },
  { name: "a day begins in Greenwich", file: NOTE, from: "at = guess - off", to: "at = guess", expect: "the days that the clock changes" },
  { name: "an hour off when the clock changes", file: NOTE, from: "return new Date(at - (Date.parse(`${again.date}T${again.time}:00Z`) - guess)).toISOString();", to: "return new Date(at).toISOString();", expect: "the days that the clock changes" },
  { name: "one line missing in Greek", file: EL, from: '"postOn": ', to: '"postOnX": ', expect: "every line has its words in ten languages" },
  { name: "Arabic without its forms", file: AR, from: '"few": "{count} مستندات"', to: '"fewX": "{count} مستندات"', expect: "every line has its words in ten languages" },
  { name: "a count said without its form", file: SEND, from: "o.t.n(at, values.count, values)", to: "o.t(at, values)", expect: "a count goes through the forms" },
  { name: "everybody's customers", file: COLLECT, from: '.select("lead_name, remind_at").eq("user_id", userId)', to: '.select("lead_name, remind_at")', expect: "every read names the account" },
  { name: "one table that is missing stops the note", file: COLLECT, from: 'safe("tasks", async () =>', to: '(async (_: string, f: () => Promise<never[]>) => f())("tasks", async () =>', expect: "a table that does not answer" },
  { name: "the same idea every morning", file: COLLECT, from: "next && IDEA_DAYS.includes(next.inDays)", to: "next", expect: "an idea on three" },
  { name: "the day is taken whoever has it", file: SEND, from: '.or(`last_day.is.null,last_day.neq.${local.date}`)', to: "", expect: "the day is taken before the note" },
  { name: "a note for nothing", file: SEND, from: 'if (!lines.length) return "nothing";', to: "", expect: "nothing is sent when there is nothing" },
  { name: "a paused account gets one", file: SEND, from: " || (await isPaused(admin, userId))", to: "", expect: "nothing is sent when there is nothing" },
  { name: "Telegram whether or not they asked", file: SEND, from: "if (row.telegram) await toTelegram(", to: "await toTelegram(", expect: "Telegram only where it was asked for" },
  { name: "what they wrote is markup", file: SEND, from: '${safe(l.text)}</a>', to: "${l.text}</a>", expect: "Telegram only where it was asked for" },
  { name: "anybody starts the run", file: CRON, from: "const auth = checkCronAuth(request);", to: "const auth = { ok: true as const };", expect: "the run is the server's own" },
  { name: "suspended accounts too", file: CRON, from: '.eq("wanted", true).not("user_id", "in", suspendedIn(suspended))', to: '.eq("wanted", true)', expect: "the run is the server's own" },
  { name: "on by itself", file: SQL, from: "wanted boolean not null default false", to: "wanted boolean not null default true", expect: "the person turns it on" },
  { name: "the setting says it is on", file: ROUTE, from: "data ?? { wanted: false,", to: "data ?? { wanted: true,", expect: "the person turns it on" },
];

runMutations({ name: "morning", gate: "scripts/tests/morning.test.mjs", targets: [NOTE, COLLECT, SEND, CRON, ROUTE, EL, AR, SQL], mutants: MUTANTS });
