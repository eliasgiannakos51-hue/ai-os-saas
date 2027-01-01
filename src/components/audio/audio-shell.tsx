"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Download, Music, Mic, Sparkles, Wand2, Play, Square } from "lucide-react";
import { ToolShell, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { WorkController, stopWork } from "@/lib/work/client";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { AUDIO_MODEL, MELODIC, composeMessage, composeSystemPrompt, scoreSeconds, type Score } from "@/lib/audio/score";
import { SAMPLE_RATE, cleanRecording, peaksOf, renderScore, wavBytes, withoutCentre } from "@/lib/audio/render";

type Mode = "music" | "effect" | "speech" | "clean";
type Result = { title: string; url: string; seconds: number; note: string; name: string; peaks: number[] };


/**
 * AUDIO (2026-12-19, the owner's list of 510 and «δρόμος χωρίς κλειδί»).
 * Four kinds of work, all without an audio provider:
 *
 *  - Music and Effect: the words go to api/audio/compose, a score comes
 *    back (lib/audio/score.ts), and this page renders it to a WAV
 *    (lib/audio/render.ts) — played here, downloaded as a file, changed
 *    in words with the next message.
 *  - Read aloud: the device's own voices (speechSynthesis), free; the
 *    browser does not hand the sound back as a file, and the screen says so.
 *  - Clean a recording: the file never leaves the device; filtered, gated,
 *    normalised, or the centre cancelled for karaoke.
 */
export function AudioShell({ leading }: { /** The way back to the voices, on the approved screen (components/audio/audio-stage.tsx). */ leading?: ReactNode } = {}) {
  const t = useTranslations("dashboard.audio");
  const tNames = useTranslations("dashboard.tools.names");
  const locale = useLocale();
  const { accountCreditPriceEur, planSlug, refresh: refreshCredits } = useCredits();
  const [mode, setMode] = useState<Mode>("music");
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [running, setRunning] = useState(false);
  const [length, setLength] = useState(0);
  const [score, setScore] = useState<Score | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceName, setVoiceName] = useState("");
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [recording, setRecording] = useState<{ name: string; bytes: ArrayBuffer } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Every key written out, so the message slicer can see which ones this screen needs.
  const modeName: Record<Mode, string> = { music: t("mode.music"), effect: t("mode.effect"), speech: t("mode.speech"), clean: t("mode.clean") };
  const placeholder: Record<Mode, string> = { music: t("placeholder.music"), effect: t("placeholder.effect"), speech: t("placeholder.speech"), clean: t("placeholder.clean") };
  const instrumentName: Record<string, string> = {
    piano: t("instrument.piano"), strings: t("instrument.strings"), pad: t("instrument.pad"), bass: t("instrument.bass"),
    pluck: t("instrument.pluck"), lead: t("instrument.lead"), bell: t("instrument.bell"), organ: t("instrument.organ"),
    kick: t("instrument.kick"), snare: t("instrument.snare"), hat: t("instrument.hat"), clap: t("instrument.clap"),
  };

  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);
  useEffect(() => () => {
    if (result) URL.revokeObjectURL(result.url);
  }, [result]);

  const say = (role: "user" | "tool", text: string) => setTurns((list) => [...list, { id: `${role}${list.length}`, role, text }]);

  function keep(channels: Float32Array[], sampleRate: number, title: string, note: string) {
    const blob = new Blob([wavBytes(channels, sampleRate)], { type: "audio/wav" });
    setResult({ title, url: URL.createObjectURL(blob), seconds: channels[0].length / sampleRate, note, name: `${title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "audio"}.wav`, peaks: peaksOf(channels) });
  }

  async function compose(text: string) {
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    const revising = score && score.kind === mode ? score : null;
    try {
      const response = await fetch("/api/audio/compose", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ said: mode === "effect" && !revising ? `${t("effectPrefix")} ${text}` : text, score: revising, locale }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; score?: Score } | null;
      if (!response.ok || !data?.ok || !data.score) {
        const code = data?.code ?? "";
        say("tool", code === "insufficient_credits" ? t("errors.credits") : code === "stopped" ? t("errors.stopped") : response.status === 429 ? t("errors.busy") : t("errors.failed"));
        return;
      }
      setScore(data.score);
      const channels = await renderScore(data.score);
      keep(channels, SAMPLE_RATE, data.score.title, data.score.kind === "music" ? t("made.music", { instruments: [...new Set(data.score.tracks.map((x) => instrumentName[x.instrument]))].join(", "), bpm: data.score.bpm }) : t("made.effect"));
      say("tool", data.score.reply || t("done", { seconds: Math.round(scoreSeconds(data.score)) }));
    } catch {
      say("tool", controller.signal.aborted ? t("errors.stopped") : t("errors.failed"));
    } finally {
      setRunning(false);
      abortRef.current = null;
      void refreshCredits();
    }
  }

  function speak(text: string) {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth) {
      say("tool", t("speech.unsupported"));
      return;
    }
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voice = voices.find((v) => v.name === voiceName);
    if (voice) u.voice = voice;
    else u.lang = locale;
    u.onend = () => setSpeaking(null);
    setSpeaking(text);
    synth.speak(u);
    say("tool", t("speech.reading"));
  }

  async function processRecording(kind: "clean" | "karaoke", file: { name: string; bytes: ArrayBuffer }) {
    setRunning(true);
    try {
      const base = file.name.replace(/\.[^.]+$/, "");
      if (kind === "clean") {
        const out = await cleanRecording(file.bytes);
        keep(out.channels, out.sampleRate, `${base} ${t("clean.suffix")}`, t("clean.note", { share: Math.round(out.gatedShare * 100) }));
        say("tool", t("clean.done", { seconds: Math.round(out.seconds) }));
      } else {
        const out = await withoutCentre(file.bytes);
        if (!out) {
          say("tool", t("clean.mono"));
          return;
        }
        keep(out.channels, out.sampleRate, `${base} ${t("clean.karaokeSuffix")}`, t("clean.karaokeNote"));
        say("tool", t("clean.karaokeDone"));
      }
    } catch {
      say("tool", t("clean.unreadable"));
    } finally {
      setRunning(false);
    }
  }

  function send(text: string) {
    const said = text.trim();
    if (!said || running) return;
    say("user", said);
    if (mode === "speech") return speak(said);
    if (mode === "clean") {
      if (!recording) return say("tool", t("clean.attachFirst"));
      return void processRecording(/karaoke|φωνή|voice|vocal/i.test(said) ? "karaoke" : "clean", recording);
    }
    void compose(said);
  }

  const estimate = useMemo(
    () => estimateForAction("audioCompose", { model: AUDIO_MODEL, inputChars: composeSystemPrompt("en").length + composeMessage("x".repeat(length), score).length, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined),
    [length, score, planSlug, accountCreditPriceEur]
  );

  const modes: { key: Mode; icon: React.ReactNode }[] = [
    { key: "music", icon: <Music className="h-3.5 w-3.5" aria-hidden="true" /> },
    { key: "effect", icon: <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> },
    { key: "speech", icon: <Mic className="h-3.5 w-3.5" aria-hidden="true" /> },
    { key: "clean", icon: <Wand2 className="h-3.5 w-3.5" aria-hidden="true" /> },
  ];

  const work = result || mode === "speech" || recording
    ? {
        title: result?.title ?? modeName[mode],
        actions: result ? (
          <a href={result.url} download={result.name} data-testid="audio-download" className={OPTION}>
            <Download className="h-4 w-4" aria-hidden="true" />
            WAV
          </a>
        ) : null,
        body: (
          <div className="space-y-4" data-testid="audio-work">
            {result ? (
              <div className="space-y-2">
                <svg viewBox="0 0 96 40" preserveAspectRatio="none" className="h-24 w-full text-foreground" aria-hidden="true" data-testid="audio-shape">
                  {result.peaks.map((p, i) => {
                    const h = Math.max(0.6, p * 38);
                    return <rect key={i} x={i + 0.15} y={20 - h / 2} width={0.7} height={h} rx={0.3} fill="currentColor" opacity={0.35 + p * 0.65} />;
                  })}
                </svg>
                <audio controls src={result.url} className="w-full [color-scheme:dark]" data-testid="audio-player" />
                <p className="text-xs text-muted">
                  {t("length", { seconds: Math.round(result.seconds) })} · {result.note}
                </p>
                {mode === "music" || mode === "effect" ? <p className="text-xs text-muted">{t("changeHint")}</p> : null}
              </div>
            ) : null}
            {mode === "speech" ? (
              <div className="space-y-2" data-testid="audio-speech">
                <label className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  {t("speech.voice")}
                  <select value={voiceName} onChange={(e) => setVoiceName(e.target.value)} className="min-h-[44px] rounded-item bg-panel-hover px-2 text-xs text-foreground" data-testid="audio-voice">
                    <option value="">{t("speech.auto")}</option>
                    {voices.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </label>
                {speaking ? (
                  <button type="button" onClick={() => { window.speechSynthesis?.cancel(); setSpeaking(null); }} className={OPTION} data-testid="audio-speech-stop">
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("speech.stop")}
                  </button>
                ) : null}
                <p className="text-xs text-muted">{t("speech.noFile")}</p>
              </div>
            ) : null}
            {mode === "clean" && recording ? (
              <div className="flex flex-wrap gap-2" data-testid="audio-clean">
                <button type="button" disabled={running} onClick={() => void processRecording("clean", recording)} className={OPTION}>
                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("clean.run")}
                </button>
                <button type="button" disabled={running} onClick={() => void processRecording("karaoke", recording)} className={OPTION} data-testid="audio-karaoke">
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("clean.karaoke")}
                </button>
                <p className="w-full text-xs text-muted">{t("clean.how")}</p>
              </div>
            ) : null}
          </div>
        ),
      }
    : null;

  return (
    <ToolShell
      name={tNames("audio")}
      help={leading}
      turns={turns}
      placeholder={placeholder[mode]}
      sending={running}
      onSend={send}
      onStop={() => stopWork(abortRef.current)}
      onLengthChange={setLength}
      options={modes.map((m) => (
        <button key={m.key} type="button" aria-pressed={mode === m.key} onClick={() => setMode(m.key)} data-testid="audio-mode" data-mode={m.key} className={`${OPTION} ${mode === m.key ? "ring-1 ring-foreground" : ""}`}>
          {m.icon}
          {modeName[m.key]}
        </button>
      ))}
      attach={
        mode === "clean"
          ? {
              accept: "audio/*,.wav,.mp3,.m4a,.ogg,.flac,.webm",
              label: t("clean.attach"),
              onFiles: (files) => {
                const file = files[0];
                if (!file) return;
                void file.arrayBuffer().then((bytes) => {
                  setRecording({ name: file.name, bytes });
                  say("user", file.name);
                  void processRecording("clean", { name: file.name, bytes });
                });
              },
            }
          : undefined
      }
      empty={{
        heading: t("empty.heading"),
        why: t("empty.why", { instruments: MELODIC.length }),
        examples: [
          { key: "calm", label: t("empty.examples.calm") },
          { key: "door", label: t("empty.examples.door") },
          { key: "game", label: t("empty.examples.game") },
        ],
      }}
      footer={(mode === "music" || mode === "effect") && !running && length > 0 ? <CostEstimateHint credits={estimate.estimatedCredits} /> : mode === "speech" || mode === "clean" ? <p className="mt-1.5 text-[11px] text-muted">{t("free")}</p> : null}
      work={work}
      onCloseWork={() => setResult(null)}
    />
  );
}
