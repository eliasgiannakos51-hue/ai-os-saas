"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Clapperboard, Download, FolderOpen, Music, Pause, Play, Plus, Loader2 } from "lucide-react";
import { OPTION } from "@/components/shell/tool-shell";
import { recordingType } from "@/lib/video/render";
import {
  detectBeats, CLIP_COLORS, energyEnvelope, planEdit, STYLE_NAMES, styleOf,
  type Beat, type EditPlan, type StyleName,
} from "@/lib/editing/cine";
import { drawCineFrame, type Source } from "@/lib/editing/cine-draw";
import { mediaKind, pickMedia } from "@/lib/assistant/media";

type Clip = { id: string; url: string; el: HTMLVideoElement | HTMLImageElement; duration: number; name: string; still: boolean; w: number; h: number };
const MAX_SECONDS = 45;
/** Seconds a single photo holds before the next cut, when the beat does not say sooner. */
const STILL_SECONDS = 2.6;

/**
 * AUTO EDIT — the «Iron Man edit» in the Editing tool (the owner, 2026-12-30).
 * You add a few clips and, if you like, a music track; it cuts them to the
 * beat, grades them and drops in a title, and you watch it on a timeline and
 * download it. Everything happens on the device: the clips are never
 * uploaded. The decisions are lib/editing/cine.ts, the drawing cine-draw.ts.
 */
export function CineEditor({ onSay, startFromComputer = false }: { onSay: (text: string) => void; startFromComputer?: boolean }) {
  const t = useTranslations("dashboard.editing.cine");
  const STYLE_LABELS: Record<StyleName, string> = { tech: t("styles.tech"), cinematic: t("styles.cinematic"), energetic: t("styles.energetic"), clean: t("styles.clean") };
  const [clips, setClips] = useState<Clip[]>([]);
  const [music, setMusic] = useState<{ url: string; name: string; duration: number; beats: Beat[] } | null>(null);
  const [style, setStyle] = useState<StyleName>("tech");
  const [title, setTitle] = useState("");
  const [plan, setPlan] = useState<EditPlan | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [outUrl, setOutUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  // An <audio> element can be the source of only ONE MediaElementSourceNode,
  // ever — so the render graph is built once and reused, or a second render
  // with music throws InvalidStateError and nothing comes out.
  const audioGraphRef = useRef<{ ac: AudioContext; dest: MediaStreamAudioDestinationNode } | null>(null);
  const clipsRef = useRef<Clip[]>([]);
  clipsRef.current = clips;
  const planRef = useRef<EditPlan | null>(null);
  const timeRef = useRef(0);
  const playingRef = useRef(false);

  // Build the plan whenever the material or the look changes.
  useEffect(() => {
    if (clips.length === 0) { setPlan(null); planRef.current = null; return; }
    const st = styleOf(style);
    const seconds = music ? Math.min(MAX_SECONDS, music.duration) : Math.min(MAX_SECONDS, Math.max(6, clips.reduce((s, c) => s + c.duration, 0)));
    const next = planEdit({
      clips: clips.map((c) => ({ duration: c.duration, still: c.still })),
      beatsDetailed: music?.beats,
      seconds,
      style: st,
      titles: title.trim() ? [{ text: title.trim() }] : [],
    });
    setPlan(next);
    planRef.current = next;
  }, [clips, music, style, title]);

  // The draw loop: all clips play muted and looping; we paint whichever the
  // plan shows at the current time, styled.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (ms: number) => {
      raf = requestAnimationFrame(loop);
      const dt = (ms - last) / 1000;
      last = ms;
      const p = planRef.current;
      const canvas = canvasRef.current;
      if (!p || !canvas) return;
      if (playingRef.current) {
        let nt = timeRef.current + dt;
        if (nt >= p.seconds) { nt = 0; restartMusic(); }
        timeRef.current = nt;
        setTime(nt);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const sources: Source[] = clipsRef.current.map((c) => ({ el: c.el, w: c.w, h: c.h, still: c.still }));
      drawCineFrame(ctx, p, timeRef.current, sources, canvas.width, canvas.height, Math.floor(ms / 33));
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const restartMusic = () => { const a = audioRef.current; if (a) { a.currentTime = 0; if (playingRef.current) void a.play().catch(() => {}); } };

  const makeClip = async (file: File, idx: number): Promise<Clip | null> => {
    const kind = mediaKind(file.name) ?? (file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "image" : null);
    if (!kind) return null;
    const url = URL.createObjectURL(file);
    const base = { id: `${Date.now()}-${idx}`, url, name: file.name };
    if (kind === "image") {
      const el = document.createElement("img");
      el.src = url; el.decoding = "async";
      const ok = await new Promise<boolean>((resolve) => { el.onload = () => resolve(true); el.onerror = () => resolve(false); });
      if (!ok || !el.naturalWidth) { URL.revokeObjectURL(url); return null; }
      return { ...base, el, duration: STILL_SECONDS, still: true, w: el.naturalWidth, h: el.naturalHeight };
    }
    const el = document.createElement("video");
    el.src = url; el.muted = true; el.loop = true; el.playsInline = true; el.crossOrigin = "anonymous";
    const duration = await new Promise<number>((resolve) => {
      el.onloadedmetadata = () => resolve(Number.isFinite(el.duration) ? el.duration : 3);
      el.onerror = () => resolve(0);
    });
    if (duration <= 0) { URL.revokeObjectURL(url); return null; }
    await el.play().catch(() => {});
    return { ...base, el, duration, still: false, w: el.videoWidth, h: el.videoHeight };
  };

  const addClips = useCallback(async (files: FileList) => {
    const added: Clip[] = [];
    for (const file of Array.from(files).slice(0, 8)) {
      const clip = await makeClip(file, added.length);
      if (clip) added.push(clip);
    }
    if (added.length) { setClips((c) => [...c, ...added]); onSay(t("added", { n: added.length })); }
  }, [onSay, t]);

  // FROM A FOLDER ON THE COMPUTER (the owner, 2026-12-30). The person picks a
  // folder; the browser reads it HERE, on the device — nothing is uploaded —
  // and only photos and clips are taken (lib/assistant/media.ts drops every
  // script, app, archive and document by name before a file is ever opened).
  const addFolder = useCallback(async (files: FileList) => {
    const all = Array.from(files);
    const pick = pickMedia(all.map((f) => f.name));
    const order = new Map(pick.media.map((m, i) => [m.name.toLowerCase(), i]));
    const chosen = all
      .filter((f) => order.has((f.name.split(/[\\/]/).pop() ?? f.name).toLowerCase()))
      .sort((a, b) => (order.get((a.name.split(/[\\/]/).pop() ?? a.name).toLowerCase()) ?? 0) - (order.get((b.name.split(/[\\/]/).pop() ?? b.name).toLowerCase()) ?? 0));
    const added: Clip[] = [];
    for (const file of chosen) {
      const clip = await makeClip(file, added.length);
      if (clip) added.push(clip);
    }
    if (!added.length) { onSay(t("noMedia")); return; }
    setClips((c) => [...c, ...added]);
    onSay(pick.dropped > 0 ? t("foundAndDropped", { n: added.length, dropped: pick.dropped }) : t("found", { n: added.length }));
  }, [onSay, t]);

  const addMusic = useCallback(async (file: File) => {
    const url = URL.createObjectURL(file);
    try {
      const buf = await file.arrayBuffer();
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ac = new Ctx();
      const audio = await ac.decodeAudioData(buf.slice(0));
      const hop = 0.05;
      const env = energyEnvelope(audio.getChannelData(0), audio.sampleRate, hop);
      const beats = detectBeats(env, hop);
      await ac.close();
      setMusic({ url, name: file.name, duration: audio.duration, beats });
      if (audioRef.current) { audioRef.current.src = url; }
      onSay(t("music", { n: beats.length }));
    } catch {
      setMusic({ url, name: file.name, duration: 20, beats: [] });
      onSay(t("musicPlain"));
    }
  }, [onSay, t]);

  const togglePlay = () => {
    const next = !playingRef.current;
    playingRef.current = next; setPlaying(next);
    const a = audioRef.current;
    if (a) { if (next) { a.currentTime = timeRef.current; void a.play().catch(() => {}); } else a.pause(); }
  };
  const seek = (toSeconds: number) => {
    timeRef.current = Math.max(0, Math.min(planRef.current?.seconds ?? 0, toSeconds));
    setTime(timeRef.current);
    if (audioRef.current) audioRef.current.currentTime = timeRef.current;
  };

  // RENDER: record the canvas (with the music) from the start to the end.
  const render = useCallback(async () => {
    const p = planRef.current, canvas = canvasRef.current;
    const type = recordingType();
    if (!p || !canvas || !type) { onSay(t("cannotRender")); return; }
    setRendering(true); setOutUrl(null);
    playingRef.current = false; setPlaying(false);
    try {
      const stream = canvas.captureStream(30) as MediaStream;
      if (music && audioRef.current) {
        if (!audioGraphRef.current) {
          const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ac = new Ctx();
          const src = ac.createMediaElementSource(audioRef.current);
          const dest = ac.createMediaStreamDestination();
          src.connect(dest); src.connect(ac.destination);
          audioGraphRef.current = { ac, dest };
        }
        const g = audioGraphRef.current;
        if (g.ac.state === "suspended") await g.ac.resume().catch(() => {});
        for (const track of g.dest.stream.getAudioTracks()) stream.addTrack(track);
      }
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream, { mimeType: type.mime, videoBitsPerSecond: 8_000_000 });
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise<void>((resolve) => { rec.onstop = () => resolve(); });
      timeRef.current = 0; setTime(0);
      if (audioRef.current) { audioRef.current.currentTime = 0; void audioRef.current.play().catch(() => {}); }
      rec.start();
      playingRef.current = true; setPlaying(true);
      await new Promise<void>((resolve) => {
        const check = () => { if (timeRef.current >= p.seconds - 0.05) resolve(); else requestAnimationFrame(check); };
        requestAnimationFrame(check);
      });
      playingRef.current = false; setPlaying(false);
      if (audioRef.current) audioRef.current.pause();
      rec.stop();
      await done;
      const blob = new Blob(chunks, { type: type.mime });
      setOutUrl(URL.createObjectURL(blob));
      onSay(t("rendered"));
    } catch {
      onSay(t("renderFailed"));
    } finally {
      setRendering(false);
    }
  }, [music, onSay, t]);

  useEffect(() => () => { for (const c of clipsRef.current) URL.revokeObjectURL(c.url); void audioGraphRef.current?.ac.close().catch(() => {}); }, []);

  const seconds = plan?.seconds ?? 0;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col gap-3" data-testid="cine-editor">
      {clips.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <Clapperboard className="h-12 w-12 text-muted" aria-hidden="true" />
          <p className="max-w-sm text-sm text-muted">{startFromComputer ? t("fromComputer") : t("intro")}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {startFromComputer && (
              <label className="flex cursor-pointer items-center gap-2 rounded-full bg-foreground px-4 py-1.5 text-xs font-medium text-background" data-testid="cine-pick-folder">
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />{t("pickFolder")}
                <input type="file" multiple accept="video/*,image/*" ref={(el) => { if (el) el.setAttribute("webkitdirectory", ""); }} className="sr-only" onChange={(e) => { if (e.target.files?.length) void addFolder(e.target.files); e.target.value = ""; }} />
              </label>
            )}
            <label className={`${OPTION} cursor-pointer`} data-testid="cine-add">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />{t("addClips")}
              <input type="file" accept="video/*,image/*" multiple className="sr-only" onChange={(e) => { if (e.target.files?.length) void addClips(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
        </div>
      ) : (
        <>
          {/* PREVIEW */}
          <div className="relative mx-auto aspect-video w-full max-w-2xl overflow-hidden rounded-card bg-background">
            <canvas ref={canvasRef} width={1280} height={720} className="h-full w-full" data-testid="cine-canvas" />
            <button type="button" onClick={togglePlay} data-testid="cine-play" aria-label={playing ? t("pause") : t("play")} className="absolute inset-0 flex items-center justify-center">
              <span className="rounded-full bg-background/70 p-3 text-foreground opacity-0 transition-opacity hover:opacity-100">
                {playing ? <Pause className="h-6 w-6" aria-hidden="true" /> : <Play className="h-6 w-6" aria-hidden="true" />}
              </span>
            </button>
          </div>

          {/* TIMELINE */}
          <div className="w-full max-w-2xl self-center">
            <div
              className="relative h-12 w-full cursor-pointer overflow-hidden rounded-item bg-panel"
              data-testid="cine-timeline"
              onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * seconds); }}
            >
              {plan?.segments.map((seg, i) => {
                const left = plan.segments.slice(0, i).reduce((s, x) => s + x.len, 0) / seconds;
                return <span key={i} className="absolute top-0 h-6" style={{ left: `${left * 100}%`, width: `${(seg.len / seconds) * 100}%`, background: CLIP_COLORS[seg.clip % CLIP_COLORS.length], opacity: seg.strong ? 1 : 0.55}} aria-hidden="true" />;
              })}
              {plan?.titles.map((card, i) => (
                <span key={`t${i}`} className="absolute bottom-0 flex h-6 items-center px-1 text-[9px] text-foreground" style={{ left: `${(card.at / seconds) * 100}%` }} aria-hidden="true">▶ {card.text}</span>
              ))}
              <span className="absolute top-0 h-full w-0.5 bg-foreground" style={{ left: `${(time / seconds) * 100}%` }} data-testid="cine-playhead" aria-hidden="true" />
            </div>
            <p className="mt-1 text-center text-[11px] tabular-nums text-muted">{time.toFixed(1)} / {seconds.toFixed(1)} s · {plan?.segments.length ?? 0} {t("cuts")}</p>
          </div>

          {/* CONTROLS */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={togglePlay} data-testid="cine-playpause" className={OPTION}>
              {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
              {playing ? t("pause") : t("play")}
            </button>
            <div className="flex gap-1" role="group" aria-label={t("styleLabel")}>
              {STYLE_NAMES.map((s) => (
                <button key={s} type="button" onClick={() => setStyle(s)} aria-pressed={style === s} data-testid={`cine-style-${s}`} className={`rounded-full px-3 py-1.5 text-xs ${style === s ? "bg-foreground text-background" : "bg-panel text-muted hover:bg-panel-hover"}`}>{STYLE_LABELS[s]}</button>
              ))}
            </div>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("titlePlaceholder")} data-testid="cine-title" maxLength={24} className="w-32 rounded-full bg-input px-3 py-1.5 text-xs" />
            <label className={`${OPTION} cursor-pointer`} data-testid="cine-add-more">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />{t("addMore")}
              <input type="file" accept="video/*,image/*" multiple className="sr-only" onChange={(e) => { if (e.target.files?.length) void addClips(e.target.files); e.target.value = ""; }} />
            </label>
            <label className={`${OPTION} cursor-pointer`} data-testid="cine-add-music">
              <Music className="h-3.5 w-3.5" aria-hidden="true" />{music ? t("musicOn") : t("addMusic")}
              <input type="file" accept="audio/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addMusic(f); e.target.value = ""; }} />
            </label>
            <button type="button" onClick={() => void render()} disabled={rendering} data-testid="cine-render" className="flex items-center gap-2 rounded-full bg-foreground px-4 py-1.5 text-xs font-medium text-background disabled:opacity-50">
              {rendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Download className="h-3.5 w-3.5" aria-hidden="true" />}
              {rendering ? t("rendering") : t("render")}
            </button>
            {outUrl && (
              <a href={outUrl} download={`edit.${recordingType()?.ext ?? "webm"}`} data-testid="cine-download" className="flex items-center gap-2 rounded-full bg-panel-hover px-4 py-1.5 text-xs font-medium text-foreground ring-1 ring-foreground">
                <Download className="h-3.5 w-3.5" aria-hidden="true" />{t("download")}
              </a>
            )}
          </div>
          <audio ref={audioRef} className="hidden" />
        </>
      )}
    </div>
  );
}
