import type { Section, Source } from "@/lib/research/report";

/** A report's stored sections and sources, read back safely: a column is not a type. */
export function validResearchSections(raw: unknown): Section[] {
  return (Array.isArray(raw) ? raw : []).flatMap((s) => {
    const r = s as { heading?: unknown; body?: unknown; label?: unknown } | null;
    return typeof r?.body === "string" ? [{ heading: typeof r.heading === "string" ? r.heading : "", body: r.body, ...(typeof r.label === "string" ? { label: r.label } : {}) }] : [];
  });
}

export function validResearchSources(raw: unknown): Source[] {
  return (Array.isArray(raw) ? raw : []).flatMap((s) => {
    const r = s as { title?: unknown; url?: unknown } | null;
    return typeof r?.url === "string" ? [{ title: typeof r.title === "string" ? r.title : r.url, url: r.url }] : [];
  });
}

/** The report as one text, the way its document is written from it. */
export function sectionsToMarkdown(sections: readonly Section[]): string {
  return sections.map((s) => (s.heading ? `## ${s.heading}\n${s.body}` : s.body)).join("\n\n");
}

/** Room for the findings the route sends and the screen does not have. */
const FINDINGS_CHARS = 20_000;

/** What a change to a section is priced on: what it is told, and what it may write. Both the screen and the route count this. */
export function sectionEditChars(sections: readonly Section[], index: number, sources: readonly Source[], instructionChars: number): number {
  const rest = sections.reduce((n, s, i) => n + s.heading.length + (i === index ? s.body.length * 2 : Math.min(1_200, s.body.length)), 0);
  return FINDINGS_CHARS + rest + sources.reduce((n, s) => n + s.title.length + s.url.length, 0) + Math.max(0, instructionChars);
}
