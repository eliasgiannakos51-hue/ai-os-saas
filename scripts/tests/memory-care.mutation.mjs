#!/usr/bin/env node
/*
 * THE MEMORY'S CARE CAN GO RED. Each of these puts aside what still holds, or calls certain what may have changed.
 *
 * Run: node scripts/tests/memory-care.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const CARE = "src/lib/memory/care.ts", SETTLE = "src/lib/memory/settle.ts", PROMPT = "src/lib/chat/memory-prompt.ts", CHAT = "src/app/api/chat/route.ts";
const MUTANTS = [
  { name: "what its person confirmed is not looked at", file: CARE, from: '[m.lastSeenAt, m.confirmedAt ?? ""]', to: "[m.lastSeenAt]", expect: "...unless its person said since then that it holds" },
  { name: "everything may have changed", file: CARE, from: "now - last >= STALE_AFTER_DAYS * 86_400_000", to: "now - last >= 0", expect: "what was said half a year ago, and not what was said last month" },
  { name: "the model is told an old line as a certainty", file: PROMPT, from: 'mayHaveChanged(m, now) ? ", πριν από πάνω από έξι μήνες: ίσως έχει αλλάξει" : ""', to: '""', expect: "the model is told «ίσως έχει αλλάξει», and what to do with it" },
  { name: "words that are in every line make everything a rival", file: CARE, from: "else if (stem.length >= 4 && !EVERYWHERE.has(stem)) out.add(stem);", to: "else if (stem.length >= 2) out.add(stem);", expect: "nothing in common is nothing asked, and nothing paid" },
  { name: "«moved» and «lives» are two things", file: CARE, from: "if (thing >= 0) out.add(`#${thing}`);\n    else if", to: "if", expect: "where somebody lives, in other words" },
  { name: "a line is its own rival", file: CARE, from: "    .filter((o) => o.id !== fresh.id)\n", to: "", expect: "never the line itself, and never more than eight" },
  { name: "numbers are picked out of a sentence", file: CARE, from: "if (!/^\\d{1,2}(?:\\s*,\\s*\\d{1,2})*$/.test(said)) return [];\n  const numbers = [...new Set(said.split(\",\").map((n) => Number(n.trim())))];", to: "const numbers = [...new Set((said.match(/\\d+/g) ?? []).map(Number))];", expect: "and nothing that is not only numbers, or that is not one of them" },
  { name: "a number that is none of them is passed over, and the rest are put aside", file: CARE, from: "return numbers.every((n) => n >= 1 && n <= older.length) ? numbers.map((n) => older[n - 1]) : [];", to: "return numbers.filter((n) => n >= 1 && n <= older.length).map((n) => older[n - 1]);", expect: "and nothing that is not only numbers, or that is not one of them" },
  { name: "everybody's lines are shown to the model", file: SETTLE, from: '.select("id, memory_text").eq("user_id", p.userId)', to: '.select("id, memory_text")', expect: "only the person's own lines were shown" },
  { name: "a model is asked about nothing", file: SETTLE, from: "if (rivals.length === 0) return 0;", to: "", expect: "nothing to ask about: no model" },
  { name: "what it cost is nobody's", file: SETTLE, from: '    p.costs?.record("other", outcome.usage, outcome.reportedModel || outcome.model);\n', to: "", expect: "the older line that the new one replaced, by both their numbers" },
  { name: "who was told is written for everybody", file: SETTLE, from: 'if (!(await isFeatureOn("memory-care", user))) return;', to: "", expect: "nothing with the switch closed, and nothing for nothing" },
  { name: "Chat says all that it was given", file: CHAT, from: 'await tellMemories(user, memoriesUsed.map((m) => m.id), "chat");', to: 'await tellMemories(user, memories.map((m) => m.id), "chat");', expect: "Chat says only what its answer leaned on" },
];

runMutations({ name: "memory-care", gate: "scripts/tests/memory-care.test.mjs", targets: [CARE, SETTLE, PROMPT, CHAT], mutants: MUTANTS });
