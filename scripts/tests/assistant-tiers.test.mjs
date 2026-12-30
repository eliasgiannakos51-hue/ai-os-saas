/*
 * THE ASSISTANT'S THREE TIERS — src/lib/assistant/tiers.ts (the owner,
 * 2026-12-30: Basic/Premium/Ultimate; a lower tier HIDES the makers it does
 * not include). Pure, so it runs through the strict loader.
 *
 * Run: node scripts/tests/assistant-tiers.test.mjs
 */
import { loadTs } from "./load-ts.mjs";

const T = await loadTs("src/lib/assistant/tiers.ts");

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
}

const ALL = ["image", "editing", "video", "slides", "document", "research", "audio", "games"];
const seen = (tier) => T.visibleMakers(ALL, tier);

console.log("== plans map to tiers ==");
check("free and starter are Basic", T.assistantTierForPlan("free") === "basic" && T.assistantTierForPlan("starter") === "basic");
check("growth and professional are Premium", T.assistantTierForPlan("growth") === "premium" && T.assistantTierForPlan("professional") === "premium");
check("ultimate and enterprise are Ultimate", T.assistantTierForPlan("ultimate") === "ultimate" && T.assistantTierForPlan("enterprise") === "ultimate");
check("an unknown plan is the lowest (basic)", T.assistantTierForPlan("mystery") === "basic");

console.log("\n== each tier sees more than the one below ==");
const b = seen("basic"), p = seen("premium"), u = seen("ultimate");
check(`Basic sees the three simple makers only (${b.length})`, b.length === 3 && b.includes("image") && b.includes("document") && b.includes("games"), b.join(","));
check(`Premium sees six (${p.length})`, p.length === 6 && p.includes("editing") && p.includes("slides") && p.includes("audio"), p.join(","));
check(`Ultimate sees all eight (${u.length})`, u.length === 8 && u.includes("video") && u.includes("research"), u.join(","));
check("every Basic maker is also in Premium and Ultimate", b.every((k) => p.includes(k) && u.includes(k)));
check("the heavy makers are hidden on Basic", !b.includes("video") && !b.includes("research") && !b.includes("editing"));
check("deep research and produced video are Ultimate-only", !p.includes("research") && !p.includes("video") && u.includes("research") && u.includes("video"));
check("makerVisible agrees with visibleMakers", T.makerVisible("research", "ultimate") === true && T.makerVisible("research", "basic") === false);

console.log(failures.length === 0 ? `\nALL PASS: ${pass} passed, 0 failed` : `\nFAILURES: ${failures.length}\n${failures.join("\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
