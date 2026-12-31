/**
 * WHAT THE ASSISTANT DOES TO ITS OWN SCREEN WHEN IT IS TOLD (2026-12-31):
 * «τι έχω σήμερα», «δείξε μου τους agents», «κοίτα την οθόνη μου», «μεγάλωσε
 * τον πυρήνα», «άλλαξε χρώμα σε μωβ», «θύμισέ μου…», «βάλε τους agents να…».
 * Read on the device before lib/assistant/decide.ts, which keeps everything
 * that opens a tool, reaches the computer or asks a question.
 *
 * Pure: scripts/tests/assistant-skills.test.mjs runs it.
 */
import { anyWord, plain } from "./decide";
import { ACCENTS, CORES, type AccentKey, type CoreKind } from "./prefs";
import { hearTask, type HeardTask } from "./tasks";

export const VIEWS = ["home", "day", "agents", "computer", "vision", "research", "studio", "memory", "settings"] as const;
export type AssistantView = (typeof VIEWS)[number];

export function readView(raw: unknown): AssistantView {
  return typeof raw === "string" && (VIEWS as readonly string[]).includes(raw) ? (raw as AssistantView) : "home";
}

export type Skill =
  | { kind: "task"; task: HeardTask }
  | { kind: "agenda" }
  | { kind: "status" }
  | { kind: "view"; view: AssistantView }
  | { kind: "look"; at: "screen" | "camera"; question: string }
  /** Keep looking, and speak when something changes (lib/assistant/watch.ts). */
  | { kind: "watch"; at: "screen" | "camera"; goal: string }
  | { kind: "unwatch" }
  | { kind: "core"; op: "bigger" | "smaller" | "full" | "exit" }
  | { kind: "color"; accent: AccentKey }
  | { kind: "shape"; core: CoreKind }
  | { kind: "hands"; on: boolean }
  /** `big`: sixteen at once were asked for (BIG_TEAM in lib/assistant/team.ts). */
  | { kind: "team"; goal: string; big: boolean };


const AGENDA = /^(?:τι (?:εχω|εχουμε)(?: να κανω)?(?: για)?(?: σημερα)?|(?:πεσ μου |δειξε μου )?το προγραμμα(?: μου)?(?: για)?(?: σημερα)?|(?:πεσ μου |δειξε μου )?(?:τισ )?εργασιεσ μου(?: σημερα)?|ενημερωσε με|κανε μου (?:μια )?(?:συντομη )?ενημερωση|ti exw(?: na kanw)?(?: simera| shmera)?|what do i have(?: to do)?(?: today)?|what s on(?: my)?(?: agenda| schedule| calendar)?(?: today)?|brief me|my (?:tasks|agenda|schedule)(?: today)?|good morning briefing)$/;
const STATUS = /^(?:(?:κανε )?(?:αυτο)?ελεγχο?(?: του)?(?: συστηματοσ)?|κατασταση(?: του)? συστηματοσ|ολα (?:καλα|ενταξει)(?: με το συστημα)?|δουλευουν ολα|system (?:status|check)|run diagnostics|diagnostics|status)$/;
const GO = /^(?:ανοιξε|δειξε(?: μου)?|πηγαινε|παμε|φερε(?: μου)?|open|show(?: me)?|go to|anoixe|dikse(?: mou)?|deixe(?: mou)?)\s+(?:(?:στο|στα|στη|στην|στισ|στουσ|το|τα|τη|την|τισ|τουσ|the|my|sto|sta|to|ta|tous|toys|tin|ti)\s+)?(.+)$/;
const PLACES: [AssistantView, RegExp][] = [
  ["home", /^(?:αρχικη(?: οθονη)?|home|αρχη|arxiki)$/],
  ["day", /^(?:(?:η )?μερα μου|ημερα μου|ημερολογιο(?: μου)?|προγραμμα(?: μου)?|εργασιεσ(?: μου)?|my day|calendar|tasks|day|mera mou)$/],
  ["agents", /^(?:agents?|πρακτορεσ|ομαδα(?: μου)?|agent command center|command center|omada)$/],
  ["computer", /^(?:ελεγχο(?:σ)? υπολογιστη|computer control)$/],
  ["vision", /^(?:οραση|vision|καμερα|camera|orasi)$/],
  ["research", /^(?:ερευνητικο(?: εργαστηριο)?|εργαστηριο|research lab|lab)$/],
  ["studio", /^(?:creative studio|δημιουργικο(?: studio)?|studio|στουντιο)$/],
  ["memory", /^(?:μνημη(?: μου| σου)?|γνωση|memory|knowledge(?: brain)?|mnimi)$/],
  ["settings", /^(?:ρυθμισεισ(?: σου)?|settings|rythmiseis)$/],
];
const LOOK_SCREEN = /(?:κοιτα(?:ξε)?|δεσ|διαβασε|εξηγησε(?: μου)?|αναλυσε|τι (?:βλεπεισ|δειχνει|γραφει|λεει)|look at|read|explain|what(?: s| is)?|koita|des)(?:\s\S+){0,4}?\s(?:οθονη|screen|othoni)(?![\p{L}])/u;
const LOOK_CAMERA = /(?:κοιτα(?:ξε)? (?:με|εδω|αυτο|τι κραταω)|τι βλεπεισ(?: (?:εδω|στην καμερα|τωρα|μπροστα σου))?$|τι κραταω|τι ειναι αυτο που (?:κραταω|σου δειχνω)|δεσ (?:με|εδω|αυτο)|what (?:do you see|am i holding|is this i m holding)|look at (?:me|this)|koita me|ti vlepeis)/;
const WATCH = /^(?:παρακολουθ(?:α|ησε)|προσεχε|εχε το νου σου(?: σε| στην)?|watch|keep (?:an eye on|watching)|monitor|parakolouth(?:a|ise))(?:\s|$)/;
const WATCH_CAMERA = /(?<![\p{L}])(?:καμερα|camera|χωρο|δωματιο|room)(?![\p{L}])/u;
const WATCH_SCREEN = /(?<![\p{L}])(?:οθονη|screen|othoni|παραθυρο|window)(?![\p{L}])/u;
const UNWATCH = /^(?:(?:σταματα|παψε|μην)(?: να)? (?:παρακολουθ(?:εισ|ησεισ)|κοιτασ|βλεπεισ)|stop (?:watching|looking|monitoring))(?:\s.*)?$/;
const BIGGER = /^(?:μεγαλωσε|μεγαλωσε τον πυρηνα|πιο μεγαλο|bigger|make it bigger|zoom in|megalwse)(?: το| τον πυρηνα| the core)?$/;
const SMALLER = /^(?:μικρυνε|μικρυνε τον πυρηνα|πιο μικρο|smaller|make it smaller|zoom out|mikryne)(?: το| τον πυρηνα| the core)?$/;
const FULL = /^(?:(?:βαλε |κανε )?(?:το )?(?:σε )?πληρησ? οθονη|full ?screen|iron man mode|jarvis mode|plhrhs othonh|pliris othoni)$/;
const EXIT = /^(?:βγεσ(?: απο(?: την)? πληρη οθονη)?|κλεισε την πληρη οθονη|exit(?: full ?screen)?|vges)$/;
const HANDS = /^(?:(ανοιξε|αναψε|ενεργοποιησε|βαλε|turn on|open|enable|anoixe)|(κλεισε|σβησε|απενεργοποιησε|turn off|close|disable|kleise))\s+(?:τα |ta |the |my )?(?:χερια|χειρονομιεσ|xeria|hands?|gestures)$/;
const TEAM = /^(?:(?:βαλε|πεσ|αναθεσε|ξεκινα|στειλε|have|let|ask|get|tell|vale)\s+(?:σε |στουσ |τουσ |την |τη |στη |στην |tous |the |my |all |ολουσ |ολη |ολοι |μεγαλη |big |whole |δεκαεξι |sixteen |16 )*(?:agents?|πρακτορεσ|ομαδα(?: σου| μου)?|team)(?:\s+(?:να|to|na))?|(?:νεα )?αποστολη|(?:new )?mission)\s+(.{6,})$/;

const BIG = /(?<![\p{L}\p{N}])(?:16|δεκαεξι|sixteen|ολουσ τουσ|ολη την|μεγαλη ομαδα|all (?:the |my )?agents|big team|whole team)(?![\p{L}\p{N}])/u;

const COLOR_WORDS: Record<AccentKey, string> = {
  cyan: "κυανο|γαλαζιο|μπλε|γαλανο|cyan|blue|mple", violet: "μωβ|μοβ|βιολετι|violet|purple|mov|mwv", emerald: "πρασινο|σμαραγδι|green|emerald|prasino",
  crimson: "κοκκινο|red|crimson|kokkino", amber: "πορτοκαλι|κιτρινο|χρυσο|orange|yellow|gold|amber|portokali", ice: "λευκο|ασπρο|παγο|white|ice|lefko|aspro",
};
const COLOR_LEAD = /(?:χρωμα|color|colour|xrwma|xroma|γινε|κανε το|turn|go)/;
const SHAPE_WORDS: Record<CoreKind, string> = { reactor: "αντιδραστηρα|reactor|τροχιεσ", pearl: "μαργαριταρι|σφαιρα|pearl|sphere", neural: "νευρωνικο|νευρωνεσ|neural|brain" };

export function hearSkill(said: string, now: Date): Skill | null {
  const text = said.trim();
  const p = plain(text);
  if (!p) return null;
  const task = hearTask(text, now);
  if (task) return { kind: "task", task };
  if (AGENDA.test(p)) return { kind: "agenda" };
  if (STATUS.test(p)) return { kind: "status" };
  if (BIGGER.test(p)) return { kind: "core", op: "bigger" };
  if (SMALLER.test(p)) return { kind: "core", op: "smaller" };
  if (FULL.test(p)) return { kind: "core", op: "full" };
  if (EXIT.test(p)) return { kind: "core", op: "exit" };
  const hands = p.match(HANDS);
  if (hands) return { kind: "hands", on: Boolean(hands[1]) };
  const team = p.match(TEAM);
  if (team) return { kind: "team", goal: text, big: BIG.test(p.slice(0, p.length - team[1].length)) };
  if (UNWATCH.test(p)) return { kind: "unwatch" };
  if (WATCH.test(p) && (WATCH_SCREEN.test(p) || WATCH_CAMERA.test(p))) return { kind: "watch", at: WATCH_CAMERA.test(p) ? "camera" : "screen", goal: text };
  if (LOOK_SCREEN.test(p)) return { kind: "look", at: "screen", question: text };
  if (LOOK_CAMERA.test(p)) return { kind: "look", at: "camera", question: text };
  if (p.split(" ").length <= 7) {
    if (COLOR_LEAD.test(p)) for (const a of ACCENTS) if (anyWord(COLOR_WORDS[a]).test(p)) return { kind: "color", accent: a };
    if (anyWord("πυρηνα|πυρηνασ|core|μορφη|shape|pyrina").test(p)) for (const c of CORES) if (anyWord(SHAPE_WORDS[c]).test(p)) return { kind: "shape", core: c };
  }
  const go = p.match(GO);
  if (go) for (const [view, re] of PLACES) if (re.test(go[1])) return { kind: "view", view };
  return null;
}
