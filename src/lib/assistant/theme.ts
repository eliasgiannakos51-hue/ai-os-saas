/**
 * THE ASSISTANT'S OWN COLOURS. The rest of IONEXA is one dark theme with no
 * accent (docs/CONTEXT.md, ΣΥΣΤΗΜΑ DESIGN); the Assistant is the owner's one
 * exception, asked for on 2026-12-31 with three pictures: near-black blue
 * surfaces, thin borders, one accent the person picks.
 *
 * Every colour lives here and reaches the screen as CSS variables
 * (assistantVars), read by the classes in src/app/assistant.css; the canvases
 * read the same palette. No component writes a colour of its own
 * (scripts/tests/design-tokens.test.mjs).
 */
import type { AccentKey } from "./prefs";

export type AssistantPalette = {
  /** The accent: rings, active items, the send button. */
  main: string;
  /** Its companion, for the far side of a gradient or the core's second colour. */
  second: string;
  /** Text and icons on top of the accent. */
  ink: string;
  /** The core when it is grabbed, warns or fails. */
  hot: string;
};

export const PALETTES: Record<AccentKey, AssistantPalette> = {
  cyan: { main: "#22d3ee", second: "#3b82f6", ink: "#03141a", hot: "#fb923c" },
  violet: { main: "#a78bfa", second: "#38bdf8", ink: "#0e0820", hot: "#fb7185" },
  emerald: { main: "#34d399", second: "#a3e635", ink: "#04150e", hot: "#fbbf24" },
  crimson: { main: "#fb7185", second: "#c084fc", ink: "#1d060b", hot: "#fde047" },
  amber: { main: "#fbbf24", second: "#fb923c", ink: "#1a1003", hot: "#f87171" },
  ice: { main: "#bae6fd", second: "#818cf8", ink: "#06121a", hot: "#fb923c" },
};

const channels = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};

/** The palette as the CSS variables src/app/assistant.css reads. */
export function assistantVars(accent: AccentKey): Record<string, string> {
  const p = PALETTES[accent];
  return { "--jv-main": channels(p.main), "--jv-second": channels(p.second), "--jv-ink": channels(p.ink), "--jv-hot": channels(p.hot) };
}

/** A colour with transparency, for a canvas. */
export function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.min(1, Math.max(0, alpha)).toFixed(3)})`;
}
