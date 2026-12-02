/**
 * WHAT A PILOT COMMAND ASKS FOR, AS SOMETHING A BROWSER CAN REALLY DO.
 *
 * Run: node scripts/tests/pilot-intent.test.mjs
 * Read by: src/components/pilot/pilot-shell.tsx
 *
 * Pure and client-safe. A command becomes one PilotPlan: the address that
 * will open in a new tab and the steps that address carries out. Nothing
 * here pretends: every step is something the opened page does on arrival
 * (a search already typed, a video already at its second). A command this
 * cannot turn into an address is "unsupported", and the screen says so
 * rather than drawing steps that do not happen.
 *
 * Greek and English, matched with /i regexes — no lower-cased copy of the
 * text is kept (scripts/tests/accent-search.test.mjs).
 */

import { decodeGreekKeyboard, looksLikeGreekKeyboard } from "@/lib/text/greek-keyboard";

export type PilotStepKey =
  | "openTab"
  | "openSite"
  | "typeSearch"
  | "openVideo"
  | "seek"
  | "newDoc"
  | "compose"
  | "route"
  | "newEvent"
  | "openApp"
  | "openChat";

export type PilotApp =
  | "youtube"
  | "google"
  | "maps"
  | "email"
  | "docs"
  | "sheets"
  | "slides"
  | "calendar"
  | "spotify"
  | "shopping"
  | "whatsapp"
  | "translate"
  | "telegram"
  | "discord"
  | "slack"
  | "zoom"
  | "teams"
  | "notion"
  | "vscode"
  | "link";

export type PilotPlan =
  | {
      kind: "open";
      app: PilotApp;
      /** The web address — opened in a new tab, or offered when the app does not open. */
      url: string;
      /** The installed app's own address (tg://, spotify:, …), tried first when present. */
      appUrl?: string;
      query: string;
      steps: PilotStepKey[];
      seconds: number | null;
      /** A date named in the command that no link can reach (Telegram), as typed. */
      date?: string;
    }
  | { kind: "unsupported" };

const enc = encodeURIComponent;
// Accents ignored on both sides: a Greek reading of the English layout has
// none («οδηγιες»), and people type «οδηγιες» on a Greek keyboard too.
const unaccent = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "");
const has = (text: string, re: RegExp) => re.test(text) || new RegExp(unaccent(re.source), re.flags).test(unaccent(text));

/** "στο 2:30", "minute 5", "στο 5ο λεπτό", "at 90s" → seconds. */
export function readSeconds(text: string): number | null {
  const clock = text.match(/(?<![\p{L}\p{N}])(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\p{L}\p{N}])/u);
  if (clock) {
    const [a, b, c] = [clock[1], clock[2], clock[3]].map((v) => (v === undefined ? undefined : Number(v)));
    return c === undefined ? a! * 60 + b! : a! * 3600 + b! * 60 + c;
  }
  const min = text.match(/(\d{1,3})\s*(?:ο|η|ου)?\s*(?:λεπτ|min(?![\p{L}\p{N}])|mins(?![\p{L}\p{N}])|minute|')/iu)
    ?? text.match(/(?:λεπτό|minute)\s*(\d{1,3})/i);
  if (min) return Number(min[1]) * 60;
  const sec = text.match(/(\d{1,4})\s*(?:s(?![\p{L}\p{N}])|sec|δευτ)/iu);
  if (sec) return Number(sec[1]);
  return null;
}

/** A YouTube video id named by a link in the text. */
export function readVideoId(text: string): string | null {
  const m = text.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s]*&)?v=|shorts\/|embed\/))([A-Za-z0-9_-]{11})/i);
  return m ? m[1] : null;
}

// The words that say WHICH app and HOW, removed so what is left is WHAT.
const FILLER = new RegExp(
  [
    "άνοιξε", "ανοιξε", "άνοιγμα", "πήγαινε", "πηγαινε", "πάνε", "πάμε", "βάλε", "βαλε", "παίξε", "παιξε",
    "ψάξε", "ψαξε", "βρες", "δείξε", "δειξε", "θέλω", "θελω", "μου", "και", "στο", "στη", "στην", "στον",
    "το", "τη", "την", "τον", "τα", "για", "ένα", "μια", "με", "σε", "από", "απο",
    "open", "go", "to", "play", "search", "find", "show", "me", "for", "on", "in", "the", "a", "an",
    "and", "at", "please", "βίντεο", "βιντεο", "video", "youtube", "γιουτιουμπ", "google", "γκουγκλ",
    "spotify", "amazon", "skroutz", "whatsapp",
    "χάρτη", "χαρτη", "χάρτες", "χαρτες", "maps", "map", "οδηγίες", "directions", "πώς", "πως", "πάω", "παω",
    "αγόρασε", "αγορασε", "buy", "shop", "μετάφρασε", "μεταφρασε", "translate", "στείλε", "στειλε", "send",
    "email", "mail", "μέιλ", "μειλ", "μήνυμα", "μηνυμα", "message",
    "να", "πας", "πάς", "θέλεις", "θελεις", "ανοίξεις", "ανοιξεις", "κάνε", "κανε", "φτιάξε", "φτιαξε",
    "μπες", "μπεις", "μπαινε", "app", "εφαρμογή", "εφαρμογη", "telegram", "τελεγραμ", "discord", "slack",
    "zoom", "teams", "notion", "group", "γκρουπ", "ομάδα", "ομαδα", "channel", "κανάλι", "καναλι",
  ].join("|"),
  "giu",
);

// Said to Spotify, «μουσική» names the app; said to YouTube it is part of the search.
const MUSIC_WORDS = /(?<![\p{L}])(?:μουσική|μουσικη|music|τραγούδι|τραγουδι|song)(?![\p{L}])/giu;
const MUSIC_WORD = /^(?:μουσικη|μουσικης|τραγουδι|τραγουδια)$/iu;

const FILLER_WORD = new RegExp(`^(?:${unaccent(FILLER.source)})$`, "iu");

/** Greek typed on an English layout: a Latin word whose Greek reading is
 *  one of the filler words above goes too ("uelv" is θελω, "pas" is πας). */
function dropTypedFiller(text: string, typedGreek: boolean, alsoDropWord?: RegExp): string {
  if (!typedGreek) return text;
  return text
    .split(/(\s+)/)
    .map((w) => {
      if (!/^[A-Za-z]+$/.test(w)) return w;
      const read = decodeGreekKeyboard(w);
      return FILLER_WORD.test(unaccent(read)) || (alsoDropWord?.test(read) ?? false) ? " " : w;
    })
    .join("");
}

/** What is left of the command once the app, the verbs and the time are taken out. */
export function readQuery(text: string, alsoDrop?: RegExp, typedGreek = looksLikeGreekKeyboard(text), alsoDropWord?: RegExp): string {
  return dropTypedFiller(alsoDrop ? text.replace(alsoDrop, " ") : text, typedGreek, alsoDropWord)
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/(?<![\p{L}\p{N}])\d{1,2}:\d{2}(?::\d{2})?(?![\p{L}\p{N}])/gu, " ")
    .replace(/\d{1,4}\s*(?:ο|η|ου)?\s*(?:λεπτ\S*|min\S*|minute\S*|sec\S*|δευτ\S*|s(?![\p{L}\p{N}])|')/giu, " ")
    .replace(/(?:λεπτό|minute)\s*\d{1,3}/giu, " ")
    .replace(new RegExp(`(?<![\\p{L}])(?:${FILLER.source})(?![\\p{L}])`, "giu"), " ")
    .replace(/["«»“”.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "17 Νοεμβρίου", "17 noembrioy" (Greek on an English layout), "Nov 17" — as typed, or null. */
export function readDate(text: string): string | null {
  const month = "(?:ιαν|φεβ|μαρ|απρ|μαι|μαΐ|ιουν|ιουλ|αυγ|σεπ|οκτ|νοε|δεκ|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|ian|feb|noe|dek|okt|aug|ioyn|ioyl|ayg)\\p{L}*";
  const m = text.match(new RegExp(`(?<![\\p{L}\\p{N}])\\d{1,2}\\s+${month}`, "iu")) ?? text.match(new RegExp(`(?<![\\p{L}])${month}\\s+\\d{1,2}(?![\\p{N}])`, "iu"));
  return m ? m[0] : null;
}

/** The name after "group", "κανάλι", "@" … in a Telegram command, spelled as typed. */
function readChatName(text: string): string | null {
  const at = text.match(/(?<![\w])@([A-Za-z][\w]{3,31})/);
  if (at) return at[1];
  const tokens = text.split(/\s+/);
  for (let i = 0; i < tokens.length - 1; i++) {
    const word = tokens[i];
    const read = /^[A-Za-z]+$/.test(word) ? decodeGreekKeyboard(word) : word;
    if (/^(?:group|groups|grupo|chat|channel|γκρουπ|ομάδα|ομαδα|ομάδες|κανάλι|καναλι|συνομιλία|συνομιλια)$/iu.test(word) || /^(?:γκρουπ|ομαδα|καναλι|συνομιλια)$/iu.test(read)) {
      const name = tokens[i + 1].replace(/[^\w]/g, "");
      if (/^[A-Za-z][\w]{3,31}$/.test(name)) return name;
    }
  }
  return null;
}

/** Apps opened in the app itself when installed: its own address, and the web one. */
const APP_LINKS: ReadonlyArray<{ app: PilotApp; re: RegExp; appUrl: string; url: string }> = [
  { app: "discord", re: /discord|ντισκορντ/iu, appUrl: "discord://", url: "https://discord.com/app" },
  { app: "slack", re: /slack|σλακ/iu, appUrl: "slack://open", url: "https://app.slack.com/client" },
  { app: "zoom", re: /(?<![\p{L}])zoom(?![\p{L}])|ζουμ/iu, appUrl: "zoommtg://", url: "https://zoom.us/" },
  { app: "teams", re: /(?<![\p{L}])teams(?![\p{L}])/iu, appUrl: "msteams:", url: "https://teams.microsoft.com/" },
  { app: "notion", re: /notion|νοσιον/iu, appUrl: "notion://", url: "https://www.notion.so/" },
  { app: "vscode", re: /vs ?code|visual studio code/iu, appUrl: "vscode://", url: "https://vscode.dev/" },
];

export function planCommand(command: string): PilotPlan {
  const typed = command.trim();
  if (!typed) return { kind: "unsupported" };
  // GREEK ON AN ENGLISH LAYOUT ("uelv na anoijeis to telegram"): the apps
  // and verbs are looked for in the Greek reading too, while names, links
  // and searches keep the spelling the person typed. When the text does
  // not clearly read as Greek, the Greek reading is still tried second —
  // nothing opens without Confirm, so a second look costs nothing.
  const greek = looksLikeGreekKeyboard(typed);
  const first = planWith(typed, greek);
  return first.kind === "unsupported" && !greek ? planWith(typed, true) : first;
}

function planWith(typed: string, typedGreek: boolean): PilotPlan {
  const text = typedGreek ? `${typed}\n${decodeGreekKeyboard(typed)}` : typed;
  const seconds = readSeconds(typed);
  const query = readQuery(typed, undefined, typedGreek);
  const open = (app: PilotApp, url: string, steps: PilotStepKey[], secs: number | null = null): PilotPlan => ({
    kind: "open", app, url, query, steps, seconds: secs,
  });

  // A YouTube link: that video, at that second if one was named.
  const id = readVideoId(text);
  if (id) {
    const t = seconds !== null ? `&t=${seconds}s` : "";
    return open("youtube", `https://www.youtube.com/watch?v=${id}${t}`, seconds !== null ? ["openTab", "openVideo", "seek"] : ["openTab", "openVideo"], seconds);
  }
  if (has(text, /youtube|γιουτιουμπ|βίντεο|βιντεο|(?<![\p{L}\p{N}])video(?![\p{L}\p{N}])/iu)) {
    if (!query) return open("youtube", "https://www.youtube.com/", ["openTab", "openSite"]);
    // Without a link there is no video id, so the minute cannot be reached:
    // the search is opened and `seconds` is handed back for the screen to say so.
    return open("youtube", `https://www.youtube.com/results?search_query=${enc(query)}`, ["openTab", "typeSearch"], seconds);
  }
  if (has(text, /telegram|τελεγκραμ|τελεγραμ|τηλεγκραμ/iu)) {
    const name = readChatName(typed);
    const date = readDate(text.split("\n").pop() ?? typed) ?? undefined;
    return {
      kind: "open",
      app: "telegram",
      url: name ? `https://t.me/${name}` : "https://web.telegram.org/",
      appUrl: name ? `tg://resolve?domain=${name}` : "tg://",
      query: name ?? "",
      steps: name ? ["openApp", "openChat"] : ["openApp"],
      seconds: null,
      ...(date ? { date } : {}),
    };
  }
  for (const a of APP_LINKS) if (has(text, a.re)) return { kind: "open", app: a.app, url: a.url, appUrl: a.appUrl, query: "", steps: ["openApp"], seconds: null };
  if (has(text, /spotify|μουσικ|(?<![\p{L}\p{N}])music(?![\p{L}\p{N}])|τραγούδ|τραγουδ|(?<![\p{L}\p{N}])song(?![\p{L}\p{N}])/iu)) {
    const song = readQuery(typed, MUSIC_WORDS, typedGreek, MUSIC_WORD);
    return song
      ? { ...(open("spotify", `https://open.spotify.com/search/${enc(song)}`, ["openApp", "typeSearch"]) as Extract<PilotPlan, { kind: "open" }>), query: song, appUrl: `spotify:search:${enc(song)}` }
      : { ...(open("spotify", "https://open.spotify.com/", ["openApp"]) as Extract<PilotPlan, { kind: "open" }>), appUrl: "spotify:" };
  }
  if (has(text, /χάρτ|χαρτ|(?<![\p{L}\p{N}])maps?(?![\p{L}\p{N}])|οδηγίες|directions|πώς πάω|πως παω/iu)) {
    return open("maps", `https://www.google.com/maps/search/?api=1&query=${enc(query)}`, ["openTab", "route"]);
  }
  if (has(text, /(?<![\p{L}\p{N}])sheets?(?![\p{L}\p{N}])|υπολογιστικ|spreadsheet/iu)) return open("sheets", "https://sheets.new", ["openTab", "newDoc"]);
  if (has(text, /(?<![\p{L}\p{N}])slides(?![\p{L}\p{N}])|παρουσίαση|παρουσιαση|presentation/iu)) return open("slides", "https://slides.new", ["openTab", "newDoc"]);
  if (has(text, /(?<![\p{L}\p{N}])docs?(?![\p{L}\p{N}])|έγγραφο|εγγραφο|document/iu)) return open("docs", "https://docs.new", ["openTab", "newDoc"]);
  if (has(text, /ημερολόγ|ημερολογ|calendar|ραντεβού|ραντεβου|(?<![\p{L}\p{N}])event(?![\p{L}\p{N}])|συνάντηση|συναντηση|meeting/iu)) {
    return open("calendar", `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${enc(query)}`, ["openTab", "newEvent"]);
  }
  if (has(text, /whatsapp|γουατσαπ|βατσαπ/iu)) {
    return { ...(open("whatsapp", `https://wa.me/?text=${enc(query)}`, ["openApp", "compose"]) as Extract<PilotPlan, { kind: "open" }>), appUrl: `whatsapp://send?text=${enc(query)}` };
  }
  if (has(text, /e-?mail|μέιλ|μειλ|(?<![\p{L}\p{N}])mail(?![\p{L}\p{N}])/iu)) {
    const to = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] ?? "";
    const body = query.replace(to, "").trim();
    return open("email", `mailto:${to}?body=${enc(body)}`, ["openTab", "compose"]);
  }
  if (has(text, /μετάφρασ|μεταφρασ|translate/i)) {
    return open("translate", `https://translate.google.com/?sl=auto&tl=en&text=${enc(query)}&op=translate`, ["openTab", "typeSearch"]);
  }
  if (has(text, /skroutz/i)) return open("shopping", `https://www.skroutz.gr/search?keyphrase=${enc(query)}`, ["openTab", "typeSearch"]);
  if (has(text, /amazon|αγόρασ|αγορασ|(?<![\p{L}\p{N}])buy(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])shop/iu)) return open("shopping", `https://www.amazon.com/s?k=${enc(query)}`, ["openTab", "typeSearch"]);

  // A bare address: open it.
  const link = text.match(/https?:\/\/\S+/i)?.[0];
  if (link) return open("link", link, ["openTab", "openSite"]);
  if (has(text, /google|γκουγκλ|ψάξε|ψαξε|(?<![\p{L}\p{N}])search(?![\p{L}\p{N}])|βρες|(?<![\p{L}\p{N}])find(?![\p{L}\p{N}])/iu) && query) {
    return open("google", `https://www.google.com/search?q=${enc(query)}`, ["openTab", "typeSearch"]);
  }
  return { kind: "unsupported" };
}
