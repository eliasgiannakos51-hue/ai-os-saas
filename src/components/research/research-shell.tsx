"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ExternalLink, FilePlus2, FileText, Play, Square } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { DownloadPdfButton } from "@/components/ui/download-pdf-button";
import { AiGeneratedNotice } from "@/components/ai/ai-generated-notice";
import { VoicePlayer } from "@/components/voice/voice-player";
import { useToast } from "@/components/toast/toast-context";
import { ToolShell, ChosenBox, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { useEditorShell } from "@/components/shell/editor-shell-context";
import { VersionsMenu } from "@/components/shell/versions-menu";
import { ReportArticle } from "@/components/research/report-article";
import { CostEstimateHint, useCostEstimate } from "@/components/credits/cost-estimate";
import { minutesToRead } from "@/lib/research/labels";
import { sectionEditChars, validResearchSections } from "@/lib/research/stage";
import { WorkController, stopWork } from "@/lib/work/client";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { useErrorText } from "@/lib/errors/use-error-text";
import { ApiError } from "@/lib/errors/api-error";
import type { ApiErrorPayload } from "@/lib/errors/error-codes";
import { researchRefusal } from "@/lib/research/failure";
import { MAX_TOPIC_CHARS } from "@/lib/research/research-limits";
import type { ResearchReport } from "@/lib/research/report";
import { CitedBody } from "@/components/research/cited-body";
import { SendToSlides } from "@/components/research/send-to-slides";
import { useResearchFailureWords } from "@/components/research/failure-words";

/** A report takes minutes; five seconds is responsive enough (as on the page). */
const POLL_MS = 5000;
const RUNNING_STATUSES = new Set(["planning", "researching", "synthesising"]);
const isRunning = (report: ResearchReport) => RUNNING_STATUSES.has(report.status);

type Turn = { id: string; role: "user" | "tool"; text: string; plan?: { report: ResearchReport; credits: number }; reportId?: string };

/**
 * RESEARCH IN THE SHELL (MASTER 14.3, package 3), for everybody (its
 * switch was removed 2026-10-23). The same routes as
 * components/research/research-workspace.tsx, the older page, which no
 * address draws any more but which still holds ResearchReport.
 *
 * The deliberate stop stays: a subject said in the field is PLANNED
 * (/api/research), and the plan comes back into the conversation with
 * its questions and its price, before anything expensive happens. Only
 * the press under it runs it. While it runs, the conversation says which
 * question it is on and offers Stop; when it is ready the report opens
 * beside the conversation with its numbered sources, the PDF and the
 * document. What is running comes from the rows, so a closed tab loses
 * nothing: the poll picks it back up.
 */
export function ResearchShell({
  initialTopic,
  initialReports,
  initialOpenId = null,
  monthlyCap,
  usedThisMonth,
  initialProjectId = null,
  stage = false,
  marks = false,
}: {
  initialTopic?: string;
  initialReports: ResearchReport[];
  /** A report to open on arrival — `?record=` from the Library. */
  initialOpenId?: string | null;
  monthlyCap: number | null;
  usedThisMonth: number;
  /** From `?projectId=`, read back as the caller's own. Sent on the
   *  report that creates the NEXT one; no setter, same reason Chat's own
   *  `initialProjectId` has none. */
  initialProjectId?: string | null;
  /** The switch "research-stage": the approved screen (components/research/report-article.tsx). */
  stage?: boolean;
  /** A figure with no source is marked (the switch "research-sources"). */
  marks?: boolean;
}) {
  const editor = useEditorShell();
  const [picked, setPicked] = useState<number | null>(null);
  const [changing, setChanging] = useState(false);
  const [length, setLength] = useState(0);
  const [making, setMaking] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const t = useTranslations("dashboard.deepResearch");
  const tNames = useTranslations("dashboard.tools.names");
  const tShell = useTranslations("dashboard.toolShell");
  const tSteps = useTranslations("aiSteps");
  const locale = useLocale();
  const router = useRouter();
  const { addToast } = useToast();
  const composerRef = useRef<ChatComposerHandle>(null);
  // What goes wrong, in the reader's language (components/research/failure-words.ts).
  const failures = useResearchFailureWords();
  // A REFUSAL IN THE READER'S LANGUAGE (checked 2026-10-08 by
  // scripts/tests/tool-shell-edges.prodtest.mjs): the research routes answer
  // in English prose, which is for logs. What failure-words names (no
  // credits, the month's reports used up, too many, the AI service down) is
  // said in its words, and a 502 with a body is the plan the model did not
  // give; anything else — the host's own 504 page, a server error — from
  // the status and the code (lib/errors/use-error-text.ts).
  const describe = useErrorText();
  const named = (data: Record<string, unknown> | null, status: number) => researchRefusal(data, status) !== "other" || (status === 502 && data !== null);
  const refusalText = (status: number, body: (ApiErrorPayload & { limitReached?: boolean }) | null) =>
    describe(new ApiError(status, body?.limitReached ? { ...body, code: "planLimit" } : body)).text;

  const [reports, setReports] = useState(initialReports);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [planning, setPlanning] = useState(false);
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const asked = initialOpenId ? initialReports.find((r) => r.id === initialOpenId) ?? null : null;
  const [open, setOpen] = useState<ResearchReport | null>(asked);
  const [pane, setPane] = useState<"report" | null>(asked ? "report" : null);
  const lastProgressRef = useRef<Map<string, string>>(new Map());

  // THE [◧] COLUMN, remembered per device — same key shape as
  // Chat's own (components/chat/chat-workspace.tsx, components/chat/conversation-column.tsx).
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    try {
      setHistoryOpen(window.localStorage.getItem("ionexa.researchHistoryColumn") === "open");
    } catch {
      /* private window or storage off: closed, which is the default */
    }
  }, []);
  function toggleHistory() {
    setHistoryOpen((isOpen) => {
      const next = !isOpen;
      try {
        window.localStorage.setItem("ionexa.researchHistoryColumn", next ? "open" : "closed");
      } catch {
        /* nothing to persist to; the toggle still works for this visit */
      }
      return next;
    });
  }

  const say = (turn: Omit<Turn, "id">) => setTurns((prev) => [...prev, { ...turn, id: `${turn.role}${prev.length}` }]);

  const refresh = useCallback(async (id: string) => {
    try {
      const response = await fetch(`/api/research/${id}`);
      const data = await response.json();
      if (!data.ok) return null;
      const report = data.report as ResearchReport;
      setReports((current) => current.map((r) => (r.id === report.id ? { ...r, ...report } : r)));
      setOpen((current) => (current && current.id === report.id ? { ...current, ...report } : current));
      return report;
    } catch {
      return null;
    }
  }, []);

  // The list rows carry no sections: a report opened from a link is read
  // whole once, the way pressing it under "made before" does.
  const askedId = asked?.id ?? null;
  useEffect(() => {
    if (askedId) void refresh(askedId);
  }, [askedId, refresh]);

  // WHAT IS RUNNING COMES FROM THE ROWS, and a run that has not moved since
  // the last tick is nudged (/continue), exactly as on the page.
  const activeKey = reports.filter(isRunning).map((r) => r.id).join(",");
  useEffect(() => {
    const ids = activeKey ? activeKey.split(",") : [];
    if (ids.length === 0) return;
    const timer = setInterval(() => {
      for (const id of ids) {
        void refresh(id).then((report) => {
          if (!report) return;
          if (isRunning(report)) {
            const previous = lastProgressRef.current.get(report.id);
            const current = `${report.status}:${report.questions_done ?? 0}`;
            if (previous === current) void fetch(`/api/research/${report.id}/continue`, { method: "POST", keepalive: true }).catch(() => undefined);
            lastProgressRef.current.set(report.id, current);
          } else {
            lastProgressRef.current.delete(report.id);
          }
          if (report.status === "ready") {
            say({ role: "tool", text: t("finished"), reportId: report.id });
            setOpen(report);
            setPane("report");
            router.refresh();
          } else if (report.status === "failed") {
            say({ role: "tool", text: failures.failed(report.error) });
            router.refresh();
          }
        });
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [activeKey, refresh, t, tSteps, router, failures]);

  // One immediate read on mount for anything already in flight.
  useEffect(() => {
    for (const report of initialReports) if (isRunning(report)) void refresh(report.id);
    // Deliberately mount-only: later refreshes are the interval's job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function plan(topic: string) {
    const value = topic.trim().slice(0, MAX_TOPIC_CHARS);
    if (!value || planning) return;
    say({ role: "user", text: value });
    setPlanning(true);
    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: value, language: locale, ...(initialProjectId ? { projectId: initialProjectId } : {}) }),
      });
      // An answer that is not JSON (the host's own 504 page when the
      // function runs out of time) reached the server: it is said from its
      // status, never as the connection (checked 2026-10-09 by
      // scripts/tests/tool-shell-edges.prodtest.mjs).
      const data = await response.json().catch(() => null);
      if (!data?.ok) {
        say({ role: "tool", text: named(data, response.status) ? failures.refused(data, response.status, "plan") : refusalText(response.status, data) });
        return;
      }
      const report = data.report as ResearchReport;
      setReports((current) => [{ ...report, sections: [], sources: [] }, ...current]);
      say({ role: "tool", text: t("planIntro"), plan: { report, credits: Number(data.estimate?.credits ?? 0) } });
    } catch (err) {
      say({ role: "tool", text: describe(err).text });
    } finally {
      setPlanning(false);
    }
  }

  function run(id: string) {
    setApproved((prev) => new Set(prev).add(id));
    setReports((current) => current.map((r) => (r.id === id ? { ...r, status: "researching" } : r)));
    // Not awaited for its result: the run takes minutes and the poll is
    // the only thing that survives a closed tab.
    fetch(`/api/research/${id}/run`, { method: "POST", keepalive: true })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (data && !data.ok) {
          say({ role: "tool", text: named(data, response.status) ? failures.refused(data, response.status, "run") : refusalText(response.status, data) });
          void refresh(id);
        }
      })
      .catch(() => undefined);
  }

  // THE CONFIRM IS THE HISTORY COLUMN'S OWN (ShellHistoryColumn): this
  // deletes outright once it has already been asked.
  async function removeReport(id: string): Promise<void> {
    try {
      const response = await fetch(`/api/research/${id}`, { method: "DELETE" });
      const data = await response.json();
      if (!data.ok) {
        addToast(t("deleteError"), "error");
        return;
      }
      setReports((current) => current.filter((r) => r.id !== id));
      setOpen((current) => (current?.id === id ? null : current));
      router.refresh();
    } catch {
      addToast(t("deleteError"), "error");
    }
  }

  // -- one section changed with words, and the report as a document (`stage`) --
  const openId = open?.id ?? null;
  useEffect(() => setPicked(null), [openId]);
  const editing = stage && pane === "report" && open?.status === "ready" && picked !== null && Boolean(open.sections?.[picked]);
  const editEstimate = useCostEstimate("researchSection", { inputChars: editing && open ? sectionEditChars(open.sections ?? [], picked!, open.sources ?? [], length) : 0 });
  async function changeSection(instruction: string) {
    if (!open || picked === null || changing) return;
    const id = open.id;
    say({ role: "user", text: instruction });
    setChanging(true);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      const response = await fetch(`/api/research/${id}/edit`, { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ instruction, section: picked }) });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        const code = String(data?.code ?? "");
        const refused = researchRefusal({ code }, response.status) !== "other";
        say({ role: "tool", text: code === "stopped" ? tSteps("stopped") : code === "unusable" ? t("stage.unusable") : code === "not_saved" ? t("stage.notSaved") : refused ? failures.refused({ code }, response.status, "run") : t("stage.changeFailed") });
        return;
      }
      const sections = validResearchSections(data.sections);
      setOpen((now) => (now?.id === id ? { ...now, sections } : now));
      say({ role: "tool", text: t("stage.changed", { name: sections[picked]?.heading || t("stage.summary") }), reportId: id });
      router.refresh();
    } catch {
      say({ role: "tool", text: controller.signal.aborted ? tSteps("stopped") : t("stage.changeFailed") });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setChanging(false);
    }
  }
  async function makeDocument() {
    if (!open || making) return;
    setMaking(true);
    try {
      const response = await fetch(`/api/research/${open.id}/document`, { method: "POST" });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.href) throw new Error(String(response.status));
      router.push(String(data.href));
    } catch {
      addToast(t("stage.documentFailed"), "error");
      setMaking(false);
    }
  }

  const running = reports.filter(isRunning);
  const capReached = monthlyCap !== null && usedThisMonth >= monthlyCap;

  const shellTurns: ShellTurn[] = turns.map((turn) => {
    if (turn.plan) {
      const { report, credits } = turn.plan;
      const started = approved.has(report.id);
      return {
        id: turn.id,
        role: turn.role,
        text: turn.text,
        extra: (
          <div data-testid="research-plan" className="mt-2 space-y-2">
            <ol className="space-y-1.5">
              {report.questions.map((q, i) => (
                <li key={`${q.question}-${i}`} className="text-sm text-foreground">
                  {i + 1}. {q.question}
                  {q.why && <span className="block text-[11px] text-muted">{q.why}</span>}
                </li>
              ))}
            </ol>
            <p className="text-xs font-medium text-foreground">{t("estimate", { credits })}</p>
            <p className="text-[11px] text-muted">{t("estimateNote")}</p>
            {!started && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => run(report.id)} data-testid="research-start" className={OPTION}>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("start")}
                </button>
              </div>
            )}
          </div>
        ),
      };
    }
    if (turn.reportId) {
      const report = reports.find((r) => r.id === turn.reportId);
      return {
        id: turn.id,
        role: turn.role,
        text: turn.text,
        card: report
          ? {
              title: report.topic,
              open: pane === "report" && open?.id === report.id,
              onOpen: () => {
                void refresh(report.id).then((full) => setOpen(full ?? report));
                setPane("report");
              },
            }
          : undefined,
      };
    }
    return { id: turn.id, role: turn.role, text: turn.text };
  });

  const work =
    stage && pane === "report" && open?.status === "ready"
      ? {
          title: open.topic,
          status: t("stage.status", { count: (open.sources ?? []).length, minutes: minutesToRead(open.sections ?? []) }),
          primary: { label: t("stage.makeDocument"), icon: <FilePlus2 className="h-4 w-4" aria-hidden="true" />, onClick: () => void makeDocument(), busy: making, disabled: making || changing },
          actions: (
            <>
              <VersionsMenu
                tool="research"
                id={open.id}
                disabled={changing}
                onRestored={(content) => {
                  const sections = validResearchSections(content);
                  if (sections.length > 0) setOpen((now) => (now?.id === open.id ? { ...now, sections } : now));
                  setPicked(null);
                }}
              />
              {!editor && (
                <button type="button" onClick={() => void makeDocument()} disabled={making || changing} data-testid="research-make-document" className={OPTION}>
                  <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("stage.makeDocument")}
                </button>
              )}
              <DownloadPdfButton href={`/api/research/${open.id}/pdf`} fallbackName="research-report" className={OPTION} />
              <SendToSlides report={open} className={OPTION} />
            </>
          ),
          body: (
            <ReportArticle
              report={open}
              picked={picked}
              onPick={setPicked}
              disabled={changing}
              marks={marks}
              head={
                <>
                  <AiGeneratedNotice variant="block" />
                  <VoicePlayer text={[open.topic, ...(open.sections ?? []).map((s) => [s.heading, s.body].filter(Boolean).join(". "))].filter(Boolean).join("\n\n")} />
                </>
              }
            />
          ),
        }
      : pane === "report" && open?.status === "ready"
      ? {
          title: open.topic,
          actions: (
            <>
              <SendToSlides report={open} className={OPTION} />
              <DownloadPdfButton href={`/api/research/${open.id}/pdf`} fallbackName="research-report" className={OPTION} />
              {open.document_id && (
                <Link href={`/dashboard/documents/${open.document_id}`} className={OPTION}>
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("openDocument")}
                </Link>
              )}
            </>
          ),
          body: (
            <div data-testid="research-report" className="space-y-4">
              <AiGeneratedNotice variant="block" />
              <VoicePlayer
                text={[open.topic, ...(open.sections ?? []).map((s) => [s.heading, s.body].filter(Boolean).join(". "))].filter(Boolean).join("\n\n")}
              />
              {(open.sections ?? []).map((section, i) => (
                <div key={`${section.heading}-${i}`} className="space-y-1">
                  {section.heading && <h3 className="text-sm font-semibold text-foreground">{section.heading}</h3>}
                  <CitedBody body={section.body} sources={open.sources ?? []} className="text-sm leading-relaxed text-body" />
                </div>
              ))}
              {(open.sources ?? []).length > 0 && (
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-foreground">{t("sources")}</h3>
                  <ol data-testid="research-sources" className="space-y-1">
                    {(open.sources ?? []).map((source, i) => (
                      <li key={source.url} className="text-xs text-muted">
                        [{i + 1}]{" "}
                        <a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline decoration-dotted hover:text-foreground">
                          {source.title}
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          ),
        }
      : null;

  return (
    <ToolShell
      ref={composerRef}
      name={tNames("research")}
      turns={shellTurns}
      working={
        planning || changing ? (
          <span className="inline-flex items-center gap-2 text-xs text-muted">
            <ThinkingIndicator size="sm" />
            {changing ? t("stage.changing") : t("planning")}
          </span>
        ) : running.length > 0 ? (
          <div className="space-y-1">
            {running.map((report) => (
              <div key={report.id} className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <ThinkingIndicator size="sm" />
                <span className="min-w-0 flex-1 break-words">
                  {typeof report.questions_total === "number" && report.questions_total > 0
                    ? t("progressStep", { done: Math.min((report.questions_done ?? 0) + 1, report.questions_total), total: report.questions_total })
                    : report.status === "synthesising"
                      ? t("statusSynthesising")
                      : t("inProgress")}
                  {report.current_question && report.status === "researching" ? ` · ${report.current_question}` : ""}
                </span>
                <button
                  type="button"
                  data-testid="research-stop"
                  onClick={() => {
                    void fetch(`/api/research/${report.id}/cancel`, { method: "POST" }).then(
                      (res) => addToast(res.ok ? tSteps("stopping") : t("runError"), res.ok ? undefined : "error"),
                      () => addToast(t("runError"), "error")
                    );
                  }}
                  className={OPTION}
                >
                  <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                  {tSteps("stop")}
                </button>
              </div>
            ))}
            <p className="text-[11px] text-muted">{t("keepsRunning")}</p>
          </div>
        ) : null
      }
      placeholder={editing ? (editor ? tShell("editor.changeThis") : tShell("box.placeholder", { name: open?.sections?.[picked!]?.heading || t("stage.summary") })) : stage && pane === "report" && open ? t("stage.pickOrAsk") : t("topicPlaceholder")}
      sending={planning || changing}
      onStop={changing ? () => stopWork(abortRef.current) : undefined}
      onLengthChange={setLength}
      onSend={(text) => void (editing ? changeSection(text) : plan(text))}
      initialText={initialTopic}
      empty={{
        heading: t("empty.heading"),
        examples: [
          { key: "marketCompetitors", label: t("empty.examples.marketCompetitors") },
          { key: "compareTools", label: t("empty.examples.compareTools") },
          { key: "trend", label: t("empty.examples.trend") },
        ],
      }}
      history={{
        open: historyOpen,
        onToggle: toggleHistory,
        onNew: () => {
          setOpen(null);
          setPane(null);
          composerRef.current?.focus();
        },
        newLabel: t("new"),
        column: (
          <ShellHistoryColumn
            rows={reports.map((r) => ({ id: r.id, title: r.topic }))}
            activeId={open?.id ?? null}
            onOpen={(id) => {
              const report = reports.find((r) => r.id === id);
              if (!report) return;
              void refresh(id).then((full) => setOpen(full ?? report));
              setPane("report");
            }}
            onDelete={removeReport}
            onNavigate={() => {
              if (typeof window !== "undefined" && window.innerWidth < 768) toggleHistory();
            }}
            linkTable="research_reports"
          />
        ),
      }}
      footer={
        <>
        {editing && <ChosenBox label={open?.sections?.[picked!]?.heading || t("stage.summary")} onClear={() => setPicked(null)} />}
        {editing && !changing && length > 0 && <CostEstimateHint credits={editEstimate.credits} />}
        {!editing && <p className="mt-1.5 text-[11px] text-muted">
          {capReached ? t("capReached") : monthlyCap === null ? t("usedUnlimited", { used: usedThisMonth }) : t("usedThisMonth", { used: usedThisMonth, cap: monthlyCap })}
        </p>}
        </>
      }
      work={work}
      onCloseWork={() => setPane(null)}
    />
  );
}
