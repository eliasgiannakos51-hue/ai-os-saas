import { buildDesignBrief, DEFAULT_DESIGN_CHOICES } from "@/lib/website-design-brief";
import type { FlowKind } from "@/lib/flows/plan";

/**
 * WHAT EACH STEP OF A FLOW IS ASKED, AND THE ONE COLOUR THEY SHARE
 * (MASTER 6.2: «ώστε site, παρουσίαση, posts και βίντεο να μοιάζουν δικά
 * του ίδιου ανθρώπου»; package 36).
 *
 * Every step gets the whole sentence. The site and the pictures also get
 * the colour, in the words each of them already reads: the site the
 * PRIMARY COLOUR line its own design form writes (lib/website-design-brief.ts,
 * which the Site's memory brief also uses, so a colour said here wins over
 * one remembered), the pictures a plain sentence. Posts are text; a deck
 * made from a research is made from the report.
 *
 * Client-safe and pure. Held by scripts/tests/flows.test.mjs.
 */
export const HEX = /^#[0-9a-f]{6}$/i;

/** The colour a flow offers when Memory knows none: a camping green, changed with one press. */
export const DEFAULT_FLOW_COLOUR = "#2f6b4f";

/** The most the colour adds to a step's brief, so a price quoted for the longest sentence still covers it. */
export const MAX_COLOUR_CHARS = 400;
/** The business's name, address and phone, on a poster. */
export const MAX_BUSINESS_CHARS = 140;

/** The steps that are drawn in the colour they share. */
export const COLOURED: readonly FlowKind[] = ["site", "images", "poster"];

export function readColour(raw: unknown): string | null {
  return typeof raw === "string" && HEX.test(raw.trim()) ? raw.trim().toLowerCase() : null;
}

// `inTheirWords` is the sentence about the colour in the reader's own language. A set of pictures keeps what it was asked with and shows it
// under them, so a Greek account read an English sentence that it had never written (found 2027-01-02, by walking the page).
export function briefFor(kind: FlowKind, said: string, colour: string | null, business: string | null = null, inTheirWords: string | null = null): string {
  const text = said.trim();
  // What each of these two is, of everything that the sentence asks for. The rest of it is the same words.
  if (kind === "letter") return `${text}\n\nOf all this, write only the email to the customers: its subject as the title, then a short message with what is offered, until when, and one thing to do.`;
  if (kind === "poster") return `${text}\n\nOf all this, draw only the poster, to be printed: one headline, what is offered and until when.${business ? ` The business, spelled exactly like this: ${business}.` : ""}${colour ? ` Main colour: ${colour}.` : ""}`;
  if (!colour) return text;
  if (kind === "site") {
    // The whole brief the design form writes with only the colour chosen:
    // its heading and its "- PRIMARY COLOUR: exactly #…" line.
    const design = buildDesignBrief({ ...DEFAULT_DESIGN_CHOICES, primaryColor: colour }).trim();
    return design ? `${text}\n\n${design}` : text;
  }
  if (kind === "images") return `${text}\n\n${inTheirWords ?? `Main colour of the pictures: ${colour}, as the brand's own colour.`}`;
  return text;
}
