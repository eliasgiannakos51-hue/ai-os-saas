#!/usr/bin/env node
/*
 * CAN THE GATE OF «ΔΕΝ ΜΟΥ ΚΑΝΕΙ» SEE CREDITS GIVEN AWAY, OR A CHARGE NOBODY CAN NAME?
 *
 * Run: node scripts/tests/fair-credits.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const R = "src/lib/billing/returns.ts", ROUTE = "src/app/api/credits/returns/route.ts", PAGE = "src/app/dashboard/usage/page.tsx", CTX = "src/components/credits/credits-context.tsx", ASK = "src/components/credits/not-right.tsx", TOAST = "src/components/toast/toast-context.tsx";

const MUTANTS = [
  { name: "half the plan goes back", file: R, from: "RETURN_SHARE = 0.1;", to: "RETURN_SHARE = 0.5;", expect: "a tenth of the plan" },
  { name: "a fraction of a credit goes back", file: R, from: "Math.floor(Math.max(0, monthlyCredits) * RETURN_SHARE)", to: "Math.max(0, monthlyCredits) * RETURN_SHARE", expect: "a tenth of the plan" },
  { name: "an hour to change one's mind", file: R, from: "RETURN_MINUTES = 10;", to: "RETURN_MINUTES = 60;", expect: "ten minutes, three in ten" },
  { name: "a reason the database does not take", file: R, from: '"ugly", "other"] as const', to: '"ugly", "other", "boring"] as const', expect: "the reasons are the ones the database takes" },
  { name: "the charge is looked for by other words", file: R, from: 'WORK_CHARGE = "AI usage (settled at real cost)"', to: 'WORK_CHARGE = "AI usage"', expect: "the one settle_reservation writes" },
  { name: "the account says how much it may take", file: ROUTE, from: "p_month_cap: returnCap(monthly)", to: "p_month_cap: Number((body as { cap?: unknown }).cap ?? returnCap(monthly))", expect: "the limits go to the database" },
  { name: "before the migration it says that it failed", file: ROUTE, from: 'error?.code === "PGRST202" || ', to: "", expect: "before the migration it says so" },
  { name: "sites are nobody's", file: R, from: '  [/^website_/, "site"], ', to: "  ", expect: "each belongs to a tool" },
  { name: "a tool nobody has named", file: R, from: '[/^sheet_/, "sheets"]', to: '[/^sheet_/, "tables"]', expect: "each tool has its name in ten languages" },
  { name: "a translated document is Document's", file: R, from: "[/^(?:document_translate|text_translate|translate)/, \"translate\"], ", to: "", expect: "a translated document is Translate's" },
  { name: "the least first", file: R, from: "b.credits - a.credits ||", to: "a.credits - b.credits ||", expect: "by tool, the most first" },
  { name: "a day is London's", file: R, from: 'new Intl.DateTimeFormat("en-CA", { timeZone: timezone,', to: 'new Intl.DateTimeFormat("en-CA", { timeZone: "UTC",', expect: "by day where the person is" },
  { name: "whoever gives back once is named to the owner", file: R, from: "times >= 5 &&", to: "times >= 1 &&", expect: "who gives back most" },
  { name: "receipts pile up over the answer", file: TOAST, from: "current.filter((t) => !about || t.about !== about)", to: "current", expect: "what is left is said once" },
  { name: "one receipt of them stands beside the newest", file: CTX, from: '"success", undefined, BALANCE);', to: '"success");', expect: "what is left is said once" },
  { name: "it is offered to nobody", file: CTX, from: 'addToast(said, "success", charge ?', to: 'addToast(said, "success", false ?', expect: "beside what was spent" },
  { name: "half the tools never say what they cost", file: CTX, from: "readUsageReceipt(payload) ?? (returns ? readPlainCharge(payload) : null)", to: "readUsageReceipt(payload)", expect: "a route that answers only how many" },
  { name: "a tool that only refreshes is never heard", file: CTX, from: "if (returns && before !== null && now !== null && now < before) void say(before - now, now);", to: "", expect: "a tool that only asks for its balance" },
  { name: "the same charge is said twice", file: CTX, from: "remaining = await read();", to: "remaining = await refresh();", expect: "a tool that only asks for its balance" },
  { name: "it is offered with the switch closed", file: CTX, from: 'const charge = returns ? await fetch("/api/credits/returns")', to: 'const charge = true ? await fetch("/api/credits/returns")', expect: "beside what was spent" },
  { name: "it goes back without a reason", file: ASK, from: "disabled={!reason || busy}", to: "disabled={busy}", expect: "nothing goes back without a reason" },
  { name: "too late and too much are one thing", file: ASK, from: 'code === "late" ? t("late") : ', to: "", expect: "each answer of the database has its own words" },
  { name: "the page counts purchases among what was spent", file: PAGE, from: '.eq("user_id", user.id).eq("description", WORK_CHARGE)', to: '.eq("user_id", user.id)', expect: "the page reads the ledger" },
  { name: "the page is there with the switch closed", file: PAGE, from: '  if (!(await isFeatureOn("fair-credits", user))) notFound();\n', to: "", expect: "closed, there is no page" },
  { name: "the message is gone before it is read", file: TOAST, from: "action ? ACTION_DURATION_MS : VISIBLE_DURATION_MS", to: "VISIBLE_DURATION_MS", expect: "stays long enough" },
  { name: "a charge that no price named", file: "src/app/api/transitions/detect/route.ts", from: "const bypassCredits = unlimited || onUs;", to: "const bypassCredits = unlimited;", expect: "is on us, where the switch is open" },
  { name: "on us without an end", file: "src/app/api/transitions/detect/route.ts", from: "if (onUs && !(await", to: "if (false && !(await", expect: "so many a day" },
];
runMutations({ name: "fair-credits", gate: "scripts/tests/fair-credits.test.mjs", targets: [...new Set(MUTANTS.map((m) => m.file))], mutants: MUTANTS });
