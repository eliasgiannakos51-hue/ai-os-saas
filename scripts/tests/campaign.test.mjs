/*
 * THE CAMPAIGN (docs/MASTER.md, Part 18 §5.10; the switch "campaign").
 *
 * Run: node scripts/tests/campaign.test.mjs
 *
 * One sentence that asks for a campaign becomes posts, pictures, a poster and an email, priced and
 * approved together (lib/flows). What every flow keeps is held in scripts/tests/flows.test.mjs, and the
 * screen is walked in scripts/tests/campaign.prodtest.mjs. Here: which sentence is a campaign, in ten
 * languages, and which is not; what each tool is asked; and that with the switch closed a sentence
 * is read as it always was.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const P = await loadTs("src/lib/flows/plan.ts"), B = await loadTs("src/lib/flows/brief.ts");
const code = (p) => stripComments(readFileSync(p, "utf8"));
const kinds = (said, campaign = true) => P.planFlow(said, { campaign }).steps.map((s) => s.kind).join();
const ALL = "images,poster,posts,letter";

console.log("\n== 1. which sentence is one ==");
const SAYS = { el: "Καμπάνια για τα Χριστούγεννα: 20% σε όλα τα γλυκά μέχρι τις 24", en: "A campaign for our summer offer, 20% off until Sunday", de: "Kampagne für unser Sommerangebot, 20 % bis Sonntag", fr: "Une campagne pour notre offre d'été, 20 % jusqu'à dimanche", es: "Campaña para la oferta de verano, 20 % hasta el domingo", it: "Campagna per l'offerta d'estate, 20% fino a domenica", pt: "Campanha para a oferta de verão, 20% até domingo", ar: "حملة لعرض الصيف، خصم 20% حتى الأحد", ja: "夏の特典のキャンペーン、日曜まで20%オフ", zh: "夏季优惠营销活动，周日前八折" };
const unread = Object.entries(SAYS).filter(([, said]) => kinds(said) !== ALL).map(([l, said]) => `${l}: ${kinds(said)}`);
check("a campaign, in ten languages, is the same four things", Object.keys(SAYS).length === 10 && unread.length === 0, unread);
check("a poster or a newsletter alone is that alone", kinds("Φτιάξε μια αφίσα για το πανηγύρι") === "poster" && kinds("Γράψε ένα newsletter για τους πελάτες μου") === "letter" && kinds("Design a poster for the concert") === "poster");
check("what the sentence asks for besides is still in it", kinds("Καμπάνια για το camping, και φτιάξε παρουσίαση") === `${ALL},slides`);
check("words that only look like these", ["Φτιάξε site για το camping μου", "Βάλε το email μου στο site", "Φτιάξε παρουσίαση για την καμπάνα του χωριού"].every((said) => !/poster|letter/.test(kinds(said))), ["Φτιάξε παρουσίαση για την καμπάνα του χωριού"].map((s) => kinds(s)));
check("a video in it still starts nothing: that is not made from here", P.planFlow("Καμπάνια με βίντεο", { campaign: true }).steps.length === 0);
check("with the switch closed it is read as it always was", kinds(SAYS.el, false) === P.planFlow(SAYS.el).steps.map((s) => s.kind).join() && !/poster|letter/.test(kinds(SAYS.el, false)) && kinds("Φτιάξε μια αφίσα", false) === "");

console.log("\n== 2. what each tool is asked ==");
const said = SAYS.el, letter = B.briefFor("letter", said, "#b5622b", "Φούρνος"), poster = B.briefFor("poster", said, "#b5622b", "Φούρνος · Κύπρου 12");
check("each has the whole sentence, and its own part of it", [letter, poster].every((b) => b.startsWith(said)) && /only the email/.test(letter) && /only the poster/.test(poster));
check("the poster is in the shared colour and names the business as it is spelled", poster.includes("#b5622b") && poster.includes("Φούρνος · Κύπρου 12") && !/spelled exactly/.test(B.briefFor("poster", said, null)) && !/colour/.test(B.briefFor("poster", said, null)));
check("posts are asked with the sentence alone, as before", B.briefFor("posts", said, "#b5622b", "Φούρνος") === said);
check("what is added fits in what was priced", B.briefFor("poster", "x", "#b5622b", "α".repeat(B.MAX_BUSINESS_CHARS)).length <= B.MAX_COLOUR_CHARS && B.briefFor("letter", "x", "#b5622b", "α").length <= B.MAX_COLOUR_CHARS, B.briefFor("poster", "x", "#b5622b", "α".repeat(B.MAX_BUSINESS_CHARS)).length);
const run = code("src/lib/flows/run-step.ts"), avail = code("src/lib/flows/availability.ts"), page = code("src/lib/flows/page-data.ts"), field = code("src/components/projects/project-flow-field.tsx"), desk = code("src/components/business/business-desk.tsx");
check("each through its own tool's request", /case "poster": \{\s*const r = await post\("\/api\/images\/design"/.test(run) && /case "letter": \{\s*const r = await post\("\/api\/documents\/generate", \{ description: input\.brief, kind: "letter"/.test(run));
check("each result is a row that a project holds and a page that opens", P.STEP_TABLE.poster === "generated_images" && P.STEP_TABLE.letter === "user_documents" && /if \(k === "images" \|\| k === "poster"\) return `\/dashboard\/images\?record=/.test(field));
check("the letter is written and never sent", !/emails\.send|sendEmail|resend/i.test(run) && ["el", "en"].every((l) => /στέλνεις εσύ|send it yourself/.test(JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).dashboard.flows.does.letter)));

console.log("\n== 3. whose, and for how much ==");
check("only where the switch is open, on the plan that each tool asks for", /campaign = await isFeatureOn\("campaign", user\)/.test(avail) && /poster: campaign && \(isAdmin \|\| planMeetsMinimum\(slug, IMAGE_MIN_PLAN\)\)/.test(avail) && /letter: campaign && \(isAdmin \|\| planMeetsMinimum\(slug, DOCUMENT_WRITER_MIN_PLAN\)\)/.test(avail));
check("the poster is priced as the Image page prices its two designs", /poster: \(await designCredits\(plan, packPrice, MAX_FLOW_SAID \+ MAX_COLOUR_CHARS\)\) \* DESIGN_VARIANTS/.test(page) && /const designPrice = \(await designCredits\(plan, packPriceEur\)\) \* DESIGN_VARIANTS;/.test(code("src/app/dashboard/images/page.tsx")));
check("the letter as its own route holds it", /letter: held\("documentGenerate", \{ model: DOCUMENT_MODEL, inputChars: docEstimateInputChars\(briefChars\) \}\)/.test(code("src/lib/flows/flow-pricing.ts")) && /"documentGenerate",\s*\{ model: DOCUMENT_MODEL, inputChars: docEstimateInputChars\(/.test(code("src/app/api/documents/generate/route.ts")));
check("a goal that is a campaign is already in the field, and nothing has started", /available\.campaign && goal && initialFlows\.length === 0 && planFlow\(goal, available\)\.steps\.length > 1/.test(field) && /\.\.\.\(campaign \? \[\{ name: t\("make\.campaign\.name"\)/.test(desk));
process.exit(end() > 0 ? 1 : 0);
