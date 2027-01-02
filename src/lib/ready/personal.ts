import { foldForMatch } from "@/lib/text/unicode-patterns";

/**
 * IS THERE SOMEBODY IN IT (docs/BUILD-SPECS.md 2.14 Β): the first of the two layers that a question and its answer would have to pass before anybody else
 * could be given them. Rules, and no model: numbers that are somebody's, addresses, names, and the words with which people speak of their own life. It is
 * made to say yes too often. What it passes is only «nothing was found here», and it is not enough by itself: the second layer is a model
 * (lib/ready/second-look.ts), and NOTHING IS SHARED WITH ANYBODY TODAY. What the rules caught and missed: docs/PERSONAL-DATA-CHECK.md.
 *
 * Pure: scripts/tests/personal-check.test.mjs runs it on a hundred and more requests.
 */
export type Found = "email" | "phone" | "number" | "iban" | "address" | "link" | "money" | "date" | "secret" | "name" | "business" | "own_life";

const PATTERNS: readonly (readonly [Found, RegExp])[] = [
  ["email", /[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}/iu],
  ["link", /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:gr|com|net|org|eu|io|co\.uk|de|fr|it|es)\b(?:\/\S*)?/iu],
  ["iban", /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{3,4}){3,8}\b/u],
  // Anything of six digits and more, however it is cut up: a telephone, an ΑΦΜ, an ΑΜΚΑ, a passport, a card.
  ["phone", /(?:\+|00)\d{1,3}[\s.-]?\d[\d\s().-]{5,}/u],
  ["number", /\d(?:[\s.\-/]?\d){5,}/u],
  ["number", /(?<!\p{L})\p{Lu}{1,3}[\s-]?\d{3,}(?!\d)/u],
  ["number", /(?<!\p{L})(?:ends? in|λήγει σε|τελειώνει σε)\s+\d{3,}/iu],
  ["money", /[€$£¥]\s?\d|\d[\d.,]*\s?(?:€|\$|£|¥|ευρώ|ευρω|eur|euros?|δολάρια|dollars?|pounds?|quid|λίρες|usd|gbp)(?!\p{L})/iu],
  ["date", /(?<!\d)\d{1,2}[/.-]\d{1,2}[/.-](?:19|20)?\d{2}(?!\d)/u],
  ["date", /(?<!\d)\d{1,2}(?:st|nd|rd|th)?\s+(?:ιαν|φεβ|μαρτ|απρ|μαΐ|μαι|ιουν|ιουλ|αυγ|σεπ|οκτ|νοε|δεκ|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\p{L}*(?:\s+(?:19|20)\d{2})?/iu],
  ["address", /(?<!\p{L})(?:οδ(?:ός|ό|ού)|λεωφόρο[ςυ]?|πλατεία|τ\.?κ\.?)\s+\p{Lu}?\p{L}*/iu],
  ["address", /\b\d{1,4}[a-z]?,?\s+(?:\p{Lu}\p{L}+\s+){1,3}(?:street|st|road|rd|avenue|ave|lane|drive|square|close|way)\b/iu],
  ["address", /(?<!\p{L})\p{Lu}\p{L}{3,}\s+\d{1,4}(?:\s*,|\s*$)/u],
  ["secret", /(?<!\p{L})(?:κωδικ[όο][ςν]?|password|passcode|pin)(?!\p{L})[^.;?!]{0,40}(?:ήταν|είναι|is|was|:)/iu],
];

/** «My», «our», «I am», «I have»: whoever says them speaks of a life, and a stranger is not answered with it. */
const OWN = new Set(["μου", "μας", "με", "μενω", "ειμαι", "ειμαστε", "εχω", "εχουμε", "χρωσταω", "χρωστω", "δουλευω", "γεννηθηκα", "παιρνω", "εμενα", "εμας", "my", "our", "ours", "mine", "me", "us", "i'm", "im", "we're", "i've", "am", "earn", "owe", "live", "born", "run"]);
const OWN_SAID = /(?<!\p{L})(?:i|we)\s+(?:am|are|was|were|have|had|live|work|run|own|owe|earn|need|want|feel|take|got|lost)(?!\p{L})/iu;
/** «Tell me», «πες μου», «εξήγησέ μου»: the one «me» that is nobody's life. */
const ASKING = /(?<!\p{L})(?:πες|δώσε|δωσε|εξήγησέ|εξηγησε|εξήγησε|γράψε|δείξε|βρες|φτιάξε|κάνε|κάν'|tell|give|show|explain to|teach|help)\s+(?:μου|μας|me|us)(?!\p{L})/giu;
/** Somebody beside them: a person by what they are to somebody. */
const ROLES = new Set(["γιος", "γιο", "κορη", "κορης", "γυναικα", "αντρας", "αντρα", "συζυγος", "μητερα", "πατερας", "μαμα", "μπαμπας", "αδερφη", "αδερφος", "αφεντικο", "γειτονα", "γειτονας", "πελατης", "πελατη", "ασθενης", "mum", "mom", "dad", "husband", "wife", "ex-wife", "son", "daughter", "sister", "brother", "boss", "neighbour", "neighbor", "landlord", "patient", "therapist", "girlfriend", "boyfriend"]);

/** Names that are everybody's: places, peoples, months, days, tongues, and the capital letters of ordinary talk. By their beginnings, folded. */
const EVERYBODYS = ["ελλα", "ελλη", "ευρωπ", "ασια", "αφρικ", "αμερικ", "αυστραλ", "αγγλ", "γαλλ", "γερμαν", "ιταλ", "ισπαν", "κινα", "κινεζ", "ιαπων", "ρωσ", "κυπρ", "τουρκ", "ολυμπ", "γη", "ηλι", "σεληνη", "αρη", "θε", "internet", "google", "excel", "word", "chatgpt", "ionexa", "wikipedia", "telegram", "slack", "instagram", "facebook", "linkedin", "youtube", "whatsapp", "viber", "messenger", "tiktok", "gmail", "outlook", "notion", "shopify", "woocommerce", "stripe", "paypal", "wordpress", "microsoft", "apple", "android", "iphone", "windows", "mac", "powerpoint", "sheets", "drive", "calendar", "python", "javascript", "github", "discord", "trello", "hubspot", "salesforce", "airbnb", "booking", "netflix", "amazon", "europe", "asia", "africa", "america", "austral", "engl", "french", "france", "german", "ital", "spain", "spanish", "china", "chinese", "japan", "russia", "greek", "greece", "latin", "canada", "switzerland", "swiss", "earth", "moon", "mars", "sun", "god", "pythagor", "newton", "einstein", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december", "δευτερα", "τριτη", "τεταρτη", "πεμπτη", "παρασκευη", "σαββατο", "κυριακη", "ιανουαρ", "φεβρουαρ", "μαρτ", "απριλ", "μαι", "ιουν", "ιουλ", "αυγουστ", "σεπτεμβρ", "οκτωβρ", "νοεμβρ", "δεκεμβρ", "χριστουγεν", "πασχα", "christmas", "easter"];
/** First names that people have, folded, by their beginnings: a name said in small letters, or at the start of a sentence, is a name too. */
const GREEK_NAMES = ["αγγελικ", "αθανασ", "θαναση", "αλεξανδρ", "αλεξη", "αναστασ", "ανδρε", "αντων", "αννα", "αννας", "αποστολ", "αργυρ", "αριστε", "βαγγελ", "βασιλ", "βικτωρ", "γιαννη", "ιωανν", "γιωργ", "γεωργι", "δημητρ", "ελενη", "ευαγγελ", "ευη", "ζωη", "ηλια", "θεοδωρ", "ιωαννα", "κατερινα", "αικατεριν", "κωνσταντιν", "κωστα", "λαμπρ", "λευτερ", "μανωλη", "μαρια", "μαριος", "μιχαλη", "νικο", "νικολα", "παναγιωτ", "παρασκευ", "πετρο", "σοφια", "σπυρο", "σταυρο", "στελι", "σωτηρ", "φωτειν", "χαρη", "χρηστο", "χριστιν"];
const LATIN_NAMES = new Set(["john", "james", "mary", "michael", "david", "sarah", "emma", "lucas", "daniel", "mark", "paul", "peter", "anna", "maria", "laura", "james", "robert", "william", "joseph", "thomas", "dave", "steve", "kate", "emily", "olivia", "sophia", "jack", "harry", "george", "joanna", "priya", "ahmed", "mohamed", "fatima", "ali", "jose", "juan", "pierre", "hans", "luca", "marco", "giulia", "yuki", "wei", "chen", "alex", "sam", "ben", "tom", "nick", "chris", "lisa", "julia", "linda", "susan", "karen", "helen", "jane", "kevin", "brian", "eric", "adam", "jason", "ryan", "amy", "rachel", "jessica", "ashley", "amanda"]);

const words = (text: string): { raw: string; fold: string; starts: boolean }[] => {
  const out: { raw: string; fold: string; starts: boolean }[] = [];
  for (const m of text.matchAll(/[\p{L}\p{M}][\p{L}\p{M}'’-]*/gu)) {
    // A line of its own, or of a list, begins with its own capital.
    const before = text.slice(0, m.index).replace(/[^\S\n]*[«»“”"'(]*$/u, "").replace(/(^|\n)(?:[-*•]|\d{1,2}[.)])\s*$/u, "$1").replace(/[^\S\n]+$/u, "");
    out.push({ raw: m[0], fold: foldForMatch(m[0].replace("’", "'")), starts: before === "" || /[.!?;:\n·]$/u.test(before) });
  }
  return out;
};
const isEverybodys = (fold: string): boolean => EVERYBODYS.some((e) => fold.startsWith(foldForMatch(e)));
const isName = (fold: string): boolean => LATIN_NAMES.has(fold) || GREEK_NAMES.some((n) => fold.startsWith(foldForMatch(n)));

/** What of somebody's was found in it. Empty is «nothing was found here», and not «there is nobody in it». */
export function findPersonal(text: string): Found[] {
  const found = new Set<Found>();
  for (const [what, at] of PATTERNS) if (at.test(text)) found.add(what);
  const plain = text.replace(ASKING, " ");
  if (OWN_SAID.test(plain)) found.add("own_life");
  const own = new Set([...OWN].map(foldForMatch)), roles = new Set([...ROLES].map(foldForMatch));
  const all = words(plain);
  for (const w of all) {
    if (own.has(w.fold) || roles.has(w.fold)) found.add("own_life");
    if (isName(w.fold)) found.add("name");
    // A capital letter in the middle of a sentence is a name of something, and it is everybody's only when it is one of those that are. An abbreviation (HTTP, SEO) is not a name.
    const upper = /^\p{Lu}/u.test(w.raw), short = /^[\p{Lu}]{2,6}$/u.test(w.raw);
    if (upper && !w.starts && !short && w.raw !== "I" && !isEverybodys(w.fold)) found.add("name");
  }
  return [...found];
}

/**
 * A QUESTION OF GENERAL KNOWLEDGE, BY ITS SHAPE (2.14 Γ): what something is, how it works, why it happens, how a thing is made, and a translation or a summary of a
 * plain text. One sentence, and not a long one. «Γράψε», «απάντησε», «πες στον» ask for something of one's own, and a sentence that begins with somebody («ο δήμαρχος
 * πήρε…») is about somebody: the rules above find no name in those, and a name is not what they needed.
 */
const GENERAL = /^(?:τι\s+(?:είναι|ειναι|ήταν|σημαίνει|σημαινει|διαφορά|διαφορα|πρέπει\s+να\s+έχει|κάνει|κανει)|πώς|πως|γιατί|γιατι|ποι[αοέε]ς?|ποιοι|ποιος|πόσ[αοεη]ς?|ποσ[αοεη]ς?|πού\s|που\s|πότε|ποτε|εξήγησ[εέ]|εξηγησε|μετάφρασε|μεταφρασε|κάνε\s+περίληψη|κανε\s+περιληψη|what|how|why|which|when|where|explain|translate|summari[sz]e)(?!\p{L})/iu;
export const MOST_GENERAL_CHARS = 200;
export function isGeneral(text: string): boolean {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 0 && clean.length <= MOST_GENERAL_CHARS && GENERAL.test(clean) && !/[.!?;]\s+\S/u.test(clean.replace(/[:：]\s.*$/u, ""));
}
/** The first layer whole: a general question, and nobody found in it nor in what was answered. Needed, and not enough (above). */
export const passesFirstLayer = (question: string, answer = ""): boolean => isGeneral(question) && findPersonal(question).length === 0 && findPersonal(answer).filter((f) => f !== "name" && f !== "own_life").length === 0;
