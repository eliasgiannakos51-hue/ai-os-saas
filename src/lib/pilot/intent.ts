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
  | "site"
  | "link";

export type PilotPlan =
  | {
      kind: "open";
      app: PilotApp;
      /** The site's own name, for an entry of SITES (app "site"). */
      appLabel?: string;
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
  /** Something to keep: saved to Notes (api/notes) on Confirm, with no page opened. */
  | { kind: "note"; title: string; body: string }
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
    "zoom", "teams", "notion", "group", "γκρουπ", "του", "της", "των", "tou", "ths", "ομάδα", "ομαδα", "channel", "κανάλι", "καναλι",
  ].join("|"),
  "giu",
);

// Said to Spotify, «μουσική» names the app; said to YouTube it is part of the search.
const MUSIC_WORDS = /(?<![\p{L}])(?:μουσική|μουσικη|music|τραγούδι|τραγουδι|song)(?![\p{L}])/giu;
const MUSIC_WORD = /^(?:μουσικη|μουσικης|τραγουδι|τραγουδια)$/iu;

const FILLER_WORD = new RegExp(`^(?:${unaccent(FILLER.source)})$`, "iu");

/** Greek typed on an English layout: a Latin word whose Greek reading is
 *  one of the filler words above goes too ("uelv" is θελω, "pas" is πας). */
// Run on every command, not only on one that reads as Greek as a whole:
// "anoije to instagram tou cristiano" has one common Greek word, too few to
// call the sentence Greek, and its «άνοιξε» must still leave the search.
function dropTypedFiller(text: string, _typedGreek: boolean, alsoDropWord?: RegExp): string {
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

/**
 * KNOWN BY HEART: popular sites and apps, each with where a search lands
 * and its app link when it has one. A command naming one opens it at
 * once and free; everything not here goes to the model (api/pilot/plan).
 * Add a row, not a branch: `name` is what the screen says, `re` what a
 * command calls it (Latin, Greek, and as typed on an English layout).
 */
type Site = { name: string; re: RegExp; home: string; search?: (q: string) => string; app?: (q: string) => string };
const SITES: ReadonlyArray<Site> = [
  { name: "Instagram", re: /instagram|ινσταγκραμ|ινσταγραμ|(?<![\p{L}])insta(?![\p{L}])/iu, home: "https://www.instagram.com/", search: (q) => `https://www.instagram.com/explore/search/keyword/?q=${enc(q)}`, app: () => "instagram://app" },
  { name: "TikTok", re: /tik ?tok|τικ ?τοκ/iu, home: "https://www.tiktok.com/", search: (q) => `https://www.tiktok.com/search?q=${enc(q)}` },
  { name: "Facebook", re: /facebook|φεισμπουκ|(?<![\p{L}])fb(?![\p{L}])/iu, home: "https://www.facebook.com/", search: (q) => `https://www.facebook.com/search/top?q=${enc(q)}`, app: () => "fb://" },
  { name: "X", re: /twitter|τουιτερ|(?<![\p{L}\p{N}.])x\.com/iu, home: "https://x.com/", search: (q) => `https://x.com/search?q=${enc(q)}` },
  { name: "Reddit", re: /reddit|ρεντιτ/iu, home: "https://www.reddit.com/", search: (q) => `https://www.reddit.com/search/?q=${enc(q)}` },
  { name: "LinkedIn", re: /linked ?in|λινκτιν/iu, home: "https://www.linkedin.com/", search: (q) => `https://www.linkedin.com/search/results/all/?keywords=${enc(q)}` },
  { name: "Pinterest", re: /pinterest|πιντερεστ/iu, home: "https://www.pinterest.com/", search: (q) => `https://www.pinterest.com/search/pins/?q=${enc(q)}` },
  { name: "Snapchat", re: /snapchat|σναπτσατ/iu, home: "https://www.snapchat.com/" },
  { name: "Netflix", re: /netflix|νετφλιξ/iu, home: "https://www.netflix.com/", search: (q) => `https://www.netflix.com/search?q=${enc(q)}` },
  { name: "Twitch", re: /twitch|τουιτς/iu, home: "https://www.twitch.tv/", search: (q) => `https://www.twitch.tv/search?term=${enc(q)}` },
  { name: "Kick", re: /(?<![\p{L}])kick\.com|(?<![\p{L}])kick stream/iu, home: "https://kick.com/" },
  { name: "Disney+", re: /disney/iu, home: "https://www.disneyplus.com/" },
  { name: "Prime Video", re: /prime video/iu, home: "https://www.primevideo.com/", search: (q) => `https://www.primevideo.com/search/?phrase=${enc(q)}` },
  { name: "IMDb", re: /imdb/iu, home: "https://www.imdb.com/", search: (q) => `https://www.imdb.com/find/?q=${enc(q)}` },
  { name: "SoundCloud", re: /soundcloud|σαουντκλαουντ/iu, home: "https://soundcloud.com/", search: (q) => `https://soundcloud.com/search?q=${enc(q)}` },
  { name: "Apple Music", re: /apple music/iu, home: "https://music.apple.com/", search: (q) => `https://music.apple.com/search?term=${enc(q)}` },
  { name: "Deezer", re: /deezer/iu, home: "https://www.deezer.com/", search: (q) => `https://www.deezer.com/search/${enc(q)}` },
  { name: "Binance", re: /binance|μπαιναντς|μπαϊνανς|μπαινανς/iu, home: "https://www.binance.com/", search: (q) => { const c = q.match(/[A-Za-z]{2,6}/)?.[0]; return c ? `https://www.binance.com/en/trade/${c.toUpperCase()}_USDT` : "https://www.binance.com/en/markets"; } },
  { name: "Coinbase", re: /coinbase/iu, home: "https://www.coinbase.com/" },
  { name: "Bybit", re: /bybit/iu, home: "https://www.bybit.com/" },
  { name: "CoinMarketCap", re: /coin ?market ?cap|(?<![\p{L}])cmc(?![\p{L}])/iu, home: "https://coinmarketcap.com/", search: (q) => `https://coinmarketcap.com/search/?q=${enc(q)}` },
  { name: "CoinGecko", re: /coin ?gecko/iu, home: "https://www.coingecko.com/", search: (q) => `https://www.coingecko.com/en/search?query=${enc(q)}` },
  { name: "Yahoo Finance", re: /yahoo finance/iu, home: "https://finance.yahoo.com/", search: (q) => `https://finance.yahoo.com/quote/${enc(q.toUpperCase())}` },
  { name: "Investing.com", re: /investing\.com|investing com/iu, home: "https://www.investing.com/", search: (q) => `https://www.investing.com/search/?q=${enc(q)}` },
  { name: "PayPal", re: /paypal|πεϊπαλ|πειπαλ/iu, home: "https://www.paypal.com/" },
  { name: "Revolut", re: /revolut|ρεβολουτ/iu, home: "https://app.revolut.com/" },
  { name: "eBay", re: /(?<![\p{L}])ebay|ιμπει/iu, home: "https://www.ebay.com/", search: (q) => `https://www.ebay.com/sch/i.html?_nkw=${enc(q)}` },
  { name: "AliExpress", re: /ali ?express/iu, home: "https://www.aliexpress.com/", search: (q) => `https://www.aliexpress.com/wholesale?SearchText=${enc(q)}` },
  { name: "Temu", re: /(?<![\p{L}])temu(?![\p{L}])|τεμου/iu, home: "https://www.temu.com/", search: (q) => `https://www.temu.com/search_result.html?search_key=${enc(q)}` },
  { name: "SHEIN", re: /shein|σιν(?![\p{L}])/iu, home: "https://www.shein.com/", search: (q) => `https://www.shein.com/pdsearch/${enc(q)}/` },
  { name: "Etsy", re: /etsy/iu, home: "https://www.etsy.com/", search: (q) => `https://www.etsy.com/search?q=${enc(q)}` },
  { name: "Vinted", re: /vinted|βιντεντ/iu, home: "https://www.vinted.gr/", search: (q) => `https://www.vinted.gr/catalog?search_text=${enc(q)}` },
  { name: "Car.gr", re: /car\.gr|(?<![\p{L}])car gr(?![\p{L}])/iu, home: "https://www.car.gr/", search: (q) => `https://www.car.gr/classifieds/cars/?q=${enc(q)}` },
  { name: "Spitogatos", re: /spitogatos|σπιτογατος|σπιτόγατος/iu, home: "https://www.spitogatos.gr/" },
  { name: "Wolt", re: /wolt|βολτ(?![\p{L}])/iu, home: "https://wolt.com/el/grc", search: (q) => `https://wolt.com/el/search?q=${enc(q)}` },
  { name: "efood", re: /e-?food|ιφουντ/iu, home: "https://www.e-food.gr/" },
  { name: "Booking.com", re: /booking/iu, home: "https://www.booking.com/", search: (q) => `https://www.booking.com/searchresults.html?ss=${enc(q)}` },
  { name: "Airbnb", re: /airbnb|ερμπιενμπι/iu, home: "https://www.airbnb.com/", search: (q) => `https://www.airbnb.com/s/${enc(q)}/homes` },
  { name: "Google Flights", re: /flights|πτήσ|πτησ|εισιτήρια|εισιτηρια/iu, home: "https://www.google.com/travel/flights", search: (q) => `https://www.google.com/travel/flights?q=${enc(`flights ${q}`)}` },
  { name: "Waze", re: /waze|γουεϊζ|γουειζ/iu, home: "https://www.waze.com/live-map", search: (q) => `https://www.waze.com/ul?q=${enc(q)}&navigate=yes` },
  { name: "Uber", re: /(?<![\p{L}])uber(?![\p{L}])|ουμπερ/iu, home: "https://m.uber.com/" },
  { name: "Bolt", re: /(?<![\p{L}])bolt(?![\p{L}])/iu, home: "https://bolt.eu/" },
  { name: "Gmail", re: /gmail|τζιμειλ/iu, home: "https://mail.google.com/", search: (q) => `https://mail.google.com/mail/u/0/#search/${enc(q)}` },
  { name: "Outlook", re: /outlook|hotmail/iu, home: "https://outlook.live.com/mail/" },
  { name: "Google Drive", re: /google drive|(?<![\p{L}])drive(?![\p{L}])|ντραϊβ/iu, home: "https://drive.google.com/", search: (q) => `https://drive.google.com/drive/search?q=${enc(q)}` },
  { name: "Dropbox", re: /dropbox/iu, home: "https://www.dropbox.com/home" },
  { name: "Canva", re: /canva|κανβα/iu, home: "https://www.canva.com/", search: (q) => `https://www.canva.com/search/templates?q=${enc(q)}` },
  { name: "Figma", re: /figma|φιγκμα/iu, home: "https://www.figma.com/files", app: () => "figma://" },
  { name: "Trello", re: /trello/iu, home: "https://trello.com/" },
  { name: "GitHub", re: /github|γκιτχαμπ/iu, home: "https://github.com/", search: (q) => `https://github.com/search?q=${enc(q)}` },
  { name: "Stack Overflow", re: /stack ?overflow/iu, home: "https://stackoverflow.com/", search: (q) => `https://stackoverflow.com/search?q=${enc(q)}` },
  { name: "ChatGPT", re: /chat ?gpt|τσατ ?τζιπιτι/iu, home: "https://chatgpt.com/" },
  { name: "Wikipedia", re: /wikipedia|wiki(?![\p{L}])|βικιπαιδεια|βικιπαίδεια/iu, home: "https://www.wikipedia.org/", search: (q) => `https://el.wikipedia.org/w/index.php?search=${enc(q)}` },
  { name: "Google Images", re: /εικόνες|εικονες|(?<![\p{L}])images(?![\p{L}])|φωτογραφίες|φωτογραφιες/iu, home: "https://images.google.com/", search: (q) => `https://www.google.com/search?tbm=isch&q=${enc(q)}` },
  { name: "Google News", re: /ειδήσεις|ειδησεις|(?<![\p{L}])news(?![\p{L}])/iu, home: "https://news.google.com/", search: (q) => `https://news.google.com/search?q=${enc(q)}` },
  { name: "Duolingo", re: /duolingo|ντουολινγκο/iu, home: "https://www.duolingo.com/learn" },
  { name: "Steam", re: /(?<![\p{L}])steam(?![\p{L}])|στιμ(?![\p{L}])/iu, home: "https://store.steampowered.com/", search: (q) => `https://store.steampowered.com/search/?term=${enc(q)}`, app: () => "steam://open/main" },
  { name: "Epic Games", re: /epic games/iu, home: "https://store.epicgames.com/", search: (q) => `https://store.epicgames.com/browse?q=${enc(q)}` },
  { name: "Roblox", re: /roblox|ρομπλοξ/iu, home: "https://www.roblox.com/", search: (q) => `https://www.roblox.com/discover/?Keyword=${enc(q)}` },
  { name: "Chess.com", re: /chess|σκάκι|σκακι/iu, home: "https://www.chess.com/play" },
  { name: "Weather", re: /καιρός|καιρος|(?<![\p{L}])weather(?![\p{L}])/iu, home: "https://www.google.com/search?q=weather", search: (q) => `https://www.google.com/search?q=${enc(`καιρός ${q}`)}` },
];

function sitePlan(site: Site, typed: string, typedGreek: boolean): PilotPlan {
  const q = readQuery(typed, new RegExp(site.re.source, "giu"), typedGreek);
  const url = q && site.search ? site.search(q) : site.home;
  const searched = Boolean(q && site.search);
  return {
    kind: "open",
    app: "site",
    appLabel: site.name,
    url,
    // The app opens at its own home, which would lose a search: a search
    // goes to the web page that lands on the results.
    ...(site.app && !searched ? { appUrl: site.app(q) } : {}),
    query: searched ? q : "",
    steps: [site.app && !searched ? "openApp" : "openTab", searched ? "typeSearch" : "openSite"],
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

/**
 * A COMMAND THAT ASKS FOR WORK, not a place: "watch all his videos and write
 * the notes", "summarise", "learn", "save". The rules only know addresses,
 * and on 2026-12-02 they turned exactly such a command into a YouTube search
 * for the whole sentence. These go past the rules, to the model.
 */
const TASK_WORDS = /(?<![\p{L}])(?:δεις|δες ολα|δες όλα|παρεις|πάρεις|παρε τη γνωση|γραψε|γράψε|γραψεις|γράψεις|σημειωσ|σημείωσ|περιληψ|περίληψ|συνοψ|σύνοψ|κρατα|κράτα|αποθηκευσ|αποθήκευσ|μαθε|μάθε|αναλυσ|ανάλυσ|μεταγραψ|summari[sz]e|take notes|write (?:it|them|the|down)|save (?:it|them|to)|learn (?:from|everything)|analy[sz]e|transcribe|watch (?:all|every))/iu;

/**
 * "σημείωσε: πάρε γάλα", "note: call Nikos" — what follows the colon is the
 * note, kept as typed (or read on the Greek layout when it was typed that
 * way). Without a colon there is no telling where the note starts, and the
 * model writes it instead (api/pilot/plan).
 */
const NOTE_LEAD = /^\s*(?:σημείωσε|σημειωσε|σημείωση|σημειωση|κράτα σημείωση|κρατα σημειωση|γράψε στις σημειώσεις|γραψε στις σημειωσεις|note|take a note|write down)\s*[:：]\s*([\s\S]+)$/iu;

export function readNoteCommand(typed: string): { title: string; body: string } | null {
  const direct = typed.match(NOTE_LEAD);
  const viaLayout = direct ? null : (() => {
    const at = typed.search(/[:：]/);
    if (at < 0) return null;
    const head = decodeGreekKeyboard(typed.slice(0, at));
    return NOTE_LEAD.test(`${head}:x`) ? [typed, typed.slice(at + 1)] : null;
  })();
  const raw = (direct ?? viaLayout)?.[1]?.trim();
  if (!raw) return null;
  // "shmeivse:" was itself typed on the English layout, so the rest was too.
  const body = viaLayout || looksLikeGreekKeyboard(raw) ? decodeGreekKeyboard(raw) : raw;
  const title = body.split("\n")[0].slice(0, 80);
  return { title, body };
}

/**
 * WORK ON THE COMPUTER, OR A LIST OF STEPS — never a web search
 * (2026-12-10: «Φτιάξε στην Επιφάνεια εργασίας έναν φάκελο… Μετά ψάξε για
 * αρχεία…» became a Google search for the whole paragraph, because its
 * "ψάξε" read as a search and nothing else in it was a task word). Files,
 * folders, the computer's own apps and settings, or a paragraph of several
 * steps go past the rules, to the model, which writes the computer's list.
 */
const COMPUTER_WORDS = /(?<![\p{L}])(?:φακελ|φάκελ|αρχει|αρχεί|επιφανεια εργασιας|επιφάνεια εργασίας|εγγραφα|έγγραφα|ληψεις|λήψεις|στιγμιοτυπ|στιγμιότυπ|ενταση|ένταση|αριθμομηχαν|ρυθμισεις|ρυθμίσεις|εγκατεστησ|εγκατέστησ|απεγκαταστ|μετονομασ|μετονόμασ|μετακινησ|μετακίνησ|αντιγραφ|αντίγραφ|σβησε|σβήσε|διεγραψε|διέγραψε|κάδο|καδο|στον υπολογιστη|στον υπολογιστή|folders?|files?|desktop|downloads|documents folder|screenshot|volume|calculator|finder|install|uninstall|rename|my computer|on (?:the|my) (?:mac|pc|computer))/iu;
const STEP_WORDS = /(?<![\p{L}])(?:μετα|μετά|στο τελος|στο τέλος|επειτα|έπειτα|then|after that|finally)(?![\p{L}])/giu;

function asksForComputerWork(text: string): boolean {
  if (COMPUTER_WORDS.test(text)) return true;
  // Two "then"s, or a long paragraph: a list, whatever its words.
  return (text.match(STEP_WORDS)?.length ?? 0) >= 2 || text.length > 220;
}

function planWith(typed: string, typedGreek: boolean): PilotPlan {
  const text = typedGreek ? `${typed}\n${decodeGreekKeyboard(typed)}` : typed;
  const note = readNoteCommand(typed);
  if (note) return { kind: "note", ...note };
  if (has(text, TASK_WORDS)) return { kind: "unsupported" };
  if (asksForComputerWork(text)) return { kind: "unsupported" };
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
  for (const site of SITES) if (has(text, site.re)) return sitePlan(site, typed, typedGreek);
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
