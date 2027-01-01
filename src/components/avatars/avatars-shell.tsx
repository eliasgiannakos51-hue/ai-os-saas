"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Download, Mic, Play, Square, UserRound, RectangleHorizontal, Image as ImageIcon, AudioLines } from "lucide-react";
import { ToolShell, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { useCredits } from "@/components/credits/credits-context";
import { ASPECTS, ASPECT_KEYS, BACKDROPS, FPS, LOOKS, MAX_SECONDS, blinkAt, captionAt, drawPresenter, levelsFromSamples, mono, recordingType, type Aspect } from "@/lib/avatars/presenter";
import { MAX_SPEAK_CHARS } from "@/lib/voice/voice-pricing";

/**
 * AVATARS (2026-12-23): a drawn presenter that speaks with a real sound —
 * the person's own recording, an audio file, or the studio voice of
 * api/voice/speak when its key is set — recorded with that sound into a
 * video on this device (lib/avatars/presenter.ts). The device's own voice
 * plays live as a preview: the browser does not hand that sound back, so
 * it cannot go into a file, and the screen says so.
 */
type Voice = "device" | "studio";
type Sound = { buffer: AudioBuffer; levels: number[]; name: string };

export function AvatarsShell({ leading }: { /** The way back to the filmed presenters, on the approved screen (components/audio/audio-stage.tsx). */ leading?: ReactNode } = {}) {
  const t = useTranslations("dashboard.avatars");
  const tNames = useTranslations("dashboard.tools.names");
  const { refresh: refreshCredits } = useCredits();
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [busy, setBusy] = useState(false);
  const [look, setLook] = useState(0);
  const [aspect, setAspect] = useState<Aspect>("wide");
  const [backdrop, setBackdrop] = useState(0);
  const [voice, setVoice] = useState<Voice>("device");
  const [words, setWords] = useState("");
  const [sound, setSound] = useState<Sound | null>(null);
  const [picture, setPicture] = useState<{ img: HTMLImageElement; w: number; h: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [recordingMic, setRecordingMic] = useState(false);
  const [making, setMaking] = useState<number | null>(null);
  const [video, setVideo] = useState<{ url: string; name: string } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const micRef = useRef<MediaRecorder | null>(null);
  const liveMouth = useRef(0);

  const say = (role: ShellTurn["role"], text: string) => setTurns((list) => [...list, { id: `${Date.now()}-${list.length}`, role, text }]);
  const size = ASPECTS[aspect];

  // The still frame whenever the look, format or backdrop changes.
  useEffect(() => {
    if (!open || playing || making !== null) return;
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    drawPresenter(ctx, size.w, size.h, LOOKS[look], BACKDROPS[backdrop], { mouth: 0, blink: 0, seconds: 0, caption: "" }, picture?.img ?? null, picture);
  }, [open, look, aspect, backdrop, picture, playing, making, size.w, size.h]);

  useEffect(() => () => {
    stopRef.current?.();
    window.speechSynthesis?.cancel();
  }, []);

  async function adopt(bytes: ArrayBuffer, name: string) {
    const ac = new AudioContext();
    try {
      const buffer = await ac.decodeAudioData(bytes.slice(0));
      if (buffer.duration > MAX_SECONDS) {
        say("tool", t("errors.tooLong", { max: MAX_SECONDS / 60 }));
        return;
      }
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
      setSound({ buffer, levels: levelsFromSamples(mono(channels), buffer.sampleRate, FPS), name });
      setVideo(null);
      setOpen(true);
      say("tool", t("soundReady", { seconds: Math.round(buffer.duration) }));
    } catch {
      say("tool", t("errors.unreadable"));
    } finally {
      void ac.close();
    }
  }

  function onFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    if (file.type.startsWith("image/")) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        setPicture({ img, w: img.naturalWidth, h: img.naturalHeight });
        setOpen(true);
        say("tool", t("pictureReady"));
      };
      img.onerror = () => say("tool", t("errors.unreadable"));
      img.src = url;
      return;
    }
    say("user", file.name);
    void file.arrayBuffer().then((b) => adopt(b, file.name));
  }

  async function studio(text: string) {
    setBusy(true);
    try {
      const response = await fetch("/api/voice/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { code?: string };
        say("tool", data.code === "not_configured" ? t("errors.studioKey") : data.code === "insufficient_credits" ? t("errors.credits") : data.code === "not_included" || data.code === "out_of_minutes" ? t("errors.studioPlan") : t("errors.failed"));
        return;
      }
      if (Number(response.headers.get("X-Voice-Credits") ?? 0) > 0) refreshCredits();
      await adopt(await response.arrayBuffer(), "voice");
    } catch {
      say("tool", t("errors.failed"));
    } finally {
      setBusy(false);
    }
  }

  /** The device's voice, live: the mouth moves on each word the browser reports. Nothing is saved. */
  function preview(text: string) {
    const synth = window.speechSynthesis;
    if (!synth) {
      say("tool", t("errors.noDeviceVoice"));
      return;
    }
    stopRef.current?.();
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = document.documentElement.lang || "el";
    const started = performance.now();
    let speaking = true;
    u.onboundary = () => {
      liveMouth.current = 1;
    };
    u.onend = u.onerror = () => {
      speaking = false;
    };
    setPlaying(true);
    let raf = 0;
    const tick = () => {
      const c = canvasRef.current;
      const ctx = c?.getContext("2d");
      const seconds = (performance.now() - started) / 1000;
      // Between reported words the mouth keeps moving while the voice is speaking.
      liveMouth.current = speaking ? Math.max(liveMouth.current * 0.82, 0.25 + 0.35 * Math.abs(Math.sin(seconds * 11))) : liveMouth.current * 0.7;
      if (ctx) drawPresenter(ctx, size.w, size.h, LOOKS[look], BACKDROPS[backdrop], { mouth: liveMouth.current, blink: blinkAt(seconds), seconds, caption: speaking ? text.slice(0, 80) : "" }, picture?.img ?? null, picture);
      if (speaking || liveMouth.current > 0.02) raf = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    stopRef.current = () => {
      cancelAnimationFrame(raf);
      synth.cancel();
      setPlaying(false);
    };
    synth.speak(u);
    raf = requestAnimationFrame(tick);
  }

  /** Plays the sound with the presenter; with `record`, also records both into one video file. */
  function run(record: boolean) {
    if (!sound) return;
    stopRef.current?.();
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const ac = new AudioContext();
    const src = ac.createBufferSource();
    src.buffer = sound.buffer;
    const duration = sound.buffer.duration;
    let recorder: MediaRecorder | null = null;
    const chunks: Blob[] = [];
    const type = recordingType((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m));
    if (record) {
      if (!type || typeof c.captureStream !== "function") {
        say("tool", t("errors.noRecorder"));
        void ac.close();
        return;
      }
      const dest = ac.createMediaStreamDestination();
      src.connect(dest);
      const stream = new MediaStream([...c.captureStream(FPS).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      recorder = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 5_000_000 });
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => {
        const url = URL.createObjectURL(new Blob(chunks, { type: type.mime }));
        setVideo({ url, name: `avatar.${type.ext}` });
        setMaking(null);
        say("tool", t("videoReady", { seconds: Math.round(duration) }));
      };
      setMaking(0);
    }
    src.connect(ac.destination);
    let raf = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      if (recorder && recorder.state !== "inactive") recorder.stop();
      else setMaking(null);
      setPlaying(false);
      void ac.close();
    };
    const t0 = ac.currentTime + 0.1;
    const draw = () => {
      const seconds = Math.max(0, ac.currentTime - t0);
      const mouth = sound.levels[Math.min(sound.levels.length - 1, Math.floor(seconds * FPS))] ?? 0;
      drawPresenter(ctx, size.w, size.h, LOOKS[look], BACKDROPS[backdrop], { mouth, blink: blinkAt(seconds), seconds, caption: captionAt(words, seconds, duration) }, picture?.img ?? null, picture);
      if (record) setMaking(Math.min(100, Math.round((seconds / duration) * 100)));
      if (seconds >= duration + 0.25) finish();
      else raf = requestAnimationFrame(draw);
    };
    src.onended = () => setTimeout(finish, 300);
    stopRef.current = finish;
    recorder?.start(1000);
    src.start(t0);
    setPlaying(true);
    raf = requestAnimationFrame(draw);
  }

  async function toggleMic() {
    if (recordingMic) {
      micRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecordingMic(false);
        void new Blob(chunks, { type: rec.mimeType }).arrayBuffer().then((b) => adopt(b, "mic"));
      };
      micRef.current = rec;
      rec.start();
      setRecordingMic(true);
      setOpen(true);
      setTimeout(() => rec.state === "recording" && rec.stop(), MAX_SECONDS * 1000);
    } catch {
      say("tool", t("errors.mic"));
    }
  }

  function send(text: string) {
    const said = text.trim().slice(0, MAX_SPEAK_CHARS);
    if (!said) return;
    say("user", said);
    setWords(said);
    setOpen(true);
    if (voice === "studio") void studio(said);
    else {
      say("tool", t("previewOnly"));
      // The canvas exists only once the panel is open: speak on the next frame.
      requestAnimationFrame(() => preview(said));
    }
  }

  const voiceName = { device: t("voice.device"), studio: t("voice.studio") };
  const options = [
    <button key="look" type="button" onClick={() => setLook((l) => (l + 1) % LOOKS.length)} className={OPTION} data-testid="avatars-look" data-look={look}>
      <UserRound className="h-4 w-4" aria-hidden="true" />
      {t("look", { n: look + 1 })}
    </button>,
    <button key="aspect" type="button" onClick={() => setAspect((a) => ASPECT_KEYS[(ASPECT_KEYS.indexOf(a) + 1) % ASPECT_KEYS.length])} className={OPTION} data-testid="avatars-aspect" data-aspect={aspect}>
      <RectangleHorizontal className="h-4 w-4" aria-hidden="true" />
      {aspect === "wide" ? t("aspect.wide") : aspect === "tall" ? t("aspect.tall") : t("aspect.square")}
    </button>,
    <button key="backdrop" type="button" onClick={() => { setPicture(null); setBackdrop((b) => (b + 1) % BACKDROPS.length); }} className={OPTION} data-testid="avatars-backdrop">
      <ImageIcon className="h-4 w-4" aria-hidden="true" />
      {t("backdrop")}
    </button>,
    <button key="voice" type="button" onClick={() => setVoice((v) => (v === "device" ? "studio" : "device"))} className={OPTION} data-testid="avatars-voice" data-voice={voice}>
      <AudioLines className="h-4 w-4" aria-hidden="true" />
      {voiceName[voice]}
    </button>,
  ];

  const work = open
    ? {
        title: tNames("avatars"),
        actions: video ? (
          <a href={video.url} download={video.name} className={OPTION} data-testid="avatars-download">
            <Download className="h-4 w-4" aria-hidden="true" />
            {video.name.endsWith(".mp4") ? "MP4" : "WebM"}
          </a>
        ) : null,
        body: (
          <div className="space-y-4" data-testid="avatars-work">
            <div className="mx-auto overflow-hidden rounded-card ring-1 ring-border/40" style={{ maxWidth: aspect === "tall" ? 340 : aspect === "square" ? 520 : 760 }}>
              <canvas ref={canvasRef} width={size.w} height={size.h} className="block h-auto w-full" data-testid="avatars-canvas" aria-label={t("canvasLabel")} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void toggleMic()} className={`${OPTION} ${recordingMic ? "ring-1 ring-foreground" : ""}`} data-testid="avatars-mic" disabled={making !== null}>
                {recordingMic ? <Square className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
                {recordingMic ? t("micStop") : t("mic")}
              </button>
              {sound ? (
                <>
                  <button type="button" onClick={() => (playing ? stopRef.current?.() : run(false))} className={OPTION} data-testid="avatars-play" disabled={making !== null}>
                    {playing && making === null ? <Square className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                    {playing && making === null ? t("stop") : t("play")}
                  </button>
                  <button type="button" onClick={() => run(true)} className={OPTION} data-testid="avatars-make" disabled={making !== null || playing}>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {t("make")}
                  </button>
                </>
              ) : null}
            </div>
            {making !== null ? (
              <div className="space-y-1" data-testid="avatars-progress">
                <div className="h-1.5 overflow-hidden rounded-full bg-border/30">
                  <div className="h-full bg-foreground transition-[width]" style={{ width: `${making}%` }} />
                </div>
                <p className="text-[11px] text-muted">{t("making", { percent: making })}</p>
              </div>
            ) : null}
            {video ? <video src={video.url} controls className="w-full rounded-card" data-testid="avatars-video" /> : null}
            <p className="text-[11px] text-muted">{t("honest")}</p>
          </div>
        ),
      }
    : null;

  return (
    <ToolShell
      name={tNames("avatars")}
      help={leading}
      turns={turns}
      placeholder={voice === "studio" ? t("placeholderStudio") : t("placeholder")}
      sending={busy}
      onSend={send}
      onStop={() => stopRef.current?.()}
      options={options}
      attach={{ accept: "audio/*,.wav,.mp3,.m4a,.ogg,.webm,image/*", label: t("attach"), onFiles }}
      empty={{
        heading: t("empty.heading"),
        why: t("empty.why"),
        examples: [
          { key: "product", label: t("empty.examples.product") },
          { key: "lesson", label: t("empty.examples.lesson") },
          { key: "welcome", label: t("empty.examples.welcome") },
        ],
      }}
      footer={<p className="mt-1.5 text-[11px] text-muted">{voice === "studio" ? t("studioCost") : t("free")}</p>}
      work={work}
      onCloseWork={() => {
        stopRef.current?.();
        setOpen(false);
      }}
    />
  );
}
