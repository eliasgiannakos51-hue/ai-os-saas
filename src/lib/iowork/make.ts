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

/**
 * PERSONAL EMAILS TO A LIST (2026-12-18): an `email_many` step is made by
 * the same route as a file — its sources are the person's list — and comes
 * back as emails the computer opens one by one in its mail app.
 */
export const EMAILS_MAKER = { maker: "emails", action: "ioworkEmails", feature: "iowork_emails" } as const;
/** Emails one list step may write (the computer opens each as a window). */
export const MAX_LIST_EMAILS = 25;

export const WRITE_EMAILS_TOOL = {
  name: "write_emails",
  description: "One email for each person in the list, ready for the person to read and send.",
  inputSchema: {
    type: "object",
    properties: {
      emails: {
        type: "array",
        description: `At most ${MAX_LIST_EMAILS}, one per person, in the list's order.`,
        items: {
          type: "object",
          properties: { to: { type: "string", description: "That person's address EXACTLY as it is in the file." }, subject: { type: "string" }, body: { type: "string" } },
          required: ["to", "subject", "body"],
        },
      },
    },
    required: ["emails"],
  },
} as const;

export const EMAILS_SYSTEM_PROMPT = [
  "You write personal emails for a person to send, one to each recipient in THEIR OWN list (given below as a file).",
  "- Only addresses that are in the file, copied exactly; never invent, guess or complete one. A row with no address gets no email.",
  `- At most ${MAX_LIST_EMAILS}; if the list is longer, the first ${MAX_LIST_EMAILS} in its order.`,
  "- Each email uses that person's own details from the file (name, company, amount, date, product…) where the task asks; a greeting with their name when the file has it.",
  "- Plain text, short paragraphs, in the language the task is written in unless it says otherwise; a subject line per email. No placeholders like [Name] left in.",
  "- Nothing the person did not ask for: no promises, discounts or dates they did not give.",
].join("\n");

/**
 * The emails to open: each a plain address that IS in the list's words
 * (case-blind), never twice, at most MAX_LIST_EMAILS, subject and text
 * capped as the computer's mail link caps them (system.rs mail_link).
 */
export function keepListEmails(raw: unknown, listText: string): { to: string; subject: string; body: string }[] {
  // Addresses compared case-blind by the regex's i flag (an address, not text a person searches).
  const inList = (address: string) => new RegExp(address.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(listText);
  const seen = new Set<string>();
  const out: { to: string; subject: string; body: string }[] = [];
  for (const e of Array.isArray(raw) ? raw : []) {
    const x = e as { to?: unknown; subject?: unknown; body?: unknown };
    const to = typeof x?.to === "string" ? x.to.trim() : "";
    const body = typeof x?.body === "string" ? x.body.trim() : "";
    const key = [...seen].find((s) => new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i").test(to));
    if (!to || !body || key !== undefined || !inList(to)) continue;
    if (!(to.length <= 254 && /^[\p{L}\p{N}._+-]+@[\p{L}\p{N}._+-]+$/u.test(to) && /@[^.-][^@]*\.[^@]*[^.-]$/.test(to))) continue;
    seen.add(to);
    out.push({ to, subject: typeof x.subject === "string" ? [...x.subject.trim()].slice(0, 300).join("") : "", body: [...body].slice(0, 20_000).join("") });
    if (out.length >= MAX_LIST_EMAILS) break;
  }
  return out;
}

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
