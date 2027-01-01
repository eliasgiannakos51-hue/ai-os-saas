/*
 * Mutation tests for business-before.test.mjs.
 *
 * Run: node scripts/tests/business-before.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const BEFORE = "src/lib/business/before.ts", SPREAD = "src/lib/business/spread.ts", ROUTE = "src/app/api/business/prices/route.ts", LINE = "src/components/business/price-check.tsx";
const MUTANTS = [
  { name: "the hour of a concert is the shop's", file: BEFORE, from: "if (!before || m.index - from! > NEAR) return [];", to: "if (!before) return [];", expect: "an hour of something else is left alone" },
  { name: "the day on the line above", file: BEFORE, from: 'plain(text).split("\\n").flatMap', to: "[plain(text)].flatMap", expect: "an hour of something else is left alone" },
  { name: "the second turn of a day is forgotten", file: BEFORE, from: "last > before.end ? last : before.end", to: "before.end", expect: "the turns of one day" },
  { name: "the first day of a range and not the nearest", file: BEFORE, from: "days.filter((d) => d.end <= m.index).at(-1)", to: "days.filter((d) => d.end <= m.index).at(0)", expect: "the hours are of the day right before them" },
  { name: "one digit is another hour", file: BEFORE, from: 'const two = (s: string) => s.padStart(2, "0");', to: "const two = (s: string) => s;", expect: "the same hours, however they are written" },
  { name: "asked with no hours in the profile", file: BEFORE, from: "if (p.hours) for (const h of hoursIn(words)) {\n    const real = p.hours[h.day] ?? [];", to: "for (const h of hoursIn(words)) {\n    const real = p.hours?.[h.day] ?? [];", expect: "with no hours in the profile" },
  { name: "said on every page that has it", file: BEFORE, from: " && !out.some((o) => o.what === \"hours\" && o.day === h.day && o.said === h.said)", to: "", expect: "said once" },
  { name: "the code of the country makes it another phone", file: BEFORE, from: ".slice(-10)", to: "", expect: "its own phone" },
  { name: "a mobile beside its phone is a mistake", file: BEFORE, from: "!phones.some((s) => digits(s) === digits(p.phone))", to: "!phones.every((s) => digits(s) === digits(p.phone))", expect: "its own phone" },
  { name: "a date is a phone", file: BEFORE, from: "n >= 10 && n <= 13 && !isDate(s)", to: "n >= 8", expect: "a date, a price or a long number" },
  { name: "capitals make another email", file: BEFORE, from: "s.toLowerCase() === p.email.toLowerCase()", to: "s === p.email", expect: "another email, and its own" },
  { name: "a script is read as words", file: BEFORE, from: '.replace(/<(script|style)(?=[\\s>])[^>]*>[\\s\\S]*?<\\/\\1\\s*>/gi, " ")', to: "", expect: "what nobody sees" },
  { name: "a page of the site itself is asked", file: BEFORE, from: ".filter((u) => /^https:\\/\\//i.test(u))", to: "", expect: "the addresses of others" },
  { name: "the same address twice", file: BEFORE, from: 'u.replace(/#.*$/, "")', to: "u", expect: "the addresses of others" },
  { name: "forty addresses asked at once", file: BEFORE, from: ".slice(0, most)", to: "", expect: "a dozen and no more" },
  { name: "a slow page is called gone", file: SPREAD, from: '=== "gone" ? [{ what: "link"', to: '!== "opens" ? [{ what: "link"', expect: "gone only when the page itself says so" },
  { name: "anybody's piece is looked at", file: SPREAD, from: '.select(columns(tool)).eq("id", id).eq("user_id", userId).maybeSingle();\n  if (error) throw error;\n  if (!data) return null;', to: '.select(columns(tool)).eq("id", id).maybeSingle();\n  if (error) throw error;\n  if (!data) return null;', expect: "looked at only for one piece" },
  { name: "asked wherever prices are", file: ROUTE, from: 'all && (tool === "site"', to: '(tool === "site"', expect: "looked at only for one piece" },
  { name: "a button that corrects what it cannot", file: LINE, from: "{wrong.list.length > 0 && <button", to: "{<button", expect: "it says, and never stops anybody" },
];

runMutations({ name: "business-before", gate: "scripts/tests/business-before.test.mjs", targets: [BEFORE, SPREAD, ROUTE, LINE], mutants: MUTANTS });
