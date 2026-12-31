/**
 * WHAT THE ASSISTANT DOES WITH ONE SENTENCE — decided in code, for free,
 * before any model is asked (the owner, 2026-12-29: «σαν τον Jarvis, να
 * μιλάς και να κάνει πράγματα στον υπολογιστή και να ψάχνει»).
 *
 * The order, cheapest and safest first — the shape of Open Ultron's
 * "instant commands" (github.com/codeWithNitish01/OpenUltron, Apache-2.0,
 * credited in THIRD-PARTY-NOTICES.md), rewritten here for IONEXA's tools:
 *
 *   1. stop      «σταμάτα», "stop": silence and cancel, nothing else.
 *   2. say       the time, the date, its own name, a greeting: answered
 *                on the device, no model, no credits.
 *   3. open      «άνοιξε τις Αναρτήσεις»: a tile of All tools, by its
 *                name in Greek or English, accents and case ignored.
 *   4. make      «φτιάξε μου εικόνα για…»: the tool that makes it, opened
 *                with the request already in its field (the parameter each
 *                tool reads, lib/nav/quick-jobs.ts) — nothing is spent
 *                until the person presses that tool's own button.
 *   5. computer  «άνοιξε το Safari», «χαμήλωσε την ένταση», «στον
 *                υπολογιστή μου…»: handed to IOWork's own chain
 *                (lib/pilot/intent.ts, then api/pilot/plan), where every
 *                change waits for a press on the computer itself.
 *   6. ask       everything else: a question for Chat, answered aloud.
 *
 * Pure and dependency-free: scripts/tests/assistant-decide.test.mjs runs
 * it through the strict loader.
 */

export type ToolName = { key: string; href: string; labels: string[] };

export type SayKey = "time" | "date" | "name" | "hello" | "thanks";

export type Decision =
  | { kind: "stop" }
  | { kind: "say"; key: SayKey }
  | { kind: "open"; key: string; href: string }
  | { kind: "make"; key: string; href: string; text: string }
  | { kind: "computer"; text: string }
  | { kind: "ask"; text: string };

/** Lower case, accents and punctuation gone, spaces single. */
export function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ς/g, "σ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const GREEK_TO_LATIN: Record<string, string> = {
  α: "a", β: "v", γ: "g", δ: "d", ε: "e", ζ: "z", η: "i", θ: "th", ι: "i", κ: "k", λ: "l", μ: "m",
  ν: "n", ξ: "x", ο: "o", π: "p", ρ: "r", σ: "s", τ: "t", υ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o",
};

/** A Greek name in Latin letters, so «Ιόνεξα» and "Ionexa" are one name. */
export function latin(text: string): string {
  return [...plain(text)].map((ch) => GREEK_TO_LATIN[ch] ?? ch).join("")
    // the spellings speech recognition and people use for the same sounds
    .replace(/ks/g, "x").replace(/ou/g, "u").replace(/y/g, "i").replace(/h/g, "");
}

// ------------------------------------------------------------ the name

export const DEFAULT_ASSISTANT_NAME = "Ionexa";
export const NAME_MAX = 24;

/** The name a person gives their assistant: 2-24 letters, spaces or dashes. */
export function cleanAssistantName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  if (name.length < 2 || name.length > NAME_MAX) return null;
  return /^[\p{L}][\p{L}\p{M} '-]*$/u.test(name) ? name : null;
}

const WAKE_LEADS = ["hey", "hi", "ok", "okay", "ei", "e", "eia", "geia"];

/**
 * Was the assistant called? "Hey Ionexa, …", «Έι Ιόνεξα …», "Ionexa …".
 * Returns what was said after the name, or null when it was not called.
 * Compared in Latin letters, so a Greek name heard by an English
 * recogniser (and the reverse) still wakes it.
 */
export function heardName(text: string, name: string): string | null {
  const want = latin(name).split(" ").filter(Boolean);
  if (want.length === 0) return null;
  const words = plain(text).split(" ");
  const seen = words.map(latin);
  for (let start = 0; start <= Math.min(2, seen.length - want.length); start++) {
    const before = seen.slice(0, start);
    if (!before.every((w) => WAKE_LEADS.includes(w))) continue;
    if (want.every((w, i) => seen[start + i] === w)) return words.slice(start + want.length).join(" ").trim();
  }
  return null;
}

// ------------------------------------------------------------ the rules

// Greeklish (Greek typed in Latin letters) is allowed everywhere: plain()
// keeps Latin input as-is, so «geia», «stamata», «ti wra einai» match here the
// same way the Greek spellings do — the owner typed «geia» and got no answer
// because only «γεια» was listed (screenshot, 2026-12-30).
const STOP = /^(σταματα|σταματησε|σταμα|σκασε|ακυρο|ακυρωσε|αρκετα|φτανει|stamata|stamathse|stamatise|stama|akuro|akyro|arketa|ftanei|stop|cancel|enough|quiet|shut up|never ?mind)$/;
const SAY: [SayKey, RegExp][] = [
  ["time", /^(τι ωρα (ειναι|εχουμε)|ποια ειναι η ωρα|ωρα|ti wra einai|ti ora einai|wra|ora|what time is it|what s the time|time)$/],
  ["date", /^(τι (μερα|ημερομηνια) (ειναι|εχουμε)( σημερα)?|ποια μερα ειναι( σημερα)?|τι μερα|ti mera einai( shmera| simera)?|ti mera|ti hmerominia einai|what day is it( today)?|what s the date( today)?|what is the date( today)?|date)$/],
  ["name", /^(πωσ σε λενε|ποιοσ εισαι|ποια εισαι|πωσ λεγεσαι|pws se lene|pos se lene|poios eisai|poia eisai|pws legesai|what s your name|what is your name|who are you)$/],
  ["hello", /^(γεια( σου)?|καλημερα|καλησπερα|γεια χαρα|geia( sou)?|gia( sou)?|geia xara|kalhmera|kalimera|kalhspera|kalispera|hello|hi|hey|good (morning|evening|afternoon))$/],
  ["thanks", /^(ευχαριστω( πολυ)?|σ ευχαριστω|euxaristw( poly)?|euxaristo( poli)?|efxaristw|efxaristo|efharisto|eucharisto|s euxaristw|thanks|thank you|thx)$/],
];

const OPEN = /^(?:ανοιξε|ανοιξ|ανοιγε|πηγαινε|παμε|δειξε(?: μου)?|φερε(?: μου)?|open|go to|show(?: me)?|take me to)\s+(?:σ?(?:το|τα|την|τισ|τον|τουσ)\s+|στο\s+|στα\s+|στη\s+|στην\s+|the\s+|my\s+)?(.+)$/;

/** A leading article, so «Τα δικά σου» and «άνοιξε τα δικά σου» meet. */
const ARTICLE = /^(?:το|τα|τη|την|τισ|τον|τουσ|ο|η|οι|the|my) /;

/**
 * One of these words, as a whole word. NOT `\b`: in a JavaScript regex it
 * is ASCII-only, so /\bεικονα\b/ never matches Greek
 * (scripts/tests/untrusted-boundaries.test.mjs).
 */
export function anyWord(alternatives: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, "u");
}

/** A job a tool makes, and where its field is filled from (lib/nav/quick-jobs.ts). */
const MAKES: { key: string; href: string; param: string; words: RegExp }[] = [
  { key: "image", href: "/dashboard/images", param: "ask", words: anyWord("εικονα|εικονεσ|φωτογραφια|φωτο|λογοτυπο|logo|αφισα|poster|image|picture|photo") },
  { key: "site", href: "/dashboard/website-builder", param: "brief", words: anyWord("site|ιστοσελιδα|ιστοτοπο|σαιτ|website|landing") },
  { key: "slides", href: "/dashboard/presentations", param: "brief", words: anyWord("παρουσιαση|διαφανειεσ|presentation|slides|deck") },
  { key: "posts", href: "/dashboard/posts", param: "brief", words: anyWord("αναρτηση|αναρτησεισ|ποστ|post|posts|instagram|facebook|linkedin") },
  { key: "document", href: "/dashboard/documents", param: "ask", words: anyWord("εγγραφο|προσφορα|επιστολη|γραμμα|βιογραφικο|cv|document|letter|offer|proposal") },
  { key: "games", href: "/dashboard/games", param: "ask", words: anyWord("παιχνιδι|game") },
];
const MAKE_VERB = /^(?:μου\s+)?(?:φτιαξε|φτιαξ|κανε|γραψε|σχεδιασε|δημιουργησε|ετοιμασε|βγαλε|make|create|write|design|draw|generate|build|do)(?![\p{L}\p{N}])/u;

/** Words that point at the computer itself rather than at IONEXA. */
const COMPUTER = anyWord("υπολογιστη|υπολογιστησ|λαπτοπ|laptop|mac|pc|computer|desktop|επιφανεια εργασιασ|ενταση|volume|φακελο|φακελουσ|folder|αρχειο|αρχεια|file|files|screenshot|στιγμιοτυπο|dark mode|σκοτεινο|κλεισε|close|quit|safari|chrome|finder|spotify|youtube|word|excel|mail|downloads|ληψεισ");

/** A moving-picture edit: «κάνε ένα βίντεο/μοντάζ», not a still image. */
const VIDEO_WORD = anyWord("βιντεο|βιντεακι|ταινια|ταινιακι|μονταζ|ριλ|reel|video|movie|montage|edit");
/**
 * Photos to build it FROM — the pointer to material on the computer. NOT the
 * word «βίντεο»/«κλιπ» itself (those name the OUTPUT, so «φτιάξε ένα βίντεο»
 * alone must stay a plain Auto-Edit open, not a from-the-computer one);
 * folders and files are covered by COMPUTER above.
 */
const MEDIA_WORD = anyWord("φωτογραφιεσ|φωτογραφια|φωτο|εικονεσ|εικονα|photos|photo|pictures|pics");

/**
 * «κάνε ένα βίντεο με τις φωτογραφίες στον φάκελο Χ» (the owner, 2026-12-30):
 * the Assistant opens the Auto Edit (dashboard/editing). When the sentence
 * points at the computer or at photos/clips, it opens in «from the computer»
 * mode, where the person picks the folder and only images and video are taken
 * (lib/assistant/media.ts). Returns the href, or null when it is not a video.
 */
export function videoEditHref(p: string): string | null {
  if (!MAKE_VERB.test(p) || !VIDEO_WORD.test(p)) return null;
  const fromComputer = COMPUTER.test(p) || MEDIA_WORD.test(p);
  return fromComputer ? "/dashboard/editing?cine=1&from=computer" : "/dashboard/editing?cine=1";
}

/** Asking to RESEARCH, study or dig into a topic — the heavy, multi-source kind. */
const RESEARCH_WORD = anyWord("ερευνα|ερευνησε|ερευνεσ|μελετα|μελετησε|μελετη|αναλυσε|αναλυση|διερευνησε|εμβαθυνε|βιβλιογραφια|research|study|studies|analyse|analyze|investigate|literature");
/** «εξήγησέ μου διεξοδικά …», "explain … in depth" — a deep answer, not a one-liner. */
const DEEP_ASK = /(?:εξηγησε|πεσ μου|μαθε μου|διδαξε με|explain|tell me|teach me|walk me through)[\s\S]*(?:διεξοδικα|αναλυτικα|σε βαθοσ|λεπτομερωσ|εκτενωσ|in depth|in detail|thoroughly|comprehensively|step by step)/;

/** A science/space/maths topic — where the top tier's «more knowledge» lives. */
const SCIENCE_DOMAIN = anyWord("διαστημα|διαστηματοσ|πλανητη|πλανητεσ|πλανητων|γαλαξια|γαλαξιασ|αστρο|αστρα|αστεροειδη|συμπαν|κβαντικη|κβαντικησ|κβαντ|φυσικη|φυσικησ|μαθηματικα|μαθηματικο|εξισωση|εξισωσεισ|θεωρημα|χημεια|βιολογια|νευρων|γονιδιο|γονιδιακη|σχετικοτητα|θερμοδυναμικη|space|planet|planets|galaxy|galaxies|universe|cosmos|asteroid|quantum|physics|mathematics|maths|equation|theorem|chemistry|biology|astrophysics|relativity|thermodynamics");
/** Phrasing of a real question, so a quick fact is not sent to deep research. */
const EXPLAIN_MARKER = /(?:τι ειναι|τι ηταν|πωσ|γιατι|εξηγησε|πεσ μου|αναλυσε|what is|what are|how (?:do|does|is|are|can)|why|explain|tell me about)/;

/**
 * «κάνε μου έρευνα για τις μαύρες τρύπες», «εξήγησέ μου διεξοδικά τη σχετικότητα»
 * (the owner, 2026-12-30: βοήθεια σε έρευνες, διάστημα, μαθηματικά, φυσική). A
 * research or in-depth request goes to Deep Research, which reads many sources;
 * a quick question stays a spoken Chat answer. On the TOP tier (Ultimate) a
 * substantive science/space/maths question is escalated to Deep Research too —
 * «περισσότερη γνώση» for the top tier — while lower tiers answer it quickly.
 * Returns the href, or null.
 */
export function researchHref(p: string, text: string, tier: string = "basic"): string | null {
  if (RESEARCH_WORD.test(p) || DEEP_ASK.test(p)) return `/dashboard/deep-research?brief=${encodeURIComponent(text)}`;
  if (tier === "ultimate" && SCIENCE_DOMAIN.test(p) && EXPLAIN_MARKER.test(p)) return `/dashboard/deep-research?brief=${encodeURIComponent(text)}`;
  return null;
}

/**
 * Decide what one sentence asks for. `tools` is All tools' tiles with
 * their names in the languages the person may speak.
 */
export function decide(said: string, tools: ToolName[], tier: string = "basic"): Decision {
  const text = said.trim();
  const p = plain(text);
  if (!p) return { kind: "ask", text };
  if (STOP.test(p)) return { kind: "stop" };
  for (const [key, re] of SAY) if (re.test(p)) return { kind: "say", key };

  const opening = p.match(OPEN);
  if (opening) {
    // the only capturing group: what was asked to be opened
    const wanted = (opening[1] ?? "").trim();
    const bare = (x: string) => plain(x).replace(ARTICLE, "");
    const tool = tools.find((t) => t.labels.some((l) => bare(l) === bare(wanted) || latin(bare(l)) === latin(bare(wanted))));
    if (tool) return { kind: "open", key: tool.key, href: tool.href };
    // «άνοιξε το Safari»: not one of ours — the computer's.
    return { kind: "computer", text };
  }

  // A VIDEO comes first: «κάνε βίντεο με τις φωτογραφίες στον φάκελο Χ» names
  // the computer (φάκελο/φωτογραφίες), so it must be caught before the generic
  // computer rule below would send it to IOWork as a command.
  const video = videoEditHref(p);
  if (video) return { kind: "make", key: "editing", href: video, text };

  // RESEARCH / deep explanation → Deep Research (reads many sources). Before
  // the generic make loop and the computer rule, so «ερευνα»/«μελέτησε» is not
  // mistaken for anything else.
  const research = researchHref(p, text, tier);
  if (research) return { kind: "make", key: "research", href: research, text };

  if (MAKE_VERB.test(p) && !COMPUTER.test(p)) {
    const make = MAKES.find((m) => m.words.test(p));
    if (make) return { kind: "make", key: make.key, href: `${make.href}?${make.param}=${encodeURIComponent(text)}`, text };
  }

  if (COMPUTER.test(p)) return { kind: "computer", text };
  return { kind: "ask", text };
}

/** The sentence the device itself says for an instant answer. */
export function sayVars(key: SayKey, now: Date, locale: string, name: string): Record<string, string> {
  if (key === "time") return { time: now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) };
  if (key === "date") return { date: now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" }) };
  return { name };
}
