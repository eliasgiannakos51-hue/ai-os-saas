"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDownToLine, Check, FileText, Mic, Share2, Square, Trash2, Type, UserRound, VolumeX } from "lucide-react";
import { SpeechPlayer } from "@/components/audio/speech-player";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { useCredits } from "@/components/credits/credits-context";
import type { KeptAction, MeetingQuestion, MeetingRow } from "@/lib/meetings/rows";
import { FieldCost } from "@/components/shell/editor-shell-context";
import { MeetingContact } from "@/components/meetings/meeting-contact";
import { noteFor } from "@/lib/meetings/meeting-contact";
import type { Hit } from "@/lib/meetings/inside";
import type { Outcome } from "@/lib/meetings/outcome";
import { MoreMenu } from "@/components/shell/more-menu";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ChosenBox, ToolShell, type ShellTurn } from "@/components/shell/tool-shell";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useRecorder } from "@/components/voice/use-recorder";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { renderDocx } from "@/lib/documents/docx";
import { forgetSound, keepSound, packMeeting, soundOf, type Kept } from "@/lib/meetings/meeting-audio";
import { meetingCostCredits, type MeetingLimits, type MeetingPrice } from "@/lib/meetings/meeting-limits";
import { REMIND_DAYS, UNNAMED, clockOf, longestSeconds, minutesOf, nameOf, readLines, remindAt, speakersIn, type Line } from "@/lib/meetings/stage";
import { useFormatRelativeTime } from "@/lib/use-relative-time";

/**
 * MEETINGS ON THE APPROVED SCREEN (docs/design/approved/03-Meetings.png), behind the
 * switch "meeting-stage": the recording over what came out of it. A line that is pressed
 * plays from there; a name that is pressed is given in the field and is then everywhere;
 * an action is ticked, made a step of a goal, or rings on a day; the field asks.
 *
 * NOBODY IS RECORDED BEFORE THE PERSON SAYS THAT EVERYBODY KNOWS: the box is over both ways
 * in, and neither starts without it. The sound is made small here, listened to, and kept
 * only in this browser (lib/meetings/meeting-audio.ts).
 */
export type StageMeeting = MeetingRow & { lines: Line[]; speakers: string[]; told: boolean; /** What it decided and left open; null when nobody looked (lib/meetings/outcome.ts). */ outcome?: Outcome | null };
type Chosen = { what: "name"; who: number } | { what: "line"; i: number } | { what: "title" } | null;
type Busy = { what: "pack" | "listen" | "sum" | "ask" | "send"; share?: number } | null;

export function MeetingStage({ limits, price, meetings, keptActions, questions, projects, openId: asked, contact = false, outcomes = false }: { /** What was decided and what was left open, and a word inside every meeting (the switch "meeting-outcome"). */ outcomes?: boolean; /** The meeting may tell a contact in Sales (the switch "meeting-contact"). */ contact?: boolean; limits: MeetingLimits; price: MeetingPrice; meetings: StageMeeting[]; keptActions: KeptAction[]; questions: MeetingQuestion[]; /** The person's active projects, for a goal; null while goals from a meeting are off. */ projects: { id: string; name: string }[] | null; /** One of them, opened as the page arrives. */ openId?: string | null }) {
  const t = useTranslations("dashboard.meeting");
  const tContact = useTranslations("meetingContact");
  const tOut = useTranslations("meetingOutcome");
  const tOld = useTranslations("dashboard.meetings");
  const tError = useTranslations("errors.codes");
  const tNames = useTranslations("dashboard.tools.names");
  const tShell = useTranslations("dashboard.toolShell");
  const tCredits = useTranslations("credits");
  const locale = useLocale();
  const relative = useFormatRelativeTime();
  const { reportUsage, planSlug, accountCreditPriceEur } = useCredits();
  const composer = useRef<ChatComposerHandle>(null);
  const picker = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState(meetings);
  const [kept, setKept] = useState(keptActions);
  const [openId, setOpenId] = useState<string | null>(asked ?? null);
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [told, setTold] = useState(false);
  const [waiting, setWaiting] = useState<{ file: File; seconds: number } | null>(null);
  const [sound, setSound] = useState<(Kept & { url: string }) | null>(null);
  const [now, setNow] = useState(0);
  const [seekTo, setSeekTo] = useState<{ at: number; n: number } | null>(null);
  const [chosen, setChosen] = useState<Chosen>(null);
  const [asks, setAsks] = useState<{ i: number; what: "goal" | "remind" } | null>(null);
  const [length, setLength] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [telling, setTelling] = useState(false);

  const open = rows.find((m) => m.id === openId) ?? null;
  const lines = useMemo(() => open?.lines ?? [], [open]);
  const unnamed = UNNAMED(open?.language ?? null);
  const say = (role: "user" | "tool", text: string) => { if (text) setTurns((all) => [...all, { id: `${role}${all.length}`, role, text }]); };
  const set = (id: string, more: Partial<StageMeeting>) => setRows((all) => all.map((m) => (m.id === id ? { ...m, ...more } : m)));
  const longest = longestSeconds(limits.maxSeconds);

  function refusal(code: unknown): string {
    switch (String(code ?? "")) {
      case "insufficient_credits": return tError("insufficientCredits.what");
      case "out_of_minutes": return tOld("errors.out_of_minutes");
      case "not_configured": return t("notConfigured");
      case "empty": return tOld("errors.empty");
      case "too_short": return tOld("errors.too_short");
      case "rate_limited": return tOld("errors.rate_limited");
      case "ai_unavailable": return tOld("errors.ai_unavailable");
      case "too_large": case "too_long": return t("tooLong", { minutes: Math.floor(longest / 60) });
      case "unreadable": return tOld("notAudio");
      case "no_encoder": return t("noEncoder");
      default: return tOld("errors.failed");
    }
  }
  const json = async (url: string, method: "POST" | "PATCH" | "DELETE", body?: Record<string, unknown>): Promise<Record<string, unknown> | null> => {
    const data = (await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }).then((r) => r.json()).catch(() => null)) as Record<string, unknown> | null;
    if (data?.ok) return data;
    say("tool", refusal(data?.code ?? data?.error));
    return null;
  };

  // -- the sound of the one that is open, if it is on this device --
  useEffect(() => {
    let live = true, url: string | null = null;
    setSound(null);
    setNow(0);
    if (openId) void soundOf(openId).then((k) => { if (!live || !k) return; url = URL.createObjectURL(k.blob); setSound({ ...k, url }); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [openId]);
  function show(id: string | null) {
    setOpenId(id);
    setTelling(false);
    setChosen(null);
    setAsks(null);
    setTurns(id ? questions.filter((q) => q.meeting_id === id).reverse().flatMap((q) => [{ id: `q${q.id}`, role: "user" as const, text: q.question }, { id: `a${q.id}`, role: "tool" as const, text: q.answer ?? "" }]) : []);
  }

  // -- in --
  const recorder = useRecorder({
    maxSeconds: longest,
    onResult: ({ blob, seconds }) => setWaiting({ file: new File([blob], "recording", { type: blob.type }), seconds }),
    onError: (reason) => say("tool", reason === "denied" ? tOld("errors.record_denied") : reason === "no_speech" ? tOld("errors.record_empty") : tOld("errors.record_failed")),
  });
  async function choose(file: File | undefined) {
    if (!file) return;
    const url = URL.createObjectURL(file), probe = new Audio();
    probe.preload = "metadata";
    const seconds = await new Promise<number>((done) => { probe.onloadedmetadata = () => done(Number.isFinite(probe.duration) ? probe.duration : 0); probe.onerror = () => done(0); probe.src = url; });
    URL.revokeObjectURL(url);
    setWaiting({ file, seconds });
  }
  const tooLong = waiting !== null && waiting.seconds > longest;
  async function begin() {
    if (!waiting || busy || !told || tooLong) return;
    try {
      setBusy({ what: "pack", share: 0 });
      const small = await packMeeting(waiting.file, (share) => setBusy({ what: "pack", share }));
      if (small.seconds > longest) { say("tool", refusal("too_long")); return; }
      setBusy({ what: "listen" });
      const form = new FormData();
      form.append("audio", small.blob);
      form.append("seconds", String(small.seconds));
      form.append("told", "true");
      const data = (await fetch("/api/meetings/transcribe", { method: "POST", body: form }).then((r) => r.json()).catch(() => null)) as { ok?: boolean; code?: string; meeting?: MeetingRow; lines?: unknown } | null;
      if (!data?.ok || !data.meeting) { say("tool", data?.ok ? tOld("savedWarning") : refusal(data?.code)); return; }
      void reportUsage(data as never);
      const made: StageMeeting = { ...data.meeting, summary: null, proposed_actions: [], analysis_error: null, lines: readLines(data.lines), speakers: [], told: true };
      await keepSound(made.id, small).catch(() => undefined);
      setRows((all) => [made, ...all]);
      setWaiting(null);
      setTold(false);
      show(made.id);
      await sum(made.id);
    } catch (err) {
      say("tool", refusal(err instanceof Error ? err.message : ""));
    } finally {
      setBusy(null);
    }
  }
  /** A word inside every meeting: each place it was said, with the second it was said at. */
  async function inside(q: string): Promise<{ id: string; rowId: string; title: string; line: string }[] | null> {
    const d = (await fetch(`/api/meetings/search?q=${encodeURIComponent(q)}`).then((r) => r.json()).catch(() => null)) as { ok?: boolean; hits?: Hit[] } | null;
    return d?.ok ? (d.hits ?? []).map((h, i) => ({ id: `${h.id}:${h.at ?? ""}:${i}`, rowId: h.id, title: h.title, line: h.at === null ? h.text : `${clockOf(h.at)} · ${h.text}` })) : null;
  }
  function openHit(hit: { id: string; rowId: string }) {
    if (!rows.some((m) => m.id === hit.rowId)) return window.location.assign(`/dashboard/meetings?record=${hit.rowId}`);
    const at = Number(hit.id.split(":")[1] || Number.NaN), i = rows.find((m) => m.id === hit.rowId)?.lines.findIndex((l) => l.start === at) ?? -1;
    show(hit.rowId);
    if (window.innerWidth < 768) setHistoryOpen(false);
    if (i >= 0) { setChosen({ what: "line", i }); requestAnimationFrame(() => document.querySelector(`[data-line="${i}"]`)?.scrollIntoView({ block: "center" })); }
  }
  /** The two lists of a meeting from before they were asked for: its summary and its actions stay as they are. */
  async function decide(id: string) {
    setBusy({ what: "sum" });
    const data = await json(`/api/meetings/${id}/analyse`, "POST", { only: "outcome" });
    setBusy(null);
    if (!data) return;
    void reportUsage(data as never);
    set(id, { outcome: (data.meeting as { outcome?: Outcome }).outcome ?? null });
  }
  async function sum(id: string) {
    setBusy({ what: "sum" });
    const data = await json(`/api/meetings/${id}/analyse`, "POST");
    setBusy(null);
    const made = data?.meeting as { summary?: string; proposed_actions?: MeetingRow["proposed_actions"]; outcome?: Outcome } | undefined;
    if (!data || !made) return;
    void reportUsage(data as never);
    set(id, { summary: made.summary ?? null, proposed_actions: made.proposed_actions ?? [], analysis_error: null, ...(made.outcome ? { outcome: made.outcome } : {}) });
    say("tool", t("ready", { count: made.proposed_actions?.length ?? 0 }));
  }

  // -- out of the field --
  async function send(text: string) {
    if (!open || busy) { if (!open) say("tool", t("first")); return; }
    if (chosen) {
      const body = chosen.what === "name" ? { who: chosen.who, name: text } : chosen.what === "line" ? { line: chosen.i, text } : { title: text };
      const data = await json(`/api/meetings/${open.id}`, "PATCH", body);
      if (data) set(open.id, { title: String(data.title ?? open.title), lines: data.lines as Line[], speakers: data.speakers as string[] });
      setChosen(null);
      return;
    }
    say("user", text);
    setBusy({ what: "ask" });
    const data = await json(`/api/meetings/${open.id}/ask`, "POST", { question: text });
    setBusy(null);
    if (data) { void reportUsage(data as never); say("tool", String(data.answer ?? "")); }
  }

  // -- the actions --
  const proposals = open?.proposed_actions ?? [];
  const actions = open ? proposals.map((a, i) => ({ ...a, i, own: kept.find((k) => k.meeting_id === open.id && k.source_index === i) ?? null })) : [];
  /** An action is kept the first time something is done with it: until then it is only what was heard. */
  async function keep(i: number): Promise<KeptAction | null> {
    if (!open) return null;
    const have = kept.find((k) => k.meeting_id === open.id && k.source_index === i);
    if (have) return have;
    const data = await json(`/api/meetings/${open.id}/actions`, "POST", { keep: [i] });
    const made = ((data?.actions ?? []) as KeptAction[])[0];
    if (!made) return null;
    const own = { ...made, meeting_id: open.id };
    setKept((all) => [own, ...all]);
    return own;
  }
  async function tick(i: number, done: boolean) {
    const own = await keep(i);
    if (own && (await json(`/api/meetings/${own.meeting_id}/actions/${own.id}`, "PATCH", { done }))) setKept((all) => all.map((k) => (k.id === own.id ? { ...k, done } : k)));
  }
  async function remind(i: number, days: number | null) {
    const own = await keep(i);
    const data = own && (await json(`/api/meetings/${own.meeting_id}/actions/${own.id}/remind`, "PATCH", { remindAt: days === null ? null : remindAt(days).toISOString() }));
    const a = data?.action as { remind_at: string | null; reminded_at: string | null } | undefined;
    if (own && a) setKept((all) => all.map((k) => (k.id === own.id ? { ...k, ...a } : k)));
    setAsks(null);
  }
  async function goal(i: number, project: string | null) {
    if (!open) return;
    let projectId = project;
    if (!projectId) {
      const made = await json("/api/projects", "POST", { name: open.title.slice(0, 80), goal: proposals[i].what.slice(0, 300) });
      projectId = ((made?.project ?? null) as { id?: string } | null)?.id ?? null;
      if (!projectId) return;
    }
    const data = await json(`/api/meetings/${open.id}/goal`, "POST", { keep: [i], goal: proposals[i].what, projectId });
    setAsks(null);
    if (data) say("tool", t("goalMade"));
  }

  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
  const file = (name: string) => name.replace(/[^\p{L}\p{M}\p{N} _-]+/gu, "").trim().slice(0, 60) || "meeting";
  const facts = open ? t("facts", { day: day.format(new Date(open.created_at)), minutes: Math.max(1, Math.round(open.duration_seconds / 60)), speakers: Math.max(1, speakersIn(lines).length) }) : "";
  function download() {
    if (!open) return;
    const blocks = minutesOf({ summary: open.summary, outcome: open.outcome, actions: actions.map((a) => ({ ...a, done: a.own?.done })), lines, names: open.speakers, facts }, { summary: t("summary"), decisions: tOut("decisions"), open: tOut("open"), actions: t("actions"), transcript: t("transcript"), unnamed });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([new Uint8Array(renderDocx(open.title, blocks, open.language ?? locale))], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
    a.download = `${file(open.title)}.docx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  async function toDocument() {
    if (!open) return;
    setBusy({ what: "send" });
    const data = await json(`/api/meetings/${open.id}/document`, "POST");
    setBusy(null);
    if (data) window.location.assign(String(data.href));
  }
  async function remove(id: string) {
    if (!(await json(`/api/meetings/${id}`, "DELETE"))) return;
    await forgetSound(id);
    setRows((all) => all.filter((m) => m.id !== id));
    if (openId === id) show(null);
  }

  const lastSaid = turns.findLast((x) => x.role === "tool" && x.text)?.text ?? null;
  const working = busy && busy.what !== "send" && (
    <p role="status" className="flex items-center justify-center gap-2 text-sm text-muted" data-testid="meeting-working">
      <ThinkingIndicator size="sm" />
      {busy.what === "pack" ? t("working.pack", { percent: Math.round((busy.share ?? 0) * 100) }) : busy.what === "listen" ? t("working.listen") : busy.what === "sum" ? t("working.sum") : t("working.ask")}
    </p>
  );
  const speaking = sound ? lines.findLastIndex((l) => l.start <= now + 0.05) : -1;
  const decidePrice = estimateForAction("meetingAnalyse", { model: "claude-sonnet-4-6", inputChars: open?.transcript.length ?? 0, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits;
  const askPrice = open && !chosen ? estimateForAction("meetingAsk", { model: "claude-sonnet-4-6", inputChars: open.transcript.length + (open.summary?.length ?? 0) + length, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits : null;

  const work = open ? {
    title: open.title,
    status: facts,
    primary: { label: t("download"), icon: <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />, disabled: busy !== null, onClick: download },
    actions: (
      <>
        <MoreMenu label={t("sendTo")} backLabel={tShell("editor.more")} testId="meeting-send" icon={<Share2 className="h-4 w-4" aria-hidden="true" />} items={[{ id: "document", label: t("toDocument"), icon: <FileText className="h-4 w-4" aria-hidden="true" />, onSelect: () => void toDocument(), testId: "meeting-to-document" }, ...(contact ? [{ id: "contact", label: tContact("send"), icon: <UserRound className="h-4 w-4" aria-hidden="true" />, onSelect: () => setTelling(true), testId: "meeting-to-contact" }] : [])]} />
        <MoreMenu
          label={tShell("editor.more")}
          backLabel={tShell("editor.more")}
          testId="meeting-more"
          items={[
            { id: "title", label: t("rename"), icon: <Type className="h-4 w-4" aria-hidden="true" />, onSelect: () => { setChosen({ what: "title" }); composer.current?.focus(); }, testId: "meeting-rename" },
            ...(sound ? [{ id: "sound", label: t("forget"), icon: <VolumeX className="h-4 w-4" aria-hidden="true" />, onSelect: () => void forgetSound(open.id).then(() => setSound(null)), testId: "meeting-forget" }] : []),
            { id: "delete", label: t("delete"), icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => { if (window.confirm(tOld("deleteConfirm"))) void remove(open.id); }, testId: "meeting-delete" },
          ]}
        />
      </>
    ),
    body: (
      <div className="mx-auto flex w-full max-w-[1000px] flex-1 flex-col gap-6" data-testid="meeting-stage">
        {sound ? <SpeechPlayer src={sound.url} peaks={sound.peaks} seconds={sound.seconds} onTime={setNow} seekTo={seekTo} /> : <div className="speech-player text-[13px] text-muted" data-testid="meeting-silent">{t("elsewhere")}</div>}
        {telling && <MeetingContact key={open.id} meetingId={open.id} note={noteFor({ title: open.title, day: day.format(new Date(open.created_at)), summary: open.summary, actions: proposals })} onClose={() => setTelling(false)} />}
        {working}
        {/* On a phone the conversation is its own view: what was answered last is told here too. */}
        {!busy && lastSaid && <p dir="auto" className="whitespace-pre-wrap rounded-card bg-panel px-4 py-3 text-[14px] leading-relaxed text-body lg:hidden" data-testid="meeting-said">{lastSaid}</p>}
        <div className="grid gap-8 lg:grid-cols-[minmax(0,10fr)_minmax(0,11fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <section aria-label={t("summary")} className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold text-foreground">{t("summary")}</h2>
              {open.summary ? <p dir="auto" className="whitespace-pre-wrap text-[15px] leading-relaxed text-body" data-testid="meeting-summary">{open.summary}</p>
                : busy?.what === "sum" ? null
                : <button type="button" onClick={() => void sum(open.id)} disabled={busy !== null} data-testid="meeting-sum" className="btn-outline w-fit text-[13px]">{t("sum")}</button>}
            </section>
            {outcomes && open.summary && (open.outcome ? (
              <>
                <OutcomeList title={tOut("decisions")} none={tOut("noDecisions")} list={open.outcome.decisions} testId="meeting-decisions" />
                <OutcomeList title={tOut("open")} none={tOut("noOpen")} list={open.outcome.open} testId="meeting-open" />
              </>
            ) : busy?.what === "sum" ? null : <button type="button" onClick={() => void decide(open.id)} disabled={busy !== null} data-testid="meeting-decide" className="btn-outline w-fit text-[13px]">{tOut("find", { credits: decidePrice })}</button>)}
            {actions.length > 0 && (
              <section aria-label={t("actions")} className="flex flex-col gap-1">
                <h2 className="text-sm font-semibold text-foreground">{t("actions")}</h2>
                <ul data-testid="meeting-actions">
                  {actions.map((a) => (
                    <li key={a.i} className="meeting-row flex-wrap" data-testid="meeting-action" data-done={a.own?.done ?? false}>
                      <input type="checkbox" checked={a.own?.done ?? false} onChange={(e) => void tick(a.i, e.target.checked)} aria-label={a.what} className="h-4 w-4 shrink-0 accent-foreground" data-testid="meeting-tick" />
                      <span className="min-w-0 flex-1">
                        <span dir="auto" className={`block text-[14px] leading-snug ${a.own?.done ? "text-muted line-through" : "text-body"}`}>{a.who ? `${a.who}: ${a.what}` : a.what}</span>
                        {(a.own?.remind_at || a.when) && <span className="block pt-0.5 text-[13px] text-muted" dir="auto">{a.own?.remind_at && !a.own.reminded_at ? t("rings", { day: day.format(new Date(a.own.remind_at)) }) : a.when}</span>}
                      </span>
                      <span className="flex w-full gap-1.5 ps-7 sm:w-auto sm:shrink-0 sm:ps-0">
                        {projects && <button type="button" aria-expanded={asks?.i === a.i && asks.what === "goal"} onClick={() => setAsks((was) => (was?.i === a.i && was.what === "goal" ? null : { i: a.i, what: "goal" }))} data-testid="meeting-goal" className="editor-pill">{t("goal")}</button>}
                        <button type="button" aria-expanded={asks?.i === a.i && asks.what === "remind"} onClick={() => setAsks((was) => (was?.i === a.i && was.what === "remind" ? null : { i: a.i, what: "remind" }))} data-testid="meeting-remind" className="editor-pill">{t("remind")}</button>
                      </span>
                      {asks?.i === a.i && (
                        <span className="flex w-full flex-wrap gap-1.5 ps-7" data-testid="meeting-asks">
                          {asks.what === "remind"
                            ? [...REMIND_DAYS.map((d) => <button key={d} type="button" onClick={() => void remind(a.i, d)} data-testid="meeting-remind-day" data-value={d} className="editor-pill">{t("inDays", { count: d, day: day.format(remindAt(d)) })}</button>), ...(a.own?.remind_at && !a.own.reminded_at ? [<button key="no" type="button" onClick={() => void remind(a.i, null)} data-testid="meeting-remind-none" className="editor-pill">{t("noRemind")}</button>] : [])]
                            : [...(projects ?? []).slice(0, 8).map((p) => <button key={p.id} type="button" onClick={() => void goal(a.i, p.id)} data-testid="meeting-project" className="editor-pill">{p.name}</button>), <button key="new" type="button" onClick={() => void goal(a.i, null)} data-testid="meeting-project-new" className="editor-pill">{t("newProject")}</button>]}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {open.told && <span className="editor-tag w-fit" data-testid="meeting-told"><Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />{t("toldTag")}</span>}
          </div>
          <section aria-label={t("transcript")} className="flex min-w-0 flex-col gap-1">
            <h2 className="text-sm font-semibold text-foreground">{t("transcript")}</h2>
            {lines.length === 0 ? <p dir="auto" className="whitespace-pre-wrap text-[14px] leading-relaxed text-body">{open.transcript}</p> : (
              <ol data-testid="meeting-lines">
                {lines.map((l, i) => (
                  <li key={i} className="meeting-row items-baseline" data-speaking={i === speaking} data-line={i}>
                    <button type="button" onClick={() => { if (sound) setSeekTo({ at: l.start, n: Date.now() }); }} disabled={!sound} aria-label={t("from", { time: clockOf(l.start) })} data-testid="meeting-time" className="w-12 shrink-0 text-start text-[13px] tabular-nums text-muted transition-colors duration-150 enabled:hover:text-foreground">{clockOf(l.start)}</button>
                    <button type="button" aria-pressed={chosen?.what === "name" && chosen.who === l.who} onClick={() => { setChosen((was) => (was?.what === "name" && was.who === l.who ? null : { what: "name", who: l.who })); composer.current?.focus(); }} data-testid="meeting-speaker" className="w-20 shrink-0 truncate text-start text-[13px] font-semibold text-foreground underline-offset-4 hover:underline aria-pressed:underline sm:w-24">{nameOf(open.speakers, l.who, unnamed)}</button>
                    <button type="button" dir="auto" aria-pressed={chosen?.what === "line" && chosen.i === i} onClick={() => { setChosen((was) => (was?.what === "line" && was.i === i ? null : { what: "line", i })); if (sound) setSeekTo({ at: l.start, n: Date.now() }); }} data-testid="meeting-line" className={`min-w-0 flex-1 text-start text-[14px] leading-relaxed transition-colors duration-150 hover:text-foreground aria-pressed:text-foreground ${i === speaking ? "text-foreground" : "text-body"}`}>{l.text}</button>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    ),
  } : null;

  const start = (
    <div className="flex w-full max-w-md flex-col gap-3" data-testid="meeting-start">
      <label className="flex items-start gap-3 rounded-card bg-panel p-4 text-start text-sm text-body">
        <input type="checkbox" checked={told} onChange={(e) => setTold(e.target.checked)} data-testid="meeting-tell" className="mt-0.5 h-4 w-4 shrink-0 accent-foreground" />
        <span><span className="block font-medium text-foreground">{t("told")}</span><span className="block pt-1 text-[13px] text-muted">{t("toldWhy")}</span></span>
      </label>
      {waiting ? (
        <div className="flex flex-col gap-3 rounded-card bg-panel p-4 text-start text-sm" data-testid="meeting-waiting">
          <p className="text-foreground">{t("waiting", { time: waiting.seconds > 0 ? clockOf(waiting.seconds) : "?", price: meetingCostCredits(price, waiting.seconds || 60) })}</p>
          {tooLong && <p role="alert" className="text-warning">{refusal("too_long")}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => void begin()} disabled={!told || tooLong || busy !== null} data-testid="meeting-begin" className="btn-outline">{t("begin")}</button>
            <button type="button" onClick={() => setWaiting(null)} disabled={busy !== null} data-testid="meeting-drop" className="editor-pill">{t("drop")}</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" disabled={!told || busy !== null} onClick={() => { if (recorder.recording) recorder.stop(); else void recorder.start(); }} data-testid="meeting-record" data-recording={recorder.recording} className="btn-outline disabled:opacity-40">{recorder.recording ? <Square className="h-4 w-4 fill-current text-danger" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}{recorder.recording ? t("stop") : t("record")}</button>
          <button type="button" disabled={!told || recorder.recording || busy !== null} onClick={() => picker.current?.click()} data-testid="meeting-file" className="btn-outline disabled:opacity-40">{t("file")}</button>
        </div>
      )}
      {!busy && lastSaid && <p role="alert" className="text-center text-sm text-warning" data-testid="meeting-problem">{lastSaid}</p>}
      <p className="text-center text-[13px] text-muted">{t("private", { minutes: Math.floor(longest / 60) })}</p>
    </div>
  );

  return (
    <>
      <input ref={picker} type="file" accept="audio/*,video/*" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="meeting-files" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void choose(f); }} />
      <ToolShell
        ref={composer}
        name={tNames("meetings")}
        // With nothing open there is no conversation: what went wrong is said where it is put right.
        turns={open ? turns : []}
        working={!work ? working : null}
        placeholder={chosen?.what === "name" ? t("sayName", { name: open ? nameOf(open.speakers, chosen.who, unnamed) : "" }) : chosen?.what === "line" ? t("sayLine") : chosen?.what === "title" ? t("sayTitle") : open ? t("ask") : t("placeholder")}
        sending={busy !== null && busy.what === "ask"}
        onSend={(text) => void send(text)}
        onLengthChange={setLength}
        empty={{ heading: t("heading"), why: t("why"), examples: [], below: start }}
        footer={
          <>
            {chosen && open && <ChosenBox label={chosen.what === "name" ? nameOf(open.speakers, chosen.who, unnamed) : chosen.what === "line" ? t("lineAt", { time: clockOf(lines[chosen.i]?.start ?? 0) }) : t("rename")} onClear={() => setChosen(null)} />}
            {busy === null && askPrice !== null && <FieldCost text={tCredits("estimate.approx", { count: askPrice })}><span className="text-xs text-muted">{tCredits("estimate.approx", { count: askPrice })}</span></FieldCost>}
          </>
        }
        history={{
          open: historyOpen,
          onToggle: () => setHistoryOpen((v) => !v),
          onNew: () => show(null),
          newLabel: t("new"),
          column: <ShellHistoryColumn rows={rows.map((m) => ({ id: m.id, title: m.title, status: relative(m.created_at) }))} activeId={openId} inside={outcomes ? { find: inside, open: openHit, title: tOut("inside"), none: tOut("nowhere"), failed: tOut("notSearched") } : undefined} onOpen={(id) => { show(id); if (window.innerWidth < 768) setHistoryOpen(false); }} onDelete={remove} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
        }}
        work={work}
        onCloseWork={() => show(null)}
      />
    </>
  );
}

/** One of the two lists; one that is empty says so, for «nothing was decided» is an answer. */
function OutcomeList({ title, none, list, testId }: { title: string; none: string; list: string[]; testId: string }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1" data-testid={testId}>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {list.length === 0 ? <p className="text-[14px] text-muted">{none}</p> : <ul className="list-disc space-y-1 ps-5 text-[14px] leading-snug text-body">{list.map((s) => <li key={s} dir="auto">{s}</li>)}</ul>}
    </section>
  );
}
