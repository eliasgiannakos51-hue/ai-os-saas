/**
 * WHAT A FLAGGED SITE'S STORED MESSAGE MAY PUT ON A SCREEN.
 *
 * The generation worker (src/app/api/websites/generate/process/route.ts)
 * stores one English sentence in user_websites.error_message when the
 * safety review holds a site: what the review found, then what to do next.
 * Until 2026-10-05 the second half read "You can regenerate it once at no
 * extra charge", and the regeneration was charged like any other
 * (docs/BUGS.md ΛΘ-7, docs/SECURITY-AUDIT.md ΑΣ-4.10). The worker stopped
 * writing that, but rows written before still hold it, and the screen
 * showed the stored sentence word for word — beside a button that says its
 * price, and in English on a Greek screen.
 *
 * So a screen shows only the FINDINGS from the stored sentence, and says
 * everything else in the reader's language from messages/*.json
 * (dashboard.websiteBuilder.flaggedBody). A stored message in a shape this
 * file does not know shows nothing at all, rather than whatever it holds.
 */

const FLAGGED_PREFIX = "This website was flagged by our safety review and can't be published as-is: ";
const FLAGGED_SUFFIX = ". You can regenerate it; the button shows what that costs.";

/** The sentence the worker stores for a flagged site. One definition, so
 *  the reader below cannot drift from the writer. */
export function flaggedMessage(findings: string): string {
  return `${FLAGGED_PREFIX}${findings}${FLAGGED_SUFFIX}`;
}

/** The findings in a stored flagged message, or null. Both the current
 *  sentence and the one written before 2026-10-05 are read; their promise
 *  never is. */
/** One thing that the check found: what it is, which the screen says in the reader's language, and the piece of the page it was found in. `other` is
 *  a sentence of the second check, which reads the page and writes in the page's own language (lib/website-security-review.ts). */
export type Finding = { kind: "script" | "handler" | "form" | "frame" | "code" | "password" | "other"; detail: string };

// The sentences of describeSecurityScanIssue (lib/website-html-security-scan.ts), which are what the rows hold.
const FOUND: [Exclude<Finding["kind"], "other">, string][] = [
  ["script", "External script tag pointing to an unknown domain"], ["handler", "Inline event handler attribute"], ["form", "Form submitting to an external, non-Ionexa-AI URL"],
  ["frame", "Iframe embedding an external domain"], ["code", "Dynamic code execution"], ["password", "A field that asks for a password"],
];

/** What was found, one by one. Until 2027-01-02 the stored English was shown as it was, on a Greek screen too. */
export function readFindings(findings: string): Finding[] {
  const starts = FOUND.map(([, s]) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return findings.split(new RegExp(`(?:^|; )(?=(?:${starts}) \\()`)).flatMap((part) => {
    const text = part.trim();
    if (!text) return [];
    const known = FOUND.find(([, s]) => text.startsWith(`${s} (`));
    if (!known) return [{ kind: "other" as const, detail: text }];
    const rest = text.slice(known[1].length + 2), end = rest.search(/\)(?:; |$)/), after = end < 0 ? "" : rest.slice(end + 1).replace(/^; /, "").trim();
    const detail = (end < 0 ? rest : rest.slice(0, end)).trim();
    return [{ kind: known[0], detail: detail === "no src" ? "" : detail }, ...(after ? [{ kind: "other" as const, detail: after }] : [])];
  });
}

export function flaggedFindings(stored: string | null | undefined): string | null {
  if (typeof stored !== "string" || !stored.startsWith(FLAGGED_PREFIX)) return null;
  const rest = stored.slice(FLAGGED_PREFIX.length);
  const end = rest.search(/\. You can regenerate it\b/);
  const findings = (end >= 0 ? rest.slice(0, end) : rest).trim();
  return findings.length > 0 ? findings : null;
}
