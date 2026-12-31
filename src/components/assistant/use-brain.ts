"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { useCredits } from "@/components/credits/credits-context";
import { useChatFailureWords } from "@/components/chat/use-chat-failure-words";
import { useRecorder } from "@/components/voice/use-recorder";
import { useVoiceAvailability } from "@/components/voice/voice-availability";
import { readNdjsonStream } from "@/lib/ndjson-stream";
import { WorkController } from "@/lib/work/client";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { uploadChatImages } from "@/lib/chat/attach-client";
import type { ChatAttachment } from "@/lib/chat/attachment-types";
import { heardOver, ownPart, restOfInterruption } from "@/lib/assistant/barge";
import { decide, heardName, plain, sayVars, type ToolName } from "@/lib/assistant/decide";
import { hearSkill, type AssistantView } from "@/lib/assistant/skills";
import { SentenceFeed, sentences, speakable } from "@/lib/assistant/speakable";
import { follow, planFor, send, stop as stopJob, type Device, type JobStatus } from "@/lib/assistant/computer-client";
import { conflicts, nextThings, partOfDay } from "@/lib/assistant/day";
import { ringing, todayTasks } from "@/lib/assistant/tasks";
import { diagnose, type Check } from "@/lib/assistant/diagnostics";
import { talkLang, type AssistantPrefs } from "@/lib/assistant/prefs";
import { cityName } from "@/lib/assistant/weather";
import { BIG_TEAM, MAIN_MODEL, teamAction, teamLimits, teamSearches } from "@/lib/assistant/team";
import type { Nudge } from "@/lib/assistant/nudges";
import { MOST } from "@/lib/assistant/watch";
import type { AssistantTier } from "@/lib/assistant/tiers";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { SCALE, REST, type CorePose } from "@/lib/assistant/two-hands";
import { speechLang, useSpeech, type MicProblem } from "@/components/assistant/use-speech";
import { useMicLevel } from "@/components/assistant/use-mic-level";
import { useTasks } from "@/components/assistant/use-tasks";
import { useDay } from "@/components/assistant/use-day";
import { useSight, type SightKind } from "@/components/assistant/use-sight";
import { useTeam } from "@/components/assistant/use-team";
import { useWatch } from "@/components/assistant/use-watch";
import { useNudges } from "@/components/assistant/use-nudges";
import { useRing } from "@/components/assistant/use-ring";
import { useCoarsePointer } from "@/components/assistant/use-coarse-pointer";
import { useWords } from "@/components/assistant/words";
import type { HandsProblem, HandsState } from "@/components/assistant/use-hands";

/**
 * THE ASSISTANT'S BRAIN ON THE PAGE: what it hears, what it does about it,
 * what it says. Every screen (jarvis-*.tsx in this folder) draws what this
 * holds and calls what this offers; none of them talks to a server.
 *
 * One sentence goes, in order: a job waiting for a yes; its own screen's
 * commands (lib/assistant/skills.ts); the tools and the instant answers
 * (lib/assistant/decide.ts); the computer, on IOWork's own chain
 * (lib/assistant/computer-client.ts); and last Chat, whose answer is said a
 * sentence at a time while it is still being written.
 *
 * NOTHING FAILS SILENTLY (2026-12-31). A refusal by Chat is said in the
 * words Chat itself uses (use-chat-failure-words.ts) instead of «no answer»;
 * a microphone problem names the problem; and Start checks every part first.
 */
export type Phase = "off" | "idle" | "sleeping" | "listening" | "thinking" | "working" | "speaking";
export type Line = { id: number; who: "you" | "assistant"; text: string; at: number; kind?: "error" | "writing"; image?: string };
export type Pending = { command: { kind: string; args: unknown }; steps: string[]; device: Device };
export type Drive = { level: number; pose: CorePose; held: boolean; wakeAt: number; doneAt: number; errorAt: number };

export type Asked = { goal: string; big: boolean };

/** After its name, or after it answered, what is said next is for it, for this long. */
const AWAKE_MS = 9000;
/** After it was cut off mid-word, the end of that same sentence has this long to arrive. */
const CUT_MS = 6000;
/** After Start it greets and briefs; it brings nothing else up before this. */
const SETTLE_MS = 60_000;
/** How much of one answer is read aloud; the rest is on the screen. */
const SAY_AT_MOST = 900;
const YES = /^(ναι|ναι (?:κανε το|ανοιξε το|προχωρα|παρακαλω|ευχαριστω|ξεκινα|αμε)|κανε το|καντο|οκ|οκει|ενταξει|προχωρα|nai|yes|yes (?:please|do it|open it|go ahead)|yeah|yep|ok|okay|do it|go ahead|sure)$/;
const NO = /^(οχι|ακυρο|ασ το|μη|oxi|ohi|no|nope|cancel|don t|never mind)$/;

export function useBrain({ initialName, initialPrefs, tools, toolLabels, tier, unlimited, vapidPublicKey, view, setView, setFull }: {
  initialName: string;
  initialPrefs: AssistantPrefs;
  tools: ToolName[];
  toolLabels: Record<string, string>;
  tier: AssistantTier;
  unlimited: boolean;
  vapidPublicKey: string | null;
  view: AssistantView;
  setView: (v: AssistantView) => void;
  setFull: (on: boolean) => void;
}) {
  const t = useTranslations("dashboard.assistant");
  const tChat = useTranslations("dashboard.chat");
  const words = useChatFailureWords();
  const sayings = useWords();
  const pageLocale = useLocale();
  const router = useRouter();
  const { refresh: refreshCredits, reportUsage, credits, planSlug, accountCreditPriceEur } = useCredits();
  const available = useVoiceAvailability();

  const [name, setName] = useState(initialName);
  const [prefs, setPrefs] = useState(initialPrefs);
  const [phase, setPhase] = useState<Phase>("off");
  const [interim, setInterim] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  /** A goal that was spoken: the team starts on it after a yes, because it costs. */
  const [askedGoal, setAskedGoal] = useState<Asked | null>(null);
  /** Something it brought up by itself, waiting for a yes. */
  const [offer, setOffer] = useState<Nudge | null>(null);
  const [job, setJob] = useState<{ id: string; status: JobStatus } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [studioOff, setStudioOff] = useState(false);
  const [earsBroken, setEarsBroken] = useState(false);
  const [chatFailed, setChatFailed] = useState<boolean | null>(null);
  const [camera, setCamera] = useState<{ state: HandsState; problem: HandsProblem | null }>({ state: "off", problem: null });
  /** A look at the screen that waits for a press: a browser opens its picker only from one. */
  const [wantLook, setWantLook] = useState<{ at: SightKind; question: string; watch?: boolean } | null>(null);

  const day = useDay();
  const list = useTasks();
  const sight = useSight();
  const team = useTeam();
  const mic = useMicLevel();
  const ring = useRing(vapidPublicKey);

  const drive = useRef<Drive>({ level: 0, pose: REST, held: false, wakeAt: -Infinity, doneAt: -Infinity, errorAt: -Infinity });
  const on = phase !== "off";
  const live = useRef({ phase, prefs, name, muted, pending, askedGoal, offer, job, view, on });
  live.current = { phase, prefs, name, muted, pending, askedGoal, offer, job, view, on };
  const conversation = useRef<string | null>(null);
  const awakeUntil = useRef(0);
  const turn = useRef(0);
  const abort = useRef<WorkController | null>(null);
  const lineId = useRef(0);
  const heardRef = useRef<(text: string) => void>(() => {});
  const problemRef = useRef<(p: MicProblem) => void>(() => {});
  const overRef = useRef<(text: string, final: boolean, saying: string) => void>(() => {});
  /** Until when the end of a sentence that cut it off may still arrive. */
  const cutBy = useRef(0);
  const phone = useCoarsePointer();

  // ------------------------------------------------------------ its lines
  const add = useCallback((who: Line["who"], text: string, more: Partial<Line> = {}): number => {
    const id = ++lineId.current;
    setLines((all) => [...all.slice(-60), { id, who, text, at: Date.now(), ...more }]);
    return id;
  }, []);
  const edit = useCallback((id: number, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.id === id ? { ...l, ...patch } : l))), []);

  // ------------------------------------------------------------ voice
  const lang = talkLang(prefs, pageLocale);
  const studioOn = available.speakAvailable && !studioOff;
  /** api/voice/speak's voice; the first refusal turns it off for this visit and the browser's own takes over. */
  const studio = useCallback(async (text: string): Promise<string | null> => {
    try {
      const res = await fetch("/api/voice/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      if (res.ok && (res.headers.get("content-type") ?? "").startsWith("audio")) return URL.createObjectURL(await res.blob());
    } catch { /* the browser's voice says it */ }
    setStudioOff(true);
    return null;
  }, []);
  /** It has asked something and a yes or a no is an answer. */
  const waiting = () => live.current.pending !== null || live.current.askedGoal !== null || live.current.offer !== null;
  const speech = useSpeech({
    lang: speechLang(lang), rate: prefs.rate, pitch: prefs.pitch, studio: studioOn ? studio : null,
    onFinal: (text) => { setInterim(""); heardRef.current(text); },
    onInterim: (text) => { setInterim(text); if (text && performance.now() < awakeUntil.current) awakeUntil.current = performance.now() + AWAKE_MS; },
    onProblem: (p) => problemRef.current(p),
    onQuiet: () => { setNotice(t("heardNothing")); setPhase("idle"); },
    over: prefs.interrupt && prefs.handsFree && !phone ? (text, final, saying) => overRef.current(text, final, saying) : null,
    own: (text, saying) => ownPart(text, live.current.name, saying, waiting()),
  });

  /** Back to waiting: awake for a moment when hands-free, so an answer can be answered. */
  const rest = useCallback(() => {
    const { prefs: p } = live.current;
    if (p.handsFree && speech.supported && !earsBroken) { awakeUntil.current = performance.now() + AWAKE_MS; setPhase("listening"); }
    else setPhase("idle");
  }, [earsBroken, speech.supported]);

  const say = useCallback(async (text: string) => {
    if (live.current.muted) return;
    const parts = sentences(speakable(text));
    if (parts.length === 0) return;
    setPhase("speaking");
    speech.open();
    speech.push(parts);
    await speech.close();
  }, [speech]);

  /** Shows it, says it, and goes back to waiting. */
  const reply = useCallback(async (text: string, kind?: Line["kind"]) => {
    const mine = turn.current;
    add("assistant", text, kind ? { kind } : {});
    await say(text);
    if (turn.current !== mine) return;
    drive.current.doneAt = performance.now();
    rest();
  }, [add, rest, say]);
  const fail = useCallback(async (text: string) => {
    drive.current.errorAt = performance.now();
    await reply(text, "error");
  }, [reply]);

  /**
   * News from work that ran on its own (the team, a computer job). Minutes
   * later the person may be in the middle of something else: then it is
   * written in the conversation and not said over them.
   */
  const news = useCallback(async (mine: number, text: string, kind?: Line["kind"], spoken = text) => {
    if (turn.current !== mine && !["idle", "sleeping"].includes(live.current.phase)) { add("assistant", text, kind ? { kind } : {}); return; }
    if (kind === "error") drive.current.errorAt = performance.now();
    const at = turn.current;
    add("assistant", text, kind ? { kind } : {});
    await say(spoken);
    if (turn.current !== at) return;
    if (kind !== "error") drive.current.doneAt = performance.now();
    rest();
  }, [add, rest, say]);

  /** Cuts the answer it is giving and what it was asking. The team and the computer work on. */
  const cut = useCallback(() => {
    turn.current += 1;
    abort.current?.stop();
    abort.current = null;
    speech.hush();
    setPending(null);
    setAskedGoal(null);
    setOffer(null);
    setWantLook(null);
  }, [speech]);
  const watchEnd = useRef<() => void>(() => {});
  /** Which computer job is followed: a question in between does not lose it, only Stop or another job does. */
  const followed = useRef(0);
  /** Stop everything: the answer, the team and the computer. */
  const quiet = useCallback(() => {
    cut();
    team.stop();
    watchEnd.current();
    followed.current += 1;
    const running = live.current.job;
    if (running) void stopJob(running.id);
    setJob(null);
  }, [cut, team]);
  const stopAll = useCallback(async () => { quiet(); await reply(t("stopped")); }, [quiet, reply, t]);

  // ------------------------------------------------------------ the computer
  const runJob = useCallback(async (p: Pending) => {
    const mine = turn.current;
    setPending(null);
    setPhase("working");
    const sent = await send(p.device, p.command);
    if ("code" in sent) return fail(t("computer.failed", { reason: sent.code }));
    const own = ++followed.current;
    setJob({ id: sent.id, status: "waiting" });
    await reply(t("computer.waiting"));
    if (turn.current === mine) setPhase("working");
    const end = await follow(sent.id, (status, reason) => {
      if (followed.current !== own) return;
      setJob({ id: sent.id, status });
      if (status === "approve") void news(mine, t("computer.approve"));
      if (status === "notPicked") void news(mine, t("computer.notPicked"));
      if (status === "failed") void news(mine, reason ? t("computer.failed", { reason }) : t("computer.failedPlain"), "error");
    }, () => followed.current !== own);
    if (followed.current !== own) return; // stopped, or another job took its place
    setJob(null);
    if (end === "done") await news(mine, t("computer.done"));
    else if (end === "refused") await news(mine, t("computer.refused"), "error");
    else if (end === "expired") await news(mine, t("computer.expired"), "error");
  }, [fail, news, reply, t]);

  const toComputer = useCallback(async (text: string) => {
    setPhase("thinking");
    const planned = await planFor(text);
    if (!planned.ok) return fail(planned.reason === "no_credits" ? t("noCredits") : planned.reason === "not_enabled" ? t("computer.notOpen") : t("askFailed"));
    refreshCredits();
    const plan = planned.plan;
    if (plan.kind === "open") {
      const tab = window.open(plan.url, "_blank", "noopener,noreferrer");
      // A spoken command is not a press, and a browser may refuse the new tab.
      if (tab === null) add("assistant", plan.url);
      return reply(t("computer.openWeb", { site: plan.appLabel }));
    }
    if (plan.kind === "computer") {
      if (!planned.device) { setView("computer"); return fail(t("computer.noComputer")); }
      setPending({ command: plan.command, steps: plan.stepText, device: planned.device });
      return reply(t("computer.ask"));
    }
    return fail(t("computer.unsupported"));
  }, [add, fail, refreshCredits, reply, setView, t]);

  // ------------------------------------------------------------ a question
  const ask = useCallback(async (text: string, attachments: ChatAttachment[] = []): Promise<void> => {
    const mine = turn.current;
    setPhase("thinking");
    const line = add("assistant", "", { kind: "writing" });
    const drop = () => setLines((all) => all.filter((l) => l.id !== line));
    const { name: called, prefs: p } = live.current;
    const post = () => {
      const work = new WorkController();
      abort.current = work;
      return fetch("/api/chat", {
        method: "POST",
        headers: work.headers({ "Content-Type": "application/json" }),
        signal: work.signal,
        body: JSON.stringify({
          message: text, conversationId: conversation.current, timeZone: resolveBrowserTimeZone(),
          // It is a conversation: what is unclear it asks itself, in the answer.
          skipClarification: true,
          assistant: { name: called, style: p.style, callMe: p.callMe, lang },
          ...(attachments.length > 0 ? { attachments } : {}),
        }),
      }).catch(() => null);
    };
    const stream = (r: Response | null) => (r?.body && (r.headers.get("content-type") ?? "").includes("application/x-ndjson") ? r.body : null);
    let res = await post();
    if (res?.status === 404 && conversation.current) {
      // The conversation was deleted elsewhere: this question starts a new one.
      conversation.current = null;
      res = await post();
    }
    if (turn.current !== mine) return drop();
    const body = stream(res);
    if (!body) {
      abort.current = null;
      drop();
      setChatFailed(true);
      const data = res ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
      return fail(res ? words.refusal(res.status, data) : t("offline"));
    }
    const feed = new SentenceFeed();
    let answer = "";
    let asked: string[] = [];
    let error: string | null = null;
    let said = 0;
    let talking = false;
    const speakParts = (parts: string[]) => {
      if (live.current.muted || turn.current !== mine) return;
      const fit = parts.filter((s) => { if (said >= SAY_AT_MOST) return false; said += s.length; return true; });
      if (fit.length === 0) return;
      if (!talking) { talking = true; setPhase("speaking"); speech.open(); }
      speech.push(fit);
    };
    const { interrupted } = await readNdjsonStream(body, (event) => {
      if (turn.current !== mine) return;
      if (event.type === "meta" && typeof event.conversationId === "string") conversation.current = event.conversationId;
      else if (event.type === "delta" && typeof event.text === "string") {
        answer += event.text;
        edit(line, { text: answer });
        speakParts(feed.push(event.text));
      } else if (event.type === "clarify" && Array.isArray(event.questions)) asked = event.questions.filter((q): q is string => typeof q === "string" && q.trim().length > 0);
      else if (event.type === "error") error = words.streamError(event);
    });
    if (turn.current !== mine) { edit(line, { kind: undefined }); return; }
    abort.current = null; // it is over: the next question has nothing to stop
    void refreshCredits();
    if (!answer.trim()) {
      drop();
      if (asked.length > 0) return reply(asked.join(" "));
      setChatFailed(true);
      return fail(error ?? (interrupted ? tChat("streamInterrupted") : t("askFailed")));
    }
    setChatFailed(false);
    edit(line, { text: answer.trim(), kind: undefined });
    if (interrupted) setNotice(tChat("streamInterruptedPartial"));
    speakParts(feed.finish());
    if (talking) await speech.close();
    if (turn.current !== mine) return;
    drive.current.doneAt = performance.now();
    rest();
  }, [add, edit, fail, lang, refreshCredits, reply, rest, speech, t, tChat, words]);

  // ------------------------------------------------------------ looking
  const look = useCallback(async (at: SightKind, question: string) => {
    setWantLook(null);
    setView("vision");
    if (sight.open !== at) {
      const problem = await sight.start(at);
      if (problem) return fail(sayings.look[problem]);
      // The first frames of a camera are dark; a shared window needs a moment to be drawn.
      await new Promise((r) => window.setTimeout(r, 700));
    }
    const picture = await sight.snap();
    if (!picture) return fail(t("look.failed"));
    setPhase("thinking");
    const up = await uploadChatImages([{ file: picture, name: at === "screen" ? "screen.jpg" : "camera.jpg" }]);
    if (!up.ok) return fail(t("look.notSent"));
    add("you", question, { image: URL.createObjectURL(picture) });
    return ask(question, up.attachments);
  }, [add, ask, fail, sayings, setView, sight, t]);

  /** A question while the screen or the camera is open: the picture of this moment goes with it. */
  const askSeeing = useCallback(async (question: string, line: number) => {
    const mine = turn.current;
    const picture = sight.open ? await sight.snap() : null;
    if (!picture) return ask(question);
    setPhase("thinking");
    const up = await uploadChatImages([{ file: picture, name: sight.open === "screen" ? "screen.jpg" : "camera.jpg" }]);
    if (turn.current !== mine) return;
    if (!up.ok) { setNotice(t("look.notSent")); return ask(question); }
    edit(line, { image: URL.createObjectURL(picture) });
    return ask(question, up.attachments);
  }, [ask, edit, sight, t]);

  // ------------------------------------------------------------ watching
  /** Something changed in what it watches: one picture goes, with what the person is waiting for. */
  const noticed = async (goal: string, left: number) => {
    const picture = await sight.snap();
    if (!picture) return;
    turn.current += 1;
    const mine = turn.current;
    setPhase("thinking");
    const up = await uploadChatImages([{ file: picture, name: "change.jpg" }]);
    if (turn.current !== mine) return;
    if (!up.ok) return fail(t("look.notSent"));
    add("you", t("watch.saw"), { image: URL.createObjectURL(picture) });
    await ask(t("watch.question", { goal }), up.attachments);
    if (left <= 0) setNotice(t("watch.over", { count: MOST }));
  };
  const watching = useWatch(sight, (goal, left) => void noticed(goal, left), () => ["thinking", "speaking", "working"].includes(live.current.phase));
  watchEnd.current = watching.end;
  /** From a press for the screen; the camera may open on a spoken word. */
  const startWatch = useCallback(async (at: SightKind, goal: string) => {
    setWantLook(null);
    setView("vision");
    if (sight.open !== at) {
      const problem = await sight.start(at);
      if (problem) return fail(sayings.look[problem]);
    }
    watching.begin(goal);
    return reply(t("watch.started"));
  }, [fail, reply, sayings, setView, sight, t, watching]);
  /** What one of those pictures costs, shown before a watch starts. */
  const lookPrice = useMemo(
    () => estimateForAction("chatMessage", { model: MAIN_MODEL, inputChars: 12_000, imageCount: 1, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits,
    [accountCreditPriceEur, planSlug]
  );

  /** A picture or a photo the person chose, with a question about it. */
  const lookAtFile = useCallback(async (file: File, question: string) => {
    turn.current += 1;
    setPhase("thinking");
    const up = await uploadChatImages([{ file, name: file.name }]);
    if (!up.ok) return fail(t("look.notSent"));
    add("you", question, { image: URL.createObjectURL(file) });
    return ask(question, up.attachments);
  }, [add, ask, fail, t]);

  // ------------------------------------------------------------ the day
  const briefing = useCallback((): string => {
    const now = new Date();
    const time = (iso: string) => new Date(iso).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
    const today = todayTasks(list.tasks, now).filter((x) => !x.done);
    const ahead = nextThings(day.state, list.tasks, now, 6).filter((x) => new Date(x.at).toDateString() === now.toDateString() && x.kind !== "agent");
    const out: string[] = [];
    if (day.weather) out.push(t("brief.weather", { city: cityName(day.weather.city, lang), temp: day.weather.now.temp }));
    out.push(today.length > 0 ? t("brief.tasks", { count: today.length, first: today[0].title }) : t("brief.noTasks"));
    const next = ahead.find((x) => !x.allDay);
    if (next && next.title !== today[0]?.title) out.push(t("brief.next", { title: next.title, time: time(next.at) }));
    const clash = conflicts(ahead)[0];
    if (clash) out.push(t("brief.clash", { a: clash[0].title, b: clash[1].title }));
    if (day.state?.unread) out.push(t("brief.unread", { count: day.state.unread }));
    return out.join(" ");
  }, [day.state, day.weather, lang, list.tasks, t]);

  const addTask = useCallback(async (title: string, due: Date | null, timed: boolean) => {
    await list.add(title, due, timed);
    if (timed && typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission().catch(() => {});
  }, [list]);

  /** What the largest team of each size would use (lib/billing/estimate.ts, the figure its route holds by). */
  const teamPrice = useMemo(() => {
    const of = (big: boolean) => estimateForAction(teamAction(tier, big), { model: MAIN_MODEL, inputChars: 400, expectedWebSearches: teamSearches(teamLimits(tier, big)), planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined).estimatedCredits;
    return { usual: of(false), big: of(true) };
  }, [accountCreditPriceEur, planSlug, tier]);
  const startTeam = useCallback(async (goal: string, big = false) => {
    const mine = ++turn.current;
    setAskedGoal(null);
    setView("agents");
    add("assistant", t("team.started"));
    setPhase("working");
    void say(t("team.started")).then(() => { if (turn.current === mine && live.current.phase === "speaking") setPhase("working"); });
    const end = await team.start(goal, big);
    void refreshCredits();
    if (end.ok) await news(mine, end.answer, undefined, sentences(speakable(end.answer)).slice(0, 3).join(" "));
    else if (end.code === "stopped") return;
    else await news(mine, end.data ? (end.code === "insufficient_credits" ? words.outOfCredits(end.data.remaining, end.data.needed) : words.refusal(end.status, end.data)) : end.code === "offline" ? t("offline") : end.code === "cut" ? t("team.cut") : t("team.failed"), "error");
    void day.look();
  }, [add, day, news, refreshCredits, say, setView, t, team, words]);

  // ------------------------------------------------------------ the settings
  const savePrefs = useCallback(async (next: Partial<AssistantPrefs>, newName?: string): Promise<boolean> => {
    const all = { ...live.current.prefs, ...next };
    setPrefs(all);
    if (newName) setName(newName);
    const { error } = await createClient().auth.updateUser({ data: { assistant_prefs: all, ...(newName ? { assistant_name: newName } : {}) } });
    return !error;
  }, []);

  const setScale = useCallback((k: number) => {
    const pose = drive.current.pose;
    drive.current.pose = { ...pose, scale: Math.min(SCALE.max, Math.max(SCALE.min, pose.scale * k)) };
  }, []);

  // ------------------------------------------------------------ one sentence
  const handsRef = useRef<(open: boolean) => void>(() => {});
  const checksRef = useRef<Check[]>([]);
  const takeUp = useRef<(n: Nudge) => void | Promise<void>>(() => {});
  const nudge = useRef<{ dismiss: (key: string) => void }>({ dismiss: () => {} });
  const run = useCallback(async (command: string) => {
    const text = command.trim();
    if (!text) return;
    turn.current += 1;
    abort.current?.stop(); // a new question takes the place of the answer being written
    abort.current = null;
    speech.hush();
    setNotice(null);
    // A job waiting for a yes takes the next sentence as the answer.
    const waiting = live.current.pending;
    if (waiting) {
      const p = plain(text);
      if (YES.test(p)) { add("you", text); return runJob(waiting); }
      if (NO.test(p)) { add("you", text); setPending(null); return reply(t("stopped")); }
    }
    const goal = live.current.askedGoal;
    if (goal) {
      const p = plain(text);
      if (YES.test(p)) { add("you", text); return startTeam(goal.goal, goal.big); }
      setAskedGoal(null);
      if (NO.test(p)) { add("you", text); return reply(t("stopped")); }
    }
    const offered = live.current.offer;
    if (offered) {
      const p = plain(text);
      setOffer(null);
      if (YES.test(p)) { add("you", text); return takeUp.current(offered); }
      if (NO.test(p)) { add("you", text); nudge.current.dismiss(offered.key); return reply(t("nudge.fine")); }
    }
    const skill = hearSkill(text, new Date());
    if (skill?.kind === "look") {
      // The screen's picker opens only from a press; the camera may open now.
      if (skill.at === "screen" && sight.open !== "screen") {
        add("you", text);
        setView("vision");
        setWantLook({ at: "screen", question: text });
        return reply(t("look.press"));
      }
      return look(skill.at, text);
    }
    if (skill?.kind === "watch") {
      add("you", text);
      if (skill.at === "camera" || sight.open === "screen") return startWatch(skill.at, skill.goal);
      setView("vision");
      setWantLook({ at: "screen", question: skill.goal, watch: true });
      return reply(t("look.press"));
    }
    const line = add("you", text);
    if (skill) switch (skill.kind) {
      case "task": {
        const { title, due, timed } = skill.task;
        await addTask(title, due, timed);
        const when = due ? due.toLocaleString(lang, { weekday: "long", day: "numeric", month: "long", ...(timed ? { hour: "2-digit", minute: "2-digit" } : {}) }) : "";
        return reply(when ? t("task.addedAt", { title, when }) : t("task.added", { title }));
      }
      case "agenda": return reply(briefing());
      case "status": {
        const bad = checksRef.current.filter((c) => c.level === "bad" || c.level === "warn");
        const l = day.computer?.load;
        const pc = l ? ` ${t("sys.busy", { cpu: l.cpu, memory: Math.round((l.memoryUsedMb / l.memoryTotalMb) * 100) })}` : "";
        return reply((bad.length === 0 ? t("check.allOk") : bad.map((c) => sayings.check[c.say]).join(" ")) + pc);
      }
      case "view": setView(skill.view); return reply(t("here"));
      case "core":
        if (skill.op === "full") setFull(true);
        else if (skill.op === "exit") setFull(false);
        else setScale(skill.op === "bigger" ? 1.35 : 0.74);
        return reply(t("here"));
      case "color": await savePrefs({ accent: skill.accent }); return reply(t("here"));
      case "shape": await savePrefs({ core: skill.core }); return reply(t("here"));
      case "hands": handsRef.current(skill.on); return reply(t("here"));
      case "unwatch": watching.end(); sight.close(); return reply(t("watch.ended"));
      case "team": {
        const big = skill.big && tier === "ultimate";
        if (skill.big && !big) setNotice(t("team.bigOnly"));
        if (unlimited) return startTeam(skill.goal, big);
        setView("agents");
        setAskedGoal({ goal: skill.goal, big });
        return reply(t("team.ask", { count: big ? teamPrice.big : teamPrice.usual }));
      }
    }
    const d = decide(text, tools, tier);
    switch (d.kind) {
      case "stop": return stopAll();
      case "say": {
        const v = sayVars(d.key, new Date(), lang, live.current.name);
        return reply({ time: t("say.time", v), date: t("say.date", v), name: t("say.name", v), hello: t("say.hello"), thanks: t("say.thanks") }[d.key]);
      }
      case "open": await reply(t("opening", { tool: toolLabels[d.key] ?? d.key })); return router.push(d.href);
      case "make": await reply(t("making", { tool: toolLabels[d.key] ?? d.key })); return router.push(d.href);
      case "computer": return toComputer(d.text);
      case "ask": return sight.open ? askSeeing(d.text, line) : ask(d.text);
    }
  }, [add, addTask, ask, askSeeing, briefing, day.computer, lang, look, reply, router, runJob, savePrefs, sayings, setFull, setScale, setView, sight, speech, startTeam, startWatch, stopAll, t, teamPrice, tier, toComputer, toolLabels, tools, unlimited, watching]);

  /** Heard while it was talking: itself, or the person (lib/assistant/barge.ts). */
  overRef.current = (text, final, saying) => {
    const heard = heardOver(text, final, live.current.name, saying, waiting());
    if (!heard) return;
    const now = performance.now();
    drive.current.wakeAt = now;
    if (heard.kind === "say") { void run(heard.text); return; }
    // A computer at work is stopped by «stop», whatever else is going on.
    if (heard.kind === "stop" && live.current.job) { cutBy.current = now + CUT_MS; void stopAll(); return; }
    if (final && heard.kind === "stop" && heard.rest) { void run(heard.rest); return; }
    // It goes quiet at once and hears the sentence out: what comes next is for it.
    turn.current += 1;
    abort.current?.stop();
    abort.current = null;
    speech.hush(true);
    if (heard.kind === "stop") { setPending(null); setAskedGoal(null); setOffer(null); }
    cutBy.current = final ? 0 : now + CUT_MS;
    awakeUntil.current = now + AWAKE_MS;
    setPhase("listening");
  };

  heardRef.current = (text) => {
    if (performance.now() < cutBy.current) {
      cutBy.current = 0;
      const left = restOfInterruption(text, live.current.name);
      if (left) void run(left);
      return;
    }
    if (!live.current.prefs.handsFree) { void run(text); return; }
    const now = performance.now();
    if (now < awakeUntil.current) { awakeUntil.current = 0; void run(heardName(text, live.current.name) || text); return; }
    const after = heardName(text, live.current.name);
    if (after === null) return;
    drive.current.wakeAt = now;
    if (after) void run(after);
    else { awakeUntil.current = now + AWAKE_MS; setPhase("listening"); }
  };

  // ------------------------------------------------------------ ears
  const recorder = useRecorder({
    autoStopOnSilence: true,
    onResult: async ({ blob, seconds }) => {
      setPhase("thinking");
      const form = new FormData();
      form.append("audio", blob, "clip");
      form.append("seconds", String(seconds));
      form.append("locale", lang);
      const res = await fetch("/api/voice/transcribe", { method: "POST", body: form }).catch(() => null);
      const stt = res ? ((await res.json().catch(() => null)) as { ok?: boolean; text?: string } | null) : null;
      if (stt) void reportUsage(stt);
      if (!stt?.ok || !stt.text?.trim()) { setNotice(t("heardNothing")); setPhase("idle"); return; }
      void run(stt.text);
    },
    onError: () => { setNotice(t("heardNothing")); setPhase("idle"); },
  });
  problemRef.current = (p) => {
    setInterim("");
    if (p === "silence") { setPhase("idle"); return; }
    if (p === "service" || p === "language") {
      setEarsBroken(true);
      if (available.transcribeAvailable) { setPhase("listening"); void recorder.start(); return; }
    }
    setNotice(p === "denied" ? sayings.check.micDenied : p === "noMic" ? sayings.check.micNone : sayings.check.earsBroken);
    setPhase("idle");
  };

  /** The microphone button: speak now, or stop. */
  const talk = useCallback(() => {
    setNotice(null);
    speech.unlock();
    if (live.current.phase === "speaking") cut();
    if (speech.supported && !earsBroken) {
      if (live.current.prefs.handsFree) {
        // Already listening for its name: the press stands for the name.
        awakeUntil.current = performance.now() + AWAKE_MS;
        drive.current.wakeAt = performance.now();
        if (!speech.listening) speech.listen(true);
        setPhase("listening");
      } else if (speech.listening) { speech.stopListening(); setPhase("idle"); }
      else { speech.listen(false); setPhase("listening"); }
      return;
    }
    if (available.transcribeAvailable) {
      if (recorder.recording) { recorder.stop(); return; }
      setPhase("listening");
      void recorder.start();
      return;
    }
    setNotice(speech.supported ? sayings.check.earsBroken : sayings.check.earsNone);
  }, [available.transcribeAvailable, cut, earsBroken, recorder, sayings, speech]);

  // ------------------------------------------------------------ Start and off
  const start = useCallback(async () => {
    speech.unlock(); // first, while this is still the press
    setNotice(null);
    setEarsBroken(false);
    setStudioOff(false);
    setPhase("thinking");
    const heard = await mic.open();
    drive.current.wakeAt = performance.now();
    started.current = performance.now();
    if (heard === "ok" && speech.supported && live.current.prefs.handsFree) speech.listen(true);
    const who = live.current.prefs.callMe;
    const hello = sayings.greet[partOfDay(new Date())];
    turn.current += 1;
    await reply(`${who ? `${hello.replace(/[.!]$/, "")}, ${who}.` : hello} ${briefing()} ${heard === "ok" ? t("greet.ask") : heard === "denied" ? sayings.check.micDenied : sayings.check.micNone}`);
  }, [briefing, mic, reply, sayings, speech, t]);

  const off = useCallback(() => {
    quiet();
    speech.stopListening();
    mic.close();
    sight.close();
    handsRef.current(false);
    setPhase("off");
  }, [mic, quiet, sight, speech]);

  /** «Hear it»: one sentence with the voice as it is set now. */
  const hear = useCallback(async () => {
    speech.unlock();
    const before = live.current.phase;
    turn.current += 1;
    speech.hush();
    await say(t("set.sample", { name: live.current.name }));
    if (live.current.phase === "speaking") setPhase(before === "speaking" ? "idle" : before);
  }, [say, speech, t]);

  // Hands-free turned on or off while it runs.
  const { listen, stopListening, supported } = speech;
  useEffect(() => {
    if (live.current.phase === "off" || !supported || earsBroken) return;
    if (prefs.handsFree) listen(true);
    else { stopListening(); setPhase((p) => (p === "sleeping" || p === "listening" ? "idle" : p)); }
  }, [prefs.handsFree, supported, earsBroken, listen, stopListening]);

  // ------------------------------------------------------------ the clock's side
  const [now, setNow] = useState<Date | null>(null);
  const rang = useRef(Date.now());
  const working = useRef(new Set<string>());
  useEffect(() => {
    const tick = () => {
      const at = new Date();
      setNow(at);
      // The moment after an answer is over: it sleeps until it hears its name.
      if (live.current.phase === "listening" && live.current.prefs.handsFree && performance.now() > awakeUntil.current) setPhase("sleeping");
      const due = ringing(list.tasks, rang.current, at.getTime());
      rang.current = at.getTime();
      for (const task of due) {
        try { if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(live.current.name, { body: task.title, tag: task.id }); } catch { /* phones only allow it from a service worker */ }
        if (live.current.on) void reply(t("task.now", { title: task.title }));
        else setNotice(t("task.now", { title: task.title }));
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [list.tasks, reply, t]);

  // An agent of the person's own finished while the page was open: it says so, when nobody is talking.
  useEffect(() => {
    const agents = day.state?.agents;
    if (!agents) return;
    for (const a of agents) {
      if (a.status === "working") working.current.add(a.id);
      else if (working.current.delete(a.id) && (live.current.phase === "sleeping" || live.current.phase === "idle")) void reply(t("agentDone", { name: a.name }));
    }
  }, [day.state?.agents, reply, t]);

  // ------------------------------------------------------------ what it brings up by itself
  const started = useRef(Infinity);
  const suggesting = useNudges({
    state: day.state, tasks: list.tasks, now, wanted: on && prefs.suggests,
    free: () => ["idle", "sleeping"].includes(live.current.phase) && !live.current.pending && !live.current.askedGoal && !live.current.job && performance.now() - started.current > SETTLE_MS,
    onSay: (n) => { setOffer(n); void reply(`${sayings.nudge(n)} ${sayings.nudgeAsk(n)}`); },
  });
  nudge.current = suggesting;
  /** Yes to one of them: the one thing it said it could do. */
  takeUp.current = async (n) => {
    setOffer(null);
    suggesting.dismiss(n.key);
    if (n.act.kind === "view") { setView(n.act.view); return reply(t("here")); }
    if (n.act.kind === "prepare") { add("you", t("nudge.prepareAsk")); return ask(t("nudge.prepareAsk")); }
    const { href } = n.act;
    await reply(t("here"));
    if (href.startsWith("/")) router.push(href);
    else window.open(href, "_blank", "noopener,noreferrer");
  };

  // ------------------------------------------------------------ the core's level
  const { read } = mic;
  const { beatRef } = speech;
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      beatRef.current *= 0.93;
      const p = live.current.phase;
      drive.current.level = p === "speaking" ? 0.25 + 0.75 * beatRef.current : p === "listening" ? Math.max(0.08, read() ?? 0.3) : 0;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [beatRef, read]);

  const checks = useMemo(() => diagnose({
    server: day.state !== null || !day.failed, chatFailed, credits, unlimited, mic: mic.mic, ears: speech.supported, earsBroken, recorder: available.transcribeAvailable,
    voice: speech.hasVoice, studio: studioOn,
    camera: camera.state === "on" ? "ok" : camera.problem === null ? "off" : camera.problem === "noCamera" ? "none" : camera.problem,
    computer: day.computer === undefined ? "unknown" : day.computer ? "ok" : "none",
  }), [available.transcribeAvailable, camera, chatFailed, credits, day.computer, day.failed, day.state, earsBroken, mic.mic, speech.hasVoice, speech.supported, studioOn, unlimited]);
  checksRef.current = checks;

  return {
    name, prefs, savePrefs, lang, phase, on, interim, lines, pending, job, notice, setNotice, muted, setMuted,
    caption: speech.caption, checks, drive, day, list, sight, team, now, credits, tier, wantLook,
    start, off, talk, hear, run, silence: () => speech.hush(), stop: stopAll, runJob, askedGoal, teamPrice,
    ring: ring.ring, turnOnRing: ring.turnOn, watching, startWatch, lookPrice, nudges: suggesting.list, dismissNudge: suggesting.dismiss, takeNudge: (n: Nudge) => { turn.current += 1; speech.hush(); void takeUp.current(n); }, bigTeam: tier === "ultimate" ? BIG_TEAM.agents : 0,
    cancelPending: () => { setPending(null); setAskedGoal(null); void reply(t("stopped")); },
    look, lookAtFile, setWantLook, addTask, startTeam, setCamera, handsRef, camera,
    newConversation: () => { cut(); conversation.current = null; setLines([]); if (live.current.on) rest(); },
  };
}
export type Brain = ReturnType<typeof useBrain>;
