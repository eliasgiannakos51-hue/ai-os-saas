#!/usr/bin/env node
/*
 * CAN THE GATE SEE A REQUEST THE NEWER MODEL REFUSES, OR TWO HALVES OF TWO TEXTS?
 *
 * Run: node scripts/tests/next-models.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const HOW = "src/lib/ai/next/next-models.ts";
const TALK = "src/lib/ai/next/talker.ts";
const WHO = "src/lib/ai/next/uses-next.ts";
const PRICE = "src/lib/billing/model-pricing.ts";
const CHAT = "src/app/api/chat/route.ts";
const ROUTER = "src/lib/ai/providers/complete.ts";
const SITE = "src/app/api/websites/generate/process/route.ts";

const MUTANTS = [
  { name: "a temperature is sent", file: HOW, from: "const { temperature: _temperature, tool_choice, ...rest } = p,", to: "const { tool_choice, ...rest } = p,", expect: "no temperature, no thinking field" },
  { name: "a tool is forced", file: HOW, from: '{ tool_choice: { type: "auto" } }', to: "{ tool_choice }", expect: "a tool is asked for and not forced" },
  { name: "the tool is not named", file: HOW, from: "  if (forced) blocks.push(", to: "  if (false) blocks.push(", expect: "the tool is named in words, after what is cached" },
  { name: "no room to think", file: HOW, from: "answer + room(p.max_tokens)", to: "answer", expect: "there is room to think on top of the answer" },
  { name: "more is asked for than there is", file: HOW, from: "max_tokens: Math.min(MOST_OUTPUT, answer + room(p.max_tokens))", to: "max_tokens: answer + room(p.max_tokens)", expect: "none asks for more than there is" },
  { name: "the small one thinks", file: HOW, from: 'thinking: { type: "disabled" }, ', to: "", expect: "the small one does as it is told" },
  { name: "what comes back without the tool is taken", file: HOW, from: 'return !call || r.stop_reason === "max_tokens";', to: "return false;", expect: "without the tool it was asked for, or with half of it" },
  { name: "a refusal is asked of an older one", file: HOW, from: 'r.stop_reason === "refusal" || ', to: "", expect: "a refusal is an answer" },
  { name: "silence is an answer", file: HOW, from: "export const cameEmpty = (r: Answer): boolean => r.stop_reason", to: "export const cameEmpty = (r: Answer): boolean => false && r.stop_reason", expect: "all its room spent thinking is no answer" },
  { name: "a stop is answered by another", file: HOW, from: "return !stopped && name", to: "return name", expect: "whoever pressed «Σταμάτα» is not answered by another" },
  { name: "two halves of two texts", file: TALK, from: "if (this.wrote || !worthTheOlder(err, this.stopped)) throw err;", to: "if (!worthTheOlder(err, this.stopped)) throw err;", expect: "once words have reached a person there is no second text" },
  { name: "everybody at once", file: WHO, from: "let on = false;", to: "let on = true;", expect: "no answer about it means today's models" },
  { name: "a long prompt costs as a short one", file: PRICE, from: "> long.above ? long.times : 1", to: "> long.above ? 1 : 1", expect: "the price of a long prompt" },
  { name: "the newest has no price", file: PRICE, from: '  "claude-sonnet-5-6": tier(2, 10),\n', to: "", expect: "the later one has a price of its own" },
  { name: "Chat stays on today's", file: CHAT, from: "talker(new Anthropic({ apiKey }), await usesNext(user.id))", to: "new Anthropic({ apiKey })", expect: "the router, Chat and the Site builder" },
  { name: "the router says nothing of it", file: ROUTER, from: "? { newer: true } : {}", to: "? {} : {}", expect: "the router, Chat and the Site builder" },
  { name: "a site is written for nobody", file: SITE, from: "await speakingFor(user.id, () => generateWebsiteHtml(", to: "await (async () => generateWebsiteHtml(", expect: "every call that writes a site says whose it is" },
];

runMutations({ name: "next-models", gate: "scripts/tests/next-models.test.mjs", targets: [HOW, TALK, WHO, PRICE, CHAT, ROUTER, SITE], mutants: MUTANTS });
