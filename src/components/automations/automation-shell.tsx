"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Bell, Check, ClipboardPaste, Copy, Crown, FileUp, FlaskConical, LayoutTemplate, Link2, Pause, Play, Power, Sparkles, Trash2, Undo2, XCircle, Zap } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { LargeActionConfirm } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { ToolShell, ACTION, OPTION, ChosenBox, type ShellMode, type ShellTurn } from "@/components/shell/tool-shell";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { AutomationActiveList } from "@/components/automation/automation-active-list";
import { BoxEditor, BoxRow, CONNECTION_NAME, CostLimitForm, FlowSteps, ModeForm, PendingApprovals, RunHistory, TimeSavedForm, useBoxLabel, type Connected } from "@/components/automations/flow-boxes";
import { FlowCanvasView } from "@/components/automations/flow-canvas";
import { TemplateGallery } from "@/components/automations/template-gallery";
import { needsLargeActionConfirmation } from "@/lib/billing/credit-formula";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { aiBoxCount, connectionsNeeded, type Box, type FlowMode } from "@/lib/automations/boxes";
import type { FlowPrices } from "@/lib/automations/flow-pricing";
import { readShownFlow, readShownRun, type ShownFlow, type ShownRun } from "@/lib/automations/flow-view";
import { PROGRESS_POLL_MS, followedRun, isLive, runProgress, type Watch } from "@/lib/automations/run-progress";
import { readMinutes } from "@/lib/automations/time-saved";
import type { TemplateId } from "@/lib/automations/templates";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import type { UserAutomation } from "@/types/user-automation";

/**
 * AUTOMATIONS AS BOXES (MASTER 16, package 30), for everybody since
 * 2026-10-23: «γράφω "όταν ανεβάζω αρχείο, κάνε σύνοψη και βάλ' τη στη
 * Βιβλιοθήκη", βλέπω τα κουτιά, αλλάζω ένα με λόγια, και τρέχει μόνο του».
 *
 * The field makes an automation from a sentence; when the sentence leaves
 * out WHEN or WHAT, the answer is one question, and what is typed next is
 * sent with the sentence. The boxes open on the right. Pressing a box
 * CHOOSES it: the field then changes that box alone, and its hand editor
 * opens under the row. «Δοκιμή» runs it without sending anything and
 * shows what it would have sent; «Ενεργοποίηση» lets it run by itself.
 * The history under the boxes is every run, box by box, with its result
 * and its credits; a run waiting at an approval box shows what it made
 * and the press that sends it.
 *
 * Every price is on the screen before anything is spent (lib/automations/
 * flow-pricing.ts, the numbers the routes hold). Every refusal is a code
 * from the routes, said here in the reader's language. Held by
 * scripts/tests/automations.test.mjs.
 */
type Turn = { id: string; role: "user" | "tool"; text: string; flow?: string };
type Running = "build" | "change" | "try" | "run" | "save" | "approve" | "template" | null;
type Open = "flow" | "templates" | "approvals" | null;

export function AutomationShell({
  initialFlows,
  initialRuns,
  initialOpenId = null,
  initialRunId = null,
  prices,
  configured,
  connected,
  older,
  initialProjectId = null,
  initialSaid,
  simplePro = false,
  templates = false,
  canvasCards = false,
  groupsSubflows = false,
  initialMinutesSaved = null,
  initialDoneRuns = 0,
  initialModes = null,
  initialPendingApprovals = [],
}: {
  initialFlows: Record<string, unknown>[];
  /** The runs of the automation opened on arrival. */
  initialRuns: Record<string, unknown>[];
  initialOpenId?: string | null;
  /** A run a notification pointed at (`?run=`). */
  initialRunId?: string | null;
  prices: FlowPrices;
  /** Whether the model's key is set; without it nothing can be made or run, and nothing is charged. */
  configured: boolean;
  connected: Connected;
  /** The one-sentence automations from before: still running, shown as they were. */
  older: UserAutomation[];
  /** From a project's «Automate it» button (`?projectId=`), already read
   *  back as the caller's own by `loadAutomationPage`. Sent on the build
   *  that creates the NEXT automation; there is no setter, same reason
   *  Chat's own `initialProjectId` has none — see `conversation-scope.ts`. */
  initialProjectId?: string | null;
  /** The sentence to start the field with, from the project's own goal. */
  initialSaid?: string;
  /** Whether the «Simple | Pro» switch is open to this reader (the switch
   *  "agents-automations-pro", read in app/dashboard/[module]/page.tsx).
   *  False is the screen exactly as it was: the boxes, with no switch
   *  above them and nothing a person has to press to reach them. */
  simplePro?: boolean;
  /** Whether the ready-made automations are open to this reader (the
   *  switch "automation-templates"): the «Έτοιμες αυτοματοποιήσεις»
   *  option under the field, and the gallery it opens. */
  templates?: boolean;
  /** The switch "automation-canvas-cards" (read in app/dashboard/[module]/page.tsx):
   *  closed, the canvas gets no saved edges and no saved positions and draws
   *  from the order of the boxes, as before. */
  canvasCards?: boolean;
  /** The switch "automation-groups-subflows": closed, no group is drawn. */
  groupsSubflows?: boolean;
  /** The minutes each automation saves, as typed — or null when the switch
   *  "automation-time-saved" is closed to this reader or the database has
   *  no such column yet (lib/automations/page-data.ts): then neither the
   *  field nor the figure is drawn. */
  initialMinutesSaved?: Record<string, number | null> | null;
  /** The opened automation's finished runs that were not trials. */
  initialDoneRuns?: number;
  /** Each automation's Auto/Shadow/Supervised mode — or null when
   *  "agents-automations-pro" is closed to this reader or the database
   *  has no such column yet (lib/automations/page-data.ts loadModes):
   *  then no selector is drawn. */
  initialModes?: Record<string, FlowMode> | null;
  /** Every run waiting for approval, across every automation — the
   *  Approval Center (lib/automations/page-data.ts loadPendingApprovals).
   *  No switch gates this. */
  initialPendingApprovals?: Record<string, unknown>[];
}) {
  const t = useTranslations("dashboard.automations");
  const tSteps = useTranslations("aiSteps");
  const locale = useLocale();
  const router = useRouter();
  const { refresh: refreshCredits } = useCredits();
  const composerRef = useRef<ChatComposerHandle>(null);
  const abortRef = useRef<AbortController | null>(null);
  const boxLabel = useBoxLabel();

  const [flows, setFlows] = useState<ShownFlow[]>(() => initialFlows.map(readShownFlow));
  const [openId, setOpenId] = useState<string | null>(initialOpenId);
  const [open, setOpen] = useState<Open>(initialOpenId ? "flow" : null);
  const [runs, setRuns] = useState<ShownRun[]>(() => initialRuns.map(readShownRun));
  const [chosen, setChosen] = useState<string | null>(null);
  const [editorTab, setEditorTab] = useState<"editor" | "executions">("editor");
  const [disabledNodes, setDisabledNodes] = useState<Set<string>>(new Set());
  const [clipboard, setClipboard] = useState<Box[]>([]);
  const [customNames, setCustomNames] = useState<Record<string, string>>({});
  const [pinnedNodes, setPinnedNodes] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState<Running>(null);
  const [busyRun, setBusyRun] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<{ said: string; question: string } | null>(null);
  const [confirming, setConfirming] = useState<{ credits: number; go: () => void } | null>(null);
  const [minutesSaved, setMinutesSaved] = useState<Record<string, number | null> | null>(initialMinutesSaved);
  const [modes, setModes] = useState<Record<string, FlowMode> | null>(initialModes);
  const [pendingApprovals, setPendingApprovals] = useState<ShownRun[]>(() => initialPendingApprovals.map(readShownRun));
  const [doneRuns, setDoneRuns] = useState<Record<string, number>>(() => (initialOpenId ? { [initialOpenId]: initialDoneRuns } : {}));
  // THE RUN THIS SCREEN STARTED, while its request is in flight: which run
  // the canvas follows (lib/automations/run-progress.ts followedRun).
  const [watch, setWatch] = useState<(Watch & { flowId: string }) | null>(null);
  const [starting, setStarting] = useState<TemplateId | null>(null);
  // LANDING TIER (n8n-style landing, 2026-11-20): cosmetic only — the
  // tier selection is shown on the landing and passed to the builder
  // as a hint. "simple" is the default; "premium" tells the builder to
  // use more boxes and richer instructions.
  const [landingTier, setLandingTier] = useState<"simple" | "premium">("simple");

  // THE [◧] COLUMN, remembered per device — same key shape as Chat's own
  // (components/chat/chat-workspace.tsx, components/chat/conversation-column.tsx).
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    try {
      setHistoryOpen(window.localStorage.getItem("ionexa.automationHistoryColumn") === "open");
    } catch {
      // private window or storage off: closed, which is the default
    }
  }, []);
  function toggleHistory() {
    setHistoryOpen((isOpen) => {
      const next = !isOpen;
      try {
        window.localStorage.setItem("ionexa.automationHistoryColumn", next ? "open" : "closed");
      } catch {
        // nothing to persist to; the toggle still works for this visit
      }
      return next;
    });
  }

  // «Simple | Pro», remembered per device — the same shape and the same
  // storage as the [◧] column above, for the same reason: it is a way of
  // looking at the thing, not part of the thing, so it belongs to this
  // browser and never to the automation (nothing is stored server-side
  // and no migration carries it; an automation made in either level
  // opens in the other, which is directive 55's own rule).
  //
  // SIMPLE IS THE DEFAULT, because the owner's own ordering puts it first
  // and describes it as the plain path («Simple: γράφεις τι θέλεις και
  // τρέχει»). A reader who presses Pro once gets Pro from then on.
  const [mode, setMode] = useState<ShellMode>("simple");
  useEffect(() => {
    try {
      if (window.localStorage.getItem("ionexa.automationMode") === "pro") setMode("pro");
    } catch {
      // private window or storage off: Simple, which is the default
    }
  }, []);
  function chooseMode(next: ShellMode) {
    setMode(next);
    // Pro's own editor is the only thing that reads `chosen`; leaving a
    // box chosen while Simple is showing would reopen that editor the
    // moment Pro came back, under a box nobody pressed this time.
    if (next === "simple") setChosen(null);
    try {
      window.localStorage.setItem("ionexa.automationMode", next);
    } catch {
      // nothing to persist to; the switch still works for this visit
    }
  }
  // Pro unless the reader has the switch: without it this screen is what
  // it always was, so `mode` cannot hide the boxes from anybody.
  const level: ShellMode = simplePro ? mode : "pro";

  const shown = flows.find((f) => f.id === openId) ?? null;
  // BoxEditor opens in BOTH Simple and Pro — the user expects to click a
  // node and edit it regardless of which tab they are on. The only
  // difference Simple makes is in the ToolShell's work-area header; the
  // boxes themselves (BoxRow) are always interactive.
  const chosenBox = shown && chosen ? shown.boxes.find((b) => b.id === chosen) ?? null : null;
  const runPrice = shown ? prices.step * aiBoxCount(shown.boxes) : 0;
  const names = CONNECTION_NAME;

  // THE PRO CANVAS, ALIVE (the owner, 2026-11-05, after the automation
  // videos): for the readers "agents-automations-pro" is open to, Pro
  // follows one run of the automation on its boxes — the one this screen
  // just started, or the newest one, whoever started it — and lights the
  // line into the box it is in (lib/automations/run-progress.ts). Where
  // it is comes from the run's own row: the runner writes its steps before
  // every box (lib/automations/runner.ts), and while the run is going this
  // screen reads them back once a second. When it is not going, nothing
  // is asked and nothing moves.
  const alive = simplePro && level === "pro";
  const shownRuns = shown ? runs.filter((r) => r.flowId === shown.id) : [];
  const followed = shown ? followedRun(shownRuns, watch && watch.flowId === shown.id ? watch : null) : null;
  const progress = shown && alive ? runProgress(shown.boxes, followed) : null;
  const pollId = shown && open === "flow" && alive && ((watch && watch.flowId === shown.id) || isLive(followed)) ? shown.id : null;
  useEffect(() => {
    if (!pollId) return;
    let stopped = false;
    const tick = () => {
      if (!stopped) void refreshRuns(pollId);
    };
    tick();
    const timer = window.setInterval(tick, PROGRESS_POLL_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
    // refreshRuns only sets state; the poll is keyed on WHICH automation is live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollId]);

  function say(role: Turn["role"], text: string, flow?: string) {
    setTurns((prev) => [...prev, { id: `${role}${prev.length}`, role, text, flow }]);
  }

  /** A route's refusal, in words. */
  function refusal(data: Record<string, unknown> | null): string {
    const code = String(data?.code ?? "");
    const limit = typeof data?.limit === "number" ? data.limit : 0;
    switch (code) {
      case "empty":
        return t("errors.empty");
      case "too_long":
        return t("errors.tooLong", { limit });
      case "insufficient_credits":
      case "reserve_failed":
        return t("errors.insufficient");
      case "rate_limited":
      case "bypass_ceiling":
        return t("errors.rateLimited");
      case "not_configured":
        return t("notConfigured");
      case "busy":
        return t("errors.busy");
      case "not_found":
      case "no_such_box":
        return t("errors.gone");
      case "unusable":
        return t("errors.unusable");
      case "too_many":
        return t("errors.tooMany", { limit });
      case "too_many_active":
        return t("errors.tooManyActive", { limit });
      case "needs_connection": {
        const missing = Array.isArray(data?.missing) ? (data.missing as (keyof Connected)[]) : [];
        return t("errors.needsConnection", { names: missing.map((m) => names[m] ?? m).join(", ") });
      }
      case "nothing_to_undo":
        return t("errors.nothingToUndo");
      case "no_file":
        return t("errors.noFile");
      case "bad_limit":
        return t("errors.badLimit", { min: Number(data?.min ?? 1), max: Number(data?.max ?? 5000) });
      case "bad_minutes":
        return t("errors.badMinutes", { min: Number(data?.min ?? 1), max: Number(data?.max ?? 480) });
      case "not_ready":
        return t("errors.notReady");
      case "not_waiting":
        return t("errors.notWaiting");
      case "expired":
        return t("errors.expired");
      case "stopped":
        return tSteps("stopped");
      case "ai_unavailable":
        return t("errors.unavailable");
      default:
        return t("errors.failed");
    }
  }

  /** Large amounts ask once more, as every large action in the app does. */
  function withConfirm(credits: number, go: () => void) {
    if (needsLargeActionConfirmation(credits, DEFAULTS)) setConfirming({ credits, go });
    else go();
  }

  async function call(url: string, method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown> | null, kind: Exclude<Running, null>): Promise<Record<string, unknown> | null> {
    setRunning(kind);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        signal: controller.signal,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (kind !== "save" && kind !== "template") void refreshCredits();
      if (!response.ok || !data?.ok) {
        say("tool", refusal(data));
        return null;
      }
      return data;
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : t("errors.offline"));
      return null;
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(null);
    }
  }

  function placeFlow(row: unknown): ShownFlow | null {
    if (!row || typeof row !== "object") return null;
    const incoming = row as Record<string, unknown>;
    let flow = readShownFlow(incoming);
    // A reply that does not carry the connections (run, switch on, a box
    // edited in words) leaves the ones already on the screen as they were.
    if (!("edges" in incoming)) {
      const before = flows.find((f) => f.id === flow.id);
      if (before) flow = { ...flow, edges: before.edges, layout: before.layout, groups: before.groups };
    }
    setFlows((prev) => [flow, ...prev.filter((f) => f.id !== flow.id)]);
    return flow;
  }

  /** The history of one automation, read again: the runs and how many of them did the job. */
  async function refreshRuns(id: string): Promise<void> {
    try {
      const response = await fetch(`/api/automations/flows/${id}/runs`);
      const data = (await response.json().catch(() => null)) as { ok?: boolean; runs?: Record<string, unknown>[]; doneRuns?: unknown } | null;
      if (!data?.ok || !Array.isArray(data.runs)) return;
      const fresh = data.runs.map(readShownRun);
      setRuns((prev) => [...fresh, ...prev.filter((r) => r.flowId !== id)]);
      if (typeof data.doneRuns === "number") setDoneRuns((prev) => ({ ...prev, [id]: data.doneRuns as number }));
    } catch {
      /* the history stays as it was; the boxes are already on the screen */
    }
  }

  function pausedNote(data: Record<string, unknown>) {
    const paused = Array.isArray(data.paused) ? (data.paused as (keyof Connected)[]) : [];
    if (paused.length > 0) say("tool", t("paused", { names: paused.map((m) => names[m] ?? m).join(", ") }));
  }

  async function openFlow(id: string) {
    setOpenId(id);
    setChosen(null);
    setOpen("flow");
    setRuns([]);
    await refreshRuns(id);
  }

  async function build(said: string) {
    const data = await call(
      "/api/automations/flows",
      "POST",
      { said, timeZone: resolveBrowserTimeZone(), tier: landingTier, ...(initialProjectId ? { projectId: initialProjectId } : {}) },
      "build"
    );
    if (!data) return;
    if (typeof data.question === "string") {
      setPending({ said, question: data.question });
      say("tool", data.question);
      return;
    }
    setPending(null);
    const flow = placeFlow(data.flow);
    if (!flow) return;
    say("tool", t("made", { name: flow.name }), flow.id);
    if (typeof data.unsupported === "string" && data.unsupported) say("tool", t("unsupported", { text: data.unsupported }));
    setOpenId(flow.id);
    setChosen(null);
    setRuns([]);
    setOpen("flow");
    router.refresh();
  }

  async function changeWithWords(flow: ShownFlow, box: Box, instruction: string) {
    const data = await call(`/api/automations/flows/${flow.id}/change`, "POST", { box: box.id, instruction }, "change");
    if (!data) return;
    placeFlow(data.flow);
    say("tool", t("changed", { box: boxLabel(box) }), flow.id);
    pausedNote(data);
  }

  // Autosave: debounced PATCH 2 seconds after last change (n8n-style)
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function autosave(flow: ShownFlow, boxes: Box[]) {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(() => {
      void (async () => {
        const data = await call(`/api/automations/flows/${flow.id}`, "PATCH", { boxes }, "save");
        if (data) placeFlow(data.flow);
      })();
    }, 2000);
  }

  async function saveByHand(flow: ShownFlow, next: Box) {
    const boxes = flow.boxes.map((b) => (b.id === next.id ? next : b));
    const data = await call(`/api/automations/flows/${flow.id}`, "PATCH", { boxes }, "save");
    if (!data) return;
    placeFlow(data.flow);
    // Trigger autosave on edit
    autosave(flow, boxes);
    say("tool", t("changed", { box: boxLabel(next) }), flow.id);
    pausedNote(data);
  }

  async function saveLimit(flow: ShownFlow, limit: number) {
    const data = await call(`/api/automations/flows/${flow.id}`, "PATCH", { cost_limit: limit }, "save");
    if (data) placeFlow(data.flow);
  }

  async function undo(flow: ShownFlow) {
    const data = await call(`/api/automations/flows/${flow.id}/undo`, "POST", null, "save");
    if (!data) return;
    placeFlow(data.flow);
    setChosen(null);
    say("tool", t("undone"), flow.id);
    pausedNote(data);
  }

  async function toggle(flow: ShownFlow) {
    const data = await call(`/api/automations/flows/${flow.id}/active`, "POST", { on: !flow.isActive }, "save");
    if (!data) return;
    const next = placeFlow(data.flow);
    if (next) say("tool", next.isActive ? t("turnedOn", { name: next.name }) : t("turnedOff", { name: next.name }), next.id);
  }

  async function runIt(flow: ShownFlow, dry: boolean) {
    // Follow the run this press makes: the one that is not in the list yet.
    setWatch({ flowId: flow.id, known: runs.filter((r) => r.flowId === flow.id).map((r) => r.id) });
    try {
      const data = await call(`/api/automations/flows/${flow.id}/run`, "POST", { dry }, dry ? "try" : "run");
      if (!data || !data.run) return;
      const run = readShownRun(data.run as Record<string, unknown>);
      setRuns((prev) => [run, ...prev.filter((r) => r.id !== run.id)]);
      say("tool", dry ? t("tried") : t("ran"), flow.id);
      if (!dry && minutesSaved) void refreshRuns(flow.id);
    } finally {
      setWatch(null);
    }
  }

  async function decide(run: ShownRun, approve: boolean) {
    setBusyRun(run.id);
    if (approve) setWatch({ flowId: run.flowId, known: [], runId: run.id });
    try {
      const data = await call(`/api/automations/runs/${run.id}/${approve ? "approve" : "cancel"}`, "POST", null, approve ? "approve" : "save");
      if (!data || !data.run) return;
      const next = readShownRun(data.run as Record<string, unknown>);
      setRuns((prev) => prev.map((r) => (r.id === next.id ? next : r)));
      // Decided one way or the other, it is no longer waiting — out of
      // the Approval Center regardless of which screen made the call.
      setPendingApprovals((prev) => prev.filter((r) => r.id !== next.id));
      if (approve && minutesSaved) void refreshRuns(run.flowId);
    } finally {
      setBusyRun(null);
      setWatch(null);
    }
  }

  async function startTemplate(id: TemplateId) {
    setStarting(id);
    try {
      const data = await call("/api/automations/templates", "POST", { template: id, timeZone: resolveBrowserTimeZone() }, "template");
      if (!data) return;
      const flow = placeFlow(data.flow);
      if (!flow) return;
      say("tool", t("templates.made", { name: flow.name }), flow.id);
      setOpenId(flow.id);
      setChosen(null);
      setRuns([]);
      setDoneRuns((prev) => ({ ...prev, [flow.id]: 0 }));
      setOpen("flow");
      router.refresh();
    } finally {
      setStarting(null);
    }
  }

  async function saveMinutes(flow: ShownFlow, minutes: number | null) {
    const data = await call(`/api/automations/flows/${flow.id}`, "PATCH", { minutes_saved: minutes }, "save");
    if (!data) return;
    placeFlow(data.flow);
    setMinutesSaved((prev) => (prev ? { ...prev, [flow.id]: readMinutes(data.minutesSaved) } : prev));
  }

  async function saveMode(flow: ShownFlow, mode: FlowMode) {
    const data = await call(`/api/automations/flows/${flow.id}`, "PATCH", { mode }, "save");
    if (!data) return;
    placeFlow(data.flow);
    setModes((prev) => (prev ? { ...prev, [flow.id]: (data.mode as FlowMode | undefined) ?? mode } : prev));
  }

  // DUPLICATE: clone the automation's boxes into a new flow with " (copy)" suffix.
  async function duplicateFlow(flow: ShownFlow) {
    const data = await call("/api/automations/flows", "POST", {
      name: `${flow.name} (copy)`,
      boxes: flow.boxes,
      timeZone: flow.timeZone,
    }, "save");
    if (!data) return;
    const next = placeFlow(data.flow);
    if (next) {
      setOpenId(next.id);
      setChosen(null);
      setOpen("flow");
      say("tool", t("duplicated", { name: next.name }), next.id);
      router.refresh();
    }
  }

  // BARE DELETE, no confirm of its own — the work panel's trash button
  // confirms before calling this, and the [◧] column (ShellHistoryColumn)
  // confirms its own way; neither should ask twice.
  async function removeFlow(flow: ShownFlow) {
    const data = await call(`/api/automations/flows/${flow.id}`, "DELETE", null, "save");
    if (!data) return;
    setFlows((prev) => prev.filter((f) => f.id !== flow.id));
    setOpenId(null);
    setChosen(null);
    setOpen(null);
    router.refresh();
  }

  function send(text: string) {
    if (running) return;
    say("user", text);
    if (!configured) {
      say("tool", t("notConfigured"));
      return;
    }
    if (shown && chosenBox) {
      const flow = shown;
      const box = chosenBox;
      withConfirm(prices.build, () => void changeWithWords(flow, box, text));
      return;
    }
    // The answer to the one question goes back WITH the sentence it was about.
    const said = pending ? `${pending.said}\n${pending.question}\n${text}` : text;
    withConfirm(prices.build, () => void build(said));
  }

  const shellTurns: ShellTurn[] = turns.map((turn) => {
    const flow = turn.flow ? flows.find((f) => f.id === turn.flow) : undefined;
    return flow
      ? {
          id: turn.id,
          role: turn.role,
          text: turn.text,
          card: { title: flow.name, open: open === "flow" && openId === flow.id, onOpen: () => void openFlow(flow.id) },
        }
      : { id: turn.id, role: turn.role, text: turn.text };
  });

  const when = (iso: string, timeZone: string) => {
    try {
      return new Intl.DateTimeFormat(locale, { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
    } catch {
      return iso.slice(0, 16).replace("T", " ");
    }
  };

  const buttonClass = "inline-flex min-h-[44px] items-center gap-1.5 rounded-item bg-panel px-3 text-xs text-foreground hover:bg-panel-hover disabled:opacity-60";

  const work =
    open === "flow" && shown
      ? {
          title: shown.name,
          ...(simplePro ? { mode: { value: mode, onChange: chooseMode } } : {}),
          actions: (
            <>
              <button type="button" disabled={running !== null || shown.version <= 1} onClick={() => void undo(shown)} aria-label={t("undo")} title={t("undo")} data-testid="flow-undo" className={`${ACTION} disabled:opacity-40`}>
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button type="button" disabled={running !== null} onClick={() => void duplicateFlow(shown)} aria-label={t("duplicate")} title={t("duplicate")} data-testid="flow-duplicate" className={ACTION}>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {/* #14 Export workflow as JSON */}
              <button type="button" onClick={() => {
                const json = JSON.stringify({ name: shown.name, boxes: shown.boxes, version: shown.version, timeZone: shown.timeZone }, null, 2);
                const blob = new Blob([json], { type: "application/json" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a"); a.href = url; a.download = `${shown.name.replace(/[^a-zA-Z0-9]/g, "_")}.json`; a.click();
                URL.revokeObjectURL(url);
              }} aria-label={t("export")} title={t("export")} className={ACTION}>
                <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={running !== null}
                onClick={() => {
                  if (window.confirm(t("deleteConfirm"))) void removeFlow(shown);
                }}
                aria-label={t("delete")}
                title={t("delete")}
                data-testid="flow-delete"
                className={ACTION}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          ),
          body: (
            <div className="flex flex-1 flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* §6 Workflow status badge */}
                <span data-testid="flow-state" data-active={shown.isActive}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                  style={{
                    background: shown.isActive ? "#20C99718" : progress?.live ? "#2684FF18" : progress?.failed ? "#EF444418" : "#252C4060",
                    color: shown.isActive ? "#20C997" : progress?.live ? "#2684FF" : progress?.failed ? "#EF4444" : "#9299AC",
                    border: `1px solid ${shown.isActive ? "#20C99730" : progress?.live ? "#2684FF30" : progress?.failed ? "#EF444430" : "#252C40"}`,
                  }}
                >
                  <span className="inline-block h-1.5 w-1.5 rounded-full" style={{
                    background: shown.isActive ? "#20C997" : progress?.live ? "#2684FF" : progress?.failed ? "#EF4444" : "#9299AC",
                  }} />
                  {progress?.live ? "Executing" : progress?.failed ? "Failed" : shown.isActive ? t("status.on") : t("status.off")}
                </span>
                {/* #11 Tags */}
                {shown.tags && shown.tags.length > 0 && shown.tags.map((tag: string) => (
                  <span key={tag} className="inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-medium"
                    style={{ background: "#2684FF20", color: "#2684FF", border: "1px solid #2684FF30" }}>
                    {tag}
                  </span>
                ))}
                <button type="button" onClick={() => {
                  const tag = window.prompt("Add tag:");
                  if (tag && tag.trim()) {
                    const newTags = [...(shown.tags || []), tag.trim()];
                    void (async () => { await call(`/api/automations/flows/${shown.id}`, "PATCH", { tags: newTags } as Record<string, unknown>, "save"); })();
                  }
                }} className="text-[9px]" style={{ color: "#9299AC", background: "none", border: "none", cursor: "pointer" }}>+ tag</button>
                {/* #10 Collaboration indicator */}
                <span className="ms-auto inline-flex items-center gap-1 text-[9px]" style={{ color: "#9299AC" }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: "#20C997" }} /> You're editing
                </span>
                {shown.isActive && shown.nextRunAt && (
                  <span className="text-[10px]" style={{ color: "#9299AC" }}>
                    {t("status.next", { when: when(shown.nextRunAt, shown.timeZone) })}
                    {(() => { const ms = new Date(shown.nextRunAt).getTime() - Date.now(); if (ms < 0) return ""; const h = Math.floor(ms / 3600000); const m = Math.floor((ms % 3600000) / 60000); return ` (in ${h > 0 ? `${h}h ` : ""}${m}m)`; })()}
                  </span>
                )}
                <button type="button" disabled={running !== null || shown.boxes.length === 0} onClick={() => void toggle(shown)} data-testid="flow-toggle" className={`${buttonClass} ms-auto`}>
                  {shown.isActive ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Power className="h-3.5 w-3.5" aria-hidden="true" />}
                  {shown.isActive ? t("turnOff") : t("turnOn")}
                </button>
              </div>

              {/* ── §1 EDITOR / EXECUTIONS TABS (n8n-style) ── */}
              <div className="flex items-center gap-0 rounded-card overflow-hidden mb-2" style={{ background: "#101321", border: "1px solid #252C40", width: "fit-content" }}>
                {(["editor", "executions"] as const).map((tab) => (
                  <button key={tab} type="button" onClick={() => setEditorTab(tab)}
                    className="px-4 py-1.5 text-xs font-medium transition-colors"
                    style={{
                      background: editorTab === tab ? "#2684FF" : "transparent",
                      color: editorTab === tab ? "#F5F7FF" : "#9299AC",
                    }}>
                    {tab === "editor" ? "Editor" : "Executions"}
                  </button>
                ))}
              </div>

              {editorTab === "executions" ? (
                <section className="space-y-2 rounded-card p-3" style={{ background: "#101321", border: "1px solid #252C40" }}>
                  {/* Execution Statistics */}
                  {(() => {
                    const flowRuns = runs.filter((r) => r.flowId === shown.id);
                    const done = flowRuns.filter((r) => r.status === "done").length;
                    const failed = flowRuns.filter((r) => r.status === "failed").length;
                    const total = flowRuns.length;
                    const rate = total > 0 ? Math.round((done / total) * 100) : 0;
                    const avgMs = flowRuns.filter((r) => r.finishedAt && r.startedAt).reduce((s, r) => s + (new Date(r.finishedAt!).getTime() - new Date(r.startedAt).getTime()), 0) / (done || 1);
                    const avgStr = avgMs < 1000 ? `${Math.round(avgMs)}ms` : avgMs < 60000 ? `${(avgMs / 1000).toFixed(1)}s` : `${Math.round(avgMs / 60000)}m`;
                    return (
                      <div className="flex items-center gap-4 mb-3 pb-2" style={{ borderBottom: "1px solid #252C40" }}>
                        <div>
                          <div className="text-[10px]" style={{ color: "#9299AC" }}>Total Runs</div>
                          <div className="text-sm font-bold" style={{ color: "#F5F7FF" }}>{total}</div>
                        </div>
                        <div>
                          <div className="text-[10px]" style={{ color: "#9299AC" }}>Success Rate</div>
                          <div className="text-sm font-bold" style={{ color: rate >= 80 ? "#20C997" : rate >= 50 ? "#F59E0B" : "#EF4444" }}>{rate}%</div>
                        </div>
                        <div>
                          <div className="text-[10px]" style={{ color: "#9299AC" }}>Failed</div>
                          <div className="text-sm font-bold" style={{ color: failed > 0 ? "#EF4444" : "#20C997" }}>{failed}</div>
                        </div>
                        <div>
                          <div className="text-[10px]" style={{ color: "#9299AC" }}>Avg Duration</div>
                          <div className="text-sm font-bold" style={{ color: "#F5F7FF" }}>{total > 0 ? avgStr : "—"}</div>
                        </div>
                      </div>
                    );
                  })()}
                  <h2 className="text-xs font-medium mb-2" style={{ color: "#F5F7FF" }}>Execution History</h2>
                  <RunHistory
                    key={shown.id}
                    runs={runs.filter((r) => r.flowId === shown.id)}
                    boxes={shown.boxes}
                    locale={locale}
                    timeZone={shown.timeZone}
                    busy={busyRun}
                    onApprove={(run) => void decide(run, true)}
                    onCancel={(run) => void decide(run, false)}
                    onReplay={() => void runIt(shown, false)}
                    openId={initialRunId}
                  />
                </section>
              ) : shown.boxes.length === 0 ? (
                <p className="text-xs text-warning">{t("errors.broken")}</p>
              ) : (
                /* ── n8n-STYLE LAYOUT: canvas + right panel ── */
                <div className="flex gap-0" style={{ position: "relative" }}>
                  {/* Canvas takes all space; shrinks when panel is open */}
                  <div className={`flex-1 min-w-0 ${chosenBox ? "me-[340px]" : ""}`} style={{ transition: "margin 0.2s" }}>
                    <FlowCanvasView
                      boxes={shown.boxes}
                      chosen={chosen}
                      onChoose={(id) => setChosen((c) => (c === id ? null : id))}
                      connected={connected}
                      progress={progress}
                      graphEdges={canvasCards ? shown.edges : null}
                      savedLayout={canvasCards ? shown.layout : null}
                      groups={groupsSubflows ? shown.groups : null}
                      onGraphChange={canvasCards ? (patch) => {
                        void (async () => {
                          const data = await call(`/api/automations/flows/${shown.id}`, "PATCH", patch, "save");
                          if (data) placeFlow(data.flow);
                        })();
                      } : undefined}
                      onDelete={(boxId) => {
                        const boxes = shown.boxes.filter((b) => b.id !== boxId && b.kind !== "start" ? true : b.kind === "start");
                        if (boxes.length < 2) return;
                        setChosen(null);
                        void (async () => {
                          const data = await call(`/api/automations/flows/${shown.id}`, "PATCH", { boxes: shown.boxes.filter((b) => b.id !== boxId) }, "save");
                          if (data) placeFlow(data.flow);
                        })();
                      }}
                      onUndo={() => { if (shown.version > 1) void undo(shown); }}
                      disabledNodes={disabledNodes}
                      onToggleDisable={(boxId) => setDisabledNodes((prev) => { const next = new Set(prev); if (next.has(boxId)) next.delete(boxId); else next.add(boxId); return next; })}
                      onRun={() => void runIt(shown, false)}
                      onCopyNodes={(ids) => { const copied = shown.boxes.filter((b) => ids.includes(b.id)); setClipboard(copied); }}
                      onPasteNodes={() => { if (clipboard.length === 0) return; const newBoxes = clipboard.map((b) => ({ ...b, id: `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}` })); const boxes = [...shown.boxes, ...newBoxes]; void (async () => { const data = await call(`/api/automations/flows/${shown.id}`, "PATCH", { boxes }, "save"); if (data) placeFlow(data.flow); })(); }}
                      onRenameNode={(boxId) => { const name = window.prompt("Node name:", customNames[boxId] ?? ""); if (name !== null) setCustomNames((prev) => ({ ...prev, [boxId]: name })); }}
                      onPinNode={(boxId) => setPinnedNodes((prev) => { const next = new Set(prev); if (next.has(boxId)) next.delete(boxId); else next.add(boxId); return next; })}
                      customNames={customNames}
                      onAdd={(addKind) => {
                        const newId = `b${Date.now().toString(36)}`;
                        let newBox: Box;
                        switch (addKind) {
                          case "read": newBox = { id: newId, kind: "read", source: "last_emails" }; break;
                          case "ai": newBox = { id: newId, kind: "ai", instruction: "Summarise" }; break;
                          case "filter": newBox = { id: newId, kind: "filter", expression: "data is not empty" }; break;
                          case "code": newBox = { id: newId, kind: "code", language: "javascript", code: "return items;" }; break;
                          case "wait": newBox = { id: newId, kind: "wait", duration: 60, unit: "seconds" }; break;
                          case "transform": newBox = { id: newId, kind: "transform", instruction: "Extract the key fields" }; break;
                          case "note": newBox = { id: newId, kind: "note", text: "" }; break;
                          case "error_handler": newBox = { id: newId, kind: "error_handler", fallbackAction: "continue" }; break;
                          case "loop": newBox = { id: newId, kind: "loop", maxIterations: 10 }; break;
                          case "split": newBox = { id: newId, kind: "split", batchSize: 10 }; break;
                          case "merge": newBox = { id: newId, kind: "merge", mode: "append" }; break;
                          case "delay": newBox = { id: newId, kind: "delay", delay: 5, unit: "seconds" }; break;
                          case "sort": newBox = { id: newId, kind: "sort", field: "name", direction: "asc" }; break;
                          case "limit": newBox = { id: newId, kind: "limit", maxItems: 10 }; break;
                          case "remove_duplicates": newBox = { id: newId, kind: "remove_duplicates", field: "id" }; break;
                          case "summarize": newBox = { id: newId, kind: "summarize", operation: "count", field: "id" }; break;
                          case "switch": newBox = { id: newId, kind: "switch", field: "status", rules: [] }; break;
                          case "set": newBox = { id: newId, kind: "set", assignments: [] }; break;
                          case "compare": newBox = { id: newId, kind: "compare", mode: "find_new" }; break;
                          case "date_time": newBox = { id: newId, kind: "date_time", operation: "format" }; break;
                          case "html_extract": newBox = { id: newId, kind: "html_extract", selector: "h1" }; break;
                          case "text_classifier": newBox = { id: newId, kind: "text_classifier", categories: ["positive", "negative", "neutral"] }; break;
                          case "sentiment": newBox = { id: newId, kind: "sentiment" }; break;
                          case "extract_info": newBox = { id: newId, kind: "extract_info", fields: ["name", "email"] }; break;
                          case "respond_webhook": newBox = { id: newId, kind: "respond_webhook", statusCode: 200 }; break;
                          case "execute_command": newBox = { id: newId, kind: "execute_command", command: "" }; break;
                          case "condition": newBox = { id: newId, kind: "condition", test: "has_content" }; break;
                          case "approval": newBox = { id: newId, kind: "approval" }; break;
                          case "action": newBox = { id: newId, kind: "action", do: "send_email" }; break;
                          default: newBox = { id: newId, kind: "ai", instruction: "Summarise" }; break;
                        }
                        const boxes = [...shown.boxes, newBox];
                        void (async () => {
                          const data = await call(`/api/automations/flows/${shown.id}`, "PATCH", { boxes }, "save");
                          if (data) { placeFlow(data.flow); setChosen(newId); }
                        })();
                      }}
                    />

                    {/* ── §7 EXECUTION TOOLBAR (bottom bar, n8n-style) ── */}
                    <div className="mt-1 flex items-center gap-2 rounded-card px-3 py-1.5" style={{ background: "#101321", border: "1px solid #252C40" }}>
                      <button
                        type="button"
                        disabled={running !== null || !configured || shown.boxes.length === 0}
                        onClick={() => withConfirm(runPrice, () => void runIt(shown, true))}
                        data-testid="flow-try"
                        className="inline-flex items-center gap-1.5 rounded-item px-3 py-1.5 text-xs font-medium hover:opacity-80 disabled:opacity-40"
                        style={{ background: "#252C40", color: "#F5F7FF" }}
                      >
                        {running === "try" ? <ThinkingIndicator size="sm" /> : <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
                        {t("try")}
                      </button>
                      <button
                        type="button"
                        disabled={running !== null || !configured || shown.boxes.length === 0}
                        onClick={() => withConfirm(runPrice, () => void runIt(shown, false))}
                        data-testid="flow-run-now"
                        className="inline-flex items-center gap-1.5 rounded-item px-3 py-1.5 text-xs font-medium hover:opacity-80 disabled:opacity-40"
                        style={{ background: "#2684FF", color: "#F5F7FF" }}
                      >
                        {running === "run" ? <ThinkingIndicator size="sm" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
                        {t("runNow")}
                      </button>
                      {runPrice > 0 && (
                        <span className="text-[10px]" style={{ color: "#9299AC" }}>
                          <Zap className="inline h-3 w-3" aria-hidden="true" /> {t("priceRun", { count: runPrice })}
                        </span>
                      )}
                      {/* Execution status */}
                      <span className="ms-auto text-[10px]" style={{ color: "#9299AC" }}>
                        {progress?.live ? (
                          <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full animate-pulse" style={{ background: "#2684FF" }} /> Executing…</span>
                        ) : progress?.failed ? (
                          <span className="flex items-center gap-1"><XCircle className="h-3 w-3" style={{ color: "#EF4444" }} /> Failed</span>
                        ) : running === "run" || running === "try" ? (
                          <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded-full animate-pulse" style={{ background: "#2684FF" }} /> Running…</span>
                        ) : null}
                      </span>
                    </div>
                  </div>

                  {/* ── §5 NODE CONFIG PANEL (right side, n8n-style) ── */}
                  {chosenBox && (
                    <div
                      className="absolute top-0 bottom-0 overflow-y-auto"
                      style={{
                        right: 0, width: 340,
                        background: "#101321", borderLeft: "1px solid #252C40",
                        borderRadius: "0 10px 10px 0",
                        zIndex: 20,
                      }}
                    >
                      {/* Panel header */}
                      <div className="flex items-center gap-2 px-4 py-3" style={{ borderBottom: "1px solid #252C40" }}>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-semibold truncate" style={{ color: "#F5F7FF" }}>
                            {customNames[chosenBox.id] || (chosenBox.kind === "start" ? "Start" : chosenBox.kind.replace(/_/g, " "))}
                          </div>
                          <div className="text-[10px] truncate" style={{ color: "#9299AC" }}>
                            {chosenBox.kind.replace(/_/g, " ")} · v{shown.version}
                            {pinnedNodes.has(chosenBox.id) && <span style={{ color: "#F59E0B", marginLeft: 6 }}>📌 Pinned</span>}
                            {disabledNodes.has(chosenBox.id) && <span style={{ color: "#EF4444", marginLeft: 6 }}>⏸ Disabled</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setChosen(null)}
                          className="p-1 rounded-item hover:opacity-80"
                          style={{ color: "#9299AC" }}
                        >
                          <XCircle className="h-4 w-4" />
                        </button>
                      </div>
                      {/* §19 Node panel tabs: Settings / Output / Docs */}
                      <div className="flex px-4 pt-2 gap-0" style={{ borderBottom: "1px solid #252C40" }}>
                        {(["Settings", "Output", "Docs"] as const).map((tab) => (
                          <button key={tab} type="button"
                            className="px-3 py-1.5 text-[11px] font-medium border-b-2 transition-colors"
                            style={{
                              borderColor: tab === "Settings" ? "#2684FF" : "transparent",
                              color: tab === "Settings" ? "#F5F7FF" : "#9299AC",
                              background: "transparent",
                              cursor: "pointer",
                            }}>
                            {tab}
                          </button>
                        ))}
                      </div>
                      {/* Per-node test button (#2) + Expression helper (#7/#8) */}
                      <div className="px-4 py-2 space-y-2" style={{ borderBottom: "1px solid #252C40" }}>
                        <button type="button"
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-item px-3 py-1.5 text-[11px] font-medium transition-colors"
                          style={{ background: "#252C40", color: "#F5F7FF", border: "1px solid #252C40" }}
                          onClick={() => void runIt(shown, true)}>
                          <Play className="h-3 w-3" /> Test this node
                        </button>
                        {/* #7/#8 Expression reference */}
                        <details>
                          <summary className="text-[9px] cursor-pointer" style={{ color: "#9299AC" }}>📝 Expressions & Data Mapping</summary>
                          <div className="mt-1 rounded-item px-2 py-1.5 space-y-1" style={{ background: "#0B0D16", border: "1px solid #252C40", fontSize: 9, color: "#9299AC" }}>
                            <div><code style={{ color: "#2684FF" }}>{"{{previous}}"}</code> — data from previous step</div>
                            <div><code style={{ color: "#2684FF" }}>{"{{step.b2}}"}</code> — output of box b2</div>
                            <div><code style={{ color: "#2684FF" }}>{"{{data.email}}"}</code> — extract "email" field</div>
                            <div><code style={{ color: "#2684FF" }}>{"{{date}}"}</code> — today's date</div>
                            <div><code style={{ color: "#2684FF" }}>{"{{time}}"}</code> — current time</div>
                            <div><code style={{ color: "#2684FF" }}>{"{{random}}"}</code> — random ID</div>
                            <div style={{ color: "#F59E0B", marginTop: 4 }}>Use in AI instructions: "Summarize {"{{previous}}"}"</div>
                          </div>
                        </details>
                      </div>
                      {/* BoxEditor content */}
                      <div className="p-3">
                        <BoxEditor
                          key={`${shown.id}-${shown.version}-${chosenBox.id}`}
                          box={chosenBox}
                          saving={running === "save"}
                          onSave={(next) => void saveByHand(shown, next)}
                          onDuplicate={() => {
                            const idx = shown.boxes.findIndex((b) => b.id === chosenBox.id);
                            if (idx < 0) return;
                            const newId = `b${Date.now().toString(36)}`;
                            const copy = { ...chosenBox, id: newId } as Box;
                            const boxes = [...shown.boxes];
                            boxes.splice(idx + 1, 0, copy);
                            void (async () => {
                              const data = await call(`/api/automations/flows/${shown.id}`, "PATCH", { boxes }, "save");
                              if (data) { placeFlow(data.flow); setChosen(newId); }
                            })();
                          }}
                          lastOutput={shownRuns[0]?.steps?.find((s) => s.box === chosenBox.id)?.status === "ok"
                            ? shownRuns[0]?.output ?? null
                            : null}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ── CONNECTIONS PANEL: show which services need connecting ── */}
              {(() => {
                const needed = connectionsNeeded(shown.boxes) as string[];
                const missing = needed.filter((k: string) => !connected[k]);
                if (missing.length === 0) return null;
                return (
                  <div className="rounded-card p-3 space-y-2" style={{ background: "#101321", border: "1px solid #252C40" }}>
                    <div className="flex items-center gap-2">
                      <span style={{ fontSize: 12, fontWeight: 600, color: "#F5F7FF" }}>🔗 Connect Services</span>
                      <span style={{ fontSize: 10, color: "#9299AC" }}>{missing.length} needed</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {missing.map((key: string) => (
                        <a key={key} href="/dashboard/integrations"
                          className="inline-flex items-center gap-1.5 rounded-item px-3 py-1.5 text-[11px] font-medium transition-colors"
                          style={{ background: "#252C40", color: "#F5F7FF", border: "1px solid #252C40" }}>
                          {CONNECTION_NAME[key] ?? key}
                          <span style={{ color: "#2684FF" }}>→ Connect</span>
                        </a>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {modes && (
                <ModeForm
                  key={`${shown.id}-${modes[shown.id] ?? "auto"}`}
                  mode={modes[shown.id] ?? "auto"}
                  saving={running !== null}
                  onSave={(mode) => void saveMode(shown, mode)}
                />
              )}

              {minutesSaved && (
                <TimeSavedForm
                  key={`${shown.id}-${minutesSaved[shown.id] ?? "none"}`}
                  minutes={minutesSaved[shown.id] ?? null}
                  doneRuns={doneRuns[shown.id] ?? 0}
                  saving={running !== null}
                  onSave={(minutes) => void saveMinutes(shown, minutes)}
                />
              )}

              {/* ── NOTIFICATIONS ── */}
              <div className="rounded-card p-3 space-y-2" style={{ background: "#101321", border: "1px solid #252C40" }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#F5F7FF" }}>{t("notifications") ?? "Notifications"}</div>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 cursor-pointer" style={{ color: "#F5F7FF", fontSize: 11 }}>
                    <input type="checkbox" className="rounded-item" style={{ accentColor: "#2684FF" }}
                      onChange={() => { /* TODO: save preference */ }} />
                    {t("emailAfterRun") ?? "Email me after each run"}
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer" style={{ color: "#F5F7FF", fontSize: 11 }}>
                    <input type="checkbox" className="rounded-item" style={{ accentColor: "#2684FF" }}
                      onChange={() => { /* TODO: save preference */ }} />
                    {t("emailOnFailure") ?? "Email me only on failure"}
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer" style={{ color: "#F5F7FF", fontSize: 11 }}>
                    <input type="checkbox" className="rounded-item" style={{ accentColor: "#2684FF" }}
                      onChange={() => { /* TODO: save preference */ }} />
                    {t("telegramNotify") ?? "Send to Telegram"}
                  </label>
                </div>
              </div>

              <section aria-labelledby="flow-history-title" className="space-y-2">
                <h2 id="flow-history-title" className="text-xs font-medium text-foreground">
                  {t("history")}
                </h2>
                <RunHistory
                  key={shown.id}
                  runs={runs.filter((r) => r.flowId === shown.id)}
                  boxes={shown.boxes}
                  locale={locale}
                  timeZone={shown.timeZone}
                  busy={busyRun}
                  onApprove={(run) => void decide(run, true)}
                  onCancel={(run) => void decide(run, false)}
                  onReplay={() => void runIt(shown, false)}
                  openId={initialRunId}
                />
              </section>
            </div>
          ),
        }
      : open === "templates" && templates
        ? {
            title: t("templates.title"),
            body: <TemplateGallery stepPrice={prices.step} starting={starting} disabled={running !== null || !configured} connected={connected} onStart={(id) => void startTemplate(id)} />,
          }
        : open === "approvals"
          ? {
              title: t("pendingApprovals.title"),
              body: (
                <PendingApprovals
                  runs={pendingApprovals}
                  flowName={Object.fromEntries(flows.map((f) => [f.id, f.name]))}
                  locale={locale}
                  busy={busyRun}
                  onApprove={(run) => void decide(run, true)}
                  onCancel={(run) => void decide(run, false)}
                  onOpenFlow={(flowId) => void openFlow(flowId)}
                />
              ),
            }
          : null;

  // THE OPTION BUTTONS beside the field — templates and the Approval
  // Center, each drawn only while there is something to open (templates
  // behind its own switch; approvals only while something is waiting).
  const optionButtons = [
    templates ? (
      <button
        key="templates"
        type="button"
        onClick={() => {
          setChosen(null);
          setOpen("templates");
        }}
        aria-pressed={open === "templates"}
        data-testid="flow-templates-open"
        className={`${OPTION} ${open === "templates" ? "bg-panel-hover" : ""}`}
      >
        <LayoutTemplate className="h-3.5 w-3.5" aria-hidden="true" />
        {t("templates.title")}
      </button>
    ) : null,
    pendingApprovals.length > 0 ? (
      <button
        key="approvals"
        type="button"
        onClick={() => {
          setChosen(null);
          setOpen("approvals");
        }}
        aria-pressed={open === "approvals"}
        data-testid="flow-approvals-open"
        className={`${OPTION} ${open === "approvals" ? "bg-panel-hover" : ""}`}
      >
        <Bell className="h-3.5 w-3.5" aria-hidden="true" />
        {t("pendingApprovals.button", { count: pendingApprovals.length })}
      </button>
    ) : null,
  ].filter((b): b is React.JSX.Element => b !== null);

  const working =
    running === "build"
      ? t("working.build")
      : running === "change"
        ? t("working.change")
        : running === "try"
          ? t("working.try")
          : running === "run" || running === "approve"
            ? t("working.run")
            : null;

  return (
    <>
      <ToolShell
        ref={composerRef}
        name={t("name")}
        turns={shellTurns}
        working={
          working ? (
            <span className="inline-flex items-center gap-2 text-xs text-muted">
              <ThinkingIndicator size="sm" />
              {working}
            </span>
          ) : null
        }
        placeholder={chosenBox ? t("placeholderBox") : pending ? t("placeholderAnswer") : t("placeholder")}
        sending={running !== null}
        onSend={send}
        onStop={() => abortRef.current?.abort()}
        initialText={initialSaid}
        options={optionButtons.length > 0 ? optionButtons : undefined}
        footer={
          <>
            {shown && chosenBox && <ChosenBox label={boxLabel(chosenBox)} onClear={() => setChosen(null)} />}
            {turns.length === 0 && !chosenBox && <p className="mt-1.5 text-[11px] text-muted">{t("help")}</p>}
            {configured ? (
              <p data-testid="flow-price" className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                <Zap className="h-3 w-3 text-foreground/70" aria-hidden="true" />
                {t("priceBuild", { count: prices.build })}
              </p>
            ) : (
              <p data-testid="flow-not-configured" className="mt-1.5 text-[11px] text-warning">
                {t("notConfigured")}
              </p>
            )}
          </>
        }
        empty={{
          heading: t("empty.heading"),
          examples: [
            { key: "calendar", label: t("example.calendar") },
            { key: "finance", label: t("example.finance") },
            { key: "file", label: t("example.file") },
          ],
          extra: (
            <div className="flex w-full max-w-xl flex-col items-center gap-7 px-4">
              {/* HERO PIPELINE — n8n two-panel nodes: solid colour
               *  icon block on the left, label on the right. Clicking
               *  a node pre-fills the composer. */}
              <div className="flex w-full flex-col items-center">
                {/* Row 1: START → READ → AI STEP */}
                <div className="flex items-center justify-center gap-0">
                  {([
                    { icon: <Zap className="h-3.5 w-3.5" aria-hidden="true" />, label: t("kinds.start"), bg: "rgb(var(--panel-hover))", color: "rgb(var(--foreground))", hint: t("landing.tpl.scheduleReport") },
                    { icon: <FileUp className="h-3.5 w-3.5" aria-hidden="true" />, label: t("kinds.read"), bg: "rgb(var(--panel-hover))", color: "rgb(var(--foreground))", hint: t("landing.tpl.formSheet") },
                    { icon: <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />, label: t("kinds.ai"), bg: "rgb(var(--panel-hover))", color: "rgb(var(--foreground))", hint: t("landing.tpl.aiClassify") },
                  ] as const).map((node, idx) => (
                    <div key={node.label} className="flex items-center">
                      {idx > 0 && (
                        <svg width="20" height="10" viewBox="0 0 20 10" aria-hidden="true">
                          <circle cx="2" cy="5" r="2" fill="rgb(var(--panel-hover))" stroke="rgb(var(--border))" strokeWidth="1" />
                          <line x1="4" y1="5" x2="16" y2="5" stroke="rgb(var(--border))" strokeWidth="2" />
                          <circle cx="18" cy="5" r="2" fill="rgb(var(--panel-hover))" stroke="rgb(var(--border))" strokeWidth="1" />
                        </svg>
                      )}
                      <button
                        type="button"
                        onClick={() => { composerRef.current?.setText?.(node.hint); composerRef.current?.focus(); }}
                        className="flex overflow-hidden rounded-item transition-all hover:ring-2 hover:ring-foreground/30"
                        style={{ border: "1px solid rgb(var(--border) / 0.4)" }}
                      >
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-item" style={{ background: node.bg }}>
                          <span style={{ color: node.color }}>{node.icon}</span>
                        </div>
                        <span className="px-2 text-[9px] font-semibold uppercase tracking-wider" style={{ color: node.color }}>{node.label}</span>
                      </button>
                    </div>
                  ))}
                </div>
                {/* Vertical connector */}
                <svg width="14" height="22" viewBox="0 0 14 22" aria-hidden="true">
                  <circle cx="7" cy="3" r="2" fill="rgb(var(--panel-hover))" stroke="rgb(var(--border))" strokeWidth="1" />
                  <path d="M7 5 C7 9, 7 13, 7 17" stroke="rgb(var(--border))" strokeWidth="1.5" fill="none" />
                  <circle cx="7" cy="19" r="2" fill="rgb(var(--panel-hover))" stroke="rgb(var(--border))" strokeWidth="1" />
                </svg>
                {/* Row 2: CONDITION → ACTION */}
                <div className="flex items-center justify-center gap-0">
                  {([
                    { icon: <svg width="12" height="12" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2 L18 10 L10 18 L2 10 Z" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>, label: t("kinds.condition"), bg: "rgb(var(--panel-hover))", color: "rgb(var(--foreground))", hint: t("landing.tpl.leadEmail") },
                    { icon: <ArrowRight className="h-3 w-3" aria-hidden="true" />, label: t("kinds.action"), bg: "rgb(var(--panel-hover))", color: "rgb(var(--foreground))", hint: t("landing.tpl.orderSlack") },
                  ] as const).map((node, idx) => (
                    <div key={node.label} className="flex items-center">
                      {idx > 0 && (
                        <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
                          <circle cx="2" cy="4" r="1.5" fill="rgb(var(--panel-hover))" stroke="rgb(var(--border))" strokeWidth="1" />
                          <line x1="3.5" y1="4" x2="14.5" y2="4" stroke="rgb(var(--border))" strokeWidth="1.5" />
                          <circle cx="16" cy="4" r="1.5" fill="rgb(var(--panel-hover))" stroke="rgb(var(--border))" strokeWidth="1" />
                        </svg>
                      )}
                      <button
                        type="button"
                        onClick={() => { composerRef.current?.setText?.(node.hint); composerRef.current?.focus(); }}
                        className="flex items-center gap-1.5 rounded-item bg-panel px-2.5 py-1.5 transition-all hover:ring-2 hover:ring-foreground/30"
                        style={{ border: "1px solid rgb(var(--border) / 0.4)" }}
                      >
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-item" style={{ background: node.bg }}>
                          <span style={{ color: node.color }}>{node.icon}</span>
                        </div>
                        <span className="text-[9px] font-semibold uppercase tracking-wider" style={{ color: node.color }}>{node.label}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Context inputs — files, links, paste */}
              <div className="flex w-full max-w-sm justify-center gap-2">
                <label className="flex flex-1 cursor-pointer flex-col items-center gap-1.5 rounded-card py-3.5 text-muted transition-colors hover:bg-panel-hover hover:text-foreground" style={{ background: "rgb(var(--panel) / 0.5)", border: "1px solid rgb(var(--border) / 0.3)" }}>
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  <span className="text-[10px] font-medium">Files</span>
                  <input type="file" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) composerRef.current?.focus(); e.target.value = ""; }} />
                </label>
                <button type="button" onClick={() => { composerRef.current?.setText?.("https://"); composerRef.current?.focus(); }} className="flex flex-1 flex-col items-center gap-1.5 rounded-card py-3.5 text-muted transition-colors hover:bg-panel-hover hover:text-foreground" style={{ background: "rgb(var(--panel) / 0.5)", border: "1px solid rgb(var(--border) / 0.3)" }}>
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  <span className="text-[10px] font-medium">Links</span>
                </button>
                <button type="button" onClick={() => composerRef.current?.focus()} className="flex flex-1 flex-col items-center gap-1.5 rounded-card py-3.5 text-muted transition-colors hover:bg-panel-hover hover:text-foreground" style={{ background: "rgb(var(--panel) / 0.5)", border: "1px solid rgb(var(--border) / 0.3)" }}>
                  <ClipboardPaste className="h-4 w-4" aria-hidden="true" />
                  <span className="text-[10px] font-medium">{t("landing.paste")}</span>
                </button>
              </div>

              {/* Simple | Premium toggle */}
              <div className="flex flex-col items-center gap-2">
                <div className="flex items-center gap-1 rounded-full p-1" style={{ background: "rgb(var(--panel) / 0.6)", border: "1px solid rgb(var(--border) / 0.3)" }}>
                  <button type="button" onClick={() => setLandingTier("simple")} className={`rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 ${landingTier === "simple" ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}>Simple</button>
                  <button type="button" onClick={() => setLandingTier("premium")} className={`inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs font-medium transition-all duration-200 ${landingTier === "premium" ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}><Crown className="h-3 w-3" aria-hidden="true" /> Premium</button>
                </div>
                <span className="text-[10px] text-muted">{landingTier === "simple" ? t("landing.simpleHint") : t("landing.premiumHint")}</span>
              </div>

              {/* Quick start templates */}
              <div className="flex flex-col items-center gap-3">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-muted">{t("landing.templates")}</span>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {[
                    { emoji: "📧", short: "Emails → Leads", key: "leadEmail" as const },
                    { emoji: "📋", short: "Form → Sheets", key: "formSheet" as const },
                    { emoji: "🔔", short: "Orders → Slack", key: "orderSlack" as const },
                    { emoji: "📅", short: "Finance → Telegram", key: "scheduleReport" as const },
                    { emoji: "🤖", short: "Email → Classify", key: "aiClassify" as const },
                    { emoji: "📱", short: "RSS → Social", key: "socialPost" as const },
                  ].map(({ emoji, short, key }) => (
                    <button key={key} type="button" disabled={running !== null} onClick={() => send(t(`landing.tpl.${key}`))} className="rounded-full px-3.5 py-2 text-[11px] font-medium text-muted transition-colors hover:bg-panel-hover hover:text-foreground disabled:opacity-60" style={{ border: "1px solid rgb(var(--border) / 0.3)" }}>
                      {emoji} {short}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ),
        }}
        history={{
          open: historyOpen,
          onToggle: toggleHistory,
          onNew: () => {
            setOpenId(null);
            setChosen(null);
            setOpen(null);
            setPending(null);
            setTurns([]);
          },
          newLabel: t("new"),
          column: (
            <div className="flex h-full min-h-0 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto">
                <ShellHistoryColumn
                  rows={flows.map((flow) => ({ id: flow.id, title: flow.name, status: flow.isActive ? "🟢 " + t("status.on") : "⚫ " + t("status.off") }))}
                  activeId={open === "flow" ? openId : null}
                  onOpen={(id) => void openFlow(id)}
                  onDelete={async (id) => {
                    const flow = flows.find((f) => f.id === id);
                    if (flow) await removeFlow(flow);
                  }}
                  onNavigate={() => {
                    if (typeof window !== "undefined" && window.innerWidth < 768) toggleHistory();
                  }}
                  linkTable="automation_flows"
                />
              </div>
              {/* THE PRE-"BOXES" AUTOMATIONS (one sentence, no boxes): still
                  reachable here, unchanged, same as when they lived under
                  the old "mine" option (MASTER 16, package 30's own note:
                  "the one-sentence automations from before, shown as they
                  were"). AutomationActiveList is self-contained — its own
                  toggle and delete, no change needed for this move. */}
              {older.length > 0 && (
                <div className="max-h-[40%] shrink-0 overflow-y-auto px-2 py-2">
                  <p className="px-1 py-1 text-xs text-muted">{t("older", { count: older.length })}</p>
                  <AutomationActiveList automations={older} />
                </div>
              )}
            </div>
          ),
        }}
        work={work}
        onCloseWork={() => setOpen(null)}
      />
      {confirming && (
        <LargeActionConfirm
          credits={confirming.credits}
          onConfirm={() => {
            const go = confirming.go;
            setConfirming(null);
            go();
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </>
  );
}
