/**
 * THE COLOURS A DECK IS DRAWN IN (the owner's «4. SLIDES: ΝΕΑ ΟΘΟΝΗ»): one
 * list for the page, the PowerPoint file and the PDF, so the three are the
 * same deck. "warm" is his approved picture's own
 * (docs/design/approved/src/12-Slides.html); "plain" is what every deck was
 * drawn in before there was a choice.
 *
 * The ink on every ground, and the small muted words, are readable on it:
 * scripts/tests/slides-stage.test.mjs measures the contrast.
 */
export const DECK_THEMES = ["warm", "plain", "night", "sea"] as const;
export type DeckTheme = (typeof DECK_THEMES)[number];

/** Six hex digits each, without the «#»: PowerPoint wants them that way. */
export type ThemeColours = {
  ground: string;
  ink: string;
  body: string;
  muted: string;
  accent: string;
  /** The bars that are not the tallest. */
  tint: string;
  line: string;
  /** A pie's slices, in order. */
  slices: readonly string[];
};

export const THEME_COLOURS: Record<DeckTheme, ThemeColours> = {
  warm: { ground: "FBF8F3", ink: "2A2118", body: "4A3C2E", muted: "75664F", accent: "B5662E", tint: "E3CDB4", line: "D9CFC2", slices: ["B5662E", "4A3C2E", "D9A273", "8A7A68", "E3CDB4", "7A3F16", "C9BBA9", "F0D9BE"] },
  plain: { ground: "FFFFFF", ink: "1A1A1A", body: "1A1A1A", muted: "6B7280", accent: "F97316", tint: "FDBA74", line: "D1D5DB", slices: ["F97316", "1A1A1A", "6B7280", "FDBA74", "9CA3AF", "C2410C", "D1D5DB", "FED7AA"] },
  night: { ground: "0B1020", ink: "F5F7FB", body: "CBD3E3", muted: "93A0B8", accent: "EFA057", tint: "3B4766", line: "27314A", slices: ["EFA057", "8FB2FF", "5B6B92", "F7D3AC", "3B4766", "C77B2E", "B9C6E4", "2C6E8F"] },
  sea: { ground: "F3F8FA", ink: "0F2A3A", body: "2C4A5B", muted: "4F6877", accent: "0E7490", tint: "B8DCE6", line: "C9DCE4", slices: ["0E7490", "0F2A3A", "67B6C9", "5A7484", "B8DCE6", "0A4F63", "9DB8C4", "D8EDF3"] },
};

export function isDeckTheme(value: unknown): value is DeckTheme {
  return typeof value === "string" && (DECK_THEMES as readonly string[]).includes(value);
}
