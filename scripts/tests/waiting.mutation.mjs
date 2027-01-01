/*
 * Mutation tests for waiting.test.mjs.
 *
 * Run: node scripts/tests/waiting.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const LIST = "src/lib/waiting/list.ts", LOAD = "src/lib/waiting/load.ts", PAGE = "src/app/dashboard/waiting/page.tsx", SHOWN = "src/components/waiting/waiting-list.tsx", NUMBER = "src/components/waiting/waiting-number.tsx", ROUTE = "src/app/api/waiting/route.ts";
const MUTANTS = [
  { name: "what ends last is first", file: LIST, from: "Date.parse(a.at) - Date.parse(b.at)", to: "Date.parse(b.at) - Date.parse(a.at)", expect: "what ends first is first" },
  { name: "the oldest word of a customer first", file: LIST, from: 'Date.parse(b.made ?? "") - Date.parse(a.made ?? "")', to: 'Date.parse(a.made ?? "") - Date.parse(b.made ?? "")', expect: "what ends first is first" },
  { name: "a no that goes on", file: LIST, from: 'yes ? "approve" : "cancel"', to: '"approve"', expect: "its own approve and its own cancel" },
  { name: "the post's words sent back with the yes", file: LIST, from: "posts: [], approve", to: "posts: [item], approve", expect: "approved alone" },
  { name: "a no to a post that does nothing and looks as if it did", file: LIST, from: "if (!yes) return null;", to: "", expect: "have no «no»" },
  { name: "a button that says no to a comment", file: SHOWN, from: '{canRefuse(item.kind) && <button type="button" data-testid="waiting-no"', to: '{<button type="button" data-testid="waiting-no"', expect: "have no «no»" },
  { name: "everybody's runs", file: LOAD, from: '.eq("user_id", userId).eq("status", "waiting_approval")', to: '.eq("status", "waiting_approval")', expect: "every read names the account" },
  { name: "asked after its time", file: LOAD, from: '.gt("approval_expires_at", now.toISOString())', to: "", expect: "an automation whose time has passed" },
  { name: "a deleted automation", file: LOAD, from: "return flow ? [{", to: "return true ? [{", expect: "nor one that was deleted" },
  { name: "an approved post is asked about again", file: LOAD, from: "!p.approvedAt && ", to: "", expect: "nor one that was deleted" },
  { name: "half a post is shown", file: LOAD, from: "words: postClipboardText(p)", to: "words: p.text", expect: "what is shown of a post" },
  { name: "all its boxes are «after»", file: LOAD, from: "boxes.slice(from)", to: "boxes", expect: "what an automation does next" },
  { name: "the page without its switch", file: PAGE, from: 'if (!(await isFeatureOn("waiting-list", user))) notFound();', to: "", expect: "the same switch" },
  { name: "a zero beside Settings", file: NUMBER, from: "if (!count) return null;", to: "", expect: "none when nothing waits" },
  { name: "asked on every page", file: NUMBER, from: "if (Date.now() - asked.current > AGAIN_MS) ask();", to: "ask();", expect: "it is not asked on every page" },
  { name: "the number stays as it was", file: SHOWN, from: "window.dispatchEvent(new Event(WAITING_CHANGED));", to: "", expect: "it is not asked on every page" },
  { name: "gone is a failure", file: SHOWN, from: 'left ? t("gone") : t("failed")', to: 't("failed")', expect: "after every answer the list is read again" },
  { name: "done, when it stopped halfway", file: SHOWN, from: 'd.status === "failed") addToast(t("said.runFailed"), "error")', to: 'd.status === "failed") addToast(t("said.run"), "success")', expect: "an automation that stopped after the yes" },
  { name: "two answers at once", file: SHOWN, from: "if (!ask || busy) return;", to: "if (!ask) return;", expect: "one answer at a time" },
  { name: "the list changes something", file: ROUTE, from: "export async function GET()", to: "export async function POST()", expect: "this list decides nothing itself" },
];

runMutations({ name: "waiting", gate: "scripts/tests/waiting.test.mjs", targets: [LIST, LOAD, PAGE, SHOWN, NUMBER, ROUTE], mutants: MUTANTS });
