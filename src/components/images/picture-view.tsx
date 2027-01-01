"use client";

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { markAiMade } from "@/lib/images/ai-mark";
import { drawLayers, linesOf, type Layer } from "@/lib/images/layers";

/**
 * THE LARGE PICTURE of the approved Image screen (docs/design/approved/14-Image.png),
 * with its words and logo on top, and what is painted over it. What is drawn on the
 * screen and what is drawn in the file that is downloaded is the same function
 * (lib/images/layers.ts), so they stand in the same place at any size.
 */
export type PictureViewHandle = { /** The painted area, white on black; null when nothing is. */ mask: () => string | null; clear: () => void };

export const pictureFont = () => getComputedStyle(document.body).fontFamily;
const MASK_SIDE = 1024;

export function loadPicture(url: string): Promise<HTMLImageElement> {
  return new Promise((done, bad) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => done(img);
    img.onerror = () => bad(new Error("picture"));
    img.src = url;
  });
}

/** The picture with its words and logo in it, at its own size, as a file marked as AI-made. */
export async function withLayers(url: string, layers: readonly Layer[], logo: HTMLImageElement | null, png: boolean): Promise<Blob> {
  const img = await loadPicture(url);
  await document.fonts?.ready;
  // A phone's browser draws nothing at all on a canvas that is too large for it: then it is made at 4096.
  for (const most of [Infinity, 4096, 2048]) {
    const k = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * k);
    canvas.height = Math.round(img.naturalHeight * k);
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    drawLayers(ctx as never, layers, canvas, logo, pictureFont());
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, png ? "image/png" : "image/jpeg", 0.94));
    if (blob && blob.size > 1000) return new Blob([markAiMade(new Uint8Array(await blob.arrayBuffer()))], { type: blob.type });
  }
  throw new Error("canvas");
}

type Box = { left: number; top: number; width: number; height: number };
function boxOf(l: Layer, size: { width: number; height: number }, logo: HTMLImageElement | null, ctx: CanvasRenderingContext2D): Box {
  if (l.kind === "logo") {
    const w = l.size * size.width;
    const h = logo?.naturalWidth ? (w * logo.naturalHeight) / logo.naturalWidth : w / 2;
    return { left: l.x * size.width - w / 2, top: l.y * size.height - h / 2, width: w, height: h };
  }
  const high = l.size * size.height;
  ctx.font = `${l.bold ? 700 : 500} ${high}px ${pictureFont()}`;
  const lines = linesOf(l.text, size.width * 0.9, (s) => ctx.measureText(s).width);
  const w = Math.max(...lines.map((s) => ctx.measureText(s).width), 20) + high * 0.5;
  const h = lines.length * high * 1.18 + high * 0.3;
  return { left: l.x * size.width - w / 2, top: l.y * size.height - h / 2, width: w, height: h };
}

export const PictureView = forwardRef<PictureViewHandle, {
  url: string;
  label: string;
  ratio: string;
  /** What else the screen needs the height for, in rem: the picture takes the rest, whole. */
  room: number;
  layers: readonly Layer[];
  logo: HTMLImageElement | null;
  picked: string | null;
  onPick: (id: string | null) => void;
  /** A layer was moved: once, when it is let go. */
  onMove: (id: string, x: number, y: number) => void;
  /** The brush, as a share of the picture's width; null when nothing is being painted. */
  brush: number | null;
  /** The chequered ground, for a picture with no background. */
  clear: boolean;
}>(function PictureView({ url, label, ratio, room, layers, logo, picked, onPick, onMove, brush, clear }, ref) {
  const t = useTranslations("dashboard.images.stage");
  const frame = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const paint = useRef<HTMLCanvasElement>(null);
  const painted = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [moving, setMoving] = useState<{ id: string; x: number; y: number; fromX: number; fromY: number } | null>(null);

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const look = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    look.observe(el);
    return () => look.disconnect();
  }, []);

  const shown = layers.map((l) => (moving?.id === l.id ? { ...l, x: moving.x, y: moving.y } : l));
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const drawn = JSON.stringify(shown);
  useEffect(() => {
    const canvas = top.current;
    if (!canvas || size.width === 0) return;
    let live = true;
    void (document.fonts?.ready ?? Promise.resolve()).then(() => {
      if (!live) return;
      const k = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = Math.round(size.width * k);
      canvas.height = Math.round(size.height * k);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const list = JSON.parse(drawn) as Layer[];
      drawLayers(ctx as never, list, canvas, logo, pictureFont());
      setBoxes(Object.fromEntries(list.map((l) => [l.id, boxOf(l, size, logo, ctx)])));
    });
    return () => { live = false; };
  }, [drawn, size, logo]);

  // -- painting --
  const wipe = () => { const c = paint.current; if (c) { c.width = MASK_SIDE; c.height = Math.max(1, Math.round((MASK_SIDE * (size.height || 1)) / (size.width || 1))); } painted.current = false; last.current = null; };
  useEffect(wipe, [url, brush === null, size.width === 0]); // eslint-disable-line react-hooks/exhaustive-deps -- a new picture, or leaving the tool, clears what was painted
  useImperativeHandle(ref, () => ({
    clear: wipe,
    mask: () => {
      const c = paint.current;
      if (!c || !painted.current) return null;
      const out = document.createElement("canvas");
      out.width = c.width;
      out.height = c.height;
      const ctx = out.getContext("2d")!;
      ctx.drawImage(c, 0, 0);
      // Every dot that was touched is the area, however lightly it is shown on the screen.
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, out.width, out.height);
      return out.toDataURL("image/png");
    },
  }));
  function stroke(e: PointerEvent<HTMLCanvasElement>, start: boolean) {
    const c = paint.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || brush === null || (!start && !last.current)) return;
    const r = c.getBoundingClientRect();
    const at = { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
    const from = start ? at : last.current!;
    ctx.strokeStyle = `rgb(${getComputedStyle(document.documentElement).getPropertyValue("--danger")})`;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = brush * c.width;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(at.x + 0.01, at.y);
    ctx.stroke();
    last.current = at;
    painted.current = true;
  }

  const shareOf = (e: PointerEvent) => { const r = frame.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  function nudge(e: KeyboardEvent, l: Layer) {
    const by = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
    if (!by) return;
    e.preventDefault();
    onMove(l.id, Math.min(1, Math.max(0, l.x + by[0])), Math.min(1, Math.max(0, l.y + by[1])));
  }

  return (
    <div ref={frame} data-testid="image-hero" className={`image-hero ${clear ? "image-clear" : "bg-panel"}`} style={{ aspectRatio: ratio, maxWidth: `min(100%, 34rem, calc(max(17rem, 100dvh - ${room}rem) * ${ratio.replace("/", "/ ")}))` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket; next/image would proxy and cache it */}
      <img src={url} alt={label} className="h-full w-full object-cover" draggable={false} />
      <canvas ref={top} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />
      {brush === null &&
        layers.map((l) => {
          const b = boxes[l.id];
          return b ? (
            <button
              key={l.id}
              type="button"
              aria-label={l.kind === "logo" ? t("logo") : l.text}
              aria-pressed={picked === l.id}
              data-testid="image-layer"
              onClick={() => onPick(l.id)}
              onKeyDown={(e) => nudge(e, l)}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const at = shareOf(e); setMoving({ id: l.id, x: l.x, y: l.y, fromX: at.x - l.x, fromY: at.y - l.y }); onPick(l.id); }}
              onPointerMove={(e) => { if (moving?.id !== l.id) return; const at = shareOf(e); setMoving({ ...moving, x: Math.min(1, Math.max(0, at.x - moving.fromX)), y: Math.min(1, Math.max(0, at.y - moving.fromY)) }); }}
              onPointerUp={() => { if (moving?.id === l.id && (moving.x !== l.x || moving.y !== l.y)) onMove(l.id, moving.x, moving.y); setMoving(null); }}
              onPointerCancel={() => setMoving(null)}
              className="image-layer"
              style={{ left: b.left, top: b.top, width: b.width, height: b.height }}
            />
          ) : null;
        })}
      <canvas
        ref={paint}
        data-testid="image-paint"
        aria-label={t("paintHere")}
        role="img"
        hidden={brush === null}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); stroke(e, true); }}
        onPointerMove={(e) => stroke(e, false)}
        onPointerUp={() => { last.current = null; }}
        onPointerCancel={() => { last.current = null; }}
        className="absolute inset-0 h-full w-full cursor-crosshair touch-none opacity-50"
      />
    </div>
  );
});
