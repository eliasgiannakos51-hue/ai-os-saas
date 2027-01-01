"use client";

import { GitPullRequest, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { OPTION } from "@/components/shell/tool-shell-styles";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { spentOn, type Finding, type Job, type PieceState, type Review } from "@/lib/coding/job";

/** THE PIECES OF A BIG JOB (docs/QUEUE.md CD52.1, .2, .4): what each helper will do, on which files and for about how much, before anybody starts; then where each one is. */
export function JobPanel({ job, working, disabled, price, onStart, onStop, onLimit, onDrop, onLeave, onPull }: { job: Job; working: boolean; disabled: boolean; price: (p: Job["pieces"][number]) => number; onStart: () => void; onStop: () => void; onLimit: (limit: number) => void; onDrop: (at: number) => void; onLeave: () => void; onPull: ((at: number) => void) | null }) {
  const t = useTranslations("coding.helpers"), { pieces, limit } = job, untouched = pieces.every((p) => p.state === "waiting"), rest = pieces.filter((p) => p.state !== "done" && p.state !== "nothing"), about = rest.reduce((n, p) => n + price(p), 0), done = pieces.length - rest.length;
  const said: Record<PieceState, string> = { waiting: t("state.waiting"), working: t("state.working"), done: t("state.done"), nothing: t("state.nothing"), failed: t("state.failed"), held: t("state.held"), stopped: t("state.stopped") };
  return (
    <section aria-labelledby="coding-job" data-testid="coding-job" data-state={working ? "working" : untouched ? "plan" : "done"} className="rounded-card bg-panel p-4">
      <h2 id="coding-job" className="text-base font-semibold text-foreground">{t("title", { count: pieces.length })}</h2>
      <p className="mt-1 text-sm text-muted">{untouched ? t("nothingYet") : t("doneOf", { done, total: pieces.length, credits: spentOn(pieces) })}</p>
      <ol className="mt-3 flex flex-col gap-2">
        {pieces.map((p, i) => (
          <li key={i} data-testid="coding-piece" data-state={p.state} className="rounded-item bg-panel-hover p-3">
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1">
                <span dir="auto" className="block break-words text-sm font-semibold text-foreground">{i + 1}. {p.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
                  {(!untouched || p.state !== "waiting") && <span data-testid="coding-piece-state" className={`inline-flex items-center gap-1.5 ${p.state === "done" ? "text-success" : p.state === "failed" ? "text-warning" : ""}`}>{p.state === "working" && <ThinkingIndicator size="sm" />}{p.state === "held" ? t(p.why === "before" ? "why.before" : "why.limit") : said[p.state]}</span>}
                  <span>{p.state === "done" || p.state === "nothing" ? t("cost", { count: p.credits }) : t("about", { count: price(p) })}</span>
                  {p.after.length > 0 && p.state === "waiting" && <span>{t("after", { which: p.after.map((a) => a + 1).join(", ") })}</span>}
                </span>
              </span>
              {untouched && !disabled && pieces.length > 1 && <button type="button" aria-label={t("drop", { title: p.title })} title={t("drop", { title: p.title })} data-testid="coding-piece-drop" onClick={() => onDrop(i)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel hover:text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>}
            </div>
            <p dir="ltr" className="mt-1 break-all text-start font-mono text-xs text-muted">{p.files.join("  ")}</p>
            {p.said && <p dir="auto" className="mt-1 break-words text-sm text-body">{p.said}</p>}
            {p.state === "waiting" && <details className="mt-1"><summary className="flex min-h-[44px] cursor-pointer items-center text-[13px] text-muted">{t("what")}</summary><p dir="auto" className="whitespace-pre-wrap break-words text-sm text-body">{p.what}</p></details>}
            {onPull && p.state === "done" && p.after.length === 0 && pieces.length > 1 && !disabled && <button type="button" data-testid="coding-piece-pull" onClick={() => onPull(i)} className={`${OPTION} mt-2`}><GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />{t("pull")}</button>}
          </li>
        ))}
      </ol>
      {working ? (
        <button type="button" data-testid="coding-job-stop" onClick={onStop} className="btn-outline mt-3">{t("stop")}</button>
      ) : rest.length > 0 && (
        <>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-[13px] text-muted">{t("limit")}<input type="number" inputMode="numeric" min={1} step={1} value={limit || ""} disabled={disabled} data-testid="coding-job-limit" onChange={(e) => onLimit(Math.max(0, Math.min(100_000, Math.floor(Number(e.target.value) || 0))))} className="input w-28" /></label>
            <button type="button" disabled={disabled || limit < 1} data-testid="coding-job-start" onClick={onStart} className="btn-outline">{untouched ? t("start") : t("goOn")}</button>
            {untouched && <button type="button" disabled={disabled} data-testid="coding-job-leave" onClick={onLeave} className="btn-quiet">{t("leave")}</button>}
          </div>
          <CostEstimateHint credits={about} />
          <p className="mt-1 text-[13px] text-muted">{t("limitWhy")}</p>
        </>
      )}
    </section>
  );
}

/** SOMEBODY WHO WROTE NONE OF IT READS THE CHANGES (docs/QUEUE.md CD52.3), when asked, before they go anywhere. */
export function ReviewCard({ review, fresh, price, disabled, onLook, onFix }: { review: Review | null; fresh: boolean; price: number; disabled: boolean; onLook: () => void; onFix: (f: Finding) => void }) {
  const tReview = useTranslations("coding.helpers.review");
  return (
    <section aria-labelledby="coding-review" data-testid="coding-review" data-fresh={review ? fresh : undefined} className="rounded-card bg-panel p-4">
      <h2 id="coding-review" className="text-base font-semibold text-foreground">{tReview("title")}</h2>
      <p className="mt-1 text-sm text-muted">{!review ? tReview("why") : !fresh ? tReview("old") : review.findings.length === 0 ? tReview("nothing") : tReview("found", { count: review.findings.length })}</p>
      {review && review.left > 0 && <p className="mt-1 text-sm text-warning">{tReview("left", { count: review.left })}</p>}
      {review && review.findings.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {review.findings.map((f, i) => (
            <li key={i} data-testid="coding-finding" data-severity={f.severity} className="rounded-item bg-panel-hover p-3">
              <p className="flex flex-wrap items-center gap-x-2 text-[13px]"><span className={f.severity === "high" ? "font-semibold text-danger" : f.severity === "medium" ? "font-semibold text-warning" : "text-muted"}>{f.severity === "high" ? tReview("high") : f.severity === "medium" ? tReview("medium") : tReview("low")}</span><span dir="ltr" className="break-all font-mono text-xs text-muted">{f.path}{f.line ? `:${f.line}` : ""}</span></p>
              <p dir="auto" className="mt-1 break-words text-sm text-body">{f.what}</p>
              {f.fix && <p dir="auto" className="mt-1 break-words text-sm text-muted">{f.fix}</p>}
              {f.sent ? <p className="mt-1 text-[13px] text-muted">{tReview("sent")}</p> : <button type="button" disabled={disabled} data-testid="coding-finding-fix" onClick={() => onFix(f)} className={`${OPTION} mt-2`}>{tReview("fix")}</button>}
            </li>
          ))}
        </ul>
      )}
      {(!review || !fresh) && <><button type="button" disabled={disabled} data-testid="coding-review-start" onClick={onLook} className="btn-outline mt-3">{review ? tReview("again") : tReview("start")}</button><CostEstimateHint credits={price} /></>}
    </section>
  );
}
