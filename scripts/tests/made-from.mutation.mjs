#!/usr/bin/env node
/*
 * «MADE FROM»'S GATE CAN GO RED. Each of these says of a thing that it came from what it did not, or shows somebody what is not theirs.
 *
 * Run: node scripts/tests/made-from.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const ORIGIN = "src/lib/origin/origin.ts", CARRY = "src/lib/origin/carry.ts", STORE = "src/lib/origin/store.ts", LINKS = "src/lib/entity-links.ts", AWARDS = "src/lib/achievements.ts", STAGE = "src/components/documents/documents-shell.tsx";
const MUTANTS = [
  { name: "anything after the colon is a thing", file: ORIGIN, from: "isMyStuffKind(kind) && UUID.test(id) ?", to: "isMyStuffKind(kind) ?", expect: "and nothing else" },
  { name: "other words are made from it all the same", file: ORIGIN, from: "return marks.length === 0 || marks.some((m) => clean.includes(m));", to: "return true || clean.length > marks.length;", expect: "and not when the words were thrown away and others were written" },
  { name: "only its first words are looked for", file: ORIGIN, from: "return [0, Math.floor((clean.length - long) / 2), clean.length - long].map(", to: "return [0].map(", expect: "with one end of it cut off" },
  { name: "what was sent to one page is tied to what is made on another", file: CARRY, from: "if (!was || was.page !== window.location.pathname) return;", to: "if (!was) return;", expect: "what is made on another page is not, and what was sent still waits there" },
  { name: "everything that is made after it is made from it", file: CARRY, from: "    sessionStorage.removeItem(KEY);\n", to: "", expect: "once: the next one is not made from it" },
  { name: "it waits for ever", file: CARRY, from: "Date.now() - was.at > FRESH_MS || ", to: "", expect: "nor hours later" },
  { name: "another's thing may be what it was made from", file: STORE, from: " || !(await isTheirs(supabase, user.id, from))) return false;", to: ") return false;", expect: "not from another's, nor another's from one's own, nor from what is not there, nor from itself" },
  { name: "whose a thing is, is not asked", file: STORE, from: '.eq("id", t.id).eq("user_id", userId).maybeSingle();', to: '.eq("id", t.id).maybeSingle();', expect: "not from another's, nor another's from one's own, nor from what is not there, nor from itself" },
  { name: "the switch is not asked", file: STORE, from: 'made.id === from.id || !(await isFeatureOn("made-from", user))', to: "made.id === from.id", expect: "nothing is written with the switch closed" },
  { name: "the same one twice", file: STORE, from: "if ((there ?? []).length > 0) return true;", to: "", expect: "...once" },
  { name: "it changed before it was used, and says that it changed", file: ORIGIN, from: "changed - used > 60_000;", to: "changed !== used;", expect: "a minute of grace" },
  { name: "everything is what its table is first", file: STORE, from: "kindOfRow(w.table, row as Record<string, unknown>) : null,", to: '(w.table === "footage_projects" ? "video" : kindOfRow(w.table, row as Record<string, unknown>)) : null,', expect: "...each with its own address, and as the kind that its row says" },
  { name: "a person's own links have these among them", file: LINKS, from: '        .neq("relationship_type", MADE_FROM)\n        .in("target_id", ids),', to: '        .in("target_id", ids),', expect: "every reading of the links says which ones it means" },
  { name: "ten of these win the prize for ten links", file: AWARDS, from: '          .neq("relationship_type", MADE_FROM)\n', to: "", expect: "every reading of the links says which ones it means" },
  { name: "a document is never tied", file: STAGE, from: '      arrived({ kind: "document", id: made.id }, description);\n', to: "", expect: "src/components/documents/documents-shell.tsx ties what it makes to what was sent to it" },
];

runMutations({ name: "made-from", gate: "scripts/tests/made-from.test.mjs", targets: [ORIGIN, CARRY, STORE, LINKS, AWARDS, STAGE], mutants: MUTANTS });
