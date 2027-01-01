#!/usr/bin/env node
/*
 * CAN THE GATE OF «Η ΕΠΙΧΕΙΡΗΣΗ ΜΟΥ» SEE A WRONG PRICE WRITTEN FOR SOMEBODY, A PRIVATE WORD ON A
 * PUBLIC CARD, OR A TOOL THAT WAS NEVER TOLD?
 *
 * Run: node scripts/tests/business-profile.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const P = "src/lib/business/profile.ts", W = "src/lib/business/prices.ts", S = "src/lib/business/spread.ts", ST = "src/lib/business/store.ts", C = "src/lib/business/card.ts";

const MUTANTS = [
  { name: "1.200 is one euro and twenty", file: P, from: "s.length - last - 1 <= 2", to: "s.length - last - 1 <= 3", expect: "a price as people write it" },
  { name: "a link may carry a password", file: P, from: "&& !url.username && !url.password", to: "", expect: "a link is a page anybody can open" },
  { name: "two rows for one product", file: P, from: "if (!name || taken.has(key) ||", to: "if (!name ||", expect: "one product once" },
  { name: "two rows answer to one key", file: P, from: "while (ids.has(p.id)) p.id", to: "if (false) p.id", expect: "no two rows have one key" },
  { name: "the clock is the server's", file: P, from: 'new Intl.DateTimeFormat("en-CA", { timeZone: timezone,', to: 'new Intl.DateTimeFormat("en-CA", { timeZone: "UTC",', expect: "by the clock of the business" },
  { name: "past midnight is closed", file: P, from: "if (s.from > s.to && now.time < s.to)", to: "if (false && now.time < s.to)", expect: "past midnight it is still" },
  { name: "a holiday is a day like any other", file: P, from: "const today = p.closed.includes(now.date) ? [] : p.hours[now.day]", to: "const today = p.hours[now.day]", expect: "a day it is closed beats the week" },
  { name: "hours nobody said are «closed»", file: P, from: "if (!p.hours) return null;\n  const now", to: "if (!p.hours) return { open: false, until: null };\n  const now", expect: "hours nobody said are not" },
  { name: "a price that was not read wipes the one that is there", file: P, from: "else if (p.price !== null && p.price !== was.price)", to: "else if (p.price !== was.price)", expect: "what differs or is new" },
  { name: "what was kept wipes the note beside it", file: P, from: "next.products[at] = { ...next.products[at], price: p.price };", to: "next.products[at] = p;", expect: "nothing the person wrote is lost by it" },
  { name: "everything found goes in, ticked or not", file: P, from: "for (const k of kept) {", to: 'for (const k of proposals(has, found, "el")) {', expect: "only what was kept goes in" },
  { name: "a price is told rounded", file: P, from: "x.price.toFixed(2)", to: "Math.round(x.price)", expect: "the prices to the cent" },
  { name: "a long list is cut and nobody says so", file: P, from: "...(cut ? [", to: "...(false ? [", expect: "a long price list ends, and says that it does" },
  { name: "a price may be made up", file: P, from: ", and never make up one that is missing", to: "", expect: "the rule forbids a price that is not there" },
  { name: "the shorter name wins", file: W, from: "b.to - b.from > a.to - a.from", to: "b.to - b.from < a.to - a.from", expect: "...at the end of it too" },
  { name: "a price is read out of a style or a tag", file: W, from: 'const seen = shown(text), low', to: 'const seen = text.replace(/<[^<>]*>/g, (m) => " ".repeat(m.length)), low', expect: "never out of a style" },
  { name: "a name takes the next line's price", file: W, from: 'if (!/<[a-z!/]/i.test(text)) return from + cut(/\\n/);', to: "if (!/<[a-z!/]/i.test(text)) return text.length;", expect: "a name ends with its line" },
  { name: "a paragraph takes the next one's price", file: W, from: 'paragraph < cut(/<\\/h[1-6]\\b/i) ? paragraph : rest.length', to: "rest.length", expect: "a name ends with its line" },
  { name: "a card with a few words in it has no price", file: W, from: 'paragraph < cut(/<\\/h[1-6]\\b/i) ? paragraph : rest.length', to: "paragraph", expect: "a card with its name over a few words" },
  { name: "the price of a pair is the price of one", file: W, from: "    if (WITH.test(low.slice(p.to, p.to + 400))) return;\n", to: "", expect: "a pair has a price of its own" },
  { name: "somebody's own price is written over", file: W, from: "if (!c || w.price !== c.was || c.now === c.was) continue;", to: "if (!c || c.now === c.was) continue;", expect: "a price that is not the old one" },
  { name: "the new price is written another way", file: W, from: "mark = m?.[1] ??", to: 'mark = "." ??', expect: "only the digits change" },
  { name: "a product with no price disagrees with everything", file: W, from: "r == null || r === w.price ? []", to: "r === w.price ? []", expect: "a product with no price of its own" },
  { name: "what a document was is not kept", file: S, from: "    await keepVersion(supabase,", to: "    void (supabase,", expect: "what it was is kept before" },
  { name: "a site is written while another hand writes it", file: S, from: "  if (!written?.length) return null;\n", to: "", expect: "a site that is being written at this moment" },
  { name: "it is used with the switch closed", file: ST, from: "return !isBlank(profile) && (await isOn(userId)) ? profile : null;", to: "return !isBlank(profile) ? profile : null;", expect: "only while the switch is open" },
  { name: "Posts are not told", file: "src/app/api/posts/generate/route.ts", from: ' + (await businessBlock(supabase, user.id));', to: ";", expect: "is told the business" },
  { name: "Telegram is not told", file: "src/lib/telegram/answer.ts", from: "    businessBlock(admin, userId),\n", to: '    Promise.resolve(""),\n', expect: "is told the business" },
  { name: "Image goes by what Chat was told long ago", file: "src/lib/images/brand-kit.ts", from: "return withProfileBrand(supabase, userId, readBrand(await loadMemories(supabase, userId, MEMORY_WINDOW).catch(() => [])));", to: "return readBrand(await loadMemories(supabase, userId, MEMORY_WINDOW).catch(() => []));", expect: "asks the profile first" },
  { name: "their own prices are taken for made up", file: "src/app/api/websites/generate/process/route.ts", from: "description + business)", to: "description)", expect: "knows the prices that are theirs" },
  { name: "how it speaks is on the card", file: C, from: "const { tone: _tone, answered: _answered, ...profile } = cleanProfile(data.profile);", to: "const profile = cleanProfile(data.profile);", expect: "never on it" },
  { name: "a card taken back still opens", file: C, from: '.eq("card_published", true)', to: "", expect: "only while published" },
  { name: "the printed code stops working when it is published again", file: "src/app/api/business/card/route.ts", from: "const slug = stored.slug ?? ", to: "const slug = ", expect: "the same one for good" },
  { name: "white on yellow", file: "src/lib/business/card-look.ts", from: '? "#ffffff" : "#111318"', to: '? "#ffffff" : "#ffffff"', expect: "its ink can be read" },
];
runMutations({ name: "business-profile", gate: "scripts/tests/business-profile.test.mjs", targets: [...new Set(MUTANTS.map((m) => m.file))], mutants: MUTANTS });
