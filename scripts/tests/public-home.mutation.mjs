#!/usr/bin/env node
/*
 * CAN THE GATE OF THE FRONT PAGE SEE A REVIEW NOBODY WROTE, OR WORDS THAT WERE LOST ON THE WAY?
 *
 * Run: node scripts/tests/public-home.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const ASK = "src/lib/landing/first-ask.ts";
const PAGE = "src/components/landing/public-home.tsx";
const HOME = "src/app/page.tsx";
const SIGNUP = "src/app/signup/signup-flow.tsx";
const FLOW = "src/components/onboarding/onboarding-flow.tsx";
const TASK = "src/components/onboarding/first-task.tsx";
const WORDS = "messages/el.json";

const MUTANTS = [
  { name: "the words are cut by the address", file: ASK, from: "encodeURIComponent(t)}` : \"/signup\"", to: "t}` : \"/signup\"", expect: "the address carries the words" },
  { name: "it is taken again and again", file: ASK, from: "  forgetAsk();\n  return t ?", to: "  return t ?", expect: "is taken once" },
  { name: "it waits for ever", file: ASK, from: "now - kept.at < KEPT_DAYS * 86_400_000", to: "true", expect: "after a week it is not anybody's" },
  { name: "the sign-up forgets it", file: SIGNUP, from: "setAsk(askParam); keepAsk(askParam);", to: "setAsk(askParam);", expect: "the sign-up shows it and keeps it" },
  { name: "the welcome ends at home", file: FLOW, from: "await saveProgress({ completed: true });\n    router.push(afterWelcome());", to: "await saveProgress({ completed: true });\n    router.push(\"/dashboard/overview\");", expect: "every way out of the welcome asks for it" },
  { name: "what was sent is asked again", file: TASK, from: "    forgetAsk();\n", to: "", expect: "nothing is sent by an address" },
  { name: "a review that nobody wrote", file: WORDS, from: "Πραγματικές οθόνες του Ionexa με δεδομένα παραδείγματος.", to: "Μας εμπιστεύονται επιχειρήσεις σε όλη την Ελλάδα.", expect: "no review, no award, no number of users" },
  { name: "a number out of the air", file: WORDS, from: "Δημοσίευση, αποστολή, πληρωμή: περιμένουν το δικό σου «ναι».", to: "Πάνω από 5.000 δουλειές κάθε μέρα.", expect: "no number that is not read from somewhere" },
  { name: "the free credits are typed", file: PAGE, from: 'getPlan("free")?.monthlyCredits ?? 0', to: "500", expect: "the free credits are the plan's own" },
  { name: "a tool without its picture", file: PAGE, from: '{ id: "posts", title: t("posts.title"), body: t("posts.body") }', to: '{ id: "films", title: t("films.title"), body: t("films.body") }', expect: "six tools, each with its own picture" },
  { name: "a picture passes for a customer", file: PAGE, from: '<span className="shrink-0 text-xs text-muted">{t("sample")}</span>', to: "", expect: "each says that it is an example" },
  { name: "two filled buttons", file: PAGE, from: 'className="btn-outline inline-flex min-h-[44px] items-center px-5 font-semibold"', to: 'className="bg-button inline-flex min-h-[44px] items-center px-5 font-semibold"', expect: "one thing to press is filled" },
  { name: "everybody sees it before it is opened", file: HOME, from: 'if (await isFeatureOn("public-home", data.user)) return <PublicHome />;', to: "return <PublicHome />;", expect: "only when it is open to everyone" },
];
runMutations({ name: "public-home", gate: "scripts/tests/public-home.test.mjs", targets: [ASK, PAGE, HOME, SIGNUP, FLOW, TASK, WORDS], mutants: MUTANTS });
