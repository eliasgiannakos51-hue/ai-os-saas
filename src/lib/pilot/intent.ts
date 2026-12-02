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
  | "openChat"
  | "firstMessage"
  | "openMessage"
  | "openChart";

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
  | "tradingview"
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
  /** A Telegram chat named by the name it SHOWS, which no link can reach:
   *  only a username or a t.me link opens a chat. */
  | { kind: "needsLink"; app: "telegram"; name: string }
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

const CHAT_WORD = /^(?:group|groups|grupo|chat|channel|γκρουπ|ομάδα|ομαδα|ομάδες|ομαδικη|ομαδική|ομαδικης|κανάλι|καναλι|συνομιλία|συνομιλια)$/iu;

/**
 * The chat a Telegram command names. A username — "@grwm", "t.me/grwm", or
 * one word after "group"/"chat" — opens it. Several words after "chat"
 * are the name the group SHOWS ("community trading titans gold"), which
 * no Telegram link can reach; that is handed back as `display`.
 */
function readChat(text: string): { name?: string; post?: string; display?: string } {
  const link = text.match(/t\.me\/(?:s\/)?([A-Za-z0-9_]{4,32})(?:\/(\d+))?/i);
  if (link) return { name: link[1], post: link[2] };
  const at = text.match(/(?<![\w])@([A-Za-z][\w]{3,31})/);
  if (at) return { name: at[1] };
  const tokens = text.split(/\s+/);
  const isWord = (w: string, re: RegExp) => re.test(w) || (/^[A-Za-z]+$/.test(w) && re.test(unaccent(decodeGreekKeyboard(w))));
  for (let i = 0; i < tokens.length - 1; i++) {
    if (!isWord(tokens[i], CHAT_WORD)) continue;
    const taken: string[] = [];
    for (let j = i + 1; j < tokens.length; j++) {
      const w = tokens[j].replace(/[^\p{L}\p{N}_]/gu, "");
      if (!w || isWord(w, FILLER_WORD) || /^(?:telegram|τελεγραμ)$/iu.test(w)) break;
      taken.push(w);
    }
    if (taken.length === 1 && /^[A-Za-z][\w]{3,31}$/.test(taken[0])) return { name: taken[0] };
    if (taken.length > 1) return { display: taken.join(" ") };
  }
  return {};
}

// Typos kept on purpose ("prot mhnhma" reads «προτ μηνημα»): an omicron for
// the omega and an eta for the upsilon are how this is typed in a hurry.
const FIRST_MESSAGE = /first message|beginning of|start of the chat|πρ[ωο]τ\p{L}*\s+μ[ηιυ]?ν|αρχη της/iu;

/** What the last command opened, for a follow-up that names no app. */
export type PilotPrevious = { app: PilotApp; chat?: string } | null;

/** A Telegram command, or a follow-up to one ("na pas sto chat …"). */
function telegramPlan(typed: string, text: string, previousChat?: string): PilotPlan {
  const found = readChat(typed);
  const chat = found.name || found.display ? found : previousChat ? { name: previousChat } : found;
  if (!chat.name && chat.display) return { kind: "needsLink", app: "telegram", name: chat.display };
  const post = chat.post ?? (chat.name && has(text, FIRST_MESSAGE) ? "1" : undefined);
  const date = readDate(text.split("\n").pop() ?? typed) ?? undefined;
  const steps: PilotStepKey[] = chat.name ? ["openApp", "openChat"] : ["openApp"];
  if (post) steps.push(post === "1" ? "firstMessage" : "openMessage");
  return {
    kind: "open",
    app: "telegram",
    url: chat.name ? `https://t.me/${chat.name}${post ? `/${post}` : ""}` : "https://web.telegram.org/",
    appUrl: chat.name ? `tg://resolve?domain=${chat.name}${post ? `&post=${post}` : ""}` : "tg://",
    query: chat.name ?? "",
    steps,
    seconds: null,
    ...(date && !post ? { date } : {}),
  };
}

// A coin named in a command, as its Binance pair against USDT.
const COINS: Readonly<Record<string, string>> = {
  btc: "BTC", bitcoin: "BTC", μπιτκοιν: "BTC", eth: "ETH", ethereum: "ETH", sol: "SOL", solana: "SOL",
  xrp: "XRP", bnb: "BNB", doge: "DOGE", dogecoin: "DOGE", ada: "ADA", cardano: "ADA", avax: "AVAX",
  link: "LINK", dot: "DOT", matic: "MATIC", ltc: "LTC", litecoin: "LTC", trx: "TRX", ton: "TON", pepe: "PEPE", shib: "SHIB",
};

/** "1m", "5 min", "1 λεπτό", "1h", "4ω", "1d", "ημερήσιο", "weekly" → TradingView's interval. */
export function readInterval(text: string): string | null {
  const m = text.match(/(?<![\p{L}\p{N}])(\d{1,3})\s*(m|min|mins|minute|λ|λεπτ\p{L}*|h|hr|hour|ω|ωρ\p{L}*|d|day|μ|μερ\p{L}*|w|week|ε|εβδ\p{L}*)(?![\p{L}])/iu);
  if (m) {
    const n = Number(m[1]);
    const u = unaccent(m[2]).charAt(0);
    if (/[mλ]/iu.test(u)) return String(n);
    if (/[hω]/iu.test(u)) return String(n * 60);
    if (/[dμ]/iu.test(u)) return n === 1 ? "D" : `${n}D`;
    if (/[wε]/iu.test(u)) return n === 1 ? "W" : `${n}W`;
  }
  if (has(text, /daily|ημερησι/iu)) return "D";
  if (has(text, /weekly|εβδομαδιαι/iu)) return "W";
  return null;
}

/** A TradingView chart: the coin or ticker named, at the interval named. */
function chartPlan(typed: string, text: string): PilotPlan {
  let symbol: string | null = null;
  for (const w of typed.split(/[^A-Za-z\p{Script=Greek}]+/u)) {
    const coin = COINS[w.replace(/[A-Z]/g, (c) => c.toLowerCase())] ?? COINS[unaccent(w).toLocaleLowerCase("el")];
    if (coin) { symbol = `BINANCE:${coin}USDT`; break; }
  }
  if (!symbol) symbol = typed.match(/(?<![A-Za-z])\$?([A-Z]{1,5})(?![A-Za-z])/)?.[1] ?? null;
  const interval = readInterval(text);
  const params = [symbol ? `symbol=${enc(symbol)}` : "", interval ? `interval=${interval}` : ""].filter(Boolean).join("&");
  return {
    kind: "open",
    app: "tradingview",
    url: `https://www.tradingview.com/chart/${params ? `?${params}` : ""}`,
    query: [symbol?.replace(/^BINANCE:/, ""), interval ? (/^\d+$/.test(interval) ? (Number(interval) >= 60 ? `${Number(interval) / 60}h` : `${interval}m`) : interval) : ""].filter(Boolean).join(" · "),
    steps: ["openTab", "openChart"],
    seconds: null,
  };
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

/**
 * `previous` is the app the last command opened: a follow-up that names a
 * chat but no app ("na pas sto chat …" right after Telegram) stays there.
 */
export function planCommand(command: string, previous: PilotPrevious = null): PilotPlan {
  const typed = command.trim();
  if (!typed) return { kind: "unsupported" };
  if (/t\.me\//i.test(typed)) return telegramPlan(typed, `${typed}\n${decodeGreekKeyboard(typed)}`);
  // GREEK ON AN ENGLISH LAYOUT ("uelv na anoijeis to telegram"): the apps
  // and verbs are looked for in the Greek reading too, while names, links
  // and searches keep the spelling the person typed. When the text does
  // not clearly read as Greek, the Greek reading is still tried second —
  // nothing opens without Confirm, so a second look costs nothing.
  const greek = looksLikeGreekKeyboard(typed);
  const first = planWith(typed, greek);
  const plan = first.kind === "unsupported" && !greek ? planWith(typed, true) : first;
  if (plan.kind === "unsupported" && previous?.app === "telegram") {
    const text = `${typed}\n${decodeGreekKeyboard(typed)}`;
    const ofChat = (w: string) => CHAT_WORD.test(w) || /^[A-Za-z]+$/.test(w) && CHAT_WORD.test(unaccent(decodeGreekKeyboard(w)));
    if (typed.split(/\s+/).some(ofChat) || has(text, FIRST_MESSAGE)) return telegramPlan(typed, text, previous.chat);
  }
  return plan;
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
  if (has(text, /telegram|τελεγκραμ|τελεγραμ|τηλεγκραμ/iu)) return telegramPlan(typed, text);
  if (has(text, /trading ?view|τρειντινγκ ?βιου|(?<![\p{L}])tv chart/iu)) return chartPlan(typed, text);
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
