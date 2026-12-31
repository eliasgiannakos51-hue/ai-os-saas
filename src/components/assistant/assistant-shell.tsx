"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AudioLines, Clapperboard, Expand, FileText, Gamepad2, Hand, Image as ImageIcon, Mic, MicOff, Music, Pencil, Presentation, Search, Send, Settings2, Sparkles, Square, Video, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useCredits } from "@/components/credits/credits-context";
import { useRecorder } from "@/components/voice/use-recorder";
import { useVoiceAvailability } from "@/components/voice/voice-availability";
import { readNdjsonStream } from "@/lib/ndjson-stream";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { MAX_SPEAK_CHARS } from "@/lib/voice/voice-pricing";
import { cleanAssistantName, decide, heardName, plain, sayVars, type ToolName } from "@/lib/assistant/decide";
import { follow, liveDevice, planFor, send, stop as stopJob, type Device, type JobStatus } from "@/lib/assistant/computer-client";
import type { Point } from "@/lib/assistant/gestures";
import { type OrbDrive } from "@/components/assistant/orb-canvas";
import { JarvisCore } from "@/components/assistant/jarvis-core";
import { ImmersiveHud } from "@/components/assistant/assistant-immersive";
import { useSpeech } from "@/components/assistant/use-speech";
import { useHands } from "@/components/assistant/use-hands";
import { usePersonGlow } from "@/components/assistant/use-person-glow";
import { ASSISTANT_ACCENT, ASSISTANT_WARM } from "@/lib/assistant/theme";
import { makerVisible, type AssistantTier } from "@/lib/assistant/tiers";

/** A toggle that is on reads as SELECTED — a raised chip with a light ring —
 *  never as the filled primary, so «Μίλα» stays the one primary control. */
const TOGGLE_ON = "bg-panel-hover text-foreground ring-1 ring-foreground/30";
const TOGGLE_OFF = "bg-panel text-muted hover:bg-panel-hover";

type Phase = "idle" | "sleeping" | "listening" | "thinking" | "working" | "speaking" | "error";
type Line = { id: number; who: "you" | "assistant"; text: string };
type Pending = { command: { kind: string; args: unknown }; steps: string[]; device: Device };

/** After the name alone («Hey Ionexa»), the next sentence is the command, for this long. */
const AWAKE_MS = 8000;
const YES = /^(ναι|ναι κανε το|κανε το|καντο|οκ|οκει|εντάξει|ενταξει|προχωρα|yes|yeah|yep|ok|okay|do it|go ahead|sure)$/;
const NO = /^(οχι|ακυρο|ασ το|ασ το|μη|no|nope|cancel|don t|never mind)$/;

/**
 * THE ASSISTANT (the owner, 2026-12-29, after videos of «Jarvis» builds):
 * the orb in the middle; speak (or type) and it answers aloud, opens
 * tools, fills them, and asks the computer through IOWork. Every decision
 * is lib/assistant/decide.ts's, before any model is paid for; computer
 * jobs are lib/assistant/computer-client.ts's, on IOWork's own wire.
 */
export function AssistantShell({ initialName, tools, toolLabels, tier = "basic" }: { initialName: string; tools: ToolName[]; toolLabels: Record<string, string>; tier?: AssistantTier }) {
  const t = useTranslations("dashboard.assistant");
  const tChat = useTranslations("dashboard.chat");
  const tNames = useTranslations("dashboard.tools.names");
  // The «make something» launcher: a button per maker, opened straight from the
  // Assistant (the owner, 2026-12-30: «κουμπιά για να φτιάξει διαφορετικό για
  // τον καθένα»). Labels reuse the tools' own names.
  const allMakers: { key: string; href: string; Icon: typeof ImageIcon }[] = [
    { key: "image", href: "/dashboard/images", Icon: ImageIcon },
    { key: "editing", href: "/dashboard/editing?cine=1", Icon: Clapperboard },
    { key: "video", href: "/dashboard/video-studio", Icon: Video },
    { key: "slides", href: "/dashboard/presentations", Icon: Presentation },
    { key: "document", href: "/dashboard/documents", Icon: FileText },
    { key: "research", href: "/dashboard/deep-research", Icon: Search },
    { key: "audio", href: "/dashboard/audio", Icon: Music },
    { key: "games", href: "/dashboard/games", Icon: Gamepad2 },
  ];
  // A lower tier hides the makers it doesn't include (the owner, 2026-12-30).
  const makers = allMakers.filter((m) => makerVisible(m.key, tier));
  const locale = useLocale();
  const router = useRouter();
  const { refresh: refreshCredits, reportUsage, credits } = useCredits();
  const voice = useVoiceAvailability();

  const [name, setName] = useState(initialName);
  // FULL-SCREEN «Iron Man mode» (the owner, 2026-12-29): a black canvas,
  // the orb in the middle, panels around it that the hand can grab and move
  // over the live camera. PANELS hold a fractional top-left; `grab` is what
  // a pinch or the mouse is dragging.
  const [immersive, setImmersive] = useState(false);
  const [panels, setPanels] = useState<Record<string, { x: number; y: number }>>({
    clock: { x: 0.04, y: 0.1 }, credits: { x: 0.8, y: 0.1 }, now: { x: 0.04, y: 0.62 }, result: { x: 0.72, y: 0.6 },
  });
  const [now, setNow] = useState(() => new Date());
  const [wide, setWide] = useState(true);
  const [nameDraft, setNameDraft] = useState(initialName);
  const [nameNote, setNameNote] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [alwaysOn, setAlwaysOn] = useState(false);
  const [hqVoice, setHqVoice] = useState(false);
  // THE HUD'S READOUTS — real values only: the time and date here, the
  // credits from the account, the tier from the plan, and whether a computer
  // (IOWork) is connected right now. No made-up numbers on the screen.
  const [clock, setClock] = useState<Date | null>(null);
  const [computer, setComputer] = useState<Device | null | undefined>(undefined);
  const hqVoiceRef = useRef(false);
  hqVoiceRef.current = hqVoice;
  const [phase, setPhase] = useState<Phase>("idle");
  const [interim, setInterim] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [job, setJob] = useState<{ id: string; status: JobStatus } | null>(null);
  const [pointer, setPointer] = useState<{ p: Point; pressed: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const drive = useRef<OrbDrive>({ phase: "idle", working: false, effort: "normal", level: 0, wakeAt: -Infinity, doneAt: -Infinity, errorAt: -Infinity });
  const conversationId = useRef<string | null>(null);
  const awakeUntil = useRef(0);
  const cancelled = useRef(false);
  const lineId = useRef(0);
  const pendingRef = useRef<Pending | null>(null);
  pendingRef.current = pending;
  const jobRef = useRef(job);
  jobRef.current = job;
  const videoRef = useRef<HTMLVideoElement>(null);
  const glowCanvasRef = useRef<HTMLCanvasElement>(null);
  const glow = usePersonGlow(ASSISTANT_ACCENT);
  const [glowOn, setGlowOn] = useState(true);
  const historyEnd = useRef<HTMLDivElement>(null);
  const handleRef = useRef<(text: string, viaName: boolean) => void>(() => {});
  const immersiveRef = useRef(false);
  immersiveRef.current = immersive;
  /** The panel a pinch or the mouse is dragging, and where in it it was grabbed. */
  const grab = useRef<{ id: string; dx: number; dy: number } | null>(null);

  const add = useCallback((who: Line["who"], text: string) => {
    lineId.current += 1;
    const id = lineId.current;
    setLines((all) => [...all.slice(-40), { id, who, text }]);
  }, []);

  // When the browser's own recogniser refuses, the server's transcription
  // (the recorder below) takes over if this deployment has it; the ref is
  // filled once the recorder exists, further down.
  const micFallback = useRef<() => void>(() => {});
  const [recorderMode, setRecorderMode] = useState(false);
  const speech = useSpeech(locale, {
    onFinal: (text) => { setInterim(""); handleRef.current(text, true); },
    onInterim: (text) => setInterim(text),
    // A refusal says WHICH refusal and what to press — not «no microphone».
    onDenied: (kind) => (kind === "service" ? micFallback.current() : setNotice(t("micDenied"))),
  });

  const rest = useCallback(() => setPhase(alwaysOn ? "sleeping" : "idle"), [alwaysOn]);

  /**
   * Speaks a line. With high-quality voice on, it asks api/voice/speak (the
   * ElevenLabs voice, billed there) and plays the clip; if the key is not set
   * or there are no credits, it drops back to the browser's free voice once
   * and says so. Otherwise it is the browser voice from the start.
   */
  const speakOut = useCallback(async (text: string) => {
    const say = text.slice(0, MAX_SPEAK_CHARS);
    if (!say.trim()) return;
    if (hqVoiceRef.current) {
      try {
        const res = await fetch("/api/voice/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: say }) });
        if (res.ok && (res.headers.get("content-type") ?? "").startsWith("audio")) {
          const url = URL.createObjectURL(await res.blob());
          try { await speech.playClip(url, Math.min(60_000, 2_000 + say.length * 80)); } finally { URL.revokeObjectURL(url); }
          return;
        }
        setHqVoice(false); // key missing / no credits / failed — fall back, once
        setNotice(t("voice.hqOff"));
      } catch { setHqVoice(false); }
    }
    await speech.say(say);
  }, [speech, t]);

  /** Says it, shows it, and goes back to waiting. */
  const reply = useCallback(async (text: string) => {
    add("assistant", text);
    setPhase("speaking");
    await speakOut(text);
    drive.current.doneAt = performance.now();
    rest();
  }, [add, rest, speakOut]);

  const fail = useCallback(async (text: string) => {
    drive.current.errorAt = performance.now();
    await reply(text);
  }, [reply]);

  const stopAll = useCallback(async () => {
    cancelled.current = true;
    speech.hush();
    setPending(null);
    const running = jobRef.current;
    if (running) await stopJob(running.id);
    setJob(null);
    await reply(t("stopped"));
  }, [reply, speech, t]);

  // ------------------------------------------------------------ the computer
  const runJob = useCallback(async (p: Pending) => {
    setPending(null);
    setPhase("working");
    const sent = await send(p.device, p.command);
    if ("code" in sent) return fail(t("computer.failed", { reason: sent.code }));
    setJob({ id: sent.id, status: "waiting" });
    await reply(t("computer.waiting"));
    setPhase("working");
    cancelled.current = false;
    const end = await follow(sent.id, (status, reason) => {
      setJob({ id: sent.id, status });
      if (status === "approve") void reply(t("computer.approve"));
      if (status === "notPicked") void reply(t("computer.notPicked"));
      if (status === "failed") void fail(reason ? t("computer.failed", { reason }) : t("computer.failedPlain"));
    }, () => cancelled.current);
    setJob(null);
    if (end === "done") await reply(t("computer.done"));
    else if (end === "refused") await fail(t("computer.refused"));
    else if (end === "expired") await fail(t("computer.expired"));
  }, [fail, reply, t]);

  const toComputer = useCallback(async (text: string) => {
    setPhase("thinking");
    drive.current.effort = "normal";
    const planned = await planFor(text);
    if (!planned.ok) {
      if (planned.reason === "no_credits") return fail(t("noCredits"));
      if (planned.reason === "not_enabled") return fail(t("computer.notOpen"));
      return fail(t("askFailed"));
    }
    refreshCredits();
    const plan = planned.plan;
    if (plan.kind === "open") {
      window.open(plan.url, "_blank", "noopener,noreferrer");
      return reply(t("computer.openWeb", { site: plan.appLabel }));
    }
    if (plan.kind === "computer") {
      if (!planned.device) return fail(t("computer.noComputer"));
      setPending({ command: plan.command, steps: plan.stepText, device: planned.device });
      return reply(t("computer.ask"));
    }
    return fail(t("computer.unsupported"));
  }, [fail, refreshCredits, reply, t]);

  // ------------------------------------------------------------ a question
  const ask = useCallback(async (text: string) => {
    setPhase("thinking");
    drive.current.effort = text.length > 120 ? "hard" : "normal";
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, conversationId: conversationId.current, timeZone: resolveBrowserTimeZone() }),
    }).catch(() => null);
    if (!res) return fail(t("askFailed"));
    if (!(res.headers.get("content-type") ?? "").includes("application/x-ndjson") || !res.body) {
      return fail(res.status === 402 ? t("noCredits") : t("askFailed"));
    }
    let answer = "";
    let clarify: string[] = [];
    let errorText = "";
    const { interrupted } = await readNdjsonStream(res.body, (event) => {
      if (event.type === "meta" && typeof event.conversationId === "string") conversationId.current = event.conversationId;
      else if (event.type === "delta" && typeof event.text === "string") answer += event.text;
      // Chat asks back instead of answering when a message is too short or
      // unclear («geia» was one) — that question IS the reply, so it is said.
      else if (event.type === "clarify" && Array.isArray(event.questions)) clarify = (event.questions as unknown[]).filter((q): q is string => typeof q === "string" && q.trim().length > 0);
      // The route's own words for why it could not answer (no credits, the AI
      // service down) — said as they are, not hidden behind «no answer».
      else if (event.type === "error" && typeof event.error === "string") errorText = event.error;
    });
    refreshCredits();
    if (!answer.trim()) {
      if (clarify.length > 0) return reply(clarify.join(" "));
      if (errorText) return fail(errorText);
      // A cut answer is said as far as it arrived, and said to be cut;
      // nothing at all is said as that (the same two sentences as Chat).
      return fail(interrupted ? tChat("streamInterrupted") : t("askFailed"));
    }
    if (interrupted) setNotice(tChat("streamInterruptedPartial"));
    await reply(answer.trim());
  }, [fail, refreshCredits, reply, t, tChat]);

  // ------------------------------------------------------------ one sentence
  const run = useCallback(async (command: string) => {
    const said = command.trim();
    if (!said) return;
    add("you", said);
    cancelled.current = false;
    // A job waiting for a yes takes the next sentence as the answer.
    const waiting = pendingRef.current;
    if (waiting) {
      const p = plain(said);
      if (YES.test(p)) return runJob(waiting);
      if (NO.test(p)) { setPending(null); return reply(t("stopped")); }
    }
    const d = decide(said, tools, tier);
    switch (d.kind) {
      case "stop": return stopAll();
      case "say": {
        const v = sayVars(d.key, new Date(), locale, name);
        const said = { time: t("say.time", v), date: t("say.date", v), name: t("say.name", v), hello: t("say.hello"), thanks: t("say.thanks") };
        return reply(said[d.key]);
      }
      case "open":
        await reply(t("opening", { tool: toolLabels[d.key] ?? d.key }));
        return router.push(d.href);
      case "make":
        await reply(t("making", { tool: toolLabels[d.key] ?? d.key }));
        return router.push(d.href);
      case "computer": return toComputer(d.text);
      case "ask": return ask(d.text);
    }
  }, [add, ask, locale, name, reply, router, runJob, stopAll, t, tier, toComputer, toolLabels, tools]);

  handleRef.current = (text: string, viaVoice: boolean) => {
    if (!viaVoice || !alwaysOn) {
      if (viaVoice) speech.stopListening();
      void run(text);
      return;
    }
    // Always listening: only what follows its name is for it.
    const now = performance.now();
    if (now < awakeUntil.current) { awakeUntil.current = 0; void run(text); return; }
    const after = heardName(text, name);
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
      form.append("locale", locale);
      const res = await fetch("/api/voice/transcribe", { method: "POST", body: form }).catch(() => null);
      const stt = res ? ((await res.json().catch(() => null)) as { ok?: boolean; text?: string } | null) : null;
      if (stt) void reportUsage(stt);
      if (!stt?.ok || !stt.text?.trim()) return fail(t("askFailed"));
      void run(stt.text);
    },
    onError: () => { setNotice(t("noMic")); rest(); },
  });

  const canRecord = voice.transcribeAvailable;
  micFallback.current = () => {
    if (canRecord) {
      setRecorderMode(true);
      void recorder.start();
      setPhase("listening");
    } else {
      setNotice(t("micService"));
      rest();
    }
  };
  const talk = () => {
    setNotice(null);
    if (phase === "speaking") speech.hush();
    if (speech.supported && !recorderMode) {
      if (speech.listening && !alwaysOn) { speech.stopListening(); rest(); return; }
      speech.listen(false);
      setPhase("listening");
      return;
    }
    if (canRecord) {
      if (recorder.recording) { recorder.stop(); return; }
      void recorder.start();
      setPhase("listening");
      return;
    }
    setNotice(t("noMic"));
  };

  useEffect(() => {
    if (!speech.supported) return;
    if (alwaysOn) { speech.listen(true); setPhase((p) => (p === "idle" ? "sleeping" : p)); }
    else { speech.stopListening(); setPhase((p) => (p === "sleeping" ? "idle" : p)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the listener follows the toggle only
  }, [alwaysOn, speech.supported]);

  // ------------------------------------------------------------ hands
  /** Move whatever the hand or mouse is holding to where the pointer is now. */
  const dragTo = useCallback((p: Point) => {
    const g = grab.current;
    if (!g) return;
    setPanels((all) => ({ ...all, [g.id]: { x: Math.min(0.92, Math.max(0, p.x - g.dx)), y: Math.min(0.92, Math.max(0, p.y - g.dy)) } }));
  }, []);
  const hands = useHands({
    point: (p) => { setPointer(p ? { p, pressed: grab.current !== null } : null); if (p) dragTo(p); },
    pinch: (p) => {
      setPointer({ p, pressed: true });
      const el = document.elementFromPoint(p.x * window.innerWidth, p.y * window.innerHeight);
      // In full screen, a pinch on a panel's handle grabs it to drag.
      const handle = el?.closest<HTMLElement>("[data-panel-handle]");
      if (immersiveRef.current && handle) {
        const id = handle.getAttribute("data-panel-handle")!;
        const pos = panels[id];
        if (pos) { grab.current = { id, dx: p.x - pos.x, dy: p.y - pos.y }; return; }
      }
      // Otherwise a pinch is a click where the pointer is.
      const target = el?.closest<HTMLElement>("button, a, input, textarea, select, [role=button]");
      if (!target) return;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.focus();
      else target.click();
    },
    release: () => { grab.current = null; setPointer((cur) => (cur ? { ...cur, pressed: false } : cur)); },
    palm: () => { void stopAll(); },
  });
  const toggleHands = () => {
    if (hands.state === "on" || hands.state === "loading") hands.stop();
    else if (videoRef.current) void hands.start(videoRef.current);
  };

  // A panel dragged with the mouse (so full screen works without hands too).
  const startMouseDrag = (id: string, e: React.PointerEvent) => {
    const pos = panels[id];
    if (!pos) return;
    grab.current = { id, dx: e.clientX / window.innerWidth - pos.x, dy: e.clientY / window.innerHeight - pos.y };
    const move = (ev: PointerEvent) => dragTo({ x: ev.clientX / window.innerWidth, y: ev.clientY / window.innerHeight });
    const up = () => { grab.current = null; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const enterImmersive = () => {
    setImmersive(true);
    // After the state update, and guarded: a browser pane or an app view
    // can refuse fullscreen, by a rejected promise OR a synchronous throw;
    // the overlay fills the screen regardless, so a refusal changes nothing.
    try {
      const r = document.documentElement.requestFullscreen?.();
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch { /* no fullscreen here */ }
  };
  const exitImmersive = useCallback(() => {
    setImmersive(false);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }, []);
  useEffect(() => {
    if (!immersive) return;
    // The phone's bottom bar is a later layer than this page and would sit
    // over the field: src/app/globals.css hides it on this.
    document.documentElement.dataset.fullScreenTool = "on";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") exitImmersive(); };
    const onFs = () => { if (!document.fullscreenElement) setImmersive(false); };
    const mq = window.matchMedia("(min-width: 768px)");
    const onWide = () => setWide(mq.matches);
    onWide();
    const clock = window.setInterval(() => setNow(new Date()), 1000);
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    mq.addEventListener("change", onWide);
    return () => { delete document.documentElement.dataset.fullScreenTool; window.clearInterval(clock); window.removeEventListener("keydown", onKey); document.removeEventListener("fullscreenchange", onFs); mq.removeEventListener("change", onWide); };
  }, [immersive, exitImmersive]);

  // THE HOLOGRAPHIC PERSON GLOW — only in full screen, with the camera on and
  // the toggle on; the overlay canvas and the camera's <video> are both here.
  // It fails soft (use-person-glow), so turning it on can never break the camera.
  const { start: glowStart, stop: glowStop } = glow;
  useEffect(() => {
    const video = videoRef.current, canvas = glowCanvasRef.current;
    if (immersive && glowOn && hands.state === "on" && video && canvas) void glowStart(video, canvas);
    else glowStop();
    return () => glowStop();
  }, [immersive, glowOn, hands.state, glowStart, glowStop]);

  // ------------------------------------------------------------ the name
  const saveName = async () => {
    const clean = cleanAssistantName(nameDraft);
    if (!clean) return setNameNote(t("nameBad"));
    const { error } = await createClient().auth.updateUser({ data: { assistant_name: clean } });
    if (error) return setNameNote(t("nameFailed"));
    setName(clean);
    setNameNote(t("nameSaved", { name: clean }));
  };

  useEffect(() => {
    setClock(new Date());
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    let live = true;
    liveDevice().then((d) => { if (live) setComputer(d); }).catch(() => { if (live) setComputer(null); });
    return () => { live = false; };
  }, []);

  // ------------------------------------------------------------ the orb's drive
  useEffect(() => {
    const d = drive.current;
    d.phase = phase === "listening" ? "listening" : phase === "speaking" ? "speaking" : phase === "thinking" || phase === "working" ? "thinking" : "idle";
    d.working = phase === "working";
  }, [phase]);
  useEffect(() => {
    // Browser voices expose no audio stream: a soft synthetic level while it speaks.
    let raf = 0;
    const tick = (ms: number) => {
      raf = requestAnimationFrame(tick);
      drive.current.level = phase === "speaking" ? 0.35 + 0.25 * Math.sin(ms / 90) * Math.sin(ms / 233) : phase === "listening" ? (interim ? 0.6 : 0.2) : 0;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, interim]);
  useEffect(() => { historyEnd.current?.scrollIntoView({ block: "end" }); }, [lines, pending]);

  const listeningNow = speech.listening || recorder.recording;
  const tierLabel = { basic: t("hud.tierBasic"), premium: t("hud.tierPremium"), ultimate: t("hud.tierUltimate") }[tier];
  const status = {
    idle: t("state.idle"), sleeping: t("state.sleeping"), listening: t("state.listening"), thinking: t("state.thinking"),
    working: t("state.working"), speaking: t("state.speaking"), error: t("state.error"),
  }[phase];

  return (
    // On a phone the screen scrolls: the orb and its controls keep their
    // height and the conversation sits below them (2026-12-29: in a column
    // that could not scroll, a full conversation covered the field and Send).
    <div className="relative flex h-full flex-col gap-4 overflow-y-auto md:flex-row md:overflow-hidden" data-testid="assistant-shell" data-phase={phase}>
      {/* THE ORB AND THE CONTROLS */}
      <section className="flex min-h-[540px] flex-none flex-col items-center justify-between gap-3 rounded-card bg-workspace p-4 md:min-h-0 md:flex-1">
        <header className="flex w-full items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-lg font-semibold text-foreground">{name}</h1>
              <button type="button" onClick={() => { setShowSettings(true); setNameDraft(name); }} aria-label={t("nameLabel")} title={t("nameLabel")} data-testid="assistant-rename" className="rounded-item p-1 text-muted hover:bg-panel-hover hover:text-foreground">
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1">
          <button type="button" onClick={enterImmersive} aria-label={t("immersive.enter")} title={t("immersive.enter")} data-testid="assistant-immersive" className="rounded-item p-2 text-muted hover:bg-panel-hover hover:text-foreground">
            <Expand className="h-4 w-4" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => setShowSettings((s) => !s)} aria-expanded={showSettings} aria-label={t("settings")} data-testid="assistant-settings" className="rounded-item p-2 text-muted hover:bg-panel-hover hover:text-foreground">
            <Settings2 className="h-4 w-4" aria-hidden="true" />
          </button>
          </div>
        </header>

        {/* MAKE SOMETHING — a button per maker, opened straight from here. */}
        {!immersive && (
          <div className="flex w-full flex-wrap items-center gap-1.5" data-testid="assistant-makers" aria-label={t("make")}>
            {makers.map((m) => (
              <button key={m.key} type="button" onClick={() => router.push(m.href)} data-testid={`assistant-make-${m.key}`} className="flex items-center gap-1.5 rounded-full bg-panel px-3 py-1.5 text-xs text-muted ring-1 ring-border hover:bg-panel-hover hover:text-foreground">
                <m.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {tNames(m.key)}
              </button>
            ))}
          </div>
        )}

        {showSettings && (
          <form onSubmit={(e) => { e.preventDefault(); void saveName(); }} className="w-full max-w-sm space-y-2 rounded-card bg-panel p-3" data-testid="assistant-name-form">
            <label className="block text-xs font-medium text-foreground" htmlFor="assistant-name">{t("nameLabel")}</label>
            <div className="flex gap-2">
              <input id="assistant-name" value={nameDraft} maxLength={24} onChange={(e) => setNameDraft(e.target.value)} placeholder={t("namePlaceholder")} className="min-w-0 flex-1 rounded-item bg-input px-2 py-1.5 text-sm" />
              <button type="submit" className="rounded-item bg-foreground px-3 py-1.5 text-sm font-medium text-background">{t("nameSave")}</button>
            </div>
            {nameNote && <p className="text-xs text-muted" role="status">{nameNote}</p>}
          </form>
        )}

        {/* THE JARVIS CORE, with its two readouts on a wide screen. */}
        <div className="flex min-h-[240px] w-full flex-1 items-stretch gap-4">
          {!immersive && (
            <div className="hidden w-44 flex-col justify-center gap-5 lg:flex" data-testid="assistant-readout-left">
              <Readout label={t("hud.time")}><span className="font-mono text-xl tabular-nums text-foreground">{clock ? clock.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }) : "—"}</span></Readout>
              <Readout label={t("hud.date")}>{clock ? clock.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" }) : "—"}</Readout>
              <Readout label={t("hud.state")}><span className="uppercase tracking-wider" style={{ color: ASSISTANT_WARM }} data-testid="assistant-readout-state">{status}</span></Readout>
            </div>
          )}
          <div className="relative min-w-0 flex-1">{!immersive && <JarvisCore drive={drive} />}</div>
          {!immersive && (
            <div className="hidden w-44 flex-col justify-center gap-5 lg:flex" data-testid="assistant-readout-right">
              <Readout label={t("immersive.panels.credits")}><span className="font-mono tabular-nums text-foreground">{credits == null ? "—" : credits.toLocaleString(locale)}</span></Readout>
              <Readout label={t("hud.tier")}>{tierLabel}</Readout>
              <Readout label={t("hud.computer")}><span data-testid="assistant-readout-computer">{computer === undefined ? "—" : computer ? computer.label : t("hud.noComputer")}</span></Readout>
            </div>
          )}
        </div>

        <div className="flex w-full flex-col items-center gap-3">
          <p className="min-h-[1.25rem] text-center text-sm text-muted" role="status" aria-live="polite" data-testid="assistant-status">
            {interim ? `“${interim}”` : status}
          </p>
          <p className="text-center text-xs text-muted">{alwaysOn ? t("alwaysOnHint", { name }) : t("wakeHint", { name })}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={talk} data-testid="assistant-talk" aria-pressed={listeningNow} className={`flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition-colors ${listeningNow ? "bg-button text-button-ink ring-2 ring-foreground" : "bg-button text-button-ink"}`}>
              {listeningNow ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
              {listeningNow ? t("stopTalk") : t("talk")}
            </button>
            <button type="button" onClick={() => void stopAll()} data-testid="assistant-stop" className="flex items-center gap-2 rounded-full bg-panel px-3 py-2 text-sm text-foreground hover:bg-panel-hover">
              <Square className="h-3.5 w-3.5" aria-hidden="true" />{t("stop")}
            </button>
            {speech.supported && (
              <button type="button" onClick={() => setAlwaysOn((v) => !v)} aria-pressed={alwaysOn} data-testid="assistant-always" className={`rounded-full px-3 py-2 text-sm ${alwaysOn ? TOGGLE_ON : TOGGLE_OFF}`}>
                {alwaysOn ? t("alwaysOn") : t("alwaysOff")}
              </button>
            )}
            <button type="button" onClick={() => setGlowOn((v) => !v)} aria-pressed={glowOn} data-testid="assistant-glow-toggle" className={`flex items-center gap-2 rounded-full px-3 py-2 text-sm ${glowOn ? TOGGLE_ON : TOGGLE_OFF}`}>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {glowOn ? t("glow.on") : t("glow.off")}
            </button>
            <button type="button" onClick={() => setHqVoice((v) => !v)} aria-pressed={hqVoice} data-testid="assistant-hqvoice" className={`flex items-center gap-2 rounded-full px-3 py-2 text-sm ${hqVoice ? TOGGLE_ON : TOGGLE_OFF}`}>
              <AudioLines className="h-4 w-4" aria-hidden="true" />
              {hqVoice ? t("voice.hq") : t("voice.basic")}
            </button>
            <button type="button" onClick={toggleHands} aria-pressed={hands.state === "on"} data-testid="assistant-hands" className={`flex items-center gap-2 rounded-full px-3 py-2 text-sm ${hands.state === "on" ? TOGGLE_ON : TOGGLE_OFF}`}>
              <Hand className="h-4 w-4" aria-hidden="true" />
              {hands.state === "loading" ? t("handsLoading") : hands.state === "on" ? t("handsOn") : t("hands")}
            </button>
          </div>
          {hands.state === "on" && <p className="max-w-md text-center text-xs text-muted">{t("handsHint")}</p>}
          {hands.state === "failed" && <p className="text-center text-xs text-danger" role="alert">{t("handsFailed")}</p>}
          {notice && <p className="text-center text-xs text-warning" role="alert" data-testid="assistant-notice">{notice}</p>}
          <form onSubmit={(e) => { e.preventDefault(); const v = typed; setTyped(""); void run(v); }} className="flex w-full max-w-lg gap-2">
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t("typePlaceholder")} data-testid="assistant-input" className="min-w-0 flex-1 rounded-full bg-input px-4 py-2 text-sm" />
            <button type="submit" aria-label={t("send")} data-testid="assistant-send" className="rounded-full bg-panel-hover p-2.5 text-foreground disabled:opacity-40" disabled={!typed.trim()}>
              <Send className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>
      </section>

      {/* THE CONVERSATION */}
      <aside className="flex max-h-[60dvh] min-h-[220px] flex-none flex-col rounded-card bg-panel md:max-h-none md:min-h-0 md:w-80" aria-label={t("historyTitle")}>
        <h2 className="px-3 pt-3 text-xs font-medium uppercase tracking-wide text-muted">{t("historyTitle")}</h2>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 text-sm" data-testid="assistant-history">
          {lines.length === 0 && <p className="text-xs text-muted">{t("emptyHistory")}</p>}
          {lines.map((l) => (
            <p key={l.id} className={l.who === "you" ? "text-muted" : "text-foreground"} data-who={l.who}>
              <span className="me-1 text-xs font-medium">{l.who === "you" ? t("you") : name}:</span>{l.text}
            </p>
          ))}
          {pending && (
            <div className="space-y-2 rounded-item bg-workspace p-2" data-testid="assistant-pending">
              <p className="text-xs font-medium">{t("computer.steps")} — {pending.device.label}</p>
              <ol className="list-decimal ps-4 text-xs text-muted">{pending.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              <div className="flex gap-2">
                <button type="button" onClick={() => void runJob(pending)} data-testid="assistant-confirm" className="rounded-item bg-panel-hover px-3 py-1 text-xs font-medium text-foreground ring-1 ring-foreground">{t("computer.send")}</button>
                <button type="button" onClick={() => { setPending(null); void reply(t("stopped")); }} className="rounded-item bg-panel-hover px-3 py-1 text-xs">{t("computer.cancel")}</button>
              </div>
            </div>
          )}
          {job && <p className="text-xs text-foreground" data-testid="assistant-job">{job.status === "approve" ? t("computer.approve") : job.status === "running" ? t("computer.running") : job.status === "notPicked" ? t("computer.notPicked") : t("computer.waiting")}</p>}
          <div ref={historyEnd} />
        </div>
        <div className="p-3">
          <p className="text-xs font-medium text-foreground">{t("macTitle")}</p>
          <p className="text-xs text-muted">{t("macBody")}</p>
        </div>
      </aside>

      {/* A SOLID BLACK BACKDROP under full screen, below the camera, so the
          dashboard never shows through and the dimmed camera has black behind it. */}
      {immersive && <div className="fixed inset-0 z-[60] bg-background" aria-hidden="true" />}

      {/* THE CAMERA: a corner thumbnail normally; the whole background,
          dimmed, behind the full-screen HUD (the owner's "limited
          hologram": the camera sees you, the HUD sits in front). */}
      <video
        ref={videoRef}
        muted
        playsInline
        className={
          hands.state !== "on"
            ? "hidden"
            : immersive
              ? "pointer-events-none fixed inset-0 z-[65] h-full w-full -scale-x-100 object-cover opacity-30"
              : "pointer-events-none absolute bottom-3 start-3 w-32 -scale-x-100 rounded-item"
        }
      />

      {/* THE PERSON GLOW: an overlay over the full-screen camera, drawn at the
          camera's own resolution (the mirror is handled in the paint), sitting
          just above the dimmed video and below the HUD. */}
      {immersive && glowOn && hands.state === "on" && (
        <canvas ref={glowCanvasRef} aria-hidden="true" data-testid="assistant-glow" className="pointer-events-none fixed inset-0 z-[66] h-full w-full object-cover" />
      )}

      {immersive && (
        <ImmersiveHud
          t={t}
          name={name}
          now={now}
          locale={locale}
          wide={wide}
          credits={credits}
          panels={panels}
          status={status}
          interim={interim}
          lines={lines}
          pending={pending}
          job={job}
          phase={phase}
          listeningNow={listeningNow}
          handsOn={hands.state === "on"}
          drive={drive}
          onDrag={startMouseDrag}
          onTalk={talk}
          onStop={() => void stopAll()}
          onHands={toggleHands}
          onConfirm={() => pending && void runJob(pending)}
          onExit={exitImmersive}
          onSubmit={(v) => void run(v)}
        />
      )}

      {/* THE HAND'S POINTER — above the full-screen HUD. */}
      {pointer && (
        <span
          aria-hidden="true"
          data-testid="assistant-pointer"
          className={`pointer-events-none fixed z-[80] -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-foreground transition-[width,height] duration-100 ${pointer.pressed ? "bg-foreground/80" : "bg-foreground/15"}`}
          style={{ left: `${pointer.p.x * 100}vw`, top: `${pointer.p.y * 100}vh`, width: pointer.pressed ? 14 : 26, height: pointer.pressed ? 14 : 26 }}
        />
      )}
    </div>
  );
}

/** One HUD readout: a small spaced label over its value, with an orange tick. */
function Readout({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="w-0.5 shrink-0 rounded-full opacity-70" style={{ backgroundColor: ASSISTANT_WARM }} aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted">{label}</p>
        <div className="mt-1 truncate text-sm text-foreground">{children}</div>
      </div>
    </div>
  );
}
