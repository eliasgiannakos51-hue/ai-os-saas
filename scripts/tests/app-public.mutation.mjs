#!/usr/bin/env node
/*
 * CAN app-public.test.mjs SEE ONE VISITOR READING ANOTHER'S ROWS, A
 * STRANGER LISTING WHAT ONLY THE OWNER SHOULD SEE, OR AN ADDRESS THAT
 * OUTLIVES ITS SWITCH? Each mutant re-opens one of those doors.
 *
 * Run: node scripts/tests/app-public.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/app-public.test.mjs";
const LIB = "src/lib/apps/app-public.ts";
const SERVER = "src/lib/apps/app-public-server.ts";
const ROUTE = "src/app/api/app/[slug]/records/route.ts";
const PUBLISH = "src/app/api/apps/[id]/publish/route.ts";

const MUTANTS = [
  {
    name: "a customer list of an owner collection is shown to strangers",
    file: LIB,
    from: '  return screen.kind === "form" || collection.visibility === "own";',
    to: "  return true;",
    expect: "a customer LIST of an «owner» collection is never shown: it would be every row anybody wrote",
  },
  {
    name: "an owner screen reaches the public page",
    file: LIB,
    from: '  if (screen.role !== "customer") return false;',
    to: "",
    expect: "no owner screen is shown",
  },
  {
    name: "a list is read across every visitor",
    file: ROUTE,
    from: '    .eq("visitor_id", visitorId)\n    .eq("collection", collection.key)',
    to: '    .eq("collection", collection.key)',
    expect: "a list is bound to the app AND the visitor",
  },
  {
    name: "a delete removes anyone's row",
    file: ROUTE,
    from: '.eq("app_id", app.id).eq("visitor_id", visitorId);',
    to: '.eq("app_id", app.id);',
    expect: "a delete is bound to the app AND the visitor",
  },
  {
    name: "a key from another app opens this one",
    file: SERVER,
    from: '.eq("app_id", app.id).eq("key_hash", hashVisitorKey(key))',
    to: '.eq("key_hash", hashVisitorKey(key))',
    expect: "a key is looked up inside THIS app only",
  },
  {
    name: "the key is stored as it is",
    file: SERVER,
    from: "key_hash: hashVisitorKey(key) })",
    to: "key_hash: key })",
    expect: "only a SHA-256 of the key is written",
  },
  {
    name: "narrowing the switch leaves addresses up",
    file: SERVER,
    from: ' || !(await isFeatureOn("apps-public", owner.user))',
    to: "",
    expect: "both switches are read for the OWNER on every request",
  },
  {
    name: "a visitor writes into an owner-only collection",
    file: ROUTE,
    from: "if (!collection || !visitorMayAdd(app.definition, collection.key)) return",
    to: "if (!collection) return",
    expect: "a row goes only where a customer form points",
  },
  {
    name: "an unapproved plan gets an address",
    file: PUBLISH,
    from: '  if (on && app.status !== "approved") return NextResponse.json({ ok: false, code: "not_approved" }, { status: 409 });',
    to: "",
    expect: "only an approved app gets an address",
  },
];

runMutations({ name: "app-public", gate: GATE, targets: [LIB, SERVER, ROUTE, PUBLISH], mutants: MUTANTS });
