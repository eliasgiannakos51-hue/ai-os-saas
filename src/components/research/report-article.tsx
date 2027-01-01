"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { MessageContent } from "@/components/chat/message-content";
import { linkCitations } from "@/lib/research/cited-markdown";
import { markUnsourced, unsourced } from "@/lib/research/unsourced";
import { citedIn, hostOf, labelOf, type SectionLabel } from "@/lib/research/labels";
import type { ResearchReport } from "@/lib/research/report";

type LinkState = "opens" | "gone" | "unsure";

/**
 * THE REPORT AS THE APPROVED SCREEN SHOWS IT (docs/design/approved/
 * 05-DeepResearch.png, «7. DEEP RESEARCH: ΝΕΑ ΟΘΟΝΗ»), behind the switch
 * "research-stage": an article with its sources beside it.
 *
 * A NUMBER LIGHTS UP ITS SOURCE. The [n] of a claim is a chip; pressed, the
 * source it stands on is marked in the list and brought into sight, and the
 * page itself is one press further. A press on a section picks it, and the
 * field then changes that section alone.
 *
 * A SOURCE THAT NO LONGER OPENS IS SAID TO BE SO (/api/research/[id]/links):
 * the claim stays, and the reader knows the page behind it is gone.
 */
export function ReportArticle({
  report,
  picked,
  onPick,
  disabled,
  head,
  marks = false,
}: {
  report: ResearchReport;
  picked: number | null;
  onPick: (index: number | null) => void;
  disabled: boolean;
  /** Drawn under the title: the notice and the listening button. */
  head?: ReactNode;
  /** A figure with no source is marked (lib/research/unsourced.ts; the switch "research-sources"). */
  marks?: boolean;
}) {
  const t = useTranslations("dashboard.deepResearch.stage");
  const locale = useLocale();
  const sources = report.sources ?? [];
  const sections = report.sections ?? [];
  // A section that says of itself that it is an estimate has said it already.
  const left = marks ? sections.filter((s) => labelOf(s, sources) !== "estimate").reduce((n, s) => n + unsourced(s.body).length, 0) : 0;
  const [lit, setLit] = useState<number | null>(null);
  const [links, setLinks] = useState<Record<string, LinkState>>({});
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let live = true;
    setLinks({});
    setLit(null);
    if (sources.length === 0) return;
    void (async () => {
      try {
        const res = await fetch(`/api/research/${report.id}/links`);
        const body = await res.json();
        if (live && body?.ok) setLinks(body.links as Record<string, LinkState>);
      } catch {
        /* not known, so nothing is said about any of them */
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each report
  }, [report.id]);

  // Literal keys, so the message slicer can bound them.
  const names: Record<SectionLabel, string> = { fact: t("labels.fact"), source: t("labels.source"), estimate: t("labels.estimate"), disagree: t("labels.disagree") };
  const what: Record<SectionLabel, string> = { fact: t("what.fact"), source: t("what.source"), estimate: t("what.estimate"), disagree: t("what.disagree") };

  /** The chip pressed in the article: its source is lit instead of opened. */
  function chip(target: EventTarget | null): number | null {
    const a = target instanceof Element ? target.closest("a") : null;
    const n = a && /^\d{1,3}$/.test(a.textContent ?? "") ? Number(a.textContent) : null;
    return n && n >= 1 && n <= sources.length ? n : null;
  }
  function light(n: number) {
    setLit(n);
    list.current?.querySelector(`[data-source="${n}"]`)?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  return (
    <div data-testid="research-stage" className="mx-auto grid w-full max-w-[1100px] gap-10 lg:grid-cols-[minmax(0,1fr)_240px]">
      <article className="min-w-0" lang={undefined}>
        <p className="text-xs text-muted">{t("made", { date: new Date(report.completed_at ?? report.created_at).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" }) })}</p>
        <h2 className="mt-2 break-words text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl">{report.topic}</h2>
        {head && <div className="mt-4 flex flex-col gap-3">{head}</div>}
        {marks && left > 0 && <p data-testid="research-unsourced" className="mt-4 text-sm text-muted">{t("unsourced.count", { count: left })}</p>}
        <div className="mt-4 flex flex-col gap-3">
          {sections.map((section, i) => {
            const label = labelOf(section, sources);
            const on = picked === i;
            return (
              <section
                key={i}
                data-testid="research-section"
                data-label={label ?? "none"}
                className={`-mx-3 cursor-pointer rounded-card px-3 py-3 sm:-mx-4 sm:px-4 ${on ? "bg-panel ring-2 ring-foreground" : ""}`}
                // Anywhere on it, the way the boxes of every tool are pressed; words being marked to copy are not a press, and a keyboard has the button.
                onClick={(e) => {
                  if (disabled || (e.target as Element).closest("a, button") || window.getSelection()?.toString()) return;
                  onPick(on ? null : i);
                }}
                onClickCapture={(e) => {
                  const n = chip(e.target);
                  if (!n) return;
                  e.preventDefault();
                  e.stopPropagation();
                  light(n);
                }}
              >
                {/* The opening has no heading of its own, on the screen as in the picture: only its name for a keyboard and a screen reader. */}
                <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${section.heading ? "mb-1.5" : ""}`}>
                  <h3 className={section.heading ? "min-w-0" : "sr-only focus-within:not-sr-only"}>
                    <button type="button" disabled={disabled} aria-pressed={on} onClick={() => onPick(on ? null : i)} data-testid="research-pick" className="min-h-[44px] break-words text-start text-lg font-semibold text-foreground hover:underline hover:decoration-dotted hover:underline-offset-4 lg:min-h-0">
                      {section.heading || t("summary")}
                    </button>
                  </h3>
                  {label && section.heading && (
                    <span data-testid="research-label" title={what[label]} className={`editor-tag ${label === "disagree" ? "border-warning text-warning" : ""}`}>
                      {names[label]}
                    </span>
                  )}
                </div>
                <div data-testid="research-cited-body" className="cite-chips">
                  <MessageContent content={linkCitations(marks && label !== "estimate" ? markUnsourced(section.body, t("unsourced.mark")) : section.body, sources, 0, true)} className={section.heading ? "text-[15px] leading-relaxed text-body" : "text-base leading-relaxed text-body sm:text-[17px]"} />
                </div>
              </section>
            );
          })}
        </div>
      </article>

      {sources.length > 0 && (
        <aside aria-label={t("sources", { count: sources.length })} className="min-w-0 lg:sticky lg:top-0 lg:max-h-[calc(100vh-12rem)] lg:self-start lg:overflow-y-auto">
          <h3 className="mb-2 text-xs font-medium text-muted">{t("sources", { count: sources.length })}</h3>
          <ol ref={list} data-testid="research-sources">
            {sources.map((source, i) => {
              const n = i + 1;
              const usedIn = sections.flatMap((s, k) => (citedIn(s.body, sources.length).includes(n) ? [k] : []));
              return (
                <li key={`${source.url}-${i}`} data-source={n} data-lit={lit === n} data-testid="research-source" className={`grid grid-cols-[1.75rem_minmax(0,1fr)] border-b border-divider py-3 text-sm transition-colors duration-300 ${lit === n ? "rounded-item bg-tag px-2" : ""}`}>
                  <span className="text-xs tabular-nums text-muted">{n}</span>
                  <span className="min-w-0">
                    <a href={source.url} target="_blank" rel="noopener noreferrer" className="break-words text-foreground hover:underline">
                      {source.title || hostOf(source.url)}
                      <ExternalLink className="ms-1 inline h-3 w-3 text-muted" aria-hidden="true" />
                    </a>
                    <span className="block break-words text-xs text-muted">{hostOf(source.url)}</span>
                    {links[source.url] === "gone" && <span data-testid="research-source-gone" className="mt-1 block text-xs text-warning">{t("gone")}</span>}
                    {usedIn.length === 0 && <span className="mt-1 block text-xs text-muted">{t("unused")}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        </aside>
      )}
    </div>
  );
}
