#!/usr/bin/env node
/*
 * CAN THE GATE OF SKILLS SEE A PASSWORD KEPT IN ONE, A SKILL FOLLOWED THAT NOBODY ASKED FOR, OR ITS MARK LEFT ON THE SCREEN?
 *
 * Run: node scripts/tests/skills-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const WRITE = "src/lib/skills/write.ts";
const USE = "src/lib/skills/use.ts";
const AGAIN = "src/lib/skills/again.ts";
const SHARE = "src/lib/skills/share.ts";
const LOAD = "src/lib/skills/shared.ts";
const LIST = "src/app/api/skills/route.ts";
const ONE = "src/app/api/skills/[id]/route.ts";
const DRAFT = "src/lib/skills/draft.ts";
const CHAT = "src/app/api/chat/route.ts";
const AGENT = "src/lib/agents/execute-agent.ts";
const STUDIO = "src/components/skills/skill-studio.tsx";

const MUTANTS = [
  { name: "a password is kept", file: WRITE, from: "if (!text || !carriesSecret(text)) return text;", to: "return text;", expect: "a line with a password, a key, a card or an IBAN is taken out whole" },
  { name: "a card number is a telephone", file: WRITE, from: "CARD.test(line) || ", to: "", expect: "a line with a password, a key, a card or an IBAN is taken out whole" },
  { name: "every address is a secret", file: WRITE, from: "looksSecret(line.replace(CONTACT, \" \"))", to: "looksSecret(line)", expect: "an address and a telephone are part of the work and stay" },
  { name: "the versions have no end", file: WRITE, from: "...kept].slice(0, KEPT_VERSIONS)", to: "...kept]", expect: "what it said before is kept, ten times back" },
  { name: "the first name that fits wins", file: USE, from: "n > length && ", to: "best === null && ", expect: "by name, whatever the accents and the capitals, and the longest name wins" },
  { name: "half a word is its name", file: USE, from: " && (after === undefined || !/[\\p{L}\\p{N}]/u.test(after))", to: "", expect: "half a name, or a slash in the middle, is not one" },
  { name: "one that is off is followed", file: USE, from: "skills.filter((s) => s.enabled), asked", to: "[...skills], asked", expect: "one that is off is not shown to the model" },
  { name: "the line that names it is seen", file: USE, from: "const rest = this.held.slice(m[0].length).trimStart();", to: "const rest = this.held;", expect: "the line that names it is never seen" },
  { name: "the beginning of an answer is lost", file: USE, from: "if (!m) return this.held;", to: 'if (!m) return "";', expect: "an answer without it loses nothing" },
  { name: "an agent is given them all", file: USE, from: "return name.every((w) => asked.has(w)) || own.filter((w) => asked.has(w)).length >= 3;", to: "return true;", expect: "an agent is given one only when its task is that work" },
  { name: "twice is enough", file: AGAIN, from: "return where.size >= 2;", to: "return where.size >= 1;", expect: "the same conversation twice is once" },
  { name: "this conversation counts as another", file: AGAIN, from: "e.conversationId !== now && ", to: "", expect: "the same conversation twice is once, and this one does not count" },
  { name: "a greeting is work", file: AGAIN, from: "workWords(message).size >= 4", to: "workWords(message).size >= 0", expect: "a «ναι», a greeting and a «/name» are not work" },
  { name: "a link never ends", file: SHARE, from: " || body.readUInt32BE(16) * 1000 <= now", to: "", expect: "it is signed under a name of its own, ends by itself" },
  { name: "the link says whose it is", file: LOAD, from: '.select("name, when_used, steps")', to: '.select("name, when_used, steps, user_id")', expect: "who opens it sees the work and not whose it is" },
  { name: "what is written by hand is not cleaned", file: LIST, from: "cleanSkill(await request.json().catch(() => null))", to: "((await request.json()) as ReturnType<typeof cleanSkill>)", expect: "every road into the table goes through the same cleaning" },
  { name: "anybody's skill is changed by its number", file: ONE, from: '.update(change).eq("id", id).eq("user_id", o.user.id)', to: '.update(change).eq("id", id)', expect: "each reads and writes its own person's rows" },
  { name: "a conversation speaks to the model as its person", file: DRAFT, from: "return wrapUntrusted(ask.talk.slice(-MAX_TALK_CHARS));", to: "return ask.talk.slice(-MAX_TALK_CHARS);", expect: "a conversation is given to the model as data" },
  { name: "the line is counted and kept with the words", file: CHAT, from: "assistantText += said;", to: "assistantText += delta;", expect: "the line is taken off before the words are counted, kept or shown" },
  { name: "one asked for by name breaks the cached part", file: CHAT, from: "const skillsSteady = !namedOne && shownSkills.length === ownSkills.length;", to: "const skillsSteady = true;", expect: "a skill asked for by name does not break what is cached" },
  { name: "an agent reads everybody's", file: AGENT, from: "loadSkills(admin, userId)", to: 'loadSkills(admin, "")', expect: "agents follow them too, from the same table, by their person's id" },
  { name: "one press deletes", file: STUDIO, from: "    if (!sure) return setSure(true);\n", to: "", expect: "nothing a model wrote is kept without a press, and deleting asks once more" },
];

runMutations({ name: "skills-stage", gate: "scripts/tests/skills-stage.test.mjs", targets: [WRITE, USE, AGAIN, SHARE, LOAD, LIST, ONE, DRAFT, CHAT, AGENT, STUDIO], mutants: MUTANTS });
