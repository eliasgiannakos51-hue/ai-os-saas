"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Clock, FileCode, Play, SquareTerminal, Undo2, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { OPTION } from "@/components/shell/tool-shell-styles";
import { replaceLine } from "@/lib/coding/diff";
import { changeOf } from "@/lib/coding/hunks";
import { beforeOf, changedFiles, stateOf, type WorkFile } from "@/lib/coding/stage";
import { truncate } from "@/lib/text/truncate";
import type { TestRun } from "@/components/coding/use-code-tests";

/**
 * WHAT CHANGED, FILE BY FILE (docs/design/approved/20-Coding.png): a card each,
 * its lines in green and red with their numbers, and two buttons. One card is open
 * at a time, the first that still waits; the rest say in a line what they are.
 *
 * A LINE IS TYPED OVER WHERE IT STANDS: a press on it opens it, and only that
 * line changes (lib/coding/diff.ts replaceLine).
 */
export function ChangesList({ files, onAccept, onReject, onLine, disabled }: { files: readonly WorkFile[]; onAccept: (path: string) => void; onReject: (path: string) => void; onLine: (path: string, content: string) => void; disabled: boolean }) {
  const t = useTranslations("coding.stage");
  const changed = changedFiles(files);
  const first = changed.find((f) => stateOf(f) === "waiting")?.path ?? null;
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  // What was decided closes, and the next that waits opens by itself.
  useEffect(() => setPicked(undefined), [first]);
  const open = picked === undefined ? first : picked;
  if (changed.length === 0) return <p className="text-sm text-muted" data-testid="coding-no-changes">{t("noChanges")}</p>;
  return (
    <ul className="space-y-3" data-testid="coding-changes">
      {changed.map((f) => (
        <ChangeCard key={f.path} file={f} open={open === f.path} onToggle={() => setPicked(open === f.path ? null : f.path)} onAccept={onAccept} onReject={onReject} onLine={onLine} disabled={disabled} />
      ))}
    </ul>
  );
}

function ChangeCard({ file, open, onToggle, onAccept, onReject, onLine, disabled }: { file: WorkFile; open: boolean; onToggle: () => void; onAccept: (path: string) => void; onReject: (path: string) => void; onLine: (path: string, content: string) => void; disabled: boolean }) {
  const t = useTranslations("coding.stage");
  const state = stateOf(file);
  const change = useMemo(() => changeOf(beforeOf(file), file.now), [file]);
  const [typing, setTyping] = useState<{ at: number; text: string } | null>(null);
  const put = () => {
    if (typing) onLine(file.path, replaceLine(file.now, typing.at, typing.text));
    setTyping(null);
  };
  return (
    <li data-testid="coding-change" data-path={file.path} data-state={state} className="code-panel">
      <div className="code-panel-header flex-wrap gap-y-2">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-[44px] w-full min-w-0 items-center gap-2 text-start sm:w-auto sm:flex-1">
          <FileCode className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <span className="min-w-0 break-all font-mono text-[13px] text-foreground">{file.path}</span>
          <span className="shrink-0 font-mono text-[13px] tabular-nums">
            {change.added > 0 && <span className="text-success">+{change.added}</span>} {change.removed > 0 && <span className="text-danger">−{change.removed}</span>}
          </span>
          {!open && file.note && <span className="hidden min-w-0 truncate text-[13px] text-muted sm:block">{file.note}</span>}
          <ChevronDown className={`ms-auto h-4 w-4 shrink-0 text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {state === "accepted" ? (
          <span className="flex shrink-0 items-center gap-2 text-xs text-success" data-testid="coding-accepted">
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {t("accepted")}
            <button type="button" disabled={disabled} onClick={() => onReject(file.path)} className={OPTION} data-testid="coding-take-back">
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t("takeBack")}
            </button>
          </span>
        ) : open ? (
          <span className="flex shrink-0 items-center gap-2">
            <button type="button" disabled={disabled} onClick={() => onReject(file.path)} className={OPTION} data-testid="coding-reject">
              {t("reject")}
            </button>
            <button type="button" disabled={disabled} onClick={() => onAccept(file.path)} className={OPTION} data-testid="coding-accept">
              {t("accept")}
            </button>
          </span>
        ) : null}
      </div>
      {open && (
        <div className="overflow-x-auto py-2 font-mono text-[13px] leading-6" dir="ltr" data-testid="coding-diff">
          <div className="w-max min-w-full">
            {change.lines.map((line, i) =>
              line.kind === "gap" ? (
                <p key={i} className="select-none px-4 py-0.5 text-xs text-muted">{t("gap", { count: line.count })}</p>
              ) : line.kind !== "removed" && typing?.at === line.at ? (
                <label key={i} className="flex bg-panel-hover">
                  <span className="sr-only">{t("line", { n: line.n })}</span>
                  <span className="w-12 shrink-0 select-none pe-2 text-end text-muted" aria-hidden="true">{line.n}</span>
                  <input
                    autoFocus
                    value={typing.text}
                    onChange={(e) => setTyping({ at: line.at, text: e.target.value })}
                    onBlur={put}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") put();
                      else if (e.key === "Escape") setTyping(null);
                    }}
                    data-testid="coding-line-input"
                    className="ms-6 min-w-[20rem] flex-1 bg-transparent text-foreground outline-none"
                  />
                </label>
              ) : (
                <button
                  key={i}
                  type="button"
                  disabled={line.kind === "removed" || disabled}
                  onClick={() => line.kind !== "removed" && setTyping({ at: line.at, text: line.text })}
                  data-kind={line.kind}
                  data-testid="coding-line"
                  className={`flex w-full whitespace-pre text-start ${line.kind === "added" ? "bg-success/15 text-success" : line.kind === "removed" ? "bg-danger/15 text-danger" : "text-foreground hover:bg-panel-hover"}`}
                >
                  <span className="w-12 shrink-0 select-none pe-2 text-end text-muted" aria-hidden="true">{line.n}</span>
                  <span className="w-6 shrink-0 select-none text-center" aria-hidden="true">{line.kind === "added" ? "+" : line.kind === "removed" ? "−" : ""}</span>
                  <span className="sr-only">{line.kind === "added" ? t("lineAdded") : line.kind === "removed" ? t("lineRemoved") : ""}</span>
                  <span className="pe-4">{line.text || " "}</span>
                </button>
              )
            )}
          </div>
        </div>
      )}
    </li>
  );
}

/** What the project's own tests said, where they ran and what could not run. */
export function TestsCard({ run, can, elsewhere, onRun, onRepair, repairPrice, disabled }: { run: TestRun; can: boolean; elsewhere: readonly string[]; onRun: () => void; onRepair: () => void; repairPrice: React.ReactNode; disabled: boolean }) {
  const tTests = useTranslations("coding.stage.tests");
  if (!can && elsewhere.length === 0) return null;
  const report = run.state === "done" ? run.report : null;
  const wrong = report ? report.failed + report.broken.filter((b) => !b.needs).length : 0;
  return (
    <section aria-label={tTests("title")} data-testid="coding-tests" data-state={run.state} className="code-panel">
      <div className="code-panel-header">
        <span className="flex min-h-[44px] items-center gap-2 text-sm text-foreground">
          <SquareTerminal className="h-4 w-4 text-muted" aria-hidden="true" />
          {tTests("title")}
        </span>
        {can && (
          <span className="flex items-center gap-2 text-[13px] text-muted">
            <span className="hidden sm:inline">{tTests("where")}</span>
            <button type="button" onClick={onRun} disabled={disabled || run.state === "running"} className={OPTION} data-testid="coding-run-tests">
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {run.state === "idle" ? tTests("run") : tTests("again")}
            </button>
          </span>
        )}
      </div>
      <div className="space-y-2 p-4 text-[13px] leading-relaxed" aria-live="polite">
        {!can && <p className="text-muted">{tTests("elsewhere", { file: elsewhere[0] })}</p>}
        {can && run.state === "idle" && <p className="text-muted">{tTests("idle")}</p>}
        {run.state === "running" && (
          <p className="flex items-center gap-2 text-muted">
            <ThinkingIndicator size="sm" />
            {tTests("running")}
          </p>
        )}
        {run.state === "hung" && <p className="text-danger" data-testid="coding-tests-hung">{tTests("hung")}</p>}
        {report && (
          <>
            <p className={`font-mono ${wrong > 0 ? "text-danger" : report.passed > 0 ? "text-success" : "text-muted"}`} data-testid="coding-tests-line">
              {wrong > 0 ? "✕" : report.passed > 0 ? "✓" : "–"} {tTests("line", { passed: report.passed, failed: report.failed, seconds: Math.max(0.1, report.ms / 1000).toFixed(1) })}
              {report.skipped > 0 && ` · ${tTests("skipped", { count: report.skipped })}`}
            </p>
            {report.failures.map((f, i) => (
              <div key={i} data-testid="coding-test-failure">
                <p className="break-words text-foreground">{f.name}</p>
                <p className="break-words font-mono text-xs text-danger">{f.message}</p>
                <p className="break-all font-mono text-xs text-muted">{f.file}</p>
              </div>
            ))}
            {report.broken.map((b, i) => (
              <p key={`b${i}`} className="break-words text-muted" data-testid="coding-test-broken">
                {b.needs ? tTests("needs", { file: b.file, what: b.needs }) : tTests("broken", { file: b.file, why: b.message })}
              </p>
            ))}
            {report.log.length > 0 && (
              <details>
                <summary className="flex min-h-[44px] cursor-pointer items-center text-muted">{tTests("log", { count: report.log.length })}</summary>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted">{report.log.join("\n")}</pre>
              </details>
            )}
            {wrong > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={onRepair} disabled={disabled} data-testid="coding-repair" className={OPTION}>
                  {tTests("repair")}
                </button>
                {repairPrice}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

type Point = { id: string; note: string; createdAt: string };

/** The restore points of a task, newest first (lib/work/versions.ts): one before every change, and back to it with a press. */
export function RestorePoints({ sessionId, stamp, onRestored, disabled }: { sessionId: string | null; stamp: string; onRestored: (files: unknown) => void; disabled: boolean }) {
  const tPoints = useTranslations("coding.stage.points");
  const locale = useLocale();
  const [points, setPoints] = useState<Point[]>([]);
  const [all, setAll] = useState(false);
  const [state, setState] = useState<"ok" | "busy" | "done" | "failed">("ok");
  useEffect(() => {
    if (!sessionId) {
      setPoints([]);
      return;
    }
    let live = true;
    fetch(`/api/versions?tool=coding&id=${sessionId}`)
      .then((r) => r.json())
      .then((d) => { if (live && d?.ok) setPoints(d.versions as Point[]); })
      .catch(() => {});
    return () => { live = false; };
  }, [sessionId, stamp]);
  if (points.length === 0) return null;
  async function back(id: string) {
    setState("busy");
    const res = await fetch("/api/versions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setState(data?.ok ? "done" : "failed");
    if (data?.ok) onRestored(data.content);
  }
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <section aria-label={tPoints("title")} data-testid="coding-points">
      <ul className="space-y-1">
        {(all ? points : points.slice(0, 1)).map((p) => (
          <li key={p.id} className="flex min-h-[44px] items-center gap-2 text-[13px] text-muted">
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {p.note ? tPoints("before", { note: truncate(p.note, 60) }) : tPoints("byHand")} · {when(p.createdAt)}
            </span>
            <button type="button" disabled={disabled || state === "busy"} onClick={() => void back(p.id)} className={`${OPTION} shrink-0`} data-testid="coding-restore">
              {tPoints("restore")}
            </button>
          </li>
        ))}
      </ul>
      {points.length > 1 && (
        <button type="button" onClick={() => setAll((v) => !v)} className={OPTION} data-testid="coding-points-all">
          {all ? <X className="h-3.5 w-3.5" aria-hidden="true" /> : null}
          {all ? tPoints("fewer") : tPoints("all", { count: points.length })}
        </button>
      )}
      {state === "done" && <p role="status" className="text-xs text-muted">{tPoints("restored")}</p>}
      {state === "failed" && <p role="alert" className="text-xs text-danger">{tPoints("failed")}</p>}
    </section>
  );
}
