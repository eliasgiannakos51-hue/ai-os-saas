/**
 * THE PERSON'S OWN PICTURES IN A GAME (the owner's «11. GAMES»: «γραφικά από το
 * Image, ποτέ πρόχειρα σχήματα»), behind the switch "games-stage".
 *
 * A picture is made small in the browser (lib/games/shrink-picture.ts) and kept
 * with the game as a data: URL. The game's sealed file gets them as one object,
 * GAME_ART, before its own code runs, so nothing is fetched from anywhere and
 * lib/games/game-html.ts's seal stays as it is. The model is told their names
 * and sizes and never sees the bytes.
 *
 * Pure: scripts/tests/games-stage.test.mjs runs it.
 */
export type GameArt = { name: string; label: string; width: number; height: number; data: string };

export const MAX_GAME_ART = 4;
/** One picture's data: URL. Four of them fit the row's own limit (20270102000000_game_public.sql). */
export const MAX_ART_CHARS = 140_000;
export const ART_SIDE = 320;

const DATA = /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const side = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= ART_SIDE;

/** One picture as it may be kept, or null. Its name is given here, never taken from outside. */
export function acceptArt(raw: unknown, taken: readonly GameArt[]): GameArt | null {
  const r = raw as { label?: unknown; width?: unknown; height?: unknown; data?: unknown } | null;
  if (taken.length >= MAX_GAME_ART || typeof r?.data !== "string" || r.data.length > MAX_ART_CHARS || !DATA.test(r.data) || !side(r.width) || !side(r.height)) return null;
  const used = new Set(taken.map((a) => a.name));
  const name = Array.from({ length: MAX_GAME_ART }, (_, i) => `pic${i + 1}`).find((n) => !used.has(n))!;
  const label = (typeof r.label === "string" ? r.label : "").replace(/[\p{C}<>]/gu, "").trim().slice(0, 60);
  return { name, label, width: r.width as number, height: r.height as number, data: r.data };
}

/** What a stored row holds, read back safely: a column is not a type. */
export function readArt(raw: unknown): GameArt[] {
  const out: GameArt[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const a = r as GameArt | null;
    if (a && typeof a.name === "string" && /^pic[1-9]$/.test(a.name) && typeof a.data === "string" && DATA.test(a.data)) out.push({ name: a.name, label: typeof a.label === "string" ? a.label : "", width: Number(a.width) || ART_SIDE, height: Number(a.height) || ART_SIDE, data: a.data });
  }
  return out.slice(0, MAX_GAME_ART);
}

/** What the model is told about them, or "" when there are none. */
export function artRule(art: readonly GameArt[]): string {
  if (art.length === 0) return "";
  const list = art.map((a) => `GAME_ART.${a.name} (${a.width}x${a.height}${a.label ? `, the person's file "${a.label}"` : ""})`).join("; ");
  return `THE PERSON'S OWN PICTURES are already in the page as data: URLs: ${list}. Use them for what the person says they are: const img = new Image(); img.src = GAME_ART.pic1; then drawImage once img.onload has run, at their own proportions. Only these names exist.`;
}

/** The object itself, for the head of the sealed file. Escaped so that no picture can close the script it is in. */
export function artScript(art: readonly GameArt[]): string {
  if (art.length === 0) return "";
  const json = JSON.stringify(Object.fromEntries(art.map((a) => [a.name, a.data]))).replace(/</g, "\\u003c");
  return `<script>window.GAME_ART=${json};</script>`;
}
