#!/usr/bin/env node
/*
 * THE SECOND CODE CAN GO RED. Each of these lets somebody in with the password alone, or locks its person out.
 *
 * Run: node scripts/tests/second-step.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const S = "src/lib/auth/second-step.ts", C = "src/lib/auth/recovery-codes.ts", R = "src/app/api/account/second-step/route.ts", P = "src/proxy.ts", F = "src/app/reset-password/reset-password-form.tsx";
const MUTANTS = [
  { name: "a token that says nothing is a code that was given", file: S, from: 'levelOf(token) !== "aal2"', to: 'levelOf(token) === "aal1"', expect: "a token that says nothing, or cannot be read, is not a code that was given" },
  { name: "one that was begun is on", file: S, from: 'f.status === "verified"', to: "f.id", expect: "of nobody else: one that was begun and never confirmed is not on" },
  { name: "every route of the account answers before the code", file: S, from: 'path === "/api/account/second-step"', to: 'path.startsWith("/api/account/")', expect: "before it only the code itself and the sign-in answer" },
  { name: "the routes are not asked", file: P, from: 'NextResponse.json({ ok: false, code: "second_step_needed" }, { status: 403 })', to: "NextResponse.next()", expect: "every route is refused by name, and every page of the app goes to the code" },
  { name: "the recovery codes are kept as they are", file: R, from: "hash: hashRecovery(user.id, c) }", to: "hash: c }", expect: "the right ones do, with ten codes that are shown once and kept as hashes" },
  { name: "the wrong digits turn it on", file: R, from: "return (await right(supabase, id, code)) ? NextResponse.json({ ok: true, codes })", to: "await right(supabase, id, code); return codes ? NextResponse.json({ ok: true, codes })", expect: "the wrong digits do not turn it on" },
  { name: "the wrong digits are in", file: R, from: 'if (what === "enter") return (await right(supabase, factor, code)) ?', to: 'if (what === "enter") return (await right(supabase, factor, code)) || code ?', expect: "the wrong digits at the sign-in are wrong" },
  { name: "with the password alone it is turned off", file: R, from: '(what !== "codes" && what !== "off") || !whole', to: 'what !== "codes" && what !== "off"', expect: "with the password alone it is not turned off and no new codes are made" },
  { name: "any recovery code is right", file: R, from: 'if (used !== true) return no("wrong", 400);', to: "", expect: "a recovery code that is not one is wrong" },
  { name: "a recovery code is taken and the second code stays on", file: R, from: "for (const f of user.factors ?? []) { const gone = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: user.id }); if (gone.error) throw gone.error; }", to: "", expect: "a right one turns the second code off, by the account's own id, and nobody is locked out" },
  { name: "tries have no end", file: R, from: '  if (!allowed) return no("rate_limited", 429);\n', to: "", expect: "tries have an end, and those with a recovery code a nearer one" },
  { name: "the switch closes and whoever has it cannot come in", file: R, from: "if (!factor) return no(\"off\", 409);\n    if (what === \"enter\")", to: "if (!factor || !(await isFeatureOn(\"second-step\", user))) return no(\"off\", 409);\n    if (what === \"enter\")", expect: "...and not who is asked: whoever has it still comes in, and still turns it off" },
  { name: "a code can be written as eight letters", file: C, from: "code.length === 16", to: "code.length >= 4", expect: "as they were typed: in small letters, with spaces" },
  { name: "the same code is the same row for everybody", file: C, from: "`ionexa:recovery:${userId}:${code.replace(/-/g, \"\")}`", to: "`ionexa:recovery:${code.replace(/-/g, \"\")}`", expect: "what is kept of one says nothing, and is another for another person" },
  { name: "a forgotten password is a closed door", file: F, from: 'data.nextLevel === "aal2" && data.currentLevel !== "aal2"', to: 'data.nextLevel === "aal3"', expect: "a forgotten password is written again after the code, and finds its way back" },
];

runMutations({ name: "second-step", gate: "scripts/tests/second-step.test.mjs", targets: [S, C, R, P, F], mutants: MUTANTS });
