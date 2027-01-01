"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { clock, type Ratio } from "@/lib/footage/plan";

/**
 * A VIDEO THAT IS STILL SCENES, PLAYED AS ONE (docs/design/approved/15-Video.png): a clip
 * plays, and a scene that is only drawn so far is shown for its seconds, coming slowly
 * nearer. Its words are over it, where the file will have them (lib/footage/join.ts).
 */
export type PlayerScene = { id: string; title: string; seconds: number; picture: string | null; clip: string | null; words: string; note: string | null };
export type SequencePlayerHandle = { play: () => void; pause: () => void };

const SHAPE: Record<Ratio, string> = { "16:9": "16 / 9", "9:16": "9 / 16", "1:1": "1 / 1", "4:5": "4 / 5" };

export const SequencePlayer = forwardRef<SequencePlayerHandle, { scenes: readonly PlayerScene[]; ratio: Ratio; sound: boolean; /** The chosen scene: going to another begins there. */ at: string | null; onAt: (id: string) => void; label: string }>(function SequencePlayer({ scenes, ratio, sound, at, onAt, label }, ref) {
  const t = useTranslations("dashboard.footage");
  const starts = useMemo(() => scenes.reduce<number[]>((list, s, i) => [...list, i === 0 ? 0 : list[i - 1] + scenes[i - 1].seconds], []), [scenes]);
  const total = scenes.reduce((n, s) => n + s.seconds, 0);
  const [index, setIndex] = useState(() => Math.max(0, scenes.findIndex((s) => s.id === at)));
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const scene = scenes[Math.min(index, scenes.length - 1)];
  const start = starts[Math.min(index, scenes.length - 1)] ?? 0;

  // Chosen from outside, on a card under it: it goes there, and plays on if it was playing.
  useEffect(() => {
    const i = scenes.findIndex((s) => s.id === at);
    if (i >= 0 && i !== index) { setIndex(i); setTime(0); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the choice alone moves it, not its own progress
  }, [at]);

  function next() {
    if (index + 1 < scenes.length) { setIndex(index + 1); setTime(0); onAt(scenes[index + 1].id); } else { setPlaying(false); setIndex(0); setTime(0); onAt(scenes[0].id); }
  }
  // A picture has no clock of its own.
  useEffect(() => {
    if (!playing || !scene || scene.clip) return;
    let frame = 0;
    let last = performance.now();
    let now = time;
    const tick = (ms: number) => {
      now += (ms - last) / 1000;
      last = ms;
      if (now >= scene.seconds) return next();
      setTime(now);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- started when it plays or the scene changes; `time` is where it began
  }, [playing, scene?.id, scene?.clip]);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (playing) void v.play().catch(() => setPlaying(false));
    else v.pause();
  }, [playing, scene?.id, scene?.clip]);
  useImperativeHandle(ref, () => ({ play: () => setPlaying(true), pause: () => setPlaying(false) }));

  function seek(to: number) {
    let i = scenes.length - 1;
    while (i > 0 && starts[i] > to) i--;
    const inside = Math.max(0, Math.min(scenes[i].seconds - 0.05, to - starts[i]));
    if (i !== index) { setIndex(i); onAt(scenes[i].id); }
    setTime(inside);
    if (video.current && i === index) video.current.currentTime = inside;
  }
  if (!scene) return null;
  const now = Math.min(total, start + time);

  return (
    <div className="footage-player" data-testid="footage-player" data-playing={playing} data-scene={scene.id} style={{ aspectRatio: SHAPE[ratio], "--shape": SHAPE[ratio] } as React.CSSProperties}>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {scene.clip ? (
          <video
            key={scene.clip}
            ref={video}
            src={scene.clip}
            poster={scene.picture ?? undefined}
            playsInline
            preload="auto"
            muted={muted || !sound}
            aria-label={`${label}, ${scene.title}`}
            onLoadedMetadata={(e) => { if (time > 0) e.currentTarget.currentTime = time; }}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onEnded={next}
            className="h-full w-full object-cover"
          />
        ) : scene.picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket; next/image would proxy and cache it
          <img src={scene.picture} alt={scene.title} className="h-full w-full object-cover" style={{ transform: `scale(${1 + 0.06 * Math.min(1, time / scene.seconds)})` }} />
        ) : (
          <div className="flex h-full w-full items-center justify-center p-6 text-center text-sm text-muted">{scene.note ?? t("notDrawn")}</div>
        )}
        {scene.words && (scene.clip || scene.picture) && <p dir="auto" className="footage-words" data-testid="footage-words">{scene.words}</p>}
        {scene.note && (scene.clip || scene.picture) && <span className="absolute start-3 top-3 rounded-item bg-background/70 px-2 py-1 text-xs text-foreground" data-testid="footage-note">{scene.note}</span>}
      </div>
      <div className="footage-controls">
        <input type="range" min={0} max={total} step={0.05} value={now} onChange={(e) => seek(Number(e.target.value))} aria-label={t("seek")} aria-valuetext={clock(now)} className="footage-seek" data-testid="footage-seek" />
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setPlaying((v) => !v)} aria-label={playing ? t("pause") : t("play")} data-testid="footage-play" className="footage-press">
            {playing ? <Pause className="h-4 w-4 fill-current" aria-hidden="true" /> : <Play className="h-4 w-4 fill-current rtl:-scale-x-100" aria-hidden="true" />}
          </button>
          <span className="text-xs tabular-nums text-muted" dir="ltr">{`${clock(now)} / ${clock(total)}`}</span>
          {sound && scenes.some((s) => s.clip) && (
            <button type="button" aria-pressed={muted} onClick={() => setMuted((v) => !v)} aria-label={muted ? t("unmute") : t("mute")} className="footage-press ms-auto">
              {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
