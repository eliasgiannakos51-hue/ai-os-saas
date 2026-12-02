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

export type PilotStepKey =
  | "openTab"
  | "openSite"
  | "typeSearch"
  | "openVideo"
  | "seek"
  | "newDoc"
  | "compose"
  | "route"
  | "newEvent";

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
  | "link";

export type PilotPlan =
  | { kind: "open"; app: PilotApp; url: string; query: string; steps: PilotStepKey[]; seconds: number | null }
  | { kind: "unsupported" };

const enc = encodeURIComponent;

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
  ].join("|"),
  "giu",
);

// Said to Spotify, «μουσική» names the app; said to YouTube it is part of the search.
const MUSIC_WORDS = /(?<![\p{L}])(?:μουσική|μουσικη|music|τραγούδι|τραγουδι|song)(?![\p{L}])/giu;

/** What is left of the command once the app, the verbs and the time are taken out. */
export function readQuery(text: string, alsoDrop?: RegExp): string {
  return (alsoDrop ? text.replace(alsoDrop, " ") : text)
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/(?<![\p{L}\p{N}])\d{1,2}:\d{2}(?::\d{2})?(?![\p{L}\p{N}])/gu, " ")
    .replace(/\d{1,4}\s*(?:ο|η|ου)?\s*(?:λεπτ\S*|min\S*|minute\S*|sec\S*|δευτ\S*|s(?![\p{L}\p{N}])|')/giu, " ")
    .replace(/(?:λεπτό|minute)\s*\d{1,3}/giu, " ")
    .replace(new RegExp(`(?<![\\p{L}])(?:${FILLER.source})(?![\\p{L}])`, "giu"), " ")
    .replace(/["«»“”.,!?;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const has = (text: string, re: RegExp) => re.test(text);

export function planCommand(command: string): PilotPlan {
  const text = command.trim();
  if (!text) return { kind: "unsupported" };
  const seconds = readSeconds(text);
  const query = readQuery(text);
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
  if (has(text, /spotify|μουσικ|(?<![\p{L}\p{N}])music(?![\p{L}\p{N}])|τραγούδ|τραγουδ|(?<![\p{L}\p{N}])song(?![\p{L}\p{N}])/iu)) {
    const song = readQuery(text, MUSIC_WORDS);
    return song
      ? { ...(open("spotify", `https://open.spotify.com/search/${enc(song)}`, ["openTab", "typeSearch"]) as Extract<PilotPlan, { kind: "open" }>), query: song }
      : open("spotify", "https://open.spotify.com/", ["openTab", "openSite"]);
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
  if (has(text, /whatsapp/i)) return open("whatsapp", `https://wa.me/?text=${enc(query)}`, ["openTab", "compose"]);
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
