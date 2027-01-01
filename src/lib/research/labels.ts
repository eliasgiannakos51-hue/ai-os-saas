/**
 * WHAT EACH SECTION OF A REPORT STANDS ON (the owner's «7. DEEP RESEARCH: ΝΕΑ
 * ΟΘΟΝΗ», docs/design/approved/05-DeepResearch.png): Fact, Source says,
 * Estimate, Sources disagree.
 *
 * THE WRITER PROPOSES, THE CITATIONS DECIDE. The model puts a line under each
 * heading; what is shown is labelOf's, which reads the section's own [n]: a
 * «fact» needs two different sites behind it, a disagreement two sides, and a
 * section that cites nothing is never called either. A report made before
 * there were labels is read by its citations alone.
 *
 * Pure: scripts/tests/research-stage.test.mjs runs it.
 */
import type { Section, Source } from "@/lib/research/report";

export const SECTION_LABELS = ["fact", "source", "estimate", "disagree"] as const;
export type SectionLabel = (typeof SECTION_LABELS)[number];

/** One line for the writer's rules. */
export const LABEL_RULE = `- On the line right under every ## heading write what the section stands on, exactly one of: {fact} when two or more independent sources say the same, {source} when it is what one source says, {estimate} when it is worked out or expected rather than reported, {disagree} when the sources contradict each other. Nothing else on that line.`;

const LINE = /^\s*\{(fact|source|estimate|disagree)\}\s*$/i;

/** Takes the label lines out of the text, and gives them back by the order of its headings. */
export function takeLabels(markdown: string): { markdown: string; labels: (string | null)[] } {
  const labels: (string | null)[] = [];
  const out: string[] = [];
  let waiting = false;
  for (const line of markdown.split("\n")) {
    if (/^##\s+/.test(line)) {
      labels.push(null);
      waiting = true;
      out.push(line);
      continue;
    }
    const m = line.match(LINE);
    if (m) {
      if (waiting && labels.length > 0) labels[labels.length - 1] = m[1].toLowerCase();
      waiting = false;
      continue;
    }
    if (line.trim()) waiting = false;
    out.push(line);
  }
  return { markdown: out.join("\n").trim(), labels };
}

/** The sources a section cites, by their number. */
export function citedIn(body: string, sources: number): number[] {
  return [...new Set([...body.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1])))].filter((n) => n >= 1 && n <= sources).sort((a, b) => a - b);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 60);
  }
}

/** What the section may be called, or null for one that cites nothing and claims nothing. */
export function labelOf(section: Section, sources: readonly Source[]): SectionLabel | null {
  const cited = citedIn(section.body, sources.length);
  const sites = new Set(cited.map((n) => hostOf(sources[n - 1].url))).size;
  const said = section.label;
  if (said === "disagree" && cited.length >= 2) return "disagree";
  if (said === "estimate") return "estimate";
  if (cited.length === 0) return null;
  // Two pages of one site are one voice.
  return said === "fact" && sites >= 2 ? "fact" : "source";
}

/** Minutes to read it, at two hundred and twenty words each; Chinese and Japanese by their characters. */
export function minutesToRead(sections: readonly Section[]): number {
  const text = sections.map((s) => `${s.heading} ${s.body}`).join(" ");
  const cjk = (text.match(/[぀-ヿ㐀-鿿]/g) ?? []).length;
  const words = text.replace(/[぀-ヿ㐀-鿿]/g, " ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220 + cjk / 450));
}
