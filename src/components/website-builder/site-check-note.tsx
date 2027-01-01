"use client";

import { useTranslations } from "next-intl";
import { CheckCircle2, TriangleAlert, Wrench } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import type { SiteCheck } from "@/components/website-builder/use-site-check";
import type { Finding } from "@/lib/website-builder/site-check";

/** What the look-over found, in the reader's words, under the page and again in the publish dialog. With `onFix`, one press asks for all of it to be put right, at the price of a change. */
export function SiteCheckNote({ check, busy = false, cost, onFix }: { check: SiteCheck; busy?: boolean; cost?: string; onFix?: (found: Finding[]) => void }) {
  const t = useTranslations("dashboard.websiteBuilder.stage");
  if (check.state === "none") return null;
  if (check.state === "looking") return <p role="status" data-testid="site-check" data-state="looking" className="mb-3 flex items-center gap-2 text-[13px] text-muted"><ThinkingIndicator size="sm" />{t("looking")}</p>;
  if (check.found.length === 0) return <p role="status" data-testid="site-check" data-state="fine" className="mb-3 flex items-center gap-2 text-[13px] text-muted"><CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />{t("fine")}</p>;
  const said = (f: Finding) => {
    switch (f.kind) {
      case "sideways": return t("found.sideways", { what: f.sample });
      case "contrast": return t("found.contrast", { count: f.count, what: f.sample });
      case "pictures": return t("found.pictures", { count: f.count, what: f.sample });
      case "links": return t("found.links", { count: f.count, what: f.sample });
      case "errors": return t("found.errors");
      case "heavy": return t("found.heavy", { size: f.count });
    }
  };
  const where = (f: Finding) => (f.where === "phone" ? t("onPhone") : f.where === "computer" ? t("onComputer") : "");
  return (
    <div role="status" data-testid="site-check" data-state="found" className="mb-3 flex flex-wrap items-start gap-3 rounded-card bg-panel p-4">
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-medium text-foreground">{t("foundTitle", { count: check.found.length })}</p>
        <ul className="pt-1">{check.found.map((f) => <li key={f.kind} data-kind={f.kind} className="break-words text-[13px] leading-relaxed text-body">{said(f)} <span className="text-muted">{where(f)}</span></li>)}</ul>
      </div>
      {onFix && <button type="button" disabled={busy} onClick={() => onFix(check.found)} data-testid="site-check-fix" className="btn-outline"><Wrench className="h-4 w-4" aria-hidden="true" />{t("fix")}{cost ? ` · ${cost}` : ""}</button>}
    </div>
  );
}
