/**
 * EVERY PERSON'S OWN ASSISTANT (the owner, 2026-12-31: «ο καθένας να φτιάχνει
 * το δικό του με άλλα χαρακτηριστικά»): its colour, the shape of its core, how
 * it talks, in which language, how fast, and what it calls the person.
 *
 * Kept in the account's own metadata beside `assistant_name`, so no table is
 * needed and it follows the person to every device. What comes back from there
 * is read through readPrefs() and nothing else: an unknown value is the
 * default, never an error.
 *
 * Pure: scripts/tests/assistant-prefs.test.mjs runs it.
 */

export const CORES = ["reactor", "pearl", "neural"] as const;
export type CoreKind = (typeof CORES)[number];

export const STYLES = ["butler", "friendly", "brief", "expert"] as const;
export type TalkStyle = (typeof STYLES)[number];

export const ACCENTS = ["cyan", "violet", "emerald", "crimson", "amber", "ice"] as const;
export type AccentKey = (typeof ACCENTS)[number];

/** The languages it can hear and speak: the app's own twelve. */
export const TALK_LANGS = ["el", "en", "de", "fr", "es", "it", "pt", "nl", "tr", "ar", "ja", "zh"] as const;
export type TalkLang = (typeof TALK_LANGS)[number];

export type AssistantPrefs = {
  accent: AccentKey;
  core: CoreKind;
  style: TalkStyle;
  /** The language it listens in and answers in; "auto" is the page's own. */
  lang: TalkLang | "auto";
  /** Speech speed and pitch, as the browser's voices take them. */
  rate: number;
  pitch: number;
  /** What it calls the person («Ηλία», "boss"); empty for nothing. */
  callMe: string;
  /** Keeps listening for its name after Start. */
  handsFree: boolean;
  /** May be cut off by speaking while it talks (lib/assistant/barge.ts). */
  interrupt: boolean;
  /** Brings things up by itself (lib/assistant/nudges.ts). */
  suggests: boolean;
};

export const DEFAULT_PREFS: AssistantPrefs = {
  accent: "cyan", core: "reactor", style: "butler", lang: "auto", rate: 1, pitch: 1, callMe: "", handsFree: true, interrupt: true, suggests: true,
};

export const RATE = { min: 0.7, max: 1.4 };
export const PITCH = { min: 0.6, max: 1.4 };
export const CALL_ME_MAX = 24;

const oneOf = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : fallback;

const inside = (value: unknown, { min, max }: { min: number; max: number }, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value * 20) / 20)) : fallback;

const yesNo = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);

/** A name to be called by: letters, spaces, dashes, dots. Anything else is dropped, because it reaches the model's instructions. */
export function cleanCallMe(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^\p{L}\p{M} .'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, CALL_ME_MAX);
}

export function readPrefs(raw: unknown): AssistantPrefs {
  const p = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    accent: oneOf(ACCENTS, p.accent, DEFAULT_PREFS.accent),
    core: oneOf(CORES, p.core, DEFAULT_PREFS.core),
    style: oneOf(STYLES, p.style, DEFAULT_PREFS.style),
    lang: p.lang === "auto" ? "auto" : oneOf<TalkLang | "auto">(TALK_LANGS, p.lang, DEFAULT_PREFS.lang),
    rate: inside(p.rate, RATE, DEFAULT_PREFS.rate),
    pitch: inside(p.pitch, PITCH, DEFAULT_PREFS.pitch),
    callMe: cleanCallMe(p.callMe),
    handsFree: yesNo(p.handsFree, DEFAULT_PREFS.handsFree),
    interrupt: yesNo(p.interrupt, DEFAULT_PREFS.interrupt),
    suggests: yesNo(p.suggests, DEFAULT_PREFS.suggests),
  };
}

/** The language it talks in on this page. */
export function talkLang(prefs: AssistantPrefs, pageLocale: string): TalkLang {
  if (prefs.lang !== "auto") return prefs.lang;
  return oneOf(TALK_LANGS, pageLocale, "en");
}
