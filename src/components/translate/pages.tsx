"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { sheetsOf, slidesOf, type SheetView, type SlideView } from "@/lib/translate/office-view";
import { loadPdfJs } from "@/lib/translate/pdf-open";
import type { PdfPlan } from "@/lib/translate/pdf";

/**
 * THE PAGES OF A TRANSLATION, original and translated alike
 * (docs/design/approved/06-Translate.png). Each kind of file is drawn from its own
 * bytes, in the browser; a press on words says which piece they are, and the piece
 * that is picked is lit on both sides.
 */
export type PagesProps = { picked: number | null; onPick: (piece: number) => void; label: string };

const LIT = "bg-paper-lit";
const wait = (
  <p className="flex min-h-[12rem] items-center justify-center gap-2 text-sm text-muted">
    <ThinkingIndicator size="sm" />
  </p>
);

/** Words on a page that can be pressed. */
function Words({ piece, picked, onPick, children, style, className = "" }: { piece: number | null; picked: number | null; onPick: (piece: number) => void; children: ReactNode; style?: CSSProperties; className?: string }) {
  if (piece === null) return <span style={style} className={className}>{children}</span>;
  return (
    <span
      role="button"
      tabIndex={0}
      aria-pressed={picked === piece}
      data-testid="translate-piece"
      data-piece={piece}
      onClick={() => onPick(piece)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(piece); } }}
      style={style}
      className={`cursor-pointer paper-piece ${picked === piece ? LIT : "hover:bg-paper-lit/50"} ${className}`}
    >
      {children}
    </span>
  );
}

/** A text that was typed or pasted: one white page. */
export function TextPages({ paragraphs, picked, onPick, label, lang }: PagesProps & { paragraphs: readonly string[]; lang: string }) {
  return (
    <article aria-label={label} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} className="doc-paper space-y-3 rounded-item text-[15px] leading-relaxed" data-testid="translate-page">
      {paragraphs.map((p, i) => (
        <p key={i} className="whitespace-pre-wrap break-words">
          <Words piece={i} picked={picked} onPick={onPick} className="box-decoration-clone px-1 py-0.5">{p}</Words>
        </p>
      ))}
    </article>
  );
}

/**
 * A Word file, laid out as Word lays it out (docx-preview), in a frame that runs no
 * code: a document from anywhere is only looked at. The frame is as tall as its pages
 * and takes no press itself; a press on the glass over it is looked up inside.
 */
export function DocxPages({ bytes, picked, onPick, label }: PagesProps & { bytes: Uint8Array }) {
  const t = useTranslations("dashboard.translateTool.stage");
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<{ width: number; height: number; ready: boolean } | null>(null);
  const [wide, setWide] = useState(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const look = new ResizeObserver(() => setWide(el.clientWidth));
    look.observe(el);
    return () => look.disconnect();
  }, []);
  useEffect(() => {
    if (!ready) return;
    let live = true;
    setFailed(false);
    void (async () => {
      try {
        const { renderAsync } = await import("docx-preview");
        const doc = frame.current?.contentDocument;
        if (!doc || !live) return;
        doc.head.replaceChildren();
        doc.body.replaceChildren();
        await renderAsync(new Blob([bytes as BlobPart]), doc.body, doc.head, { renderAltChunks: false, renderChanges: false, renderComments: false, ignoreLastRenderedPageBreak: false, useBase64URL: true });
        const style = doc.createElement("style");
        style.textContent = "html,body{margin:0;background:transparent;overflow:hidden}.docx-wrapper{background:transparent!important;padding:0!important;gap:16px;display:flex;flex-flow:column;align-items:flex-start!important}.docx-wrapper>section.docx{box-shadow:none!important;margin:0!important}[data-lit]{background:var(--lit)!important}";
        // The light of the app's own paper (globals.css), told to a page that has none of its styles.
        doc.documentElement.style.setProperty("--lit", `rgb(${getComputedStyle(document.documentElement).getPropertyValue("--paper-lit")})`);
        doc.head.append(style);
        if (!live) return;
        const pages = Array.from(doc.querySelectorAll<HTMLElement>("section.docx"));
        const width = Math.max(300, ...pages.map((p) => p.offsetWidth));
        setState({ width, height: Math.max(200, doc.body.scrollHeight), ready: true });
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [bytes, ready]);
  useEffect(() => {
    const doc = frame.current?.contentDocument;
    if (!doc || !state) return;
    for (const was of Array.from(doc.querySelectorAll("[data-lit]"))) was.removeAttribute("data-lit");
    if (picked !== null) for (const mark of Array.from(doc.querySelectorAll(`[id="ix_${picked}"]`))) mark.closest("p")?.setAttribute("data-lit", "");
  }, [picked, state]);

  const scale = state && wide ? Math.min(1, wide / state.width) : 1;
  function press(e: React.MouseEvent<HTMLButtonElement>) {
    const doc = frame.current?.contentDocument;
    if (!doc || !state) return;
    const at = e.currentTarget.getBoundingClientRect();
    const target = doc.elementFromPoint((e.clientX - at.left) / scale, (e.clientY - at.top) / scale);
    const p = target?.closest("p");
    if (!target || !p) return;
    const marks = Array.from(p.querySelectorAll<HTMLElement>('[id^="ix_"]'));
    // A line with a tab in it holds two pieces: the one the press stands after.
    const before = marks.filter((m) => m === target || Boolean(m.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING));
    const mark = before[before.length - 1] ?? marks[0];
    if (mark) onPick(Number(mark.id.slice(3)));
  }
  return (
    <div ref={box} dir="ltr" data-testid="translate-page" data-ready={state?.ready || undefined} className="relative w-full overflow-hidden rounded-item" style={{ height: state ? state.height * scale : undefined }}>
      {!state && !failed && wait}
      {failed && <p role="alert" className="text-sm text-danger">{t("pageFailed")}</p>}
      <iframe ref={frame} title={label} sandbox="allow-same-origin" srcDoc="<!doctype html><html><head></head><body></body></html>" onLoad={() => setReady(true)} tabIndex={-1} style={{ width: state?.width ?? 900, height: state?.height ?? 10, transform: `scale(${scale})`, transformOrigin: "0 0", border: 0, position: "absolute", left: 0, top: 0, visibility: state ? "visible" : "hidden" }} />
      {state && <button type="button" aria-label={t("pickParagraph")} onClick={press} data-testid="translate-glass" className="absolute inset-0 h-full w-full cursor-pointer" />}
    </div>
  );
}

const share = (n: number, of: number) => `${(n / of) * 100}%`;

export function SlidePages({ bytes, picked, onPick, label }: PagesProps & { bytes: Uint8Array }) {
  const t = useTranslations("dashboard.translateTool.stage");
  const [slides, setSlides] = useState<SlideView[] | "failed" | null>(null);
  useEffect(() => {
    let live = true;
    let urls: string[] = [];
    void slidesOf(bytes).then(
      (r) => { urls = r.urls; if (live) setSlides(r.slides); else urls.forEach((u) => URL.revokeObjectURL(u)); },
      () => { if (live) setSlides("failed"); }
    );
    return () => { live = false; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [bytes]);
  if (slides === null) return wait;
  if (slides === "failed") return <p role="alert" className="text-sm text-danger">{t("pageFailed")}</p>;
  return (
    <div aria-label={label} role="group" className="space-y-4" data-testid="translate-page" data-ready>
      {slides.map((s, i) => (
        <div key={i} data-testid="translate-slide" className="relative w-full overflow-hidden rounded-item bg-paper text-button-ink" style={{ aspectRatio: `${s.width} / ${s.height}`, containerType: "inline-size", ...(s.background ? { background: s.background } : {}) }}>
          {s.shapes.map((b, j) => (
            <div key={j} className="absolute flex flex-col overflow-hidden" style={{ left: share(b.x, s.width), top: share(b.y, s.height), width: share(b.w, s.width), height: share(b.h, s.height), background: b.fill ?? undefined, border: b.line ? `1px solid ${b.line}` : undefined, justifyContent: b.anchor === "ctr" ? "center" : b.anchor === "b" ? "flex-end" : "flex-start", padding: b.paras.length > 0 ? "0.4cqw 0.8cqw" : 0 }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a picture out of the person's own file, held in this page's memory */}
              {b.image && <img src={b.image} alt="" className="h-full w-full object-fill" />}
              {b.paras.map((p, k) => (
                <p key={k} style={{ textAlign: p.align === "ctr" ? "center" : p.align === "r" ? "right" : "left", paddingInlineStart: `${p.level * 2 + (p.bullet ? 1.6 : 0)}cqw`, textIndent: p.bullet ? "-1.6cqw" : undefined, lineHeight: 1.15, margin: "0 0 0.5cqw" }}>
                  {p.bullet && <span aria-hidden="true" style={{ fontSize: `${(((p.bits[0]?.size ?? 18) * 12_700) / s.width) * 100}cqw` }}>• </span>}
                  {p.bits.map((w, n) => (
                    <Words key={n} piece={w.piece} picked={picked} onPick={onPick} style={{ fontSize: `${(((w.size ?? 18) * 12_700) / s.width) * 100}cqw`, fontWeight: w.bold ? 700 : undefined, fontStyle: w.italic ? "italic" : undefined, color: w.color ?? undefined, whiteSpace: "pre-wrap" }}>{w.text}</Words>
                  ))}
                </p>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function SheetPages({ bytes, picked, onPick, label }: PagesProps & { bytes: Uint8Array }) {
  const t = useTranslations("dashboard.translateTool.stage");
  const [sheets, setSheets] = useState<SheetView[] | "failed" | null>(null);
  useEffect(() => {
    let live = true;
    void sheetsOf(bytes).then((s) => { if (live) setSheets(s); }, () => { if (live) setSheets("failed"); });
    return () => { live = false; };
  }, [bytes]);
  if (sheets === null) return wait;
  if (sheets === "failed") return <p role="alert" className="text-sm text-danger">{t("pageFailed")}</p>;
  return (
    <div aria-label={label} role="group" className="space-y-4" data-testid="translate-page" data-ready>
      {sheets.map((s, i) => (
        <section key={i} className="overflow-x-auto rounded-item bg-paper p-3 text-button-ink">
          <h3 className="mb-2 text-xs font-semibold opacity-60">{s.name}</h3>
          <table className="w-full border-collapse text-[13px]">
            <tbody>
              {s.rows.map((row, r) => (
                <tr key={r} className="h-7">
                  {row.map((c, k) => (
                    <td key={k} className={`paper-cell whitespace-nowrap px-2 align-middle ${c.number ? "text-end tabular-nums" : ""} ${c.bold ? "font-semibold" : ""}`}>
                      <Words piece={c.piece} picked={picked} onPick={onPick}>{c.text}</Words>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {s.cut && <p className="mt-2 text-xs opacity-60">{t("sheetCut")}</p>}
        </section>
      ))}
    </div>
  );
}

type Place = { piece: number; page: number; x: number; y: number; w: number; h: number };

/** A PDF's own pages, painted as they are, with the places of its words over them. */
export function PdfPages({ bytes, plan, places, picked, onPick, label }: PagesProps & { bytes: Uint8Array; plan: PdfPlan; places: readonly Place[] }) {
  const t = useTranslations("dashboard.translateTool.stage");
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const [state, setState] = useState<"painting" | "ready" | "failed">("painting");
  useEffect(() => {
    let live = true;
    let close: (() => Promise<void>) | null = null;
    setState("painting");
    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 });
        close = () => task.destroy();
        const doc = await task.promise;
        for (let n = 1; n <= doc.numPages && live; n++) {
          const canvas = canvases.current[n - 1];
          if (!canvas) continue;
          const page = await doc.getPage(n);
          const scale = (Math.max(320, canvas.parentElement?.clientWidth ?? 600) / page.getViewport({ scale: 1 }).width) * Math.min(2, window.devicePixelRatio || 1);
          const viewport = page.getViewport({ scale });
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          await page.render({ canvas, viewport }).promise;
        }
        if (live) setState("ready");
      } catch {
        if (live) setState("failed");
      }
    })();
    return () => { live = false; void close?.().catch(() => {}); };
  }, [bytes]);
  return (
    <div aria-label={label} role="group" className="space-y-4" data-testid="translate-page" data-ready={state === "ready" || undefined}>
      {state === "failed" && <p role="alert" className="text-sm text-danger">{t("pageFailed")}</p>}
      {plan.pages.map((p, i) => (
        <div key={i} className="relative w-full overflow-hidden rounded-item bg-paper" style={{ aspectRatio: `${p.width} / ${p.height}` }}>
          <canvas ref={(el) => { canvases.current[i] = el; }} className="absolute inset-0 h-full w-full" />
          {!p.turned && places.filter((b) => b.page === i + 1).map((b, k) => (
            <button
              key={k}
              type="button"
              onClick={() => onPick(b.piece)}
              aria-pressed={picked === b.piece}
              aria-label={t("paragraph", { n: b.piece + 1 })}
              data-testid="translate-piece"
              data-piece={b.piece}
              // On the page's own ink: the light is laid over it as a marker pen's is.
              className={`absolute paper-piece mix-blend-multiply ${picked === b.piece ? LIT : "hover:bg-paper-lit/60"}`}
              style={{ left: share(b.x - 3, p.width), top: share(p.height - b.y - b.h - 2, p.height), width: share(b.w + 6, p.width), height: share(b.h + 4, p.height) }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
