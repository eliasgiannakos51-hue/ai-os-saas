"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { drawCut, frameFor, type Picture } from "@/lib/editing/cut-draw";
import { duckAt, laidSubs, layout, shotAt, sourceTime, spokenRanges, totalOf, type Cut, type Laid, type Media } from "@/lib/editing/cut-plan";

/**
 * THE FAST PREVIEW (docs/design/approved/17-Editing.png): the montage played from the
 * person's own files, drawn by the same function as the finished one
 * (lib/editing/cut-draw.ts). The browser's own players decode, one for each file; where one
 * is still looking for its second, the clock waits for it instead of running ahead.
 */
export type CutPlayerHandle = { seek: (t: number) => void; toggle: () => void; pause: () => void };
/** Enough to judge a montage by, and light enough for a phone. */
const PREVIEW = "720p";
/** How many of the person's videos are open at once: a phone allows a few. */
const OPEN = 4;

export const CutPlayer = forwardRef<CutPlayerHandle, { cut: Cut; media: readonly Media[]; url: (id: string) => string | null; label: string; onNow: (t: number) => void; onPlaying: (on: boolean) => void }>(function CutPlayer({ cut, media, url, label, onNow, onPlaying }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const pictures = useRef(new Map<string, HTMLImageElement>());
  const sounds = useRef(new Map<string, HTMLAudioElement>());
  const at = useRef(0);
  const playing = useRef(false);
  const told = useRef(0);
  const made = useMemo(() => ({ laid: layout(cut), subs: laidSubs(cut), ranges: spokenRanges(cut), total: totalOf(cut), ...frameFor(cut.ratio, PREVIEW) }), [cut]);
  const now = useRef({ cut, media, url, made });
  now.current = { cut, media, url, made };

  function videoFor(id: string): HTMLVideoElement | null {
    const have = videos.current.get(id);
    if (have) { videos.current.delete(id); videos.current.set(id, have); return have; }
    const src = now.current.url(id);
    if (!src) return null;
    while (videos.current.size >= OPEN) { const [old, v] = videos.current.entries().next().value!; v.pause(); v.removeAttribute("src"); v.load(); videos.current.delete(old); }
    const v = document.createElement("video");
    v.src = src;
    v.preload = "auto";
    v.playsInline = true;
    for (const e of ["seeked", "loadeddata"]) v.addEventListener(e, () => { if (!playing.current) paint(); });
    videos.current.set(id, v);
    return v;
  }
  function pictureFor(l: Laid | null): Picture | null {
    if (!l) return null;
    const m = now.current.media.find((x) => x.id === l.shot.media);
    if (m?.kind === "photo") {
      let p = pictures.current.get(m.id);
      const src = now.current.url(m.id);
      if (!p && src) { p = new Image(); p.src = src; p.onload = () => paint(); pictures.current.set(m.id, p); }
      return p?.complete && p.naturalWidth > 0 ? { source: p, width: p.naturalWidth, height: p.naturalHeight } : null;
    }
    const v = videos.current.get(l.shot.media);
    return v && v.readyState >= 2 ? { source: v, width: v.videoWidth, height: v.videoHeight } : null;
  }
  function paint() {
    const c = canvas.current, { cut, made } = now.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const l = shotAt(made.laid, at.current), picture = pictureFor(l);
    // While the next second is looked for, the last one stays: black would be a flicker that is not in the file.
    if (l && !picture && c.dataset.drawn === "true") return;
    drawCut(ctx, made.width, made.height, cut, l, at.current, picture, made.subs);
    c.dataset.drawn = "true";
  }
  /** Every player where it should be for this moment. False while the picture of it is not there yet. */
  function sync(): boolean {
    const { cut, made, media } = now.current;
    const t = at.current, on = playing.current;
    const l = shotAt(made.laid, t);
    let ready = true;
    const mine = l && media.find((m) => m.id === l.shot.media)?.kind === "video" ? videoFor(l.shot.media) : null;
    for (const v of videos.current.values()) if (v !== mine && !v.paused) v.pause();
    if (l && mine) {
      const want = sourceTime(l, t);
      mine.playbackRate = l.shot.speed;
      mine.volume = Math.min(1, l.shot.volume);
      mine.muted = l.shot.volume === 0;
      if (Math.abs(mine.currentTime - want) > (on ? 0.3 : 0.02) && !mine.seeking) mine.currentTime = want;
      if (on && mine.paused) void mine.play().catch(() => {});
      if (!on && !mine.paused) mine.pause();
      ready = !mine.seeking && mine.readyState >= 2;
      // The one after it is got ready: another file is at its place before its turn comes.
      const next = made.laid[made.laid.indexOf(l) + 1];
      if (on && next && next.shot.media !== l.shot.media && l.at + l.seconds - t < 1.5 && media.find((m) => m.id === next.shot.media)?.kind === "video") { const v = videoFor(next.shot.media); if (v && v.paused && !v.seeking && Math.abs(v.currentTime - next.shot.from) > 0.05) v.currentTime = next.shot.from; }
    }
    for (const [id, a] of sounds.current) if (!cut.sounds.some((s) => s.id === id)) { a.pause(); sounds.current.delete(id); }
    for (const s of cut.sounds) {
      let a = sounds.current.get(s.id);
      if (!a) { const src = now.current.url(s.media); if (!src) continue; a = new Audio(src); a.preload = "auto"; sounds.current.set(s.id, a); }
      const turn = s.to - s.from, gone = t - s.at;
      const heard = on && gone >= 0 && (s.role === "music" ? t < made.total : gone < turn);
      if (!heard) { if (!a.paused) a.pause(); continue; }
      const want = s.from + (s.role === "music" ? gone % turn : gone);
      if (Math.abs(a.currentTime - want) > 0.3) a.currentTime = want;
      const level = s.role === "music" ? (s.duck ? duckAt(made.ranges, t) : 1) * Math.min(1, Math.max(0, (made.total - t) / 1.5)) : 1;
      a.volume = Math.min(1, Math.max(0, s.volume * level));
      if (a.paused) void a.play().catch(() => {});
    }
    return ready;
  }
  const tell = (force = false) => { const ms = performance.now(); if (force || ms - told.current > 90) { told.current = ms; onNow(at.current); } };
  function set(on: boolean) { if (playing.current === on) return; playing.current = on; onPlaying(on); sync(); }
  function seek(t: number) { at.current = Math.min(Math.max(0, t), Math.max(0, now.current.made.total - 0.001)); sync(); paint(); tell(true); }
  useImperativeHandle(ref, () => ({ seek, pause: () => set(false), toggle: () => { if (!playing.current && at.current >= now.current.made.total - 0.05) at.current = 0; set(!playing.current); } }));

  useEffect(() => {
    let frame = 0, last = performance.now();
    const tick = (ms: number) => {
      const passed = Math.min(0.1, (ms - last) / 1000);
      last = ms;
      if (playing.current) {
        const { made } = now.current;
        if (sync()) {
          // The picture's own clock leads while it runs; a photo has none.
          const l = shotAt(made.laid, at.current), v = l ? videos.current.get(l.shot.media) : null;
          const own = l && v && !v.paused ? l.at + (v.currentTime - l.shot.from) / l.shot.speed : null;
          at.current = own !== null && own > at.current - 0.05 && own < at.current + 0.3 ? Math.max(at.current, own) : at.current + passed;
          if (at.current >= made.total) { at.current = made.total - 0.001; set(false); }
        }
        paint();
        tell(!playing.current);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one loop for as long as it is on the screen; what it reads is in refs
  }, []);
  // The list changed: the same moment, as it is now.
  useEffect(() => { at.current = Math.min(at.current, Math.max(0, made.total - 0.001)); sync(); paint(); tell(true); /* eslint-disable-next-line react-hooks/exhaustive-deps -- when the list is another one */ }, [made]);
  useEffect(() => {
    const v = videos.current, a = sounds.current;
    return () => { for (const x of v.values()) { x.pause(); x.removeAttribute("src"); x.load(); } for (const x of a.values()) x.pause(); v.clear(); a.clear(); };
  }, []);

  return <canvas ref={canvas} width={made.width} height={made.height} role="img" aria-label={label} data-testid="cut-canvas" className="cut-canvas" style={{ "--shape": `${made.width} / ${made.height}` } as React.CSSProperties} />;
});
