#!/usr/bin/env node
/*
 * READY ANSWERS CAN GO RED. Each of these gives somebody what is another's, what is not so any more, or for another price than the quarter.
 *
 * Run: node scripts/tests/ready-answers.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const K = "src/lib/ready/key.ts", S = "src/lib/ready/store.ts", G = "src/lib/ready/give.ts", C = "src/app/api/chat/route.ts", R = "src/app/api/chat/messages/[id]/rating/route.ts", O = "src/app/api/system-health/ready/route.ts";
const MUTANTS = [
  { name: "a new model is the same question", file: K, from: "sameWords(p.question), p.locale, p.model, p.told", to: "sameWords(p.question), p.locale, p.told", expect: "another language, another model, other instructions: another question (scenario 9)" },
  { name: "what they wrote about their business changed, and the old answer is given", file: K, from: "p.locale, p.model, p.told]", to: "p.locale, p.model]", expect: "another language, another model, other instructions: another question (scenario 9)" },
  { name: "today's news is next week's", file: K, from: "&& !NOW.test(fold)", to: "", expect: "not what is about today" },
  { name: "the same joke again", file: K, from: "&& !ANOTHER.test(fold)", to: "", expect: "not another one of something" },
  { name: "last month's sales", file: K, from: " && !asksOfOwn(question);", to: ";", expect: "not what is theirs: their figures are others tomorrow" },
  { name: "an answer that leaned on what was remembered is kept", file: K, from: " && p.used === 0", to: "", expect: "...and not a cut one, a searched one, one with a tool, with a chart, or that named something remembered" },
  { name: "an answer that was not asked what it used is kept", file: K, from: " && (p.memories === 0 || p.told)", to: "", expect: "...nor one that was not asked what it used, when there was something" },
  { name: "half the price", file: K, from: "normal * 0.25", to: "normal * 0.5", expect: "a quarter, rounded up, and one at the least" },
  { name: "anybody's answer", file: S, from: '.select("id, answer, credits").eq("user_id", userId)', to: '.select("id, answer, credits")', expect: "...and never by another (scenario 2)" },
  { name: "for ever", file: S, from: '.gt("expires_at", new Date().toISOString()).maybeSingle()', to: ".maybeSingle()", expect: "...then it is not given" },
  { name: "the thumb down of one takes everybody's", file: S, from: '.delete().eq("user_id", userId);', to: '.delete().neq("user_id", "");', expect: "another's thumb takes nothing of theirs" },
  { name: "it is given and not paid", file: G, from: 'if (credits > 0 && !(await deductCredits(userId, credits, "chat_ready", "Ready answer", p.plan)).ok) return null;', to: "", expect: "for a quarter, and its receipt says that" },
  { name: "what failed is kept paid", file: G, from: 'if (credits > 0) await grantCredits(', to: "if (credits < 0) await grantCredits(", expect: "it could not be saved: what was taken is given back, and nothing of it stays" },
  { name: "a talk with nothing in it is left behind", file: G, from: 'if (conversationId) await supabase.from("chat_conversations").delete().eq("id", conversationId).eq("user_id", userId);', to: "", expect: "it could not be saved: what was taken is given back, and nothing of it stays" },
  { name: "in the middle of a talk", file: C, from: "const readyOn = (!conversationId || again) &&", to: "const readyOn =", expect: "not with a conversation with anything above it (scenario 6)" },
  { name: "«Ξαναρώτα» gives the same one", file: C, from: "const ready = readyFor && !askedAgain ?", to: "const ready = readyFor ?", expect: "«Ξαναρώτα» is not looked for, is counted, and is asked without what stands above it (scenario 7)" },
  { name: "a free message is spent on it", file: C, from: "    if (ready) {\n      if (isFreeMessage) await releaseFreeChatMessage(user.id);\n", to: "    if (ready) {\n", expect: "a free message that was taken for it goes back, and is taken again if it could not be given" },
  { name: "a cut answer is a whole one", file: C, from: 'wholeAtOnce = round === 0 && finalResponse.stop_reason === "end_turn";', to: "wholeAtOnce = round === 0;", expect: "whole is one round that ended by itself" },
  { name: "the thumb up takes it away", file: R, from: "if (parsed.rating === -1 &&", to: "if (parsed.rating === 1 &&", expect: "the thumb down is what takes it away, and not the thumb up" },
  { name: "anybody empties it", file: O, from: "if (!isAdminEmail(user.email)) return", to: "if (!user.email) return", expect: "all of them go with one press, and it is his alone" },
];

runMutations({ name: "ready-answers", gate: "scripts/tests/ready-answers.test.mjs", targets: [K, S, G, C, R, O], mutants: MUTANTS });
