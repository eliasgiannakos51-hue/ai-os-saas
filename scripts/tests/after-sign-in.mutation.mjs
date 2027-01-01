/*
 * Mutation tests for after-sign-in.test.mjs.
 *
 * Run: node scripts/tests/after-sign-in.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const RULE = "src/lib/nav/after-sign-in.ts", PROXY = "src/proxy.ts", LOGIN = "src/app/login/login-form.tsx", SIGNUP = "src/app/signup/signup-flow.tsx";
const MUTANTS = [
  { name: "another site", file: RULE, from: "/^\\/dashboard\\/team\\?join=", to: "/\\/dashboard\\/team\\?join=", expect: "and nothing else does" },
  { name: "with something after it", file: RULE, from: "{43}$/", to: "{43}/", expect: "and nothing else does" },
  { name: "any address", file: RULE, from: "(next && BACK.some((shape) => shape.test(next)) ? next : undefined)", to: "(next ?? undefined)", expect: "and nothing else does" },
  { name: "the sign-in forgets it", file: PROXY, from: "url.search = signInSearch(request.nextUrl);", to: 'url.search = "";', expect: "the sign-in is sent there" },
  { name: "the form follows whatever it is given", file: LOGIN, from: 'setNextPath(backTo(params.get("next")));', to: 'setNextPath(params.get("next") ?? undefined);', expect: "the sign-in is sent there" },
  { name: "a new person is left on the front page", file: SIGNUP, from: '(nextPath ?? "/dashboard/overview"),', to: '"/dashboard/overview",', expect: "keeps it through the sign-up" },
];

runMutations({ name: "after-sign-in", gate: "scripts/tests/after-sign-in.test.mjs", targets: [RULE, PROXY, LOGIN, SIGNUP], mutants: MUTANTS });
