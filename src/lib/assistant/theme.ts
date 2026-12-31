/**
 * The Assistant's accent — IONEXA's light blue, the colour of the orb and the
 * Iron-Man HUD. It lives here, in lib, rather than in a component, so the
 * design-token gate's rule "no hex literal in a component file" still holds and
 * the one colour the canvas work needs has a single home.
 */
export const ASSISTANT_ACCENT = "#38bdf8";

/**
 * The HUD's warm accent: the orange details the owner asked for on the
 * Iron-Man screen. Its OWN orange on purpose — the brand's one is kept for the
 * globe and the logo (scripts/tests/design-tokens.test.mjs, section 3).
 */
export const ASSISTANT_WARM = "#FB923C";
