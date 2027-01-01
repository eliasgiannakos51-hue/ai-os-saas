"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Pause, Play } from "lucide-react";
import { clock } from "@/lib/footage/plan";

/** The sound as one (docs/design/approved/19-Audio.png): a press, its shape, which fills as it plays and can be pressed anywhere, and the time. */
export function SpeechPlayer({ src, peaks, seconds, onTime, seekTo }: { src: string; peaks: readonly number[]; seconds: number; onTime: (s: number) => void; /** A line was pressed: from there. */ seekTo: { at: number; n: number } | null }) {
  const t = useTranslations("dashboard.speech");
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => { if (seekTo && audio.current) { audio.current.currentTime = seekTo.at; setNow(seekTo.at); } }, [seekTo]);
  useEffect(() => { setNow(0); setPlaying(false); }, [src]);
  const share = seconds > 0 ? now / seconds : 0;
  return (
    <div className="speech-player" data-testid="speech-player" data-playing={playing}>
      <audio ref={audio} src={src} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} onTimeUpdate={(e) => { setNow(e.currentTarget.currentTime); onTime(e.currentTarget.currentTime); }} />
      <button type="button" aria-label={playing ? t("pause") : t("play")} onClick={() => { const a = audio.current; if (!a) return; if (playing) a.pause(); else void a.play().catch(() => {}); }} data-testid="speech-play" className="speech-play">
        {playing ? <Pause className="h-4 w-4 fill-current" aria-hidden="true" /> : <Play className="h-4 w-4 fill-current rtl:-scale-x-100" aria-hidden="true" />}
      </button>
      <div className="relative h-10 min-w-0 flex-1" dir="ltr">
        <svg viewBox={`0 0 ${peaks.length * 3} 40`} preserveAspectRatio="none" className="h-full w-full text-foreground" aria-hidden="true">
          {peaks.map((p, i) => { const h = Math.max(3, p * 38); return <rect key={i} x={i * 3 + 0.5} y={20 - h / 2} width={1.6} height={h} rx={0.8} fill="currentColor" opacity={i / peaks.length <= share ? 1 : 0.3} />; })}
        </svg>
        <input type="range" min={0} max={Math.max(0.1, seconds)} step={0.05} value={Math.min(now, seconds)} onChange={(e) => { const s = Number(e.target.value); setNow(s); onTime(s); if (audio.current) audio.current.currentTime = s; }} aria-label={t("seek")} aria-valuetext={clock(now)} data-testid="speech-seek" className="absolute inset-0 h-full w-full cursor-pointer opacity-0 focus-visible:opacity-40" />
      </div>
      <span className="shrink-0 text-[13px] tabular-nums text-muted" dir="ltr">{`${clock(now)} / ${clock(seconds)}`}</span>
    </div>
  );
}
