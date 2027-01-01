#!/usr/bin/env node
/*
 * CAN THE GATE OF THE CALENDAR SEE A WRONG EASTER, A DAY ASKED TWICE, OR SOMEBODY ELSE'S MONEY?
 *
 * Run: node scripts/tests/business-calendar.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const C = "src/lib/business/calendar.ts", T = "src/lib/telegram/talk.ts", DAY = "src/app/api/business/day/route.ts", PRICES = "src/app/api/business/prices/route.ts";

const MUTANTS = [
  { name: "Easter by the old calendar", file: C, from: "+ 13 * DAY_MS", to: "+ 0 * DAY_MS", expect: "Orthodox Easter, as it is printed" },
  { name: "Clean Monday a week late", file: C, from: '["cleanMonday", from(-48), true]', to: '["cleanMonday", from(-41), true]', expect: "what moves with it" },
  { name: "the sales a week early", file: C, from: '["winterSales", nth(year, 1, 1, 2), false]', to: '["winterSales", nth(year, 1, 1, 1), false]', expect: "the sales start on the second Monday" },
  { name: "Black Friday is the fourth Friday", file: C, from: '["blackFriday", nth(year, 11, 4, 4) + DAY_MS, false]', to: '["blackFriday", nth(year, 11, 5, 4), false]', expect: "the sales start on the second Monday" },
  { name: "said a month before", file: C, from: "export const AHEAD = 8;", to: "export const AHEAD = 30;", expect: "from eight days before" },
  { name: "said on the day itself", file: C, from: "inDays >= 1 &&", to: "inDays >= 0 &&", expect: "from eight days before" },
  { name: "nothing at the end of December", file: C, from: "[...daysOf(year), ...daysOf(year + 1)]", to: "[...daysOf(year)]", expect: "over the end of a year" },
  { name: "answered once is answered for ever", file: C, from: "!answered.includes(`${d.key}-${d.date}`)", to: "!answered.some((a) => a.startsWith(d.key))", expect: "answered, it is not asked again" },
  { name: "asked though they wrote that they are closed", file: C, from: "&& !closed.includes(d.date)", to: "", expect: "a day they have already written" },
  { name: "a German shop hears of Clean Monday", file: C, from: 'timezone === "Europe/Athens" ||', to: 'timezone.startsWith("Europe/") ||', expect: "only where this calendar" },
  { name: "the request names the day", file: DAY, from: "localNow(new Date(), profile.timezone).date, profile.answered", to: "String((body as { date?: unknown }).date), profile.answered", expect: "the day that is closed is the one that was asked" },
  { name: "every piece is looked through before one is published", file: PRICES, from: "isSpreadTool(tool) && isUuid(id) ? { tool, id } : undefined", to: "undefined", expect: "looks at that one piece alone" },
  { name: "a question is written down as an expense", file: T, from: "|| /[?;;؟？]/.test(said)", to: "", expect: "the same rules are in the bot" },
  { name: "three children are income", file: T, from: "|| !CURRENCY_SAID.test(said)", to: "", expect: "the same rules are in the bot" },
  { name: "a forwarded message is this person's money", file: T, from: "if (!m.forwarded && !m.voice &&", to: "if (!m.voice &&", expect: "what somebody else wrote" },
  { name: "a press takes out somebody else's row", file: T, from: '.delete().eq("id", m[2]).eq("user_id", user.id).gt(', to: '.delete().eq("id", m[2]).gt(', expect: "one press takes it out" },
];
runMutations({ name: "business-calendar", gate: "scripts/tests/business-calendar.test.mjs", targets: [C, T, DAY, PRICES], mutants: MUTANTS });
