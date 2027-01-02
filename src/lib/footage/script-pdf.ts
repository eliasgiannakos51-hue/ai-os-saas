import type { PdfBlock, PdfRun } from "@/lib/pdf/blocks";
import type { Plan } from "@/lib/footage/plan";

/**
 * A film's script on paper (app/api/footage/[id]/pdf): each scene numbered under its heading, what happens as a paragraph, and a line of
 * speech under the name of who says it. What Ionexa added is in italics, as the screen marks it. Pure: scripts/tests/footage.test.mjs runs it.
 */
export function scriptBlocks(script: Plan["script"]): PdfBlock[] {
  const blocks: PdfBlock[] = [];
  let scene = 0;
  for (const l of script) {
    const words = l.text.trim();
    if (!words) continue;
    const run: PdfRun = l.own || l.kind === "scene" ? { text: words } : { text: words, italic: true };
    if (l.kind === "scene") { scene += 1; blocks.push({ kind: "heading", level: 3, runs: [{ text: `${scene}. ${words}` }] }); }
    else if (l.kind === "line" && l.who.trim()) blocks.push({ kind: "listItem", marker: "—", runs: [{ text: `${l.who.trim()}: `, bold: true }, run] });
    else blocks.push({ kind: "paragraph", runs: [run] });
  }
  return blocks;
}
