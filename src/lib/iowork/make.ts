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
export const MAKE_KINDS = ["docx", "pdf", "md", "xlsx", "csv", "pptx"] as const;
export type MakeKind = (typeof MAKE_KINDS)[number];

/** The kind a file name asks for, by its extension; null for anything else. */
export function makeKindOf(path: string): MakeKind | null {
  // A file extension, not text a person searches: compared case-blind by the regex.
  const m = /\.(docx|pdf|md|txt|xlsx|csv|pptx)$/i.exec(path)?.[1];
  if (!m) return null;
  return /^txt$/i.test(m) ? "md" : (MAKE_KINDS.find((k) => k.toUpperCase() === m.toUpperCase()) ?? null);
}

/** Which of IONEXA's own makers writes each kind, and the estimate it is charged on. */
export const MAKER: Record<MakeKind, { maker: "document" | "sheet" | "deck"; action: "documentGenerate" | "sheetBuild" | "presentationGenerate"; feature: "document_generate" | "sheet_build" | "presentation_generate" }> = {
  docx: { maker: "document", action: "documentGenerate", feature: "document_generate" },
  pdf: { maker: "document", action: "documentGenerate", feature: "document_generate" },
  md: { maker: "document", action: "documentGenerate", feature: "document_generate" },
  xlsx: { maker: "sheet", action: "sheetBuild", feature: "sheet_build" },
  csv: { maker: "sheet", action: "sheetBuild", feature: "sheet_build" },
  pptx: { maker: "deck", action: "presentationGenerate", feature: "presentation_generate" },
};

/** Slides in a deck IOWork makes when the person names no number. */
export const DECK_SLIDES = 8;
/** A file IOWork makes may be at most this big (what one poll answer carries comfortably). */
export const MAX_MADE_BYTES = 8 * 1024 * 1024;
