/*
 * «ΦΤΙΑΞΕ SITE ΓΙΑ ΤΟ CAMPING ΜΟΥ, ΜΕ ΕΙΚΟΝΕΣ, ΚΑΙ POSTS», ΕΓΚΡΙΝΩ ΤΟ ΠΛΑΝΟ,
 * ΚΑΙ ΠΑΙΡΝΩ ΚΑΙ ΤΑ ΤΡΙΑ ΣΕ ΕΝΑ ΕΡΓΟ, ΜΕ ΙΔΙΑ ΧΡΩΜΑΤΑ (MASTER 6.1, 6.3;
 * MASTER 16 package 36), for everybody since 2026-10-23 (no switch).
 *
 * What this holds, against the code rather than its comments:
 *
 *   1. THE PLAN: the ten sentences of 6.3 — the three the tools here can
 *      make are planned, in order; the seven that need video, translation,
 *      a game or meetings start nothing and say what is missing.
 *   2. THE PRICE: every step priced by the estimate its own route holds.
 *   3. THE COLOUR: the site and the pictures get the same one, in the
 *      words each of them reads.
 *   4. THE ROUTES: signed in, the switch, the plan made again on the
 *      server, a project under the plan's cap, a step's row read back as
 *      the person's own before it goes in the project, a step claimed once.
 *   4b. WHAT THIS PERSON CAN RUN: for every plan and for the owner, a step
 *      is in the plan exactly when its own route would let it start — so
 *      a Free account is offered the analysis and nothing it would be
 *      refused; a deck from a research only behind its own switch.
 *   5. THE PROJECT: it can hold what a flow makes, and opens each one.
 *   6. THE DATABASE and THE WORDS.
 *
 * The screen in a browser: flows.prodtest.mjs.
 *
 * Run: node scripts/tests/flows.test.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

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
const code = (p) => stripComments(readFileSync(p, "utf8"));

const plan = await loadTs("src/lib/flows/plan.ts");
const brief = await loadTs("src/lib/flows/brief.ts");
const pricing = await loadTs("src/lib/flows/flow-pricing.ts");
const estimate = await loadTs("src/lib/billing/estimate.ts");
const config = await loadTs("src/lib/billing/pricing-config.ts");
const plans = await loadTs("src/lib/billing/plans.ts");
const formula = await loadTs("src/lib/billing/credit-formula.ts");

console.log("flows");

// ---------------------------------------------------------------------
console.log("\n== 1. the plan ==");
// ---------------------------------------------------------------------
const shape = (s) => plan.planFlow(s).steps.map((x) => (x.after.length ? `${x.kind}<${x.after.join("+")}` : x.kind)).join(",");
check("6.3 #1: a research, and the deck made from it after", shape("Κάνε έρευνα για τα camping στις Κυκλάδες και φτιάξε παρουσίαση.") === "research,slides<research");
check("6.3 #2: a site, pictures and posts, side by side", shape("Φτιάξε site για το camping μου, με εικόνες, και posts για να το ανακοινώσω.") === "site,images,posts");
check("6.3 #3: a file's analysis", shape("Πάρε αυτό το αρχείο πωλήσεων και γράψε αναφορά με γραφήματα.") === "analysis");
check("...and in English", shape("Make a website for my campsite with pictures and posts to announce it") === "site,images,posts" && shape("Research campsites in the Cyclades and make a presentation") === "research,slides<research");
const NOT_YET = [
  ["Από τη χθεσινή συνάντηση, βγάλε τις ενέργειες, βάλ' τες στους στόχους μου και θύμιζέ μου κάθε Δευτέρα.", "meeting"],
  ["Φτιάξε βίντεο 30 δευτερολέπτων για το site μου και βάλ' το στην αρχική του.", "video"],
  ["Από αυτά τα πέντε βίντεο και αυτό το τραγούδι, φτιάξε ένα TikTok 20 δευτερολέπτων.", "video"],
  ["Πάρε αυτό το βίντεο 10 λεπτών και βγάλε τα τρία καλύτερα σύντομα, με υπότιτλους.", "video"],
  ["Κάνε την παρουσίασή μου βίντεο με αφήγηση.", "video"],
  ["Μετάφρασε το site και την παρουσίαση στα αγγλικά.", "translation"],
  ["Φτιάξε μικρό παιχνίδι με το λογότυπό μου και βάλ' το στο site.", "game"],
];
for (const [said, missing] of NOT_YET) {
  const p = plan.planFlow(said);
  check(`6.3, needs ${missing}: nothing starts, and it says what is missing — «${said.slice(0, 40)}…»`, p.steps.length === 0 && p.notYet.includes(missing), JSON.stringify(p));
}
check("a sentence naming no tool is no plan", plan.planFlow("καλημέρα").steps.length === 0 && plan.planFlow("καλημέρα").notYet.length === 0);
const p2 = plan.planFlow("Κάνε έρευνα και φτιάξε παρουσίαση");
check("a step starts only once what it waits for is done", plan.readySteps(p2, new Set(), new Set()).map((s) => s.id).join() === "research" && plan.readySteps(p2, new Set(["research"]), new Set(["research"])).map((s) => s.id).join() === "slides");
const cut = plan.withoutUnavailable(plan.planFlow("Φτιάξε site, εικόνες και posts"), (s) => s.kind !== "images");
check("a step this person cannot use is taken out before the price, and named", cut.steps.map((s) => s.kind).join() === "site,posts" && cut.unavailable.join() === "images");
const chain = plan.withoutUnavailable(p2, (s) => s.kind !== "research");
check("...and a step that waits for it goes with it", chain.steps.length === 0 && chain.unavailable.join() === "research,slides");
check("a stored plan is read defensively", plan.readPlan({ steps: [{ kind: "site" }, { kind: "site" }, { kind: "hack" }, { kind: "slides", after: ["research", "slides"] }], notYet: ["video", "x"] }).steps.map((s) => `${s.kind}:${s.after.join("+")}`).join() === "site:,slides:" && plan.readPlan(null).steps.length === 0);
const states = { site: { status: "done", row: "r1" }, images: { status: "failed", error: "no_credits" } };
const three = plan.planFlow("Φτιάξε site, εικόνες και posts");
check("a flow runs until every step is finished, and is done only if every one is",
  plan.flowStatus(three, states) === "running" && plan.flowStatus(three, { ...states, posts: { status: "done", row: "r2" } }) === "failed" && plan.flowStatus(three, { site: states.site, images: { status: "done", row: "r3" }, posts: { status: "done", row: "r2" } }) === "done");
check("a stored step state is read defensively", JSON.stringify(plan.readStepStates({ site: { status: "done", row: "r1", x: 1 }, posts: { status: "nope" }, evil: { status: "done" } }, three)) === JSON.stringify({ site: { status: "done", row: "r1" } }));
check("each step's result is the tool's own table", plan.STEP_TABLE.site === "user_websites" && plan.STEP_TABLE.images === "generated_images" && plan.STEP_TABLE.posts === "generated_posts" && plan.STEP_TABLE.research === "research_reports" && plan.STEP_TABLE.slides === "ai_presentations" && plan.STEP_TABLE.analysis === "data_analyses");
check("the project is named by the sentence, short", plan.projectNameFor("  Φτιάξε   site ").length <= 60 && plan.projectNameFor("x".repeat(200)).length <= 60);

// ---------------------------------------------------------------------
console.log("\n== 2. the price ==");
// ---------------------------------------------------------------------
const cfg = config.resolvePricingConfig();
const growth = plans.PLANS.find((p) => p.slug === "growth");
const prices = pricing.flowPrices(growth, null, 1500, cfg);
const credit = formula.effectiveCreditPriceEurForAccount(growth, null, cfg);
const held = (profile, params) => estimate.estimateForAction(profile, { ...params, planSlug: "growth" }, cfg, credit).reserveCredits;
check("the site at the Site's own hold", prices.site === held("websiteGenerate", { model: "claude-sonnet-4-6", inputChars: 1500, imageCount: 0 }) && prices.site > 0);
check("every step costs something, and a research costs its plan and its run", ["site", "images", "posts", "research", "slides", "slidesFromResearch"].every((k) => prices[k] > 0) && prices.research > held("deepResearch", { model: "claude-sonnet-4-6", inputChars: 1500, expectedWebSearches: 0 }));
check("a deck made from a research is priced on the report, not on the sentence", prices.slidesFromResearch > prices.slides);
check("the total is the sum of the steps, the deck after a research at its own price",
  pricing.flowTotal(p2.steps, prices) === prices.research + prices.slidesFromResearch && pricing.flowTotal(three.steps, prices) === prices.site + prices.images + prices.posts);
const fp = code("src/lib/flows/flow-pricing.ts");
for (const [route, profile, model] of [
  ["src/app/api/websites/generate/route.ts", "websiteGenerate", "WEBSITE_MODEL"],
  ["src/app/api/posts/generate/route.ts", "postsGenerate", "POSTS_MODEL"],
  ["src/app/api/presentations/generate/route.ts", "presentationGenerate", "PRESENTATION_MODEL"],
  ["src/app/api/research/route.ts", "deepResearch", "RESEARCH_MODEL"],
]) {
  check(`${profile}: the same profile the route holds with`, code(route).includes(`"${profile}"`) && fp.includes(`"${profile}"`) && code(route).includes(model));
}
check("the pictures at the Image tool's own price", /images: imagePrices\(plan, purchasedPackPriceEur, config\)\.variants/.test(fp));
const priceRoute = code("src/app/api/data-analysis/[id]/price/route.ts");
const analyseRoute = code("src/app/api/data-analysis/[id]/analyse/route.ts");
const estimateArgs = (src) => (src.match(/estimateForAction\(\s*"dataAnalyse",\s*\{([^}]*)\}/) ?? [])[1]?.replace(/\s+/g, " ").replace("MODEL", "ANALYSIS_MODEL").replace("ANALYSIS_ANALYSIS_MODEL", "ANALYSIS_MODEL");
check("an analysis is quoted by the analyse route's own estimate, argument for argument", estimateArgs(priceRoute) && estimateArgs(priceRoute) === estimateArgs(analyseRoute) && /const MODEL = ANALYSIS_MODEL;/.test(analyseRoute), `${estimateArgs(priceRoute)} | ${estimateArgs(analyseRoute)}`);
check("...under the person's own row", /\.eq\("id", params\.id\)\s*\.eq\("user_id", user\.id\)\s*\.maybeSingle\(\)/.test(priceRoute));
check("the page prices at the longest sentence a flow takes, so the price shown is never under the price held", /flowPrices\(plan, packPrice, MAX_FLOW_SAID \+ MAX_COLOUR_CHARS\)/.test(code("src/lib/flows/page-data.ts")));

// ---------------------------------------------------------------------
console.log("\n== 3. the colour ==");
// ---------------------------------------------------------------------
const said = "Φτιάξε site για το camping μου";
check("the site gets the colour in its own design form's words", brief.briefFor("site", said, "#2f6b4f").includes("- PRIMARY COLOUR: exactly #2f6b4f") && brief.briefFor("site", said, "#2f6b4f").startsWith(said));
check("...and what the colour adds stays inside the room the price leaves for it", ["site", "images"].every((k) => brief.briefFor(k, said, "#2f6b4f").length - said.length <= brief.MAX_COLOUR_CHARS));
check("...the pictures in a sentence, the same colour", brief.briefFor("images", said, "#2f6b4f").includes("#2f6b4f"));
const LINES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"].map((l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).projects.stage.brandColour);
check("...in the reader's own words, which the pictures keep and show under them, in ten languages", LINES.every((l) => l?.includes("{colour}") && l.length + 10 <= brief.MAX_COLOUR_CHARS) && new Set(LINES).size === 10 && brief.briefFor("images", said, "#2f6b4f", null, "Το χρώμα #2f6b4f.") === `${said}\n\nΤο χρώμα #2f6b4f.` && /briefFor\([^;]*tStage\("brandColour"/.test(readFileSync("src/components/projects/project-flow-field.tsx", "utf8")));
check("...posts and decks get the sentence", brief.briefFor("posts", said, "#2f6b4f") === said && brief.briefFor("slides", said, "#2f6b4f") === said);
check("a colour is a colour or nothing", brief.readColour("#2F6B4F") === "#2f6b4f" && brief.readColour("red") === null && brief.readColour("#2f6b4f;}") === null);
check("the site's memory brief does not override a colour said here", /!\/PRIMARY COLOUR:\/\.test\(description\)/.test(code("src/lib/memory/brand.ts")));

// ---------------------------------------------------------------------
console.log("\n== 4. the routes ==");
// ---------------------------------------------------------------------
const create = code("src/app/api/flows/route.ts");
const steps = code("src/app/api/flows/[id]/steps/route.ts");
for (const [name, src] of [["create", create], ["steps", steps]]) {
  check(`${name}: signs in, and reads no switch`, /if \(!user\) return NextResponse\.json\(\{ ok: false, code: "not_signed_in" \}, \{ status: 401 \}\);/.test(src) && !/isFeatureOn\("flows"/.test(src));
}
check("the plan is made again on the server, from the sentence, without what this person cannot use", /const available = await flowAvailability\(user, await resolveEffectivePlan\(user\)\);\s*const plan = withoutUnavailable\(planFlow\(said, available\), \(step\) => canRun\(available, step\)\);/.test(create) && !/body\.plan|body\.steps/.test(create));
// Projects Κομμάτι 6 (owner's message 2026-10-28) nested the "make a new
// project" branch one level deeper (an else beside the existing-project
// branch below), which only moved its own indentation — 6 spaces before
// `.insert(` became 8.
check("a sentence that needs what does not exist makes no project", create.indexOf("if (plan.steps.length === 0)") < create.indexOf('.from("projects")\n        .insert('));
check("the project under the plan's own cap", /const cap = maxProjectsForPlan\(await resolveEffectivePlanSlug\(user\)\);/.test(create) && /if \(\(count \?\? 0\) >= cap\) return NextResponse\.json\(\{ ok: false, code: "project_limit_reached", limit: cap \}, \{ status: 402 \}\);/.test(create));
check("the flow row through the server, with the person's id", /\.from\("project_flows"\)\s*\.insert\(\{ user_id: user\.id, project_id: project\.id,/.test(create));
check("a step's flow is the person's own", /\.from\("project_flows"\)\s*\.select\("id, project_id, plan, steps, status, updated_at"\)\s*\.eq\("id", params\.id\)\s*\.eq\("user_id", user\.id\)/.test(steps));
check("a step's row is read back, from the step's own table, as the person's own, before it goes in the project",
  /const table = STEP_TABLE\[step\.kind\];/.test(steps) && /\.from\(table\)\.select\("id"\)\.eq\("id", row\)\.eq\("user_id", user\.id\)\.maybeSingle\(\);\s*if \(!made\) return NextResponse\.json\(\{ ok: false, code: "not_yours" \}, \{ status: 404 \}\);/.test(steps) && steps.indexOf("not_yours") < steps.indexOf('from("entity_links").insert('));
check("...into the project once", steps.indexOf('.select("id", { count: "exact", head: true })') < steps.indexOf('from("entity_links").insert(') && /if \(\(count \?\? 0\) === 0\) \{/.test(steps));
check("a step is claimed once, waits for what it needs, and is not reopened", /if \(status === "running" && !row && now\?\.status === "running"\) return "already_running";/.test(steps) && /if \(status === "running" && !step\.after\.every\(\(a\) => states\[a\]\?\.status === "done"\)\) return "waiting";/.test(steps) && /if \(now\?\.status === "done"\) return "already_done";/.test(steps));
check("two steps finishing together lose neither", /\.eq\("updated_at", current\.updated_at\)/.test(steps) && /const late = attempt > 0 \? refusal\(before\) : null;/.test(steps));
check("the creating route is bounded", /checkRateLimit\(\{ scope: "flow_create", identifier: user\.id,/.test(create));

// Projects Κομμάτι 6 ("κάτω πεδίο που φτιάχνει μέσα στο project") — a
// SECOND way into this same route: a projectId that resolves joins that
// project instead of making a new one, and one that does not resolve
// refuses outright rather than silently falling back to "make a new
// project", which the field drawn on an open project should never do.
check("an existing project resolves through the SAME ownedProjectId every other creation route uses", /const existingProjectId = requestedProjectId \? await ownedProjectId\(supabase, requestedProjectId\) : null;/.test(create));
check("...and a requested id that does not resolve refuses, before the rate limit and before a new project could be made",
  create.indexOf('if (requestedProjectId && !existingProjectId) return NextResponse.json({ ok: false, code: "no_such_project" }, { status: 404 });') <
  create.indexOf('checkRateLimit({ scope: "flow_create"'));
check("...and when it DOES resolve, no new project is made and no cap is spent", /if \(existingProjectId\) \{[\s\S]{0,500}project = existing;\s*\} else \{/.test(create));
const run = code("src/lib/flows/run-step.ts");
check("each step is its own tool's request", ['startSiteGeneration(', '"/api/images/generate"', '"/api/posts/generate"', '"/api/research"', '"/api/presentations/generate"', '"/api/data-analysis/upload"'].every((s) => run.includes(s)) && !/\.from\(|createAdminClient|reserveCredits/.test(run));
// A SITE REFUSED FOR CREDITS SAYS SO (docs/BUGS.md 36.4): the refusal's
// status and route code go through the same codeOf as every other step,
// and only what it does not name stays "refused".
check("a site refused for credits is no_credits, like every other step",
  /function siteRefusal\(start: \{ error: \{ status: number \}; code: string \| null \}\): string \{\s*const said = codeOf\(start\.error\.status, \{ code: start\.code === "insufficientCredits" \? "insufficient_credits" : start\.code \}\);\s*return said === "failed" \? "refused" : said;\s*\}/.test(run) &&
    /error: start\.kind === "refused" \? siteRefusal\(start\) : "failed"/.test(run) &&
    /if \(status === 402 \|\| data\?\.error === "insufficient_credits" \|\| data\?\.code === "insufficient_credits"\) return "no_credits";/.test(run));
check("a deck after a research is made from it", /\.\.\.\(input\.researchId \? \{ researchId: input\.researchId \} : \{\}\)/.test(run));
const shell = code("src/components/flows/flow-shell.tsx");
check("nothing starts before «Έγκριση», and a large total asks again", /onApprove=\{\(\) => withConfirm\(totalOf\(draft\), \(\) => void approve\(id\)\)\}/.test(shell) && /async function approve\([\s\S]*?fetch\("\/api\/flows"[\s\S]*?if \(!response\.ok \|\| !data\?\.ok\) \{[\s\S]*?return;[\s\S]*?advance\(flow\.id/.test(shell));
check("a step that ends is seen by the next at once, so what waited for it starts", /flowsRef\.current = \{ \.\.\.flowsRef\.current, \[flowId\]: \{ \.\.\.flow, states \} \};\s*setFlows\(flowsRef\.current\);/.test(shell) && /finally \{\s*runningHere\.current\.delete\(key\);\s*if \(mounted\.current\) advance\(flowId\);/.test(shell));
check("a site or research left running is followed, not started again", /if \(state\?\.status === "running" && state\.row && \(step\.kind === "site" \|\| step\.kind === "research"\)\) void runOne\(flow\.id, step\.id, state\.row, true\);/.test(shell));

// ---------------------------------------------------------------------
console.log("\n== 4b. what this person can run ==");
// ---------------------------------------------------------------------
// The step's own route, read for the capability its gate refuses on, and
// the same question asked of every plan, as the owner and not: a step is
// offered exactly when its route would let it start.
const includes = await loadTs("src/lib/flows/plan-includes.ts");
const capGate = await loadTs("src/lib/billing/capability-gate.ts");
const limits = await loadTs("src/lib/files/limits.ts");
const GATED = { site: "src/app/api/websites/generate/route.ts", posts: "src/app/api/posts/generate/route.ts", slides: "src/app/api/presentations/generate/route.ts" };
const routeCapability = (file) => (code(file).match(/accountHasCapability\(\s*[^,()]*(?:\([^()]*\))?[^,()]*,\s*"(\w+)",\s*isAdminEmail\(user\.email\)\s*\)/) ?? [])[1] ?? null;
for (const [kind, file] of Object.entries(GATED)) {
  check(`${kind}: the step names the capability its route refuses on (${routeCapability(file)})`, routeCapability(file) !== null && includes.STEP_CAPABILITY[kind] === routeCapability(file), `${includes.STEP_CAPABILITY[kind]} vs ${routeCapability(file)}`);
}
const researchRoute = code("src/app/api/research/route.ts");
check("research: the route refuses where the plan's monthly runs are none",
  /const monthlyCap = isAdmin \? Number\.POSITIVE_INFINITY : maxResearchRunsForPlan\(planSlug\);\s*if \(monthlyCap <= 0\) \{\s*return NextResponse\.json\(/.test(researchRoute));
const disagree = [];
for (const { slug } of plans.PLANS) {
  for (const owner of [false, true]) {
    const got = includes.planIncludes(slug, owner);
    for (const [kind, file] of Object.entries(GATED)) {
      if (got[kind] !== capGate.accountHasCapability(slug, routeCapability(file), owner)) disagree.push(`${slug}${owner ? "+owner" : ""}:${kind}`);
    }
    if (got.research !== !((owner ? Number.POSITIVE_INFINITY : limits.maxResearchRunsForPlan(slug)) <= 0)) disagree.push(`${slug}${owner ? "+owner" : ""}:research`);
    if (got.analysis !== true) disagree.push(`${slug}:analysis`);
  }
}
check(`for every plan (${plans.PLANS.length}), and for the owner, a step is in the plan exactly when its own route lets it start`, plans.PLANS.length >= 6 && disagree.length === 0, disagree.join(", "));
check("Free is offered the analysis, and none of what it would be refused",
  JSON.stringify(includes.planIncludes("free", false)) === JSON.stringify({ research: false, site: false, posts: false, slides: false, analysis: true }), JSON.stringify(includes.planIncludes("free", false)));
const avail = code("src/lib/flows/availability.ts");
check("the screen and the route ask it of this person's own plan", /return \{ \.\.\.planIncludes\(slug, isAdmin\), \.\.\.ofCampaign, images, slidesFromResearch: true \};/.test(avail) && /const slug = plan\?\.slug \?\? "free"/.test(avail) && /const isAdmin = isAdminEmail\(user\.email\);/.test(avail));
check("the pictures: their plan, their provider's key, and no switch", !/image-studio/.test(avail.replace(/\/\*[\s\S]*?\*\//g, "")) && /const images = Boolean\(imageApiKey\(\)\) && \(isAdmin \|\| planMeetsMinimum\(plan\?\.slug \?\? "free", IMAGE_MIN_PLAN\)\);/.test(avail));
const ALL = { research: true, site: true, images: true, posts: true, slides: true, analysis: true };
const deck = plan.planFlow("Κάνε έρευνα για τα camping και φτιάξε παρουσίαση");
const alone = plan.planFlow("Φτιάξε παρουσίαση για το camping μου");
check("a deck made FROM a research is planned only where the deck can be made; a deck alone does not need it",
  plan.withoutUnavailable(deck, (s) => plan.canRun({ ...ALL, slidesFromResearch: false }, s)).unavailable.join() === "slides" &&
  plan.withoutUnavailable(deck, (s) => plan.canRun({ ...ALL, slidesFromResearch: true }, s)).unavailable.length === 0 &&
  plan.withoutUnavailable(alone, (s) => plan.canRun({ ...ALL, slidesFromResearch: false }, s)).steps.map((s) => s.kind).join() === "slides");
check("...and it is open to everybody: no switch in front of the report",
  /slidesFromResearch: true \}/.test(avail) && !/research-slides/.test(avail) &&
  /if \(researchId !== null\) \{\s*const \{ data: report, error: reportError \} = await supabase/.test(code("src/app/api/presentations/generate/route.ts")) &&
  !/research-slides/.test(code("src/app/api/presentations/generate/route.ts")));
const siteRoute = code("src/app/api/websites/generate/route.ts");
check("a site a flow asks for: an account that cannot pay for a pre-check is refused before the paid classifier, not after it",
  /if \(skipClarification && !bypassCredits\) \{\s*const check = await hasEnoughCredits\(user\.id, CREDIT_COSTS\.clarificationCheck, precheckPlan\);\s*if \(!check\.ok\) \{\s*return NextResponse\.json\(/.test(siteRoute) &&
  siteRoute.indexOf("if (skipClarification && !bypassCredits)") > -1 && siteRoute.indexOf("if (skipClarification && !bypassCredits)") < siteRoute.indexOf("classifyWebsiteDescription(apiKey") &&
  /startSiteGeneration\(\{ name: input\.name, description: input\.brief, skipClarification: true \}\)/.test(code("src/lib/flows/run-step.ts")));
check("the screen takes out what cannot run the same way the route does", /const plan = withoutUnavailable\(planFlow\(said, available\), \(step\) => canRun\(available, step\)\);/.test(code("src/components/flows/flow-shell.tsx")));

// ---------------------------------------------------------------------
console.log("\n== 5. the project ==");
// ---------------------------------------------------------------------
const extras = code("src/lib/projects/linkable-extras.ts");
check("a project can hold what a flow makes", ["user_websites", "generated_images", "research_reports", "data_analyses", "generated_posts", "ai_presentations", "user_documents"].every((t) => extras.includes(`table: "${t}"`)));
check("each thing in a project opens in its tool", /function openHref\(member: ProjectMemberView\)/.test(code("src/components/projects/project-detail.tsx")) && /data-testid="project-member-open"/.test(code("src/components/projects/project-detail.tsx")));
const page = code("src/app/dashboard/projects/page.tsx");
// UNTIL 2026-10-28, THIS CHECKED THE OPPOSITE: that FlowShell mounted
// for everybody, no switch in front of it ("the flows for everybody,
// INSTEAD of the page"). «2. PROJECTS: ΝΕΑ ΟΘΟΝΗ» Κομμάτι 1 replaced
// what this route mounts — asked directly, answered "Αντικαθιστά" —
// with projects-shell.tsx (list left, project right). flow-shell.tsx
// and the planFlow/canRun/availability logic this file's own earlier
// sections test are unchanged and still in the tree, just unmounted
// here; Κομμάτι 6 ("bottom field creates inside project") is a likely
// next home for the one-sentence idea, scoped to a project already
// open rather than asked for again at the top of this page.
check("ProjectsShell for everybody, not FlowShell — this route no longer mounts it",
  // The approved screen is behind "projects-stage", and everybody else has the one of before.
  /<ProjectsShell\b/.test(page) && !/<FlowShell\b/.test(page) && !/isFeatureOn\((?!"projects-stage")/.test(page));

// ---------------------------------------------------------------------
console.log("\n== 6. the database and the words ==");
// ---------------------------------------------------------------------
const sql = readFileSync("supabase/migrations/20261022000000_project_flows.sql", "utf8");
check("project_flows: the owner reads, nobody writes from the browser, gone with its project",
  /alter table public\.project_flows enable row level security;/.test(sql) && /create policy project_flows_select_own on public\.project_flows for select using \(auth\.uid\(\) = user_id\);/.test(sql) && /revoke insert, update, delete on public\.project_flows from authenticated;/.test(sql) && /references public\.projects\(id\) on delete cascade/.test(sql));
check("a colour stored is a colour", /check \(colour is null or colour ~ '\^#\[0-9a-f\]\{6\}\$'\)/.test(sql));
check("the switch is gone (2026-10-23)", !/\n  "flows": "/.test(readFileSync("src/lib/flags/flags.ts", "utf8")));
const used = new Set();
for (const f of ["src/components/flows/flow-shell.tsx", "src/components/flows/flow-plan.tsx"]) {
  for (const m of code(f).matchAll(/\bt\("([a-zA-Z_.0-9]+)"/g)) used.add(m[1]);
}
check(`the keys the screen uses were found (${used.size})`, used.size >= 55);
const get = (o, k) => k.split(".").reduce((v, p) => (v && typeof v === "object" ? v[p] : undefined), o);
const LOCALES = readdirSync("messages").filter((f) => f.endsWith(".json"));
check(`the ten languages (${LOCALES.length})`, LOCALES.length === 10);
for (const file of LOCALES) {
  const m = JSON.parse(readFileSync(`messages/${file}`, "utf8")).dashboard?.flows ?? {};
  const missing = [...used].filter((k) => typeof get(m, k) !== "string" || !get(m, k).trim());
  check(`${file}: every word, the total with its number`, missing.length === 0 && /\{count/.test(m.total ?? "") && /\{names\}/.test(m.notYet ?? ""), missing.join(", "));
}

// ---------------------------------------------------------------------
console.log("\n== 7. SIXTY SENTENCES, TEN LANGUAGES — what the planner can read ==");
// ---------------------------------------------------------------------
// WHAT WAS WRONG. lib/flows/plan.ts named its own cues in Greek and
// English, plus four European words for pictures. Everything else — a
// chart in French, a translation in German, a game in Arabic, a video
// in Japanese — was invisible to it, in a product that ships ten
// languages and whose OTHER reader of the same sentence
// (lib/create-studio/producer-routes.ts) has had all ten since it was
// written.
//
// The two halves are different sizes of wrong. A missed `images` or
// `analysis` loses a step from a plan. A missed NOT_YET word starts a
// flow for something no tool here can make, which the planner's own
// comment says must never happen: «Φτιάξε βίντεο για το site μου»
// names the site because the video goes ON it.
//
// SIX CUES × TEN LANGUAGES, one real sentence each. The phrase table is
// the measurement, the same shape producer-routes.test.mjs §2 uses for
// its thirty. Measured on the table as it stood before this round, by
// running this very section against it: **20 of 60**. After: all 60.
// (An earlier, smaller sweep of this had reported "17 wrong of 30" —
// it was a different and narrower table, and the figure is recorded
// here as superseded rather than quietly dropped.)
const SAYS = [
  // images
  ["en", "make me a few images for the shop", "images"],
  ["el", "φτιάξε μου εικόνες για το μαγαζί", "images"],
  ["es", "hazme unas imágenes para la tienda", "images"],
  ["fr", "créez-moi des illustrations pour la boutique", "images"],
  ["de", "erstelle mir Bilder für den Laden", "images"],
  ["it", "fammi delle immagini per il negozio", "images"],
  ["pt", "faça-me algumas imagens para a loja", "images"],
  ["zh", "帮我做几张图片", "images"],
  ["ja", "お店の画像を作って", "images"],
  ["ar", "اصنع لي صور للمتجر", "images"],
  // analysis
  ["en", "turn this spreadsheet into charts", "analysis"],
  ["el", "βγάλε μου γραφήματα από αυτό", "analysis"],
  ["es", "hazme gráficos con esto", "analysis"],
  ["fr", "fais-moi des graphiques avec ça", "analysis"],
  ["de", "mach mir Diagramme daraus", "analysis"],
  ["it", "fammi dei grafici con questo", "analysis"],
  ["pt", "faça gráficos com isto", "analysis"],
  ["zh", "帮我做个图表", "analysis"],
  ["ja", "これでグラフを作って", "analysis"],
  ["ar", "اعمل لي رسم بياني من هذا", "analysis"],
  // video — NOT YET
  ["en", "make a short video about the shop", "video"],
  ["el", "φτιάξε ένα βίντεο για το μαγαζί", "video"],
  ["es", "haz un vídeo corto de la tienda", "video"],
  ["fr", "fais une vidéo courte de la boutique", "video"],
  ["de", "mach ein kurzes Video vom Laden", "video"],
  ["it", "fai un filmato breve del negozio", "video"],
  ["pt", "faz um vídeo curto da loja", "video"],
  ["zh", "做一个短视频", "video"],
  ["ja", "お店の動画を作って", "video"],
  ["ar", "اصنع فيديو قصير عن المتجر", "video"],
  // translation — NOT YET
  ["en", "translate this into German", "translation"],
  ["el", "μετάφρασέ το στα γερμανικά", "translation"],
  ["es", "tradúcelo al alemán", "translation"],
  ["fr", "traduis-le en allemand", "translation"],
  ["de", "übersetze das ins Englische", "translation"],
  ["it", "traducilo in tedesco", "translation"],
  ["pt", "traduza isto para alemão", "translation"],
  ["zh", "把这个翻译成德语", "translation"],
  ["ja", "これをドイツ語に翻訳して", "translation"],
  ["ar", "ترجمة هذا إلى الألمانية", "translation"],
  // game — NOT YET
  ["en", "build me a small game for the kids", "game"],
  ["el", "φτιάξε μου ένα παιχνίδι για τα παιδιά", "game"],
  ["es", "hazme un juego pequeño", "game"],
  ["fr", "fais-moi un petit jeu", "game"],
  ["de", "bau mir ein kleines Spiel", "game"],
  ["it", "fammi un piccolo gioco", "game"],
  ["pt", "faz-me um jogo pequeno", "game"],
  ["zh", "给我做个小游戏", "game"],
  ["ja", "小さなゲームを作って", "game"],
  ["ar", "اصنع لي لعبة صغيرة", "game"],
  // meeting — NOT YET
  ["en", "set up a meeting with the team", "meeting"],
  ["el", "κανόνισε μια συνάντηση με την ομάδα", "meeting"],
  ["es", "organiza una reunión con el equipo", "meeting"],
  ["fr", "organise une réunion avec l'équipe", "meeting"],
  ["de", "plane eine Besprechung mit dem Team", "meeting"],
  ["it", "organizza una riunione con il team", "meeting"],
  ["pt", "marca uma reunião com a equipa", "meeting"],
  ["zh", "安排一个会议", "meeting"],
  ["ja", "チームとの会議を設定して", "meeting"],
  ["ar", "رتب اجتماع مع الفريق", "meeting"],
];
check(`the table is six cues in ten languages (${SAYS.length})`, SAYS.length === 60,
  "an empty table would make the next check pass on nothing");
const NOT_YET_CUES = new Set(plan.NOT_YET);
const unread = [];
for (const [locale, said, want] of SAYS) {
  const got = plan.planFlow(said);
  const read = NOT_YET_CUES.has(want)
    ? got.notYet.includes(want)
    : got.steps.some((s) => s.kind === want);
  if (!read) unread.push(`${locale}/${want}: ${said}`);
}
check(`every one of the sixty is read (${SAYS.length - unread.length} of ${SAYS.length})`,
  unread.length === 0, unread.join("\n        "));
// AND NOT BY READING EVERYTHING. A cue list wide enough to match any
// sentence would pass the check above and refuse every real flow, so
// the same planner is shown a sentence that names none of the six.
{
  const innocent = plan.planFlow("φτιάξε μου ιστοσελίδα για το γραφείο");
  check("a sentence that names none of the six gets none of them",
    innocent.notYet.length === 0 && innocent.steps.every((s) => s.kind === "site"),
    JSON.stringify(innocent));
}

console.log(`\n${failures.length === 0 ? "ALL PASS" : "FAILED"}: ${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
