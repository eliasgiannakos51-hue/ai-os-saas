// SENDING LESS, WITHOUT SENDING LESS INFORMATION.
//
// Two different things happened in this workstream and they carry
// completely different risk, so they are tested differently.
//
//   CACHING removes nothing. The model receives byte-identical text; only
//   the price of the bytes changes. The tests for it are about the ONE
//   way it goes silently wrong — a breakpoint in a place whose prefix
//   changes every request, which writes a cache entry nothing can ever
//   read and pays the 1.25x write premium forever, while grepping as an
//   optimisation that is in place.
//
//   NARROWING deletes context. It can make an answer worse, no test here
//   can tell you whether it does, and it is OFF. What is tested is that
//   it is off, that every uncertain case sends everything, and that its
//   own thresholds do not contradict each other.
//
// Run: node scripts/tests/context-optimization.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};

const cached = await loadTs("src/lib/ai/cached-system.ts");
const cr = await loadTs("src/lib/ai/module-relevance.ts");
const fold = await loadTs("src/lib/text/unicode-patterns.ts");
const uc = await loadTs("src/lib/user-context.ts");
const cm = await loadTs("src/lib/classifier-modules.ts");
const en = JSON.parse(readFileSync("messages/en.json", "utf8"));
const el = JSON.parse(readFileSync("messages/el.json", "utf8"));

const SONNET = "claude-sonnet-4-6";
const big = (n) => "x".repeat(n);
const OVER_MIN = big(1024 * 4 + 100); // comfortably over Sonnet's 1,024-token minimum

console.log("== 1. the second breakpoint, and where it may not go ==");
{
  const blocks = cached.buildCachedSystem({
    staticPrefix: OVER_MIN,
    perUserBlock: "PER-USER",
    dynamicSuffix: "PER-MESSAGE",
    model: SONNET,
  });
  ok("three blocks", blocks.length === 3, String(blocks.length));
  ok("the static prefix is cached", blocks[0].cache_control?.type === "ephemeral");
  ok("the per-user block is cached too", blocks[1].cache_control?.type === "ephemeral");
  // THE WHOLE POINT. A marker on the last block puts the per-message tail
  // inside the hashed prefix: every request writes a new entry and none
  // ever reads one.
  ok("the per-MESSAGE block is NOT cached", blocks[2].cache_control === undefined);
  ok("and the text is exactly what was passed, in order",
    blocks.map((b) => b.text).join("") === OVER_MIN + "PER-USER" + "PER-MESSAGE");

  // A caller with no per-user block gets exactly what it had before.
  const two = cached.buildCachedSystem({ staticPrefix: OVER_MIN, dynamicSuffix: "TAIL", model: SONNET });
  ok("no per-user block means the old two-block shape", two.length === 2, String(two.length));
  ok("...still cached at the static prefix", two[0].cache_control?.type === "ephemeral");
  ok("...and not at the tail", two[1].cache_control === undefined);

  // Below the minimum nothing is marked, because a marker Anthropic
  // ignores reads as caching that is in place.
  const small = cached.buildCachedSystem({
    staticPrefix: "short",
    perUserBlock: "u",
    dynamicSuffix: "m",
    model: SONNET,
  });
  ok("a short prompt gets ONE plain block", small.length === 1, String(small.length));
  ok("...with no marker at all", small[0].cache_control === undefined);
  ok("...and loses nothing", small[0].text === "shortum");

  // The per-user block is judged on the CUMULATIVE prefix.
  const shortStaticLongUser = cached.buildCachedSystem({
    staticPrefix: OVER_MIN,
    perUserBlock: "u",
    model: SONNET,
  });
  ok("a tiny per-user block after a large prefix is still cacheable",
    shortStaticLongUser[1]?.cache_control?.type === "ephemeral");
}

console.log("\n== 2. the conversation, which is the biggest block of all ==");
{
  const history = Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    content: big(400),
  }));
  const msgs = cached.buildCachedMessages(history, "the new question", SONNET);
  ok("every turn is present, plus the new message", msgs.length === 21, String(msgs.length));
  ok("the new message is last and is the user's",
    msgs[20].role === "user" && msgs[20].content === "the new question");
  // THE BREAKPOINT IS ON THE LAST HISTORY TURN, never on the new message:
  // a prefix that includes this message can never recur.
  const marked = msgs.filter((m) => Array.isArray(m.content) && m.content[0]?.cache_control);
  ok("exactly one turn carries a breakpoint", marked.length === 1, String(marked.length));
  ok("...and it is the last HISTORY turn", msgs.indexOf(marked[0]) === 19, String(msgs.indexOf(marked[0])));
  ok("the new message carries none", !Array.isArray(msgs[20].content));
  // NOTHING IS REWRITTEN.
  const flat = msgs.map((m) => (Array.isArray(m.content) ? m.content[0].text : m.content)).join("");
  ok("the text sent is unchanged",
    flat === history.map((h) => h.content).join("") + "the new question");

  const empty = cached.buildCachedMessages([], "first message", SONNET);
  ok("a brand-new conversation is just the message", empty.length === 1 && empty[0].content === "first message");

  const tiny = cached.buildCachedMessages(
    [{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }],
    "next",
    SONNET
  );
  ok("a short history is not marked", !tiny.some((m) => Array.isArray(m.content)));
  ok("...and still sends every turn", tiny.length === 3);
}

console.log("\n== 3. narrowing is OFF, and every doubt sends everything ==");
{
  const vocabulary = cr.buildModuleVocabulary(cm.CLASSIFIER_MODULES, [en, el]);
  const now = Date.now();
  const summaries = cm.CLASSIFIER_MODULES.map((m, i) => ({
    slug: m.slug,
    lastActivityMs: now - i * 86_400_000,
  }));
  const ON = { ...cr.DEFAULT_SELECTION_CONFIG, enabled: true };

  ok("the default is OFF", cr.DEFAULT_SELECTION_CONFIG.enabled === false);
  const before = process.env.CONTEXT_RELEVANCE;
  delete process.env.CONTEXT_RELEVANCE;
  ok("an unset flag resolves to off", cr.resolveSelectionConfig().enabled === false);
  process.env.CONTEXT_RELEVANCE = "true";
  ok("a truthy-looking value that is not 'on' is still off",
    cr.resolveSelectionConfig().enabled === false);
  process.env.CONTEXT_RELEVANCE = "on";
  ok("only the literal 'on' turns it on", cr.resolveSelectionConfig().enabled === true);
  if (before === undefined) delete process.env.CONTEXT_RELEVANCE;
  else process.env.CONTEXT_RELEVANCE = before;

  const sendsAll = (label, question, config = ON, s = summaries) => {
    const r = cr.selectRelevantModules(question, s, vocabulary, config);
    ok(label, r.mode === "all" && r.keep.length === s.length, `${r.mode}: ${r.reason}`);
  };
  sendsAll("with the flag off, everything is sent", "how are my sales and leads doing this month",
    cr.DEFAULT_SELECTION_CONFIG);
  // A SHORT QUESTION THAT WOULD OTHERWISE MATCH. "τι κάνω;" also has no
  // words long enough to match on, so it was stopped by a different
  // guard and the length rule was never exercised.
  sendsAll("a short question is not judged", "πωλήσεις;");
  sendsAll("...even one naming a module outright", "sales?");
  sendsAll("a question matching nothing sends everything",
    "Give me a full picture of everything right now, all of it please");
  sendsAll("a question matching every module sends everything",
    cm.CLASSIFIER_MODULES.map((m) => m.slug).join(" "));
  sendsAll("a site with few modules is never narrowed", "how are my sales and leads doing this month",
    ON, summaries.slice(0, 4));

  // AND WHEN IT DOES NARROW, it keeps the matched modules and the ones
  // the user is actually working in.
  const recency = { sales: 0, products: 1, feedback: 2, content: 3, finance: 4, ideas: 5,
    research: 20, competitors: 30, analytics: 40, decisions: 60, learning: 90, trading: 120, automation: 200 };
  const realistic = cm.CLASSIFIER_MODULES.map((m) => ({
    slug: m.slug,
    lastActivityMs: now - (recency[m.slug] ?? 999) * 86_400_000,
  }));
  const sales = cr.selectRelevantModules(
    "How are my sales going this month and which leads went cold?",
    realistic, vocabulary, ON
  );
  ok("a sales question narrows", sales.mode === "narrowed", sales.reason);
  ok("...and keeps sales", sales.keep.some((k) => k.slug === "sales"));
  // The brief's own example.
  ok("...and drops the dormant trading journal", sales.droppedSlugs.includes("trading"),
    sales.droppedSlugs.join(","));
  ok("...while keeping what the user actually worked in today",
    ["products", "feedback"].every((s) => sales.keep.some((k) => k.slug === s)),
    sales.keep.map((k) => k.slug).join(","));
  // ORDER IS PRESERVED, so the prompt reads as it always did minus rows.
  const keptSlugs = sales.keep.map((k) => k.slug);
  const originalOrder = realistic.map((r) => r.slug).filter((s) => keptSlugs.includes(s));
  ok("...in the order the app lists them", keptSlugs.join() === originalOrder.join());

  // THE THRESHOLDS MUST NOT CONTRADICT EACH OTHER. With minKeep 6 and
  // maxDropShare 0.5 over thirteen modules, filling to six meant dropping
  // seven — over half — so every narrowing was refused by the cap meant
  // to bound it, and the feature was inert while looking merely cautious.
  ok("the drop cap is never exceeded",
    sales.droppedSlugs.length / realistic.length <= ON.maxDropShare,
    `${sales.droppedSlugs.length}/${realistic.length}`);
  ok("the floor and the cap are satisfiable together",
    Math.ceil(realistic.length * (1 - ON.maxDropShare)) >= 1 &&
      realistic.length - Math.max(ON.minKeep, Math.ceil(realistic.length * (1 - ON.maxDropShare))) >= 1,
    `floor ${ON.minKeep} cap ${ON.maxDropShare} over ${realistic.length}`);

  // WHOLE WORDS, NOT SUBSTRINGS. Half the modules have a field called
  // "Name"; a substring test makes any question containing "names"
  // match all of them, and a matcher that matches everything narrows
  // nothing while looking like it works.
  {
    const substringTrap =
      "Which of these names and notes should I follow up on this week, in order?";
    const r = cr.selectRelevantModules(substringTrap, realistic, vocabulary, ON);
    const matchedBySubstring = realistic.filter((m) => {
      const v = vocabulary.find((x) => x.slug === m.slug);
      return (v?.terms ?? []).some((t) => t.length >= 3 && substringTrap.toLowerCase().includes(t.toLowerCase()));
    }).length;
    // THIS USED TO ASSERT >= 6, AND IT WAS RIGHT TO. Half the modules had
    // a field called "Name" and several had "Notes", so the sentence above
    // matched most of the app under a substring test — which is what made
    // it a demonstration.
    //
    // V4.6 #1 removed the thing being demonstrated. buildModuleVocabulary
    // now drops a field-label word that is generic ("name", "notes",
    // "next") and one that two modules both claim, so those words are in
    // NO vocabulary and the trap catches nothing. The check is kept
    // because the old number is worth recording, and the invariant that
    // replaced it is asserted below: it is stronger, since it holds for
    // every word rather than for the two this sentence happened to use.
    ok("the substring trap no longer has anything to trap",
      matchedBySubstring <= 1, String(matchedBySubstring));
    // NO WORD BELONGS TO TWO MODULES. This is what makes a single hit
    // evidence: before it, "ideas" was a term for both Ideas and Content,
    // and a question naming ideas scored them 1-1 and reached neither.
    const claims = new Map();
    for (const v of vocabulary)
      for (const t of v.terms)
        claims.set(t.toLowerCase(), (claims.get(t.toLowerCase()) ?? 0) + 1);
    const shared = [...claims.entries()].filter(([, n]) => n > 1).map(([t]) => t);
    ok("no term is claimed by two modules", shared.length === 0, shared.slice(0, 10).join(", "));
    // THE MODE IS THE SAME EITHER WAY — the floor fills the selection to
    // seven regardless — so the mode proves nothing. What differs is
    // WHICH seven, and that is what is pinned: under a substring test
    // three more modules match on "names"/"notes" and displace the ones
    // the user actually worked in.
    const wordMatched = realistic.filter((m) => {
      const terms = (vocabulary.find((x) => x.slug === m.slug)?.terms ?? []).filter((t) => t.length >= 3);
      const words = new Set(substringTrap.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3));
      return terms.some((t) => words.has(t.toLowerCase()));
    }).length;
    ok("...and whole-word matching matches no more",
      wordMatched <= matchedBySubstring, `${wordMatched} vs ${matchedBySubstring}`);
    // WITH NOTHING MATCHING, the floor fills the selection from the
    // modules the user actually worked in most recently — which is the
    // right answer to a question the vocabulary cannot place, and a
    // different seven from the ones "names"/"notes" used to drag in.
    ok("...so the selection is the seven the user actually works in",
      r.keep.map((k) => k.slug).join(",") ===
        "ideas,finance,decisions,products,content,sales,feedback",
      r.keep.map((k) => k.slug).join(","));

    // THE MATCHER ITSELF, ASKED DIRECTLY — and this is the clause the
    // block above was missing.
    //
    // Everything before this line computes its OWN substring and
    // whole-word counts from the vocabulary and never calls the matcher.
    // So a matcher that started matching substrings changed none of those
    // numbers, and none of these checks moved: with its anchors repaired,
    // context-optimization.mutation.mjs reported BOTH of its matcher
    // mutations as genuine survivors. A gate that re-implements the thing
    // it is testing is testing its own re-implementation.
    //
    // Why this gate and not only cross-module-context's: the subject here
    // is CONTEXT SIZE, and the sentence three comments up is the reason —
    // "a matcher that matches everything narrows nothing while looking
    // like it works". That is a context-size regression, so it is proved
    // here as well as there.
    {
      const sentence = "please restart the cartography module and check the margins";
      const folded = fold.foldForMatch(sentence);
      const words = cr.questionWords(folded);
      // "art" sits inside restart AND cartography; "margin" inside margins.
      ok("a term that appears only INSIDE a longer word scores nothing",
        cr.scoreTerms(words, folded, ["art"]) === 0,
        String(cr.scoreTerms(words, folded, ["art"])));
      ok("...and neither does one inside a plural",
        cr.scoreTerms(words, folded, ["margin"]) === 0,
        String(cr.scoreTerms(words, folded, ["margin"])));
      ok("...nor two of them together",
        cr.scoreTerms(words, folded, ["art", "margin"]) === 0);
      // The other half of the same claim: whole words still count, so the
      // check above is not passing because the matcher matches nothing.
      const alone = fold.foldForMatch("art and margin, standing alone");
      ok("the same two words, standing alone, DO score",
        cr.scoreTerms(cr.questionWords(alone), alone, ["art", "margin"]) === 2,
        String(cr.scoreTerms(cr.questionWords(alone), alone, ["art", "margin"])));
      // And the multi-word fallback, which is the ONLY thing allowed to
      // match against the raw question rather than against its words.
      ok("a MULTI-WORD term is still matched against the whole question",
        cr.scoreTerms(words, folded, ["cartography module"]) === 1);
    }
  }

  // A module with no vocabulary is never dropped: "we have no words for
  // it" is not evidence the question is not about it.
  const unknown = cr.selectRelevantModules(
    "How are my sales going this month and which leads went cold?",
    [...realistic, { slug: "brand_new_module", lastActivityMs: 0 }],
    vocabulary, ON
  );
  ok("a module with no vocabulary is kept", !unknown.droppedSlugs.includes("brand_new_module"),
    unknown.droppedSlugs.join(","));
}

console.log("\n== 4. the vocabulary comes from the catalogues, in both languages ==");
{
  const vocabulary = cr.buildModuleVocabulary(cm.CLASSIFIER_MODULES, [en, el]);
  ok("every module has one", vocabulary.length === cm.CLASSIFIER_MODULES.length);
  const sales = vocabulary.find((v) => v.slug === "sales");
  ok("it carries the English title", sales.terms.includes("Sales"), sales.terms.slice(0, 8).join(","));
  ok("...and the Greek one", sales.terms.some((t) => /Πωλ/.test(t)), sales.terms.join(",").slice(0, 120));
  ok("...and the field labels, which is how a question is usually phrased",
    sales.terms.includes("Lead"), sales.terms.join(","));
  ok("nothing shorter than three characters", sales.terms.every((t) => t.length >= 3));
  // A HAND-WRITTEN KEYWORD LIST WOULD DRIFT. Asserted structurally: the
  // terms must be findable in the catalogue, not invented here.
  ok("no term is invented — each appears in a catalogue or is the slug",
    sales.terms.every((t) => t === "sales" || JSON.stringify(en).includes(t) || JSON.stringify(el).includes(t)),
    sales.terms.join(","));
}

console.log("\n== 4b. THE vocabulary the app actually uses ==");
{
  // Section 4 builds a vocabulary in the test, which proves the builder
  // works and nothing about what the app passes it. This loads the real
  // module — the one the chat route calls — so dropping a catalogue from
  // it is a failure here rather than a silent loss of every Greek match.
  const real = (await loadTs("src/lib/ai/module-vocabulary.ts")).moduleVocabulary();
  ok("it covers every module", real.length === cm.CLASSIFIER_MODULES.length, String(real.length));
  const sales = real.find((v) => v.slug === "sales");
  ok("the app's vocabulary carries English", sales.terms.includes("Sales"));
  ok("...AND Greek", sales.terms.some((t) => /Πωλ/.test(t)), sales.terms.join(",").slice(0, 140));
  const anyGreek = real.some((v) => v.terms.some((t) => /[\u0370-\u03ff]/.test(t)));
  ok("...across the modules generally", anyGreek);
  // A Greek question must reach a module through the Greek terms alone.
  const now2 = Date.now();
  const greekOnly = cm.CLASSIFIER_MODULES.map((m, i) => ({ slug: m.slug, lastActivityMs: now2 - i * 86_400_000 }));
  const r = cr.selectRelevantModules(
    "Πώς πάνε οι πωλήσεις μου αυτόν τον μήνα και ποιες επαφές δεν απάντησαν;",
    greekOnly, real, { ...cr.DEFAULT_SELECTION_CONFIG, enabled: true }
  );
  ok("a Greek question narrows using Greek terms", r.mode === "narrowed", `${r.mode}: ${r.reason}`);
  ok("...and keeps sales", r.keep.some((k) => k.slug === "sales"), r.keep.map((k) => k.slug).join(","));
}

console.log("\n== 5. wired in, and wired in the right order ==");
{
  const route = readFileSync("src/app/api/chat/route.ts", "utf8");
  ok("the system prompt has a per-user tier", /perUserBlock: (?:isFreeMessage && integrationInstruction \? systemPerUser\.replace\(integrationInstruction, \(\) => withoutTools\(connected\)\) : )?systemPerUser,/.test(route));
  // ENTITY MENTIONS LAST. They are computed from THIS message, so
  // anything after them can never be cached.
  // THE PER-MESSAGE BLOCK IS EVERYTHING THAT VARIES WITH THE QUESTION,
  // and nothing that does not.
  //
  // It was only the entity mentions until V4 #36 added the coding
  // context, which is selected FROM the question and therefore belongs
  // here too. The rule this asserts is not "these two things" — it is
  // that anything per-message is in this block and nothing per-message
  // is in the cached one, which is what the two checks below say
  // together.
  // THREE MEMBERS SINCE V4.6 #1: entity mentions, the coding context, and
  // the deep dive — all three selected from the question. Each is named,
  // rather than the block being matched as one exact string, so adding a
  // fourth per-message input is a deliberate edit here and not a silent
  // one.
  const PER_MESSAGE = ["buildEntityMentionPromptAddition(mentionedEntities)", "codingContext", "deepDive.prompt"];
  const suffix = route.slice(
    route.indexOf("const systemDynamicSuffix ="),
    route.indexOf(";", route.indexOf("const systemDynamicSuffix ="))
  );
  ok(
    "the per-message block holds every question-dependent input",
    PER_MESSAGE.every((m) => suffix.includes(m)),
    PER_MESSAGE.filter((m) => !suffix.includes(m)).join(", ")
  );
  const perUserBlock = route.slice(
    route.indexOf("const systemPerUser ="),
    route.indexOf("const systemDynamicSuffix")
  );
  ok("...and nothing question-dependent leaked into the cached per-user block",
    PER_MESSAGE.every((m) => !perUserBlock.includes(m)),
    PER_MESSAGE.filter((m) => perUserBlock.includes(m)).join(", "));
  ok("...and the per-user block carries the rest",
    /const systemPerUser =\s*\n\s*buildMemoryPromptAddition\(memories, \{ numbered: citeMemories \}\) \+\s*\n\s*\(citeMemories \? memoryCitationInstruction\(memories\.length\) : ""\) \+[\s\S]{0,220}userContext \+\s*\n\s*integrationInstruction \+\s*\n\s*\(skillsSteady \? skillsText : ""\);/.test(route));
  ok("the cost estimate still sizes the WHOLE prompt",
    /const systemPrompt = systemStaticPrefix \+ systemPerUser \+ systemDynamicSuffix;/.test(route));
  ok("the conversation is cached", /buildCachedMessages\(\s*\n?\s*effectiveHistory/.test(route));
  ok("narrowing is applied to the module summaries",
    /selectRelevantModules\(\s*\n\s*message,\s*\n\s*fullContext\.moduleSummaries/.test(route));
  // THE CONDITION, not the message. The log line survives inside a
  // branch that can never be taken, which is how this stayed green with
  // the reporting switched off.
  ok("...and a narrowing is logged, so it is never silent",
    /if \(selection\.mode === "narrowed"\) \{[\s\S]{0,200}diagLog\(/.test(route));

  // A DOCUMENTATION CHECK, AND LABELLED AS ONE. It reads the file's own
  // header prose, which is why it cannot stand in for the guarantee: the
  // executable proof that the selector is off by default is section 3
  // above, which calls resolveSelectionConfig() with the flag unset, with
  // "true" and with "on". Flipping `enabled: false` to true reddens those
  // three and never this. The disjunct that used to be here — `|| /is
  // false/` — would have kept this green off any other sentence in the
  // file, so the sentence could rot while the check stayed lit.
  const ctxSrc = readFileSync("src/lib/ai/module-relevance.ts", "utf8");
  ok("DOC, not behaviour: the header still says the selector is off until quality is measured",
    /DEFAULT_SELECTION_CONFIG\.enabled\s*\n \* is false\./.test(ctxSrc));
  const harness = readFileSync("scripts/context-quality.mjs", "utf8");
  ok("the quality harness refuses to run without a key",
    /if \(!KEY\) \{[\s\S]{0,400}process\.exit\(1\)/.test(harness));
  // THIS READ THE SENTENCE ABOUT THE JUDGE, NOT THE JUDGE. It was
  // /Blind because a judge told which/ — a comment. Blindness is three
  // facts in the code, and all three are checkable: the arms are swapped
  // by `flip`, the prompt the judge receives never names which arm is
  // which, and the verdict is decoded back through the same `flip`.
  const judgeCall = harness.slice(
    harness.indexOf("const verdict = await anthropic.messages.create("),
    harness.indexOf("const text = verdict.content")
  );
  ok("the two answers are swapped per case, not fixed in position",
    /const \[a, b\] = flip \? \[narrowAnswer, fullAnswer\] : \[fullAnswer, narrowAnswer\];/.test(harness));
  ok("...and judges blind: its prompt never names which arm is which",
    judgeCall.length > 0 && !/narrow|full(?!y)/i.test(stripComments(judgeCall)),
    judgeCall.length === 0 ? "the judge call was not found" : "the judge prompt names an arm");
  ok("...and the verdict is decoded back through the same swap",
    /\(pick === "A"\) === flip \? "NARROW" : "FULL"/.test(harness));
  ok("...ten cases, as the brief asks", (harness.match(/^  "/gm) ?? []).length >= 10);
}

console.log("\n== 6. the module summaries carry what selection needs ==");
{
  const src = readFileSync("src/lib/user-context.ts", "utf8");
  ok("a summary carries its slug", /moduleSummaries: \{\s*\n\s*slug: string;/.test(src));
  ok("...and when the module was last written in", /lastActivityMs: number \| null;/.test(src));
  // EVERY MAPPING, NOT THE FIRST ONE FOUND. Redesign phase 2 gave
  // lib/user-context.ts a SECOND place that builds these summaries — the
  // project-scoped read — and a regex that only had to match somewhere
  // stayed green with the unscoped one gutted. The two counts are
  // compared, so a third mapping cannot arrive without carrying them
  // either.
  // Counted on `headlines: m.headlines,` — the line only a moduleSummaries
  // mapping has. The emptyModules mapping also writes `slug: m.slug` and
  // carries no timestamp on purpose, so counting slugs would demand one
  // where none belongs.
  const summaryMaps = (src.match(/headlines: m\.headlines,/g) ?? []).length;
  const bothMaps = (src.match(/slug: m\.slug,[\s\S]{0,120}lastActivityMs: m\.lastActivityMs,/g) ?? []).length;
  ok(`...both populated from the scan, in every mapping (${bothMaps} of ${summaryMaps})`,
    summaryMaps > 0 && bothMaps === summaryMaps);
  // The formatter must not print them — they are for the selector, not
  // for the model.
  const formatted = uc.buildUserContextPromptAdditionEnglish({
    moduleSummaries: [{ slug: "sales", title: "Sales", headlines: ["a lead"], lastActivityMs: 123 }],
    activeMissions: [], latestEnergyCheckIn: null,
    healthScore: { score: 50 }, knowledgeGraphLinkCount: 0, knowledgeGraphLinksThisWeek: 0,
  });
  ok("the slug is not printed into the prompt", !formatted.includes("sales:"), formatted.slice(0, 160));
  ok("the timestamp is not printed either", !formatted.includes("123"), formatted.slice(0, 160));
  ok("the title and headline are", formatted.includes("Sales") && formatted.includes("a lead"));
}

console.log("\n== 7. the measurement script is honest about what it measured ==");
{
  const m = readFileSync("scripts/measure-context.mjs", "utf8");
  ok("it says which figures are exact and which are assumed",
    /EXACT:/.test(m) && /MODELLED:/.test(m));
  ok("it says production traffic was NOT measured", /NOT MEASURED: production traffic/.test(m));
  ok("it names the token estimate as an estimate", /TOKENS ARE THE APP'S OWN ESTIMATE/.test(m));
  ok("...and that Greek breaks it in the unsafe direction for a count",
    /Greek/.test(m) && /floor/.test(m));
  // A LOAD THAT FAILS MUST NOT PRINT A ZERO. It did once, and a zero in a
  // measurement reads as "this costs nothing".
  ok("a failed load throws rather than reporting nothing",
    /refusing to report a zero/.test(m));
}

console.log(`\n${pass} passed, ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
