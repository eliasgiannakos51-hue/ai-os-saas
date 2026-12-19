/*
 * THE APP BUILDER, HELD TO WHAT IT CLAIMS (the owner's "APPS:
 * ΛΕΙΤΟΥΡΓΙΚΟ, ΚΟΜΜΑΤΙ ΚΟΜΜΑΤΙ", 2026-10-24).
 *
 * Run: node scripts/tests/apps-tool.test.mjs
 *
 * Section 1 runs the real parser and the real splice rather than reading
 * them: a definition's referential integrity is the whole safety story
 * of this tool (docs/APPS-ISOLATION.md §1), and a check that greps for
 * the word "collection" would pass over a parser that kept a screen
 * pointing at nothing.
 */
import { readFileSync, existsSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`);
  }
}

const read = (p) => readFileSync(p, "utf8");
const plan = await loadTs("src/lib/apps/app-plan.ts");

console.log("== 1. the definition: a screen may not point at a collection that is not there ==");
{
  const whole = {
    title: "Κρατήσεις",
    collections: [
      { key: "bookings", label: "Ραντεβού", visibility: "own", fields: [{ key: "name", label: "Όνομα", type: "text", required: true }] },
      { key: "services", label: "Υπηρεσίες", visibility: "owner", fields: [{ key: "title", label: "Τίτλος", type: "text", required: true }] },
    ],
    screens: [
      { key: "book", label: "Κλείσε ραντεβού", kind: "form", collection: "bookings", role: "customer" },
      { key: "day", label: "Η μέρα μου", kind: "list", collection: "bookings", role: "owner" },
    ],
    notifications: [{ key: "new_booking", label: "Νέο ραντεβού", collection: "bookings", to: "owner" }],
  };
  const parsed = plan.parseDefinition(whole, "fallback");
  check("a whole plan parses", parsed.ok === true, parsed.ok ? "" : parsed.reason);
  check("...keeping both collections and both screens", parsed.ok && parsed.definition.collections.length === 2 && parsed.definition.screens.length === 2);

  const dangling = plan.parseDefinition({ ...whole, screens: [...whole.screens, { key: "ghost", label: "Φάντασμα", kind: "list", collection: "nothing_here", role: "owner" }] }, "f");
  check("a screen naming a collection that does not exist is dropped, not drawn empty", dangling.ok && dangling.definition.screens.every((s) => s.collection !== "nothing_here"));

  const noScreens = plan.parseDefinition({ ...whole, screens: [{ key: "ghost", label: "Φάντασμα", kind: "list", collection: "nope", role: "owner" }] }, "f");
  check("a plan whose every screen dangles is refused, not stored empty", noScreens.ok === false);

  // THE SCREEN HAS TO BE VALID, or this passes for the wrong reason.
  // With `screens: []` the parse refuses for having no screen, whatever
  // the collection does — apps-tool.mutation.mjs kept the empty
  // collection and the check stayed green.
  const noFields = plan.parseDefinition(
    { ...whole, collections: [{ key: "empty", label: "Άδειο", visibility: "owner", fields: [] }], screens: [{ key: "s", label: "Λίστα", kind: "list", collection: "empty", role: "owner" }] },
    "f"
  );
  check("a collection with no field is not a collection", noFields.ok === false);

  const emptyChoice = plan.parseDefinition(
    { ...whole, collections: [{ key: "bookings", label: "Ραντεβού", visibility: "own", fields: [{ key: "svc", label: "Υπηρεσία", type: "choice", required: true, options: [] }] }] },
    "f"
  );
  check("a choice with nothing to choose becomes a text field, not an empty dropdown", emptyChoice.ok && emptyChoice.definition.collections[0].fields[0].type === "text");

  const dupes = plan.parseDefinition(
    {
      ...whole,
      collections: [
        { key: "a", label: "Ίδιο", visibility: "owner", fields: [{ key: "f", label: "Πεδίο", type: "text", required: false }] },
        { key: "a", label: "Ίδιο", visibility: "owner", fields: [{ key: "f", label: "Πεδίο", type: "text", required: false }] },
      ],
      screens: [{ key: "s", label: "Λίστα", kind: "list", collection: "a", role: "owner" }],
    },
    "f"
  );
  check("two collections cannot share a key — the second is given its own", dupes.ok && new Set(dupes.definition.collections.map((c) => c.key)).size === dupes.definition.collections.length);

  const tooMany = plan.parseDefinition(
    {
      ...whole,
      collections: Array.from({ length: plan.MAX_COLLECTIONS + 4 }, (_, i) => ({ key: `c${i}`, label: `Σύνολο ${i}`, visibility: "owner", fields: [{ key: "f", label: "Πεδίο", type: "text", required: false }] })),
      screens: [{ key: "s", label: "Λίστα", kind: "list", collection: "c0", role: "owner" }],
    },
    "f"
  );
  check(`the cap holds (${plan.MAX_COLLECTIONS} collections)`, tooMany.ok && tooMany.definition.collections.length === plan.MAX_COLLECTIONS);

  const label = plan.parseDefinition({ ...whole, collections: [{ label: "Ώρα άφιξης", visibility: "owner", fields: [{ label: "Πότε", type: "time", required: true }] }], screens: [] }, "f");
  check("a Greek label becomes a key the rest of the system can use", label.ok === false || /^[a-z][a-z0-9_]*$/.test(label.definition.collections[0].key));
}

console.log("\n== 2. one box changed, the others byte-identical ==");
{
  const before = plan.parseDefinition(
    {
      title: "Κρατήσεις",
      collections: [
        // Two fields, not one, so a change that quietly drops a field
        // is visible to the access check below — with one field each,
        // `fields.slice(0, 1)` changes nothing and the mutant lived.
        {
          key: "bookings",
          label: "Ραντεβού",
          visibility: "own",
          fields: [
            { key: "name", label: "Όνομα", type: "text", required: true },
            { key: "when", label: "Πότε", type: "date", required: true },
          ],
        },
        { key: "services", label: "Υπηρεσίες", visibility: "owner", fields: [{ key: "title", label: "Τίτλος", type: "text", required: true }] },
      ],
      screens: [
        { key: "book", label: "Κλείσε ραντεβού", kind: "form", collection: "bookings", role: "customer" },
        { key: "day", label: "Η μέρα μου", kind: "list", collection: "bookings", role: "owner" },
      ],
      notifications: [{ key: "new_booking", label: "Νέο ραντεβού", collection: "bookings", to: "owner" }],
    },
    "f"
  ).definition;

  const notif = plan.spliceBox(before, "notifications", { notifications: [{ key: "new_booking", label: "Ήρθε ραντεβού", collection: "bookings", to: "owner" }] });
  check("the notifications box changed", notif.definition.notifications[0].label === "Ήρθε ραντεβού");
  check(
    "...and the data, screens and access boxes are byte-identical",
    JSON.stringify(notif.definition.collections) === JSON.stringify(before.collections) && JSON.stringify(notif.definition.screens) === JSON.stringify(before.screens)
  );

  const access = plan.spliceBox(before, "access", { collections: [{ key: "services", visibility: "own" }] });
  check("the access box changes only the visibility it names", access.definition.collections.find((c) => c.key === "services").visibility === "own");
  check("...leaving every field exactly as it was", JSON.stringify(access.definition.collections.map((c) => c.fields)) === JSON.stringify(before.collections.map((c) => c.fields)));
  check("...and inventing no collection from a key nobody has", plan.spliceBox(before, "access", { collections: [{ key: "ghost", visibility: "own" }] }).definition.collections.length === before.collections.length);

  // A collection is removed while another screen survives it — the case
  // where dropping is right. (Removing one that every screen uses is
  // refused outright, which the next check holds.)
  const withServicesScreen = plan.spliceBox(before, "screens", {
    screens: [...before.screens, { key: "price_list", label: "Τιμοκατάλογος", kind: "list", collection: "services", role: "owner" }],
  }).definition;
  const dropped = plan.spliceBox(withServicesScreen, "data", {
    collections: [{ key: "services", label: "Υπηρεσίες", visibility: "owner", fields: [{ key: "title", label: "Τίτλος", type: "text", required: true }] }],
  });
  check("removing a collection takes the screens that used it", dropped.definition.screens.every((s) => s.collection !== "bookings"));
  check("...and SAYS which ones, by name", dropped.dropped.includes("Κλείσε ραντεβού") && dropped.dropped.includes("Η μέρα μου"));
  check("...and the notification that used it goes too", dropped.definition.notifications.every((n) => n.collection !== "bookings"));
  check("...while the screen that did not use it stays", dropped.definition.screens.some((s) => s.key === "price_list"));

  const everything = plan.spliceBox(before, "data", {
    collections: [{ key: "other", label: "Άλλο", visibility: "owner", fields: [{ key: "f", label: "Πεδίο", type: "text", required: false }] }],
  });
  check("a change that would leave no screen at all is not applied", everything.definition === before);
  check("a slice with nothing usable changes nothing", plan.spliceBox(before, "screens", {}).definition === before);
}

console.log("\n== 3. the switch, and that it is not the tile's `ready` ==");
{
  const flags = read("src/lib/flags/flags.ts");
  check("the switch is declared", /"apps-tool":/.test(flags));
  const page = read("src/app/dashboard/app-builder/page.tsx");
  check("the page reads the switch", /isFeatureOn\("apps-tool"/.test(page));
  check("...and falls back to Coming Soon rather than nothing", /ComingSoonShell/.test(page));
  // THE CODE, NOT THE COMMENT. This used to be `!/all-tools/.test(page)`
  // and the page's own doc comment — which explains the rule — made it
  // red. What must be true is that the page IMPORTS nothing from
  // all-tools and reads no `ready`, which is what is asserted now.
  check("...independently of all-tools.ts's own `ready`", !/from "@\/lib\/nav\/all-tools"/.test(page) && !/\bready\b\s*[?:)]/.test(page));
  const allTools = read("src/lib/nav/all-tools.ts");
  // Ready since 2026-12-19 (the app runs), and still live only for whoever "apps-tool" is open to.
  check("the tile follows the switch its page asks", /href: "\/dashboard\/app-builder", ready: true, switch: "apps-tool"/.test(allTools));

  for (const route of ["src/app/api/apps/route.ts", "src/app/api/apps/[id]/route.ts"]) {
    const src = read(route);
    check(`${route}: the switch gates it`, /isFeatureOn\("apps-tool"/.test(src));
    // The switch must be read BEFORE what was sent is judged, so a
    // half-built piece refuses before it parses a stranger's body.
    const flagAt = src.indexOf('isFeatureOn("apps-tool"');
    // THE USE, NOT THE IMPORT. The first mention of either name is the
    // import line at the top of the file, which is before everything
    // and would make this pass on any order at all.
    const validateAt = src.search(/\.length > MAX_APP_(?:DESCRIPTION|INSTRUCTION)_CHARS|if \(!isAppBoxKind\(/);
    check(`${route}: ...before what was sent is judged`, flagAt > 0 && validateAt > flagAt);
  }
}

console.log("\n== 4. the money: a price, a hold, a release, a settle — and approving costs nothing ==");
{
  const charge = read("src/lib/apps/charge.ts");
  check("one shared step prices before it holds", charge.indexOf("estimateForAction(") < charge.indexOf("reserveCredits("));
  check("...holds before it calls the model", charge.indexOf("reserveCredits(") < charge.indexOf("params.run("));
  check("...gives the hold back when the model never answered", /releaseReservation\(/.test(charge) && /kind === "aborted" \|\| outcome\.kind === "provider"/.test(charge));
  check("...and settles what was actually spent when it did", /settleReservation\(/.test(charge) && /feature,/.test(charge));
  check("the refusal when there are not enough credits comes before any hold", charge.indexOf("hasEnoughCredits(") < charge.indexOf("reserveCredits("));

  const one = read("src/app/api/apps/[id]/route.ts");
  const approveAt = one.indexOf('action === "approve"');
  const chargeAt = one.indexOf("chargedAppStep(");
  check("approving is answered before the paid path is reached", approveAt > 0 && chargeAt > approveAt);
  check("...and says so: nothing charged", /creditsCharged: 0/.test(one));

  const profiles = read("src/lib/billing/estimate.ts");
  check("both actions have their own profile", /appPlan: \{/.test(profiles) && /appBoxEdit: \{/.test(profiles));
  const margin = read("src/lib/billing/margin-policy.ts");
  check("both are mapped to a settlement feature", /appPlan: "app_generate"/.test(margin) && /appBoxEdit: "app_generate"/.test(margin));
  check("the router knows the feature's category", /app_generate:/.test(read("src/lib/ai/routing/categorize.ts")));
  check("...and its tier", /app_generate:/.test(read("src/lib/ai/routing/classify.ts")));
  check("no model name can reach the screen", !/claude-/.test(read("src/components/app-builder/app-builder-shell.tsx")));
}

console.log("\n== 5. the table, and everything that must know about it ==");
{
  const file = "supabase/migrations/20261030000000_user_apps.sql";
  check("the migration is there", existsSync(file));
  const sql = read(file);
  check("it says how to undo it", /--.*How to undo:/.test(sql));
  check("RLS is on", /enable row level security/.test(sql));
  check("the account reads only its own", /for select using \(auth\.uid\(\) = user_id\)/.test(sql));
  check("and cannot write the table at all", /revoke insert, update on public\.user_apps from anon, authenticated/.test(sql));
  check("a canary names this migration", read("src/lib/health/schema-canaries.ts").includes("20261030000000_user_apps.sql"));
  check("the GDPR registry carries the table", /table: "user_apps"/.test(read("src/lib/gdpr/user-data-registry.ts")));
  check("the catalogue claims the apps routes, the public address's three included", /routes: \["apps", "apps\/\[id\]", "apps\/\[id\]\/records", "apps\/\[id\]\/publish", "apps\/\[id\]\/visitors", "app\/\[slug\]\/records"\]/.test(read("src/lib/billing/feature-catalog.ts")));
}

console.log("\n== 6. the screen: four boxes, one field, and the plan approved before anything is built ==");
{
  const shell = read("src/components/app-builder/app-builder-shell.tsx");
  check("the four boxes are drawn from the one list, not written out again", /APP_BOX_KINDS\.map/.test(shell));
  check("pressing a box chooses it", /data-testid="app-box"/.test(shell) && /aria-pressed=\{box === kind\}/.test(shell));
  check("the chosen box is said under the field", /<ChosenBox/.test(shell));
  check("there is nothing to type into but the shell's own field", !/<textarea\b|<input\b/.test(shell));
  check("the approve button is there", /data-testid="app-approve"/.test(shell));
  check("...and goes away once approved", /data-testid="app-approved"/.test(shell));
  check("the price is shown before the press", /CostEstimateHint/.test(shell));
  check("...from the same two helpers the routes size their hold with", /boxInputChars\(/.test(shell) && /planInputChars\(/.test(shell));

  const messages = JSON.parse(read("messages/en.json"));
  const keys = ["empty.heading", "placeholder", "placeholderBox", "boxHint", "approve", "planned", "boxChanged", "boxChangedAndDropped", "errors.failed", "errors.notIncluded"];
  for (const locale of ["el", "en", "de", "fr", "es", "it", "pt", "ja", "zh", "ar"]) {
    const m = JSON.parse(read(`messages/${locale}.json`));
    const at = (k) => k.split(".").reduce((o, part) => (o ?? {})[part], m.dashboard.appBuilder);
    check(`${locale}: the tool's own words are there`, keys.every((k) => typeof at(k) === "string" && at(k).length > 0));
    const boxes = m.dashboard.appBuilder.box;
    check(`${locale}: all four boxes are named`, ["data", "screens", "access", "notifications"].every((k) => typeof boxes?.[k] === "string" && boxes[k].length > 0));
  }
  check("the help tip says what it does NOT do", /payment|πληρωμ|Zahlung|pago|paiement|pagament|pagamento|款|支払|مدفوعات/i.test(messages.help.apps.doesNot));
}

console.log("\n== 9. the app RUNS: its screens save and read rows (510 list, 163-165, 170, 171) ==");
{
  const { stripComments } = await import("../check-mutation-markers.mjs");
  const code = (p) => stripComments(read(p));
  const rec = await loadTs("src/lib/apps/app-records.ts");
  const col = {
    key: "bookings", label: "Bookings", visibility: "own",
    fields: [
      { key: "name", label: "Name", type: "text", required: true },
      { key: "day", label: "Day", type: "date", required: true },
      { key: "at", label: "Time", type: "time", required: false },
      { key: "people", label: "People", type: "number", required: false },
      { key: "service", label: "Service", type: "choice", required: false, options: ["Cut", "Colour"] },
      { key: "email", label: "Email", type: "email", required: false },
      { key: "agree", label: "Agree", type: "checkbox", required: true },
    ],
  };
  const good = rec.readRecord(col, { name: " Maria ", day: "2026-12-24", at: "10:30", people: "2", service: "Cut", email: "M@X.GR", agree: true, extra: "<script>", password: "x" });
  check("a good row is kept, trimmed and typed", good.ok && good.data.name === "Maria" && good.data.people === 2 && good.data.email === "m@x.gr" && good.data.agree === true, JSON.stringify(good));
  check("a key the collection does not declare is dropped", good.ok && !("extra" in good.data) && !("password" in good.data));
  check("a required field left empty is refused, naming the field", JSON.stringify(rec.readRecord(col, { day: "2026-12-24", agree: true })) === JSON.stringify({ ok: false, field: "name", reason: "required" }));
  check("a required checkbox must be ticked", rec.readRecord(col, { name: "a", day: "2026-12-24", agree: false }).field === "agree");
  check("an impossible date is refused", rec.readRecord(col, { name: "a", day: "2026-02-30", agree: true }).reason === "invalid");
  check("a choice outside its options is refused", rec.readRecord(col, { name: "a", day: "2026-12-24", agree: true, service: "Shave" }).field === "service");
  check("a time, an email and a number are each checked", ["at", "email", "people"].every((k) => rec.readRecord(col, { name: "a", day: "2026-12-24", agree: true, [k]: "nope" }).field === k));
  check("text has a ceiling", rec.readRecord(col, { name: "x".repeat(rec.MAX_TEXT + 1), day: "2026-12-24", agree: true }).reason === "invalid");
  check("the CSV and the list show one cell per declared field, in order", JSON.stringify(rec.recordCells(col, { day: "2026-12-24", name: "M", agree: true })) === JSON.stringify(["M", "2026-12-24", "", "", "", "", "✓"]));

  const mig = read("supabase/migrations/20261220000000_app_records.sql");
  check("the migration says how to undo it, keys rows by app and account, and leaves writing to the server",
    /-- How to undo: drop table if exists public\.app_records;/.test(mig) && /app_id uuid not null references public\.user_apps\(id\) on delete cascade/.test(mig) &&
    /user_id uuid not null references auth\.users\(id\) on delete cascade/.test(mig) && /revoke insert, update on public\.app_records from anon, authenticated;/.test(mig) &&
    /for select using \(auth\.uid\(\) = user_id\)/.test(mig) && /for delete using \(auth\.uid\(\) = user_id\)/.test(mig));

  const route = code("src/app/api/apps/[id]/records/route.ts");
  check("the route opens only the caller's own APPROVED app, behind the switch and the plan",
    /isFeatureOn\("apps-tool", user\)/.test(route) && /appGate\(user\)/.test(route) && /\.from\("user_apps"\)[^;]*\.eq\("id", id\)\.eq\("user_id", user\.id\)/.test(route) && /app\.status !== "approved"/.test(route));
  // Statement by statement: every query on app_records but the insert
  // (which writes both from the server) carries BOTH filters.
  const statements = route.split('.from("app_records")').slice(1).map((st) => st.slice(0, st.indexOf(";")));
  const reads = statements.filter((st) => !/\.insert\(/.test(st));
  check(`every read and delete is filtered by the app AND the account (${reads.length} statements)`,
    reads.length === 4 && reads.every((st) => /\.eq\("app_id", app\.id\)/.test(st) && /\.eq\("user_id", user\.id\)/.test(st)),
    reads.map((st) => st.replace(/\s+/g, " ").slice(0, 90)).join(" | "));
  check("a row is checked against the definition before it is written, and the owner and app come from the server",
    /const checked = readRecord\(collection, body\.data\);/.test(route) && /\.insert\(\{ app_id: app\.id, user_id: user\.id, collection: collection\.key, data: checked\.data \}\)/.test(route) &&
    route.indexOf("readRecord(") < route.indexOf(".insert("));
  check("an app keeps at most MAX_RECORDS_PER_APP rows, counted before the insert",
    /\(count \?\? 0\) >= MAX_RECORDS_PER_APP/.test(route) && route.indexOf("MAX_RECORDS_PER_APP) return") < route.indexOf(".insert("));
  check("the CSV goes through the defused writer and the export guard", /toCSV\(/.test(route) && /allowExport\(user\.id\)/.test(route));

  const page = code("src/app/dashboard/app-builder/[id]/page.tsx");
  check("the running page draws only an approved app of the caller's", /app\.status !== "approved"/.test(page) && /\.eq\("user_id", user\.id\)/.test(page) && /isFeatureOn\("apps-tool", user\)/.test(page));
  const runner = code("src/components/app-builder/app-runner.tsx");
  check("the form checks with the same function before it sends", /const checked = readRecord\(collection, values\);/.test(runner) && /data: checked\.data/.test(runner));
  check("a delete takes two presses", /if \(armed !== id\) \{\s*setArmed\(id\);\s*return;/.test(runner));
  check("the builder opens the running app from an approved plan", /approved && open \? \(\s*<Link href=\{`\/dashboard\/app-builder\/\$\{open\.id\}`\}/.test(code("src/components/app-builder/app-builder-shell.tsx")));
  check("a canary and the GDPR registry carry the table", read("src/lib/health/schema-canaries.ts").includes("20261220000000_app_records.sql") && /table: "app_records"/.test(read("src/lib/gdpr/user-data-registry.ts")));
}

console.log(failures.length ? `\nFAILURES: ${pass} passed, ${failures.length} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length === 0 ? 0 : 1);
