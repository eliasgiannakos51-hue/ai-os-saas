/*
 * Mutation tests for campaign.test.mjs.
 *
 * Run: node scripts/tests/campaign.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PLAN = "src/lib/flows/plan.ts", BRIEF = "src/lib/flows/brief.ts", RUN = "src/lib/flows/run-step.ts", AVAIL = "src/lib/flows/availability.ts", PAGE = "src/lib/flows/page-data.ts", PRICE = "src/lib/flows/flow-pricing.ts", FIELD = "src/components/projects/project-flow-field.tsx", DESK = "src/components/business/business-desk.tsx";
const MUTANTS = [
  { name: "a campaign without its poster", file: PLAN, from: '["images", "poster", "posts", "letter"] as const', to: '["images", "posts", "letter"] as const', expect: "a campaign, in ten languages" },
  { name: "no German one", file: PLAN, from: '"kampagne", "kampagnen", ', to: "", expect: "a campaign, in ten languages" },
  { name: "no Japanese one", file: PLAN, from: '"キャンペーン", ', to: "", expect: "a campaign, in ten languages" },
  { name: "a poster alone is not heard", file: PLAN, from: 'if (names(folded, CAMPAIGN_CUES.poster)) kinds.add("poster");', to: "", expect: "a poster or a newsletter alone" },
  { name: "any email is a letter", file: PLAN, from: 'stems: ["newsletter", ', to: 'stems: ["email", "newsletter", ', expect: "words that only look like these" },
  { name: "read with the switch closed", file: PLAN, from: "  if (o.campaign) {\n", to: "  {\n", expect: "with the switch closed" },
  { name: "the email writes the posts too", file: BRIEF, from: "Of all this, write only the email to the customers", to: "Write the email to the customers", expect: "each has the whole sentence" },
  { name: "a poster of nobody", file: BRIEF, from: "${business ? ` The business, spelled exactly like this: ${business}.` : \"\"}", to: "", expect: "the poster is in the shared colour" },
  { name: "a poster in any colour", file: BRIEF, from: "${colour ? ` Main colour: ${colour}.` : \"\"}", to: "", expect: "the poster is in the shared colour" },
  { name: "a name as long as somebody likes", file: BRIEF, from: "MAX_BUSINESS_CHARS = 140", to: "MAX_BUSINESS_CHARS = 1400", expect: "what is added fits" },
  { name: "the poster asks the picture provider", file: RUN, from: 'post("/api/images/design"', to: 'post("/api/images/generate"', expect: "each through its own tool" },
  { name: "the letter is any document", file: RUN, from: 'description: input.brief, kind: "letter"', to: 'description: input.brief, kind: "free"', expect: "each through its own tool" },
  { name: "a letter filed as a picture", file: PLAN, from: '  letter: "user_documents",', to: '  letter: "generated_images",', expect: "each result is a row" },
  { name: "a poster that does not open", file: FIELD, from: 'if (k === "images" || k === "poster") return', to: 'if (k === "images") return', expect: "each result is a row" },
  { name: "on any plan", file: AVAIL, from: "poster: campaign && (isAdmin || planMeetsMinimum(slug, IMAGE_MIN_PLAN))", to: "poster: campaign", expect: "only where the switch is open" },
  { name: "open to everybody", file: AVAIL, from: 'campaign = await isFeatureOn("campaign", user)', to: "campaign = true", expect: "only where the switch is open" },
  { name: "one design is priced and two are made", file: PAGE, from: " * DESIGN_VARIANTS", to: "", expect: "the poster is priced" },
  { name: "the letter is priced as posts", file: PRICE, from: 'letter: held("documentGenerate", ', to: 'letter: held("postsGenerate", ', expect: "the letter as its own route" },
  { name: "the goal is in the field again after it was made", file: FIELD, from: "goal && initialFlows.length === 0 && ", to: "goal && ", expect: "a goal that is a campaign" },
  { name: "offered where it is closed", file: DESK, from: '...(campaign ? [{ name: t("make.campaign.name")', to: '...(true ? [{ name: t("make.campaign.name")', expect: "a goal that is a campaign" },
];

runMutations({ name: "campaign", gate: "scripts/tests/campaign.test.mjs", targets: [PLAN, BRIEF, RUN, AVAIL, PAGE, PRICE, FIELD, DESK], mutants: MUTANTS });
