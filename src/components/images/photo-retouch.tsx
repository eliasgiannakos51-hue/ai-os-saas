"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, RotateCcw, Undo2 } from "lucide-react";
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

  useImperativeHandle(ref, () => ({
    applyWords(text: string) {
      const edit = editFromWords(text);
      if (!edit) return "unknown";
      if (edit.kind === "style") run((p) => applyStyle(p, edit.style));
      else if (edit.kind === "adjust") run((p) => adjust(p, edit.adjust));
      else if (edit.kind === "restore") run(restore);
      else if (edit.kind === "upscale") run(upscale2x);
      else if (edit.kind === "sharpen") run((p) => sharpen(p, 0.8));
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
        <canvas ref={canvasRef} className="max-h-full max-w-full object-contain" aria-label={file.name} data-testid="photo-retouch-canvas" />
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
          {busy ? <p className="w-full text-[11px] text-muted">{t("working")}</p> : null}
        </section>
      </div>
    </div>
  );
});
