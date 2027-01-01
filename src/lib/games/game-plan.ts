import { UNTRUSTED_OPEN, UNTRUSTED_CLOSE } from "@/lib/agents/agent-config";
import { languageNameFor } from "@/lib/text/language-name";

/**
 * A GAME FROM A DESCRIPTION (MASTER 16, package 26; BUILD-SPECS «4. GAMES»),
 * the half with no SDK in it — scripts/tests/games.test.mjs executes it.
 *
 * The game is planned before it is written, in the boxes the spec names:
 * rules, levels, characters, controls, how you win. Each box can be changed
 * with words on its own; only then is the game written, as one HTML file
 * that lib/games/game-html.ts checks and seals before it is played.
 *
 * Phase 1 of the spec: 2D, one player, computer and phone.
 *
 * Client-safe on purpose: the screen prices the next press from these
 * same messages. The system prompt carries the shared conduct block,
 * which is server-only, so it lives in lib/games/game-system.ts and the
 * page hands the screen its length.
 */
export const GAME_MODEL = "claude-sonnet-4-6";

export const GAME_BOX_KINDS = ["rules", "levels", "characters", "controls", "win"] as const;
export type GameBoxKind = (typeof GAME_BOX_KINDS)[number];
export type GameBox = { kind: GameBoxKind; text: string };
export type GamePlan = { title: string; boxes: GameBox[] };

export const MAX_GAME_DESCRIPTION_CHARS = 2_000;
export const MAX_BOX_CHARS = 600;
export const MAX_TITLE_CHARS = 80;
export const MAX_INSTRUCTION_CHARS = 600;
/** The plan's call: five short boxes. */
export const PLAN_MAX_TOKENS = 1_500;
/**
 * The game's call. A complete small 2D game in one file is 10-25 thousand
 * characters; 12,000 tokens covers the top of that with room, and keeps
 * the call inside the route's own time (a long answer at the output rate
 * of this model is about two minutes).
 */
export const GAME_MAX_TOKENS = 12_000;

export function isGameBoxKind(v: unknown): v is GameBoxKind {
  return typeof v === "string" && (GAME_BOX_KINDS as readonly string[]).includes(v);
}

const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);

/** The plan the model returned, or why it is not one: every box once, none empty. */
export function parsePlan(input: unknown, fallbackTitle: string): { ok: true; plan: GamePlan } | { ok: false; reason: string } {
  const raw = (input ?? {}) as { title?: unknown; boxes?: unknown };
  if (!Array.isArray(raw.boxes)) return { ok: false, reason: "no boxes" };
  const boxes: GameBox[] = [];
  for (const kind of GAME_BOX_KINDS) {
    const found = raw.boxes.find((b) => (b as { kind?: unknown })?.kind === kind) as { text?: unknown } | undefined;
    const text = typeof found?.text === "string" ? clip(found.text, MAX_BOX_CHARS) : "";
    if (!text) return { ok: false, reason: `the ${kind} box is missing or empty` };
    boxes.push({ kind, text });
  }
  const title = typeof raw.title === "string" && raw.title.trim() ? clip(raw.title, MAX_TITLE_CHARS) : clip(fallbackTitle, MAX_TITLE_CHARS) || "Game";
  return { ok: true, plan: { title, boxes } };
}

/** A stored plan read back, never trusted to be whole. */
export function readPlan(value: unknown): GamePlan | null {
  const parsed = parsePlan(value, "");
  return parsed.ok ? parsed.plan : null;
}

/** One box replaced, every other box exactly as it was. */
export function withBox(plan: GamePlan, kind: GameBoxKind, text: string): GamePlan {
  const next = clip(text, MAX_BOX_CHARS);
  return { ...plan, boxes: plan.boxes.map((b) => (b.kind === kind && next ? { kind, text: next } : b)) };
}

const fence = (s: string) => `${UNTRUSTED_OPEN}\n${s}\n${UNTRUSTED_CLOSE}`;

export const PLAN_TOOL = {
  name: "plan_game",
  description: "The game's plan: a title and exactly five boxes — rules, levels, characters, controls, win.",
  inputSchema: {
    type: "object" as const,
    properties: {
      title: { type: "string" },
      boxes: {
        type: "array",
        items: {
          type: "object",
          properties: { kind: { type: "string", enum: [...GAME_BOX_KINDS] }, text: { type: "string" } },
          required: ["kind", "text"],
        },
      },
    },
    required: ["title", "boxes"],
  },
};

export const BOX_TOOL = {
  name: "rewrite_box",
  description: "The one box, rewritten as asked.",
  inputSchema: { type: "object" as const, properties: { text: { type: "string" } }, required: ["text"] },
};

export const GAME_TOOL = {
  name: "write_game",
  description: "The whole game as ONE complete HTML document.",
  inputSchema: { type: "object" as const, properties: { html: { type: "string" } }, required: ["html"] },
};

/** One part of a game that is already written: the game changed there, and that part's words with it (the switch "games-stage"). */
export const PART_TOOL = {
  name: "write_game",
  description: "The whole game as ONE complete HTML document, and the changed part's own text.",
  inputSchema: { type: "object" as const, properties: { html: { type: "string" }, text: { type: "string" } }, required: ["html", "text"] },
};

export function planMessage(description: string, locale: string): string {
  return [
    `Plan this game. Write the title and every box in ${languageNameFor(locale)}.`,
    "Boxes: rules (what happens), levels (how many and how they differ), characters (who is in it and what each does), controls (keyboard keys AND on-screen touch buttons), win (how you win and how you lose).",
    // LEARNING AND SIMULATIONS (2026-12-19, the owner's list of 510: διαγωνίσματα,
    // ασκήσεις, flashcards, προσομοιώσεις εξετάσεων, εκπαιδευτικές και επιστημονικές
    // προσομοιώσεις — 216–222, 224, 231, 431–438): the same five boxes, read for what they are.
    "If it is a QUIZ, TEST, EXAM, EXERCISES or FLASHCARDS: rules = the subject, level and question types; levels = the sections or rounds and how hard each is; characters = the question bank (how many questions, which topics, all factually correct); controls = how an answer is given (tap a choice, type, flip a card); win = the score, the pass mark, the review of mistakes at the end (and the time limit for an exam).",
    "If it is a SIMULATION (physics, chemistry, biology, economics, a city, a factory, a lab): rules = the model and the formulas it follows; levels = the scenarios or presets; characters = the objects or agents and their properties; controls = the sliders and buttons that change the parameters live; win = what the person should see or reach (a goal, a balance) — or none, if it is an exploration.",
    `Each box at most ${MAX_BOX_CHARS} characters, concrete enough to build from.`,
    "",
    fence(description),
  ].join("\n");
}

const planText = (plan: GamePlan) => [`TITLE: ${plan.title}`, ...plan.boxes.map((b) => `${b.kind.toUpperCase()}: ${b.text}`)].join("\n");

export function boxMessage(plan: GamePlan, kind: GameBoxKind, instruction: string, locale: string): string {
  return [
    `Here is the whole plan, for context. Rewrite ONLY the ${kind} box as asked, in ${languageNameFor(locale)}, at most ${MAX_BOX_CHARS} characters. Every other box stays as it is.`,
    "",
    planText(plan),
    "",
    "What to change:",
    fence(instruction),
  ].join("\n");
}

const BUILD_RULES = [
  "ONE complete HTML document: <!DOCTYPE html>, <html>, <head> with <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">, <body>. All CSS in one <style>, all code in inline <script> — no file, library, font, image or sound from anywhere else: draw with <canvas> or shapes, make sound with the Web Audio API if at all.",
  "No network of any kind (no fetch, XMLHttpRequest, WebSocket, EventSource, sendBeacon), no storage (no localStorage, sessionStorage, IndexedDB, cookies), no window.open, no forms, no iframes, no navigation. It runs sealed off from everything else.",
  "It fills the space it is given and resizes with it. It works with the keyboard AND with large on-screen touch buttons on a phone. It shows the score or progress, says when you win or lose, and has a restart.",
  "Put the numbers that tune the game (speeds, counts, sizes, time) together at the top of the script as named constants, so a change asked in words changes them in one place.",
  "A QUIZ, TEST, EXAM or EXERCISES: every question has exactly ONE correct answer, and it is factually correct; after each answer say right or wrong with a one-line explanation; at the end the score, the pass or fail, and every mistake with its right answer; a restart that shuffles. An EXAM adds a visible countdown and no feedback until the end. FLASHCARDS: a card turns over on tap or Space, the person marks known or not yet, and the not-yet cards come back until all are known.",
  "A SIMULATION: it starts running at once with sensible values; every parameter the plan names is a labelled slider or input with its unit and current value; the picture and the numbers it shows change live; there is pause, step and reset. The formulas are the real ones of the subject, and the numbers shown are rounded sensibly.",
  "Under 30,000 characters. The visible words in the language you are told.",
];

const withRule = (art: string) => (art ? [`- ${art}`] : []);

export function buildMessage(plan: GamePlan, locale: string, art = ""): string {
  return [`Write this game. Visible words in ${languageNameFor(locale)}.`, ...BUILD_RULES.map((r) => `- ${r}`), ...withRule(art), "", "THE PLAN:", fence(planText(plan))].join("\n");
}

/** ONE PART OF THE WRITTEN GAME, as its box says it, changed: the rest of the game stays as it is. */
export function partMessage(plan: GamePlan, kind: GameBoxKind, html: string, instruction: string, locale: string, art = ""): string {
  const now = plan.boxes.find((b) => b.kind === kind)?.text ?? "";
  return [
    `Change ONE part of this game as asked — its ${kind} — and return the WHOLE changed document, with that part's text rewritten to say what it is now (in ${languageNameFor(locale)}, at most ${MAX_BOX_CHARS} characters). Whatever does not belong to the ${kind} stays exactly as it is. Visible words in ${languageNameFor(locale)}.`,
    ...BUILD_RULES.map((r) => `- ${r}`),
    ...withRule(art),
    "",
    `THE ${kind.toUpperCase()} AS THEY ARE:`,
    fence(now),
    "",
    "THE GAME:",
    fence(html),
    "",
    "WHAT TO CHANGE:",
    fence(instruction),
  ].join("\n");
}

export function changeMessage(html: string, instruction: string, locale: string, art = ""): string {
  return [
    `Change this game as asked and return the WHOLE changed document. Change only what is asked; everything else stays exactly as it is. Visible words in ${languageNameFor(locale)}.`,
    ...BUILD_RULES.map((r) => `- ${r}`),
    ...withRule(art),
    "",
    "THE GAME:",
    fence(html),
    "",
    "WHAT TO CHANGE:",
    fence(instruction),
  ].join("\n");
}
