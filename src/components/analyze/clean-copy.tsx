"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Sparkles } from "lucide-react";
import { OPTION } from "@/components/shell/tool-shell";
import type { CleanReport, MissingChoice, OutlierChoice } from "@/lib/data-analysis/clean";

/**
 * A CLEANED COPY OF THE TABLE (the owner's list of 510, numbers 189-191
 * and 203; switch "data-clean"). The person picks what happens to missing
 * values and to outliers, presses once, and sees what changed — counted
 * by lib/data-analysis/clean.ts, read from the export's X-Clean-Report —
 * before keeping the file. The original upload is never touched.
 */
export function CleanCopy({ analysisId }: { analysisId: string }) {
  const t = useTranslations("dataAnalysis.clean");
  const [missing, setMissing] = useState<MissingChoice>("keep");
  const [outliers, setOutliers] = useState<OutlierChoice>("mark");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState<{ report: CleanReport; blob: Blob; name: string } | null>(null);

  async function prepare() {
    setBusy(true);
    setFailed(false);
    setReady(null);
    try {
      const response = await fetch(`/api/data-analysis/${analysisId}/export?format=clean&missing=${missing}&outliers=${outliers}`);
      if (!response.ok) throw new Error(String(response.status));
      const report = JSON.parse(decodeURIComponent(response.headers.get("X-Clean-Report") ?? "")) as CleanReport;
      const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "clean.csv";
      setReady({ report, blob: await response.blob(), name });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!ready) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(ready.blob);
    a.download = ready.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const r = ready?.report;
  const select = "min-h-[44px] rounded-item bg-panel-hover px-2 text-xs text-foreground";
  return (
    <section data-testid="analysis-clean" className="space-y-2 rounded-item bg-panel p-3">
      <h3 className="text-sm font-semibold text-foreground">{t("title")}</h3>
      <p className="text-xs text-muted">{t("hint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-xs text-muted">
          {t("missingLabel")}
          <select value={missing} onChange={(e) => { setMissing(e.target.value as MissingChoice); setReady(null); }} data-testid="analysis-clean-missing" className={select}>
            <option value="keep">{t("missing.keep")}</option>
            <option value="median">{t("missing.median")}</option>
            <option value="drop">{t("missing.drop")}</option>
          </select>
        </label>
        <label className="flex items-center gap-1 text-xs text-muted">
          {t("outliersLabel")}
          <select value={outliers} onChange={(e) => { setOutliers(e.target.value as OutlierChoice); setReady(null); }} data-testid="analysis-clean-outliers" className={select}>
            <option value="mark">{t("outliers.mark")}</option>
            <option value="drop">{t("outliers.drop")}</option>
            <option value="keep">{t("outliers.keep")}</option>
          </select>
        </label>
        <button type="button" onClick={prepare} disabled={busy} data-testid="analysis-clean-run" className={OPTION}>
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {busy ? t("working") : t("run")}
        </button>
      </div>
      {failed ? <p className="text-xs text-warning">{t("failed")}</p> : null}
      {r ? (
        <div data-testid="analysis-clean-report" className="space-y-1 text-xs text-foreground">
          <p>{t("report.rows", { before: r.rowsBefore, after: r.rowsAfter })}</p>
          <ul className="list-disc space-y-0.5 ps-5 text-muted">
            <li>{t("report.trimmed", { count: r.cellsTrimmed })}</li>
            <li>{t("report.standardised", { count: r.cellsStandardised })}</li>
            <li>{t("report.duplicates", { count: r.duplicatesRemoved })}</li>
            {r.missing.map((m) => (
              <li key={`m-${m.column}`}>{t("report.missing", { column: m.column, count: m.count, filled: m.filled })}</li>
            ))}
            {r.rowsDroppedForMissing > 0 ? <li>{t("report.droppedMissing", { count: r.rowsDroppedForMissing })}</li> : null}
            {r.outliers.map((o) => (
              <li key={`o-${o.column}`}>{t("report.outliers", { column: o.column, count: o.count })}</li>
            ))}
            {r.outlierRowsMarked > 0 ? <li>{t("report.marked", { count: r.outlierRowsMarked })}</li> : null}
            {r.outlierRowsDropped > 0 ? <li>{t("report.droppedOutliers", { count: r.outlierRowsDropped })}</li> : null}
          </ul>
          <button type="button" onClick={download} data-testid="analysis-clean-download" className={OPTION}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t("download")}
          </button>
        </div>
      ) : null}
    </section>
  );
}
