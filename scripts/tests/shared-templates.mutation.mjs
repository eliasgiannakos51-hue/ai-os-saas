#!/usr/bin/env node
/*
 * WHAT IS GIVEN TO OTHERS CAN GO RED. Each of these sends something of its maker with it, or shows it before the owner's yes.
 *
 * Run: node scripts/tests/shared-templates.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const T = "src/lib/templates/strip.ts", S = "src/lib/templates/store.ts", O = "src/app/api/templates/offer/route.ts", D = "src/app/api/system-health/templates/route.ts", B = "src/app/api/automations/templates/route.ts";
const MUTANTS = [
  { name: "the address of what is read goes with it", file: T, from: 'read: { as: ["source"] }', to: 'read: { as: ["source", "url"] }', expect: "nothing of theirs is anywhere in it (scenario 14)" },
  { name: "the settings of where it is sent go with it", file: T, from: 'action: { as: ["do"] }', to: 'action: { as: ["do", "config"] }', expect: "nothing of theirs is anywhere in it (scenario 14)" },
  { name: "the names of its boxes go with it", file: T, from: "[b.id, `b${i + 1}`]", to: "[b.id, b.id]", expect: "nothing of theirs is anywhere in it (scenario 14)" },
  { name: "a box that is not known is left out, and the rest goes", file: T, from: "if (!rule) return null;", to: "if (!rule) continue;", expect: "code, a server, a query and another automation of theirs are not given to others at all" },
  { name: "a name in the words is not looked for", file: T, from: 'findPersonal(text).filter((f) => f !== "own_life")', to: 'findPersonal(text).filter((f) => f !== "own_life" && f !== "name")', expect: "a name, an address, a number in them is found, by its line" },
  { name: "four times are enough", file: T, from: "export const WORKED_TIMES = 5;", to: "export const WORKED_TIMES = 4;", expect: "four times are not five; a trial, a failure and another's are none" },
  { name: "a trial is a time that it worked", file: S, from: '.eq("status", "done").neq("started_by", "dry")', to: '.eq("status", "done")', expect: "four times are not five; a trial, a failure and another's are none" },
  { name: "anybody offers anybody's", file: S, from: 'admin.from("user_helpers").select("*").eq("id", id).eq("user_id", userId)', to: 'admin.from("user_helpers").select("*").eq("id", id)', expect: "another's is not theirs to give" },
  { name: "others read what waits", file: S, from: 'await createAdminClient().from("shared_templates").select("id, kind, name, about, body, taken").eq("kind", kind)', to: 'await createAdminClient().from("offered_templates").select("id, kind, name, about, body, taken").eq("kind", kind)', expect: "nobody before the owner's yes" },
  { name: "the owner is told whose it is", file: S, from: '"id, kind, locale, name, about, body, looked, created_at").eq("status", "waiting").order("created_at").limit(50);', to: '"id, kind, locale, name, about, body, looked, created_at, user_id").eq("status", "waiting").order("created_at").limit(50);\n  if (data) return data as unknown as Waiting[];', expect: "the owner reads all of it, and not who it is from" },
  { name: "taken back, and others still have it", file: S, from: 'if (data?.shared_id) {', to: "if (data?.shared_id && userId === kind) {", expect: "its maker does, and it is gone from others too" },
  { name: "another takes it back", file: S, from: '.from("offered_templates").delete().eq("user_id", userId)', to: '.from("offered_templates").delete()', expect: "another does not take it back" },
  { name: "what was found is only written down", file: O, from: 'if (rules.length > 0) return no("somebody", 422, { found: rules });', to: "", expect: "what was found stops it" },
  { name: "anybody says the owner's yes", file: D, from: "if (!isAdminEmail(user.email)) return", to: "if (!user.email) return", expect: "the yes is the owner's alone" },
  { name: "with its switch closed they are still begun from", file: B, from: ' || (sharedId && !(await isFeatureOn("shared-templates", user)))', to: "", expect: "one of them is begun by its id, behind both switches, turned off like any other" },
];

runMutations({ name: "shared-templates", gate: "scripts/tests/shared-templates.test.mjs", targets: [T, S, O, D, B], mutants: MUTANTS });
