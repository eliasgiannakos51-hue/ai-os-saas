#!/usr/bin/env node
/*
 * THE IONEXA API'S GATE CAN GO RED. Each of these is a way for a key to let in who it should not, or for an answer to hold what it should not.
 *
 * Run: node scripts/tests/public-api.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const KEY = "src/lib/api/key.ts", ASKED = "src/lib/api/question.ts", STORE = "src/lib/api/keys-store.ts", ANSWER = "src/lib/api/answer.ts", LIMITS = "src/lib/api/limits.ts";
const MUTANTS = [
  { name: "the key is kept beside what it hashes to", file: KEY, from: 'starts: key.slice(0, 8) };', to: "starts: key };", expect: "what is kept is what it hashes to and its first eight letters" },
  { name: "anything after Bearer is a key", file: KEY, from: "return KEY.test(said) ? said : null;", to: "return said || null;", expect: "it is taken from the header alone, in the one shape that it has" },
  { name: "the business profile is in every answer that does not refuse it", file: ASKED, from: "business: b.business === true,", to: "business: b.business !== false,", expect: "the business profile and the web are off until they are asked for" },
  { name: "a field that does not exist is passed over in silence", file: ASKED, from: 'return no(`There is no field "${k.slice(0, 40)}".`);', to: "continue;", expect: "refused, and said why: a field that is none" },
  { name: "a conversation may end with an answer", file: ASKED, from: 'messages[0].role !== "user" || messages.at(-1)!.role !== "user"', to: 'messages[0].role !== "user"', expect: "refused, and said why: the answer last" },
  { name: "a key that was taken back goes on working", file: STORE, from: '.eq("hash", hashOf(key)).is("revoked_at", null)', to: '.eq("hash", hashOf(key))', expect: "a key that was taken back is nobody's from that moment, and is off the list" },
  { name: "anybody takes back anybody's key", file: STORE, from: '.eq("id", id).eq("user_id", userId).is("revoked_at", null)', to: '.eq("id", id).is("revoked_at", null)', expect: "nobody takes back another's key" },
  { name: "a suspended account is answered", file: STORE, from: "if (isSuspended(user) || !user.email_confirmed_at)", to: "if (!user.email_confirmed_at)", expect: "an account that was suspended is not answered" },
  { name: "the switch is asked when a key is made and never again", file: STORE, from: 'if (may === "not_enabled") return no(403', to: 'if (false) return no(403', expect: "...nor one that the switch is closed to, with a key that it had" },
  { name: "a plan that ended still answers", file: STORE, from: 'if (may === "plan") return no(403', to: 'if (false) return no(403', expect: "...nor one whose plan ended, or has no API in it" },
  { name: "keys without end", file: STORE, from: 'if (there.length >= MOST_KEYS) return "full";', to: "", expect: "ten keys, and not one more until one is taken back" },
  { name: "what others sent from an address shuts a right key out", file: STORE, from: "  const admin = createAdminClient(), { data: row, error } = key ?", to: '  if ((await countRateLimitHits({ scope: "api_wrong_key", identifier: getClientIp(request), windowMinutes: WRONG_MINUTES })).count >= WRONG_KEYS) return no(429, "too_many_requests", "");\n  const admin = createAdminClient(), { data: row, error } = key ?', expect: "an address that keeps guessing is told to wait and is not counted for ever; a right key from it is still let in" },
  { name: "the profile is read for every question", file: ANSWER, from: "q.business ? await businessBlock(createAdminClient(), user.id) : \"\"", to: "await businessBlock(createAdminClient(), user.id)", expect: "the business profile is not even read until it is asked for" },
  { name: "the rules of conduct are left out", file: ANSWER, from: "`${PERSONA}${AI_CONDUCT_EN}`", to: "PERSONA", expect: "the rules of conduct are in every one, before what the program said of itself" },
  { name: "programs may take the whole of the platform's day", file: LIMITS, from: "ALL_PER_DAY = 2_000", to: "ALL_PER_DAY = 5_000", expect: "a program has its own count, and all of them together one that is under half of the platform's day" },
  { name: "the day of all programs is counted and not obeyed", file: LIMITS, from: '["api_all", "all", ALL_PER_DAY, 1_440]] as const)', to: "] as const)", expect: "a program has its own count, and all of them together one that is under half of the platform's day" },
];

runMutations({ name: "public-api", gate: "scripts/tests/public-api.test.mjs", targets: [KEY, ASKED, STORE, ANSWER, LIMITS], mutants: MUTANTS });
