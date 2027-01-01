"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ZoomIn, ZoomOut } from "lucide-react";
import { laidSubs, layout, totalOf, type Cut, type CutEdit, type Media } from "@/lib/editing/cut-plan";
import { clock } from "@/lib/footage/plan";

/**
 * THE TIMELINE (docs/design/approved/17-Editing.png): what is seen and heard when, a row
 * for each kind. A box is pressed to choose it, dragged to another place, and its two ends
 * are drawn in or out; the line says where the preview is, and is moved on the ruler.
 */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
const LABELS = 92;
type Drag = { id: string; how: "move" | "from" | "to"; x: number; by: number };

export function CutTimeline({ cut, media, now, chosen, disabled, onChoose, onSeek, onEdit }: { cut: Cut; media: readonly Media[]; now: number; chosen: string | null; disabled: boolean; onChoose: (id: string) => void; onSeek: (t: number) => void; onEdit: (e: CutEdit) => void }) {
  const t = useTranslations("dashboard.cut");
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<Drag | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const total = Math.max(1, totalOf(cut));
  const labels = width < 600 ? 70 : LABELS;
  const scale = (Math.max(200, width - labels - (width < 600 ? 20 : 40)) / total) * zoom;
  const step = STEPS.find((s) => s * scale >= 64) ?? STEPS.at(-1)!;
  const laid = layout(cut), subs = laidSubs(cut);
  const nameOf = (id: string) => media.find((m) => m.id === id)?.name ?? "";
  const kindOf = (id: string) => media.find((m) => m.id === id)?.kind ?? "video";

  // The line stays in sight while it plays.
  const line = labels + now * scale;
  useEffect(() => {
    const el = box.current;
    if (el && zoom > 1 && (line < el.scrollLeft + labels || line > el.scrollLeft + el.clientWidth - 24)) el.scrollLeft = Math.max(0, line - labels - 40);
  }, [line, zoom, labels]);

  function begin(e: ReactPointerEvent<HTMLElement>, id: string, how: Drag["how"]) {
    if (disabled || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (how !== "move") e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id, how, x: e.clientX, by: 0 });
  }
  const along = (e: ReactPointerEvent<HTMLElement>) => { if (drag) setDrag({ ...drag, by: e.clientX - drag.x }); };
  function end() {
    if (!drag) return;
    const { id, how, by } = drag;
    setDrag(null);
    if (Math.abs(by) < 4) return;
    const seconds = by / scale;
    const l = laid.find((x) => x.shot.id === id);
    if (l) {
      if (how === "move") {
        const middle = l.at + l.seconds / 2 + seconds;
        const to = laid.filter((x) => x.shot.id !== id).filter((x) => x.at + x.seconds / 2 < middle).length;
        if (to !== laid.indexOf(l)) onEdit({ what: "move", id, to });
      } else if (kindOf(l.shot.media) === "photo") onEdit({ what: "shot", id, set: { to: l.shot.to + (how === "to" ? seconds : -seconds) } });
      else onEdit({ what: "shot", id, set: how === "from" ? { from: l.shot.from + seconds * l.shot.speed } : { to: l.shot.to + seconds * l.shot.speed } });
      return;
    }
    const title = cut.titles.find((x) => x.id === id);
    if (title) return onEdit({ what: "title", id, set: how === "move" ? { at: title.at + seconds } : how === "to" ? { seconds: title.seconds + seconds } : { at: title.at + seconds, seconds: title.seconds - seconds } });
    const sound = cut.sounds.find((x) => x.id === id);
    if (sound) onEdit({ what: "sound", id, set: how === "move" ? { at: Math.max(0, sound.at + seconds) } : how === "from" ? { from: sound.from + seconds } : { to: sound.to + seconds } });
  }
  const moved = (id: string) => { const d = drag?.id === id ? drag : null; return { left: d && d.how !== "to" ? d.by : 0, width: d ? (d.how === "to" ? d.by : d.how === "from" ? -d.by : 0) : 0 }; };
  /** `grip`: its ends can be drawn. What only follows something else (a subtitle) has none. */
  const piece = (key: string, id: string, at: number, seconds: number, label: string, kind: string, grip: boolean) => {
    const d = moved(id), on = chosen === id;
    return (
      <div key={key} className="absolute inset-y-0.5" style={{ left: at * scale + d.left, width: Math.max(6, seconds * scale + d.width - 2) }} data-moving={drag?.id === id || undefined}>
        <button type="button" aria-pressed={on} title={label} onPointerDown={(e) => { if (grip && on) begin(e, id, "move"); }} onPointerMove={along} onPointerUp={end} onPointerCancel={() => setDrag(null)} onClick={() => onChoose(id)} data-testid="cut-box" data-kind={kind} data-value={id} className={`cut-box ${on && grip ? "touch-none" : ""}`}>
          <span dir="auto" className="truncate">{label}</span>
        </button>
        {on && grip && (["from", "to"] as const).map((how) => (
          <button
            key={how}
            type="button"
            aria-label={how === "from" ? t("line.begins") : t("line.ends")}
            disabled={disabled}
            onPointerDown={(e) => begin(e, id, how)}
            onPointerMove={along}
            onPointerUp={end}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={(e) => {
              const by = e.key === "ArrowLeft" ? -0.1 : e.key === "ArrowRight" ? 0.1 : 0;
              const l = laid.find((x) => x.shot.id === id);
              if (!by || !l) return;
              e.preventDefault();
              onEdit({ what: "shot", id, set: kindOf(l.shot.media) === "photo" ? { to: l.shot.to + by } : how === "from" ? { from: l.shot.from + by } : { to: l.shot.to + by } });
            }}
            data-testid={`cut-grip-${how}`}
            className={`cut-grip ${how === "from" ? "start-0" : "end-0"}`}
          />
        ))}
      </div>
    );
  };
  const row = (id: string, label: string, pieces: ReactNode) => (
    <div key={id} className="flex h-9 items-center" data-testid="cut-row" data-value={id}>
      <span className="sticky start-0 z-20 flex h-full shrink-0 items-center truncate bg-background pe-2 ps-1 text-[13px] text-muted max-sm:text-[11px]" style={{ width: labels }} dir="auto">{label}</span>
      <div className="cut-track" style={{ width: total * scale }}>{pieces}</div>
    </div>
  );
  const videos = laid.filter((l) => kindOf(l.shot.media) === "video"), photos = laid.filter((l) => kindOf(l.shot.media) === "photo");
  const voices = cut.sounds.filter((s) => s.role === "voice"), music = cut.sounds.filter((s) => s.role === "music");
  const shotPiece = (l: (typeof laid)[number]) => piece(l.shot.id, l.shot.id, l.at, l.seconds, [nameOf(l.shot.media), l.shot.speed === 1 ? "" : `${l.shot.speed}×`].filter(Boolean).join(" · "), kindOf(l.shot.media), true);

  return (
    <div className="relative" dir="ltr" data-testid="cut-timeline">
      <div ref={box} className="overflow-x-auto px-2 pb-3 pt-1 lg:px-4">
        <div className="relative" style={{ width: labels + total * scale }}>
          <div className="flex h-7 items-end" aria-hidden="true">
            <span className="sticky start-0 z-20 shrink-0 self-stretch bg-background" style={{ width: labels }} />
            <div className="relative h-full" style={{ width: total * scale }}>
              {Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => <span key={i} className="absolute bottom-1 text-[11px] tabular-nums text-muted" style={{ left: i * step * scale }}>{total < 120 ? `${i * step}s` : clock(i * step)}</span>)}
            </div>
          </div>
          <input type="range" min={0} max={total} step={0.02} value={Math.min(now, total)} onChange={(e) => onSeek(Number(e.target.value))} aria-label={t("line.now")} aria-valuetext={clock(now)} data-testid="cut-seek" className="absolute top-0 z-10 h-7 cursor-pointer opacity-0 focus-visible:opacity-40" style={{ left: labels - 8, width: total * scale + 16 }} />
          {(videos.length > 0 || photos.length === 0) && row("video", t("rows.video"), videos.map(shotPiece))}
          {photos.length > 0 && row("photo", t("rows.photos"), photos.map(shotPiece))}
          {cut.titles.length > 0 && row("title", t("rows.text"), cut.titles.map((x) => piece(x.id, x.id, x.at, x.seconds, x.text, "title", true)))}
          {subs.length > 0 && cut.captions !== "off" && row("sub", t("rows.subtitles"), subs.map((s, i) => piece(`${s.id}.${i}`, s.id, s.at, s.seconds, s.text, "sub", false)))}
          {voices.length > 0 && row("voice", t("rows.voice"), voices.map((s) => piece(s.id, s.id, s.at, s.to - s.from, nameOf(s.media), "voice", true)))}
          {music.length > 0 && row("music", t("rows.music"), music.map((s) => piece(s.id, s.id, s.at, Math.max(0.5, total - s.at), s.duck ? t("line.ducked", { name: nameOf(s.media) }) : nameOf(s.media), "music", true)))}
          <div className="cut-now" style={{ left: line }} aria-hidden="true" />
        </div>
      </div>
      {total > 20 && (
        <div className="absolute end-2 top-0 z-30 flex bg-background">
          <button type="button" aria-label={t("line.farther")} disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z / 2))} data-testid="cut-zoom-out" className="footage-press disabled:opacity-40"><ZoomOut className="h-4 w-4" aria-hidden="true" /></button>
          <button type="button" aria-label={t("line.nearer")} disabled={scale > 120} onClick={() => setZoom((z) => Math.min(512, z * 2))} data-testid="cut-zoom-in" className="footage-press disabled:opacity-40"><ZoomIn className="h-4 w-4" aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}
