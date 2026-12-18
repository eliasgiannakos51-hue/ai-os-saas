/**
 * WHAT IOWORK CAN MAKE ON THE COMPUTER (2026-12-17: the owner's list
 * «Αρχεία, έγγραφα και Office» — «Δημιουργία Word / Excel / PowerPoint /
 * CSV / PDF / αναφορών» — on HIS computer, not in IONEXA).
 *
 * A `make_file` step names the file the person wants and says what goes in
 * it; its extension decides the kind. IONEXA writes it with the tool that
 * already makes that kind (Documents, Sheets, Slides) and the computer only
 * saves the bytes, never over an existing file. Used by
 * src/app/api/iowork/device/make/route.ts (the server half) and by
 * src/lib/iowork/commands.ts (which kinds a step may ask for).
 */
// svg/png (2026-12-18): a logo, poster, banner, diagram or storyboard
// drawn as SVG (lib/iowork/svg.ts) — the .png is that drawing as a picture.
export const MAKE_KINDS = ["docx", "pdf", "md", "xlsx", "csv", "pptx", "svg", "png"] as const;
export type MakeKind = (typeof MAKE_KINDS)[number];

/** The kind a file name asks for, by its extension; null for anything else. */
export function makeKindOf(path: string): MakeKind | null {
  // A file extension, not text a person searches: compared case-blind by the regex.
  const m = /\.(docx|pdf|md|txt|xlsx|csv|pptx|svg|png)$/i.exec(path)?.[1];
  if (!m) return null;
  return /^txt$/i.test(m) ? "md" : (MAKE_KINDS.find((k) => k.toUpperCase() === m.toUpperCase()) ?? null);
}

/** Which of IONEXA's own makers writes each kind, and the estimate it is charged on. */
export const MAKER: Record<MakeKind, { maker: "document" | "sheet" | "deck" | "graphic"; action: "documentGenerate" | "sheetBuild" | "presentationGenerate" | "ioworkGraphic"; feature: "document_generate" | "sheet_build" | "presentation_generate" | "iowork_graphic" }> = {
  docx: { maker: "document", action: "documentGenerate", feature: "document_generate" },
  pdf: { maker: "document", action: "documentGenerate", feature: "document_generate" },
  md: { maker: "document", action: "documentGenerate", feature: "document_generate" },
  xlsx: { maker: "sheet", action: "sheetBuild", feature: "sheet_build" },
  csv: { maker: "sheet", action: "sheetBuild", feature: "sheet_build" },
  pptx: { maker: "deck", action: "presentationGenerate", feature: "presentation_generate" },
  svg: { maker: "graphic", action: "ioworkGraphic", feature: "iowork_graphic" },
  png: { maker: "graphic", action: "ioworkGraphic", feature: "iowork_graphic" },
};

/** Slides in a deck IOWork makes when the person names no number. */
export const DECK_SLIDES = 8;

/**
 * The number of slides the task asks for — «6 διαφάνειες», «12 slides» —
 * or DECK_SLIDES (2026-12-18 review: a paragraph asking for 6 got 8,
 * because nothing read the number). Kept within 3–20, what Slides makes.
 */
export function slidesAsked(task: string): number {
  const m = /(\d{1,2})\s*(?:διαφάνει|σλάιντ|slides?|folien|diapositiv|diapo)/i.exec(task)?.[1];
  const n = m ? Number(m) : DECK_SLIDES;
  return Math.min(20, Math.max(3, n));
}

/**
 * FILES IT IS MADE FROM (2026-12-18): «άλλαξε / μετάφρασε / σύγκρινε το
 * αρχείο μου», an Excel from what an earlier research step saved. The
 * computer reads them (wire.rs SOURCE_KINDS, the same list) and sends them
 * with the request; IONEXA reads their words (lib/files/extract.ts).
 */
export const SOURCE_KINDS = ["docx", "xlsx", "pdf", "csv", "md", "txt", "png", "jpg", "jpeg", "webp"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export const MAKE_SOURCES = 3;
/** All source files together, as the computer may send them (agent.rs
 *  MAX_SOURCE_BYTES): base64 of 3 MB stays under Vercel's ~4.5 MB body. */
export const MAX_SOURCE_BYTES = 3 * 1024 * 1024;
/** A picture among the sources: a photo, a screenshot, a scanned page. */
export const IMAGE_SOURCE_KINDS: readonly SourceKind[] = ["png", "jpg", "jpeg", "webp"];
/** The words of all sources together handed to the maker. */
export const MAX_SOURCE_CHARS = 60_000;

export function sourceKindOf(path: string): SourceKind | null {
  const m = /\.([a-z]+)$/i.exec(path)?.[1];
  return (m && SOURCE_KINDS.find((k) => k.toUpperCase() === m.toUpperCase())) || null;
}

/**
 * The task with its sources' words under it, each named, the whole cut to
 * MAX_SOURCE_CHARS (shared out so a third file is not crowded out by the first).
 */
export function taskWithSources(task: string, sources: readonly { name: string; text: string }[]): string {
  if (sources.length === 0) return task;
  const each = Math.floor(MAX_SOURCE_CHARS / sources.length);
  const parts = sources.map((s) => {
    const cut = s.text.length > each;
    return `=== FILE «${s.name}» ${cut ? "(beginning only)" : ""}===\n${s.text.slice(0, each)}`;
  });
  return `${task}\n\nThe person's own file(s) this is made from — use their content faithfully (keep every fact, number and name unless the task says to change it):\n\n${parts.join("\n\n")}`;
}
/** A file IOWork makes may be at most this big (what one poll answer carries comfortably). */
export const MAX_MADE_BYTES = 8 * 1024 * 1024;
