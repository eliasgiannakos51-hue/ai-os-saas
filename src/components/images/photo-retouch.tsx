"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Brush, Download, ImagePlus, RotateCcw, Undo2 } from "lucide-react";
import { MAX_FILL_PIXELS, PLACE_OUTLINE, fillRegion, paint, placeObject } from "@/lib/images/objects";
import { readProvenance, type Provenance } from "@/lib/images/provenance";
import { loadSegmenter, maskAlpha, personShare } from "@/lib/editing/background";
import {
  STYLES,
  adjust,
  applyStyle,
  editFromWords,
  removeBackground,
  replaceBackground,
  restore,
  sharpen,
  upscale2x,
  type Pixels,
  type Style,
} from "@/lib/images/retouch";

/** The longest side a photo is edited at: big enough to print, small enough to stay quick on a phone. */
export const RETOUCH_WORKING_SIDE = 2048;

export type PhotoRetouchHandle = { applyWords: (text: string) => "done" | "unknown" };

/**
 * A PHOTO, RETOUCHED ON THE DEVICE (2026-12-19; lib/images/retouch.ts does
 * the arithmetic). The photo never leaves the browser. Each step is kept,
 * so «Αναίρεση» goes back one and «Από την αρχή» to the photo as it came.
 * The field above can say it in words too («ασπρόμαυρο», «πιο φωτεινό»):
 * the Image shell hands the words here (applyWords), free.
 */
export const PhotoRetouch = forwardRef<PhotoRetouchHandle, { file: File; onSay: (text: string) => void }>(function PhotoRetouch({ file, onSay }, ref) {
  const t = useTranslations("dashboard.images.retouch");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [steps, setSteps] = useState<Pixels[]>([]);
  const [original, setOriginal] = useState<Pixels | null>(null);
  const [busy, setBusy] = useState(false);
  const [sliders, setSliders] = useState({ brightness: 0, contrast: 0, saturation: 0, warmth: 0 });
  const [tolerance, setTolerance] = useState(30);
  const [cut, setCut] = useState<Pixels | null>(null);
  const current = steps[steps.length - 1] ?? null;
  // OBJECTS (2026-12-21, numbers 108 and 109 of the owner's list; lib/images/objects.ts).
  // «erase»: the person paints over what should go, the overlay shows the stroke, «Σβήσ' το» fills it.
  // «place»: a second photo, cut from its background, dragged and sized over this one, then pasted.
  const [mode, setMode] = useState<"erase" | "place" | null>(null);
  // WHERE IT CAME FROM (2026-12-22, lib/images/provenance.ts): the labels inside the ORIGINAL file, read once.
  const [origin, setOrigin] = useState<Provenance | null>(null);
  useEffect(() => {
    let alive = true;
    setOrigin(null);
    void file.arrayBuffer().then((b) => alive && setOrigin(readProvenance(new Uint8Array(b)))).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [file]);
  const [brush, setBrush] = useState(24);
  const [painted, setPainted] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  const [piece, setPiece] = useState<Pixels | null>(null);
  const [place, setPlace] = useState({ x: 0, y: 0, width: 200 });
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const maskRef = useRef<Uint8Array | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void createImageBitmap(file)
      .then((bitmap) => {
        const scale = Math.min(1, RETOUCH_WORKING_SIDE / Math.max(bitmap.width, bitmap.height));
        const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(bitmap, 0, 0, w, h);
        const img = ctx.getImageData(0, 0, w, h);
        const px: Pixels = { data: img.data, width: w, height: h };
        if (!alive) return;
        setOriginal(px);
        setSteps([px]);
        if (scale < 1) onSay(t("scaled", { side: RETOUCH_WORKING_SIDE }));
      })
      .catch(() => onSay(t("unreadable")));
    return () => {
      alive = false;
    };
    // A new file is a new photo; onSay and t do not change what is loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !current) return;
    c.width = current.width;
    c.height = current.height;
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(current.data), current.width, current.height), 0, 0);
  }, [current]);

  /** One step, after the screen has drawn «working» — the arithmetic blocks the page while it runs. */
  function run(make: (p: Pixels) => Pixels | null) {
    if (!current || busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        const next = make(current);
        if (next) setSteps((s) => [...s, next]);
      } finally {
        setBusy(false);
      }
    }, 30);
  }

  /** Where on the photo a pointer is, in the photo's own pixels. */
  function toPhoto(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget;
    const rect = c.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) * c.width) / rect.width, y: ((e.clientY - rect.top) * c.height) / rect.height };
  }

  function drawOverlay(next?: { x: number; y: number; width: number }) {
    const o = overlayRef.current;
    if (!o || !current) return;
    o.width = current.width;
    o.height = current.height;
    const ctx = o.getContext("2d")!;
    ctx.clearRect(0, 0, o.width, o.height);
    if (mode === "erase" && maskRef.current) {
      const img = ctx.createImageData(o.width, o.height);
      const m = maskRef.current;
      for (let i = 0; i < m.length; i++)
        if (m[i]) {
          img.data[i * 4] = 239;
          img.data[i * 4 + 1] = 68;
          img.data[i * 4 + 2] = 68;
          img.data[i * 4 + 3] = 140;
        }
      ctx.putImageData(img, 0, 0);
    }
    if (mode === "place" && piece) {
      const at = next ?? place;
      const c = document.createElement("canvas");
      c.width = piece.width;
      c.height = piece.height;
      c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(piece.data), piece.width, piece.height), 0, 0);
      const h = (at.width * piece.height) / piece.width;
      ctx.drawImage(c, at.x - at.width / 2, at.y - h / 2, at.width, h);
      ctx.strokeStyle = PLACE_OUTLINE;
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = Math.max(2, o.width / 400);
      ctx.strokeRect(at.x - at.width / 2, at.y - h / 2, at.width, h);
    }
  }

  useEffect(() => {
    drawOverlay();
    // The overlay follows the photo, the mode and the piece; drawOverlay reads them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, mode, piece]);

  function startErase() {
    if (!current) return;
    maskRef.current = new Uint8Array(current.width * current.height);
    setPainted(0);
    setMode("erase");
  }

  function onPointer(e: React.PointerEvent<HTMLCanvasElement>, kind: "down" | "move" | "up") {
    if (!current || !mode) return;
    if (kind === "down") {
      drawingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (kind === "up") {
      drawingRef.current = false;
      return;
    }
    if (!drawingRef.current) return;
    const at = toPhoto(e);
    if (mode === "erase" && maskRef.current) {
      paint(maskRef.current, current.width, current.height, at.x, at.y, Math.round((brush * current.width) / 1000));
      let n = 0;
      for (const v of maskRef.current) n += v;
      setPainted(n);
      drawOverlay();
    } else if (mode === "place") {
      const next = { ...place, x: at.x, y: at.y };
      setPlace(next);
      drawOverlay(next);
    }
  }

  async function eraseNow() {
    if (!current || !maskRef.current || busy) return;
    if (painted === 0) return onSay(t("objects.paintFirst"));
    if (painted > MAX_FILL_PIXELS) return onSay(t("objects.tooLarge"));
    setBusy(true);
    setProgress(0);
    try {
      const out = await fillRegion(current, maskRef.current, 7, (share) => setProgress(share));
      if (out) {
        setSteps((s) => [...s, out.pixels]);
        onSay(t("objects.erased"));
      }
    } finally {
      setBusy(false);
      setProgress(null);
      setMode(null);
      maskRef.current = null;
      setPainted(0);
    }
  }

  async function choosePiece(f: File) {
    if (!current) return;
    try {
      const bitmap = await createImageBitmap(f);
      const scale = Math.min(1, (current.width * 0.6) / bitmap.width, (current.height * 0.6) / bitmap.height, 1200 / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0, w, h);
      const px: Pixels = { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
      const { pixels, cleared } = removeBackground(px, tolerance);
      // A photo whose background could not be told apart goes in whole, and the page says so.
      setPiece(cleared >= 0.03 ? pixels : px);
      if (cleared < 0.03) onSay(t("objects.keptWhole"));
      const start = { x: current.width / 2, y: current.height / 2, width: Math.round(Math.min(w, current.width * 0.35)) };
      setPlace(start);
      setMode("place");
    } catch {
      onSay(t("unreadable"));
    }
  }

  function pasteNow() {
    if (!piece) return;
    run((p) => placeObject(p, piece, place.x, place.y, place.width));
    setMode(null);
    setPiece(null);
    onSay(t("objects.placed"));
  }

  function cutBackground() {
    run((p) => {
      const { pixels, cleared } = removeBackground(p, tolerance);
      if (cleared < 0.03) {
        onSay(t("background.notFound"));
        return null;
      }
      setCut(pixels);
      onSay(t("background.done", { share: Math.round(cleared * 100) }));
      return pixels;
    });
  }

  /**
   * A PERSON cut from any background (2026-12-22): the same selfie model the
   * video background uses (lib/editing/background.ts), on the device. The
   * colour-based cut above stays for a product on a plain ground.
   */
  async function cutPerson() {
    if (!current || busy) return;
    setBusy(true);
    try {
      const segmenter = await loadSegmenter();
      const c = document.createElement("canvas");
      c.width = current.width;
      c.height = current.height;
      c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(current.data), current.width, current.height), 0, 0);
      const result = segmenter.segmentForVideo(c, 1);
      const mask = result.confidenceMasks?.[0];
      const alpha = mask ? maskAlpha(mask.getAsFloat32Array()) : null;
      const mw = mask?.width ?? 0, mh = mask?.height ?? 0;
      result.close();
      segmenter.close();
      if (!alpha || personShare(alpha) < 0.02) {
        onSay(t("background.noPerson"));
        return;
      }
      // The mask is the model's size; each photo pixel takes the nearest mask value, smoothed by the soft edge maskAlpha already drew.
      const out = new Uint8ClampedArray(current.data);
      for (let y = 0; y < current.height; y++) {
        const my = Math.min(mh - 1, Math.floor((y * mh) / current.height));
        for (let x = 0; x < current.width; x++) {
          const mx = Math.min(mw - 1, Math.floor((x * mw) / current.width));
          out[(y * current.width + x) * 4 + 3] = Math.min(out[(y * current.width + x) * 4 + 3], alpha[my * mw + mx]);
        }
      }
      const pixels = { data: out, width: current.width, height: current.height };
      setCut(pixels);
      setSteps((s) => [...s, pixels]);
      onSay(t("background.personDone"));
    } catch {
      onSay(t("background.personFailed"));
    } finally {
      setBusy(false);
    }
  }

  useImperativeHandle(ref, () => ({
    applyWords(text: string) {
      const edit = editFromWords(text);
      if (!edit) return "unknown";
      if (edit.kind === "style") run((p) => applyStyle(p, edit.style));
      else if (edit.kind === "adjust") run((p) => adjust(p, edit.adjust));
      else if (edit.kind === "restore") run(restore);
      else if (edit.kind === "upscale") run(upscale2x);
      else if (edit.kind === "sharpen") run((p) => sharpen(p, 0.8));
      else if (edit.kind === "erase") {
        // Words cannot say WHERE: the brush opens, and the page asks for a stroke over it.
        startErase();
        onSay(t("objects.paintFirst"));
      }
      else cutBackground();
      return "done";
    },
  }));

  function download(type: "image/png" | "image/jpeg") {
    canvasRef.current?.toBlob(
      (blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${file.name.replace(/\.[^.]+$/, "") || "photo"}-edited.${type === "image/png" ? "png" : "jpg"}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      },
      type,
      0.92
    );
  }

  const styleName: Record<Style, string> = {
    bw: t("style.bw"), noir: t("style.noir"), sepia: t("style.sepia"), vintage: t("style.vintage"),
    pop: t("style.pop"), sketch: t("style.sketch"), cool: t("style.cool"), warm: t("style.warm"),
  };
  const sliderName = { brightness: t("adjust.brightness"), contrast: t("adjust.contrast"), saturation: t("adjust.saturation"), warmth: t("adjust.warmth") };
  const chip = "chip-link min-h-[44px] gap-1.5 text-xs disabled:opacity-50";

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 lg:flex-row" data-testid="photo-retouch">
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-card bg-panel p-2">
        <div className="relative inline-flex max-h-full max-w-full">
          <canvas ref={canvasRef} className="max-h-full max-w-full object-contain" aria-label={file.name} data-testid="photo-retouch-canvas" />
          {mode ? (
            <canvas
              ref={overlayRef}
              className={`absolute inset-0 h-full w-full touch-none ${mode === "erase" ? "cursor-crosshair" : "cursor-move"}`}
              onPointerDown={(e) => onPointer(e, "down")}
              onPointerMove={(e) => onPointer(e, "move")}
              onPointerUp={(e) => onPointer(e, "up")}
              data-testid="photo-objects-overlay"
            />
          ) : null}
        </div>
      </div>
      <div className="w-full shrink-0 space-y-4 overflow-y-auto lg:w-64">
        <section className="space-y-2">
          <p className="text-xs font-semibold text-foreground">{t("adjust.title")}</p>
          {(Object.keys(sliders) as (keyof typeof sliders)[]).map((k) => (
            <label key={k} className="block text-[11px] text-muted">
              {sliderName[k]} <span className="tabular-nums">{sliders[k]}</span>
              <input
                type="range"
                min={-100}
                max={100}
                value={sliders[k]}
                onChange={(e) => setSliders({ ...sliders, [k]: Number(e.target.value) })}
                className="block w-full accent-foreground"
                data-testid={`photo-adjust-${k}`}
              />
            </label>
          ))}
          <button type="button" disabled={busy || !current} onClick={() => { run((p) => adjust(p, sliders)); setSliders({ brightness: 0, contrast: 0, saturation: 0, warmth: 0 }); }} className={chip} data-testid="photo-adjust-apply">
            {t("adjust.apply")}
          </button>
        </section>
        <section className="space-y-2">
          <p className="text-xs font-semibold text-foreground">{t("style.title")}</p>
          <div className="flex flex-wrap gap-1">
            {STYLES.map((s) => (
              <button key={s} type="button" disabled={busy || !current} onClick={() => run((p) => applyStyle(p, s))} className={chip} data-testid="photo-style">
                {styleName[s]}
              </button>
            ))}
          </div>
        </section>
        <section className="space-y-2">
          <p className="text-xs font-semibold text-foreground">{t("fix.title")}</p>
          <div className="flex flex-wrap gap-1">
            <button type="button" disabled={busy || !current} onClick={() => run(restore)} className={chip} data-testid="photo-restore">{t("fix.restore")}</button>
            <button type="button" disabled={busy || !current} onClick={() => run((p) => sharpen(p, 0.8))} className={chip}>{t("fix.sharpen")}</button>
            <button type="button" disabled={busy || !current} onClick={() => run(upscale2x)} className={chip} data-testid="photo-upscale">{t("fix.upscale")}</button>
          </div>
          <p className="text-[11px] text-muted">{t("fix.upscaleNote")}</p>
        </section>
        <section className="space-y-2">
          <p className="text-xs font-semibold text-foreground">{t("background.title")}</p>
          <label className="block text-[11px] text-muted">
            {t("background.tolerance")} <span className="tabular-nums">{tolerance}</span>
            <input type="range" min={5} max={80} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="block w-full accent-foreground" />
          </label>
          <div className="flex flex-wrap gap-1">
            <button type="button" disabled={busy || !current} onClick={cutBackground} className={chip} data-testid="photo-background-remove">{t("background.remove")}</button>
            <button type="button" disabled={busy || !current} onClick={() => void cutPerson()} className={chip} data-testid="photo-background-person">{t("background.person")}</button>
            {cut && original && cut.width === original.width ? (
              <>
                <button type="button" disabled={busy} onClick={() => run(() => replaceBackground(cut, original, { colour: [255, 255, 255] }))} className={chip}>{t("background.white")}</button>
                <button type="button" disabled={busy} onClick={() => run(() => replaceBackground(cut, original, { colour: [17, 17, 17] }))} className={chip}>{t("background.black")}</button>
                <button type="button" disabled={busy} onClick={() => run(() => replaceBackground(cut, original, { blur: true }))} className={chip} data-testid="photo-background-blur">{t("background.blur")}</button>
              </>
            ) : null}
          </div>
          <p className="text-[11px] text-muted">{t("background.note")}</p>
        </section>
        {origin ? (
          <section className="space-y-1" data-testid="photo-provenance" data-verdict={origin.verdict}>
            <p className="text-xs font-semibold text-foreground">{t("provenance.title")}</p>
            <p className="text-xs text-foreground">
              {origin.verdict === "ai" ? t("provenance.ai") : origin.verdict === "ai-edited" ? t("provenance.aiEdited") : origin.verdict === "camera" ? t("provenance.camera") : t("provenance.unknown")}
            </p>
            {origin.tools.length ? <p className="text-[11px] text-muted">{t("provenance.tools", { tools: origin.tools.join(", ") })}</p> : null}
            {origin.credentials ? <p className="text-[11px] text-muted">{t("provenance.credentials")}</p> : null}
            {origin.evidence.length ? <p className="break-words text-[11px] text-muted">{t("provenance.evidence", { list: origin.evidence.join(" · ") })}</p> : null}
            <p className="text-[11px] text-muted">{t("provenance.limit")}</p>
          </section>
        ) : null}
        <section className="space-y-2" data-testid="photo-objects">
          <p className="text-xs font-semibold text-foreground">{t("objects.title")}</p>
          {mode === "erase" ? (
            <>
              <p className="text-[11px] text-muted">{t("objects.eraseHint")}</p>
              <label className="block text-[11px] text-muted">
                {t("objects.brush")}
                <input type="range" min={6} max={80} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="block w-full accent-foreground" />
              </label>
              <div className="flex flex-wrap gap-1">
                <button type="button" disabled={busy || painted === 0} onClick={() => void eraseNow()} className={chip} data-testid="photo-erase-now">{t("objects.eraseNow")}</button>
                <button type="button" disabled={busy} onClick={() => { maskRef.current = current ? new Uint8Array(current.width * current.height) : null; setPainted(0); drawOverlay(); }} className={chip}>{t("objects.clear")}</button>
                <button type="button" disabled={busy} onClick={() => { setMode(null); maskRef.current = null; setPainted(0); }} className={chip}>{t("objects.cancel")}</button>
              </div>
            </>
          ) : mode === "place" ? (
            <>
              <p className="text-[11px] text-muted">{t("objects.placeHint")}</p>
              <label className="block text-[11px] text-muted">
                {t("objects.size")}
                <input
                  type="range"
                  min={Math.max(20, Math.round((current?.width ?? 400) * 0.05))}
                  max={Math.round((current?.width ?? 400) * 0.9)}
                  value={place.width}
                  onChange={(e) => { const next = { ...place, width: Number(e.target.value) }; setPlace(next); drawOverlay(next); }}
                  className="block w-full accent-foreground"
                  data-testid="photo-place-size"
                />
              </label>
              <div className="flex flex-wrap gap-1">
                <button type="button" disabled={busy} onClick={pasteNow} className={chip} data-testid="photo-place-now">{t("objects.placeNow")}</button>
                <button type="button" disabled={busy} onClick={() => { setMode(null); setPiece(null); }} className={chip}>{t("objects.cancel")}</button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-1">
              <button type="button" disabled={busy || !current} onClick={startErase} className={chip} data-testid="photo-erase">
                <Brush className="h-3.5 w-3.5" aria-hidden="true" />
                {t("objects.erase")}
              </button>
              <label className={`${chip} cursor-pointer`} data-testid="photo-add">
                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                {t("objects.add")}
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void choosePiece(f); e.target.value = ""; }} />
              </label>
            </div>
          )}
          <p className="text-[11px] text-muted">{t("objects.note")}</p>
        </section>
        <section className="flex flex-wrap gap-1 pt-3">
          <button type="button" disabled={busy || steps.length < 2} onClick={() => setSteps((s) => s.slice(0, -1))} className={chip} data-testid="photo-undo">
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t("undo")}
          </button>
          <button type="button" disabled={busy || steps.length < 2} onClick={() => { setSteps((s) => s.slice(0, 1)); setCut(null); }} className={chip}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            {t("reset")}
          </button>
          <button type="button" disabled={busy || !current} onClick={() => download("image/png")} className={chip} data-testid="photo-download">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            PNG
          </button>
          <button type="button" disabled={busy || !current} onClick={() => download("image/jpeg")} className={chip}>
            JPG
          </button>
          {busy ? <p className="w-full text-[11px] text-muted">{progress !== null ? t("objects.filling", { share: Math.round(progress * 100) }) : t("working")}</p> : null}
        </section>
      </div>
    </div>
  );
});
