"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Maximize, StickyNote, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { SlideCanvas } from "@/components/presentations/slide-canvas";
import type { Deck, Slide, SlideChart } from "@/lib/presentations/deck";

/** How far a finger goes before it is a turn of the page and not a press. */
const SWIPE = 50;
/** The buttons leave the wall this long after the last movement. */
const QUIET_MS = 2_500;

/**
 * «PRESENT» (docs/design/approved/12-Slides.png): the deck on the whole
 * screen. Arrows, space, Page Up/Down, Home and End turn it, so do a press on
 * either side and a swipe; Esc ends it.
 *
 * THE NOTES IN A SECOND WINDOW, for the speaker's own screen: this slide's
 * notes, the next slide and the time gone. It is the same page drawn into
 * another window, so the two cannot be on different slides, and the arrows work
 * from either. Where the browser refuses the window (a phone, a blocked pop-up)
 * the notes show under the slide instead.
 */
export function PresentMode({
  deck,
  start,
  imageUrlFor,
  sourceText,
  onClose,
}: {
  deck: Deck;
  start: number;
  imageUrlFor: (slide: Slide) => string | null;
  sourceText: (chart: SlideChart) => string;
  onClose: (at: number) => void;
}) {
  const t = useTranslations("presentations.stage");
  const [at, setAt] = useState(start);
  const [quiet, setQuiet] = useState(false);
  const [notes, setNotes] = useState<"off" | "window" | "here">("off");
  const [away, setAway] = useState<HTMLElement | null>(null);
  const [seconds, setSeconds] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const other = useRef<Window | null>(null);
  const finger = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const last = deck.slides.length - 1;
  const atRef = useRef(at);
  atRef.current = at;

  const close = useCallback(() => {
    other.current?.close();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    onClose(atRef.current);
  }, [onClose]);

  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const to = (v: number) => { e.preventDefault(); setAt(Math.min(last, Math.max(0, v))); };
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) {
        // A focused button keeps its own space and Enter.
        if ((e.key === " " || e.key === "Enter") && (e.target as HTMLElement | null)?.closest?.("button")) return;
        to(atRef.current + 1);
      } else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) to(atRef.current - 1);
      else if (e.key === "Home") to(0);
      else if (e.key === "End") to(last);
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    },
    [last, close]
  );

  useEffect(() => {
    root.current?.focus();
    // Refused by some phones: the deck still covers the page.
    void root.current?.requestFullscreen?.().catch(() => {});
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at the start
  }, [onKey]);

  useEffect(() => {
    const began = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - began) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => () => other.current?.close(), []);

  // The buttons go away by themselves, and come back with any movement.
  const wake = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stir = useCallback(() => {
    setQuiet(false);
    if (wake.current) clearTimeout(wake.current);
    wake.current = setTimeout(() => setQuiet(true), QUIET_MS);
  }, []);
  useEffect(() => {
    stir();
    return () => { if (wake.current) clearTimeout(wake.current); };
  }, [stir]);

  function toggleNotes() {
    if (notes !== "off") {
      other.current?.close();
      other.current = null;
      setAway(null);
      setNotes("off");
      return;
    }
    const win = window.matchMedia("(pointer: coarse)").matches ? null : window.open("", "ionexa-notes", "popup,width=960,height=640");
    if (!win) { setNotes("here"); return; }
    win.document.title = t("notesTitle", { title: deck.title });
    for (const name of ["class", "lang", "dir", "data-font-size", "data-theme"]) {
      const v = document.documentElement.getAttribute(name);
      if (v) win.document.documentElement.setAttribute(name, v);
    }
    win.document.head.replaceChildren(...[...document.head.querySelectorAll('link[rel="stylesheet"], style')].map((node) => win.document.importNode(node, true)));
    win.document.body.className = document.body.className;
    const host = win.document.createElement("div");
    win.document.body.replaceChildren(host);
    win.addEventListener("keydown", onKey);
    win.addEventListener("pagehide", () => { other.current = null; setAway(null); setNotes("off"); });
    other.current = win;
    setAway(host);
    setNotes("window");
  }

  const slide = deck.slides[at];
  const next = deck.slides[at + 1];
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const control = "inline-flex h-11 w-11 items-center justify-center rounded-item text-foreground hover:bg-panel-hover disabled:opacity-40";

  return (
    <>
      {createPortal(
        <div
          ref={root}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={t("presenting", { title: deck.title })}
          data-testid="present"
          data-at={at}
          className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background outline-none ${quiet ? "cursor-none" : ""}`}
          onPointerMove={stir}
          onPointerDown={(e) => { stir(); swiped.current = false; finger.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={(e) => {
            const from = finger.current;
            finger.current = null;
            if (!from) return;
            const dx = e.clientX - from.x;
            if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(e.clientY - from.y)) return;
            swiped.current = true;
            setAt((v) => Math.min(last, Math.max(0, v + (dx < 0 ? 1 : -1))));
          }}
          onClick={(e) => {
            if (swiped.current || (e.target as HTMLElement).closest("button, a")) return;
            const first = e.clientX < window.innerWidth / 3;
            setAt((v) => Math.min(last, Math.max(0, v + (first ? -1 : 1))));
          }}
        >
          <div style={{ width: notes === "here" ? "min(100vw, calc(62vh * 16 / 9))" : "min(100vw, calc(100vh * 16 / 9))" }} data-testid="present-slide">
            {slide && <SlideCanvas deck={deck} index={at} imageUrl={imageUrlFor(slide)} sourceText={slide.chart ? sourceText(slide.chart) : undefined} label={t("slideOf", { n: at + 1, total: last + 1 })} />}
          </div>
          {notes === "here" && (
            <p data-testid="present-notes-here" className="w-full max-w-3xl overflow-y-auto px-6 py-4 text-base leading-relaxed text-foreground">{slide?.notes || t("noNotes")}</p>
          )}
          <div data-testid="present-controls" className={`absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-background/70 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] transition-opacity duration-300 focus-within:opacity-100 ${quiet ? "opacity-0" : ""}`}>
            <button type="button" disabled={at === 0} onClick={() => setAt(at - 1)} aria-label={t("previous")} data-testid="present-previous" className={control}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
            <span className="min-w-[4.5rem] text-center text-sm tabular-nums text-foreground" aria-live="polite">{at + 1} / {last + 1}</span>
            <button type="button" disabled={at === last} onClick={() => setAt(at + 1)} aria-label={t("next")} data-testid="present-next" className={control}><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
            <button type="button" onClick={toggleNotes} aria-pressed={notes !== "off"} aria-label={t("notesWindow")} title={t("notesWindow")} data-testid="present-notes" className={control}><StickyNote className="h-5 w-5" aria-hidden="true" /></button>
            <button type="button" onClick={() => (document.fullscreenElement ? void document.exitFullscreen().catch(() => {}) : void root.current?.requestFullscreen?.().catch(() => {}))} aria-label={t("fullScreen")} title={t("fullScreen")} data-testid="present-full" className={control}><Maximize className="h-5 w-5" aria-hidden="true" /></button>
            <button type="button" onClick={close} aria-label={t("stop")} title={t("stop")} data-testid="present-stop" className={control}><X className="h-5 w-5" aria-hidden="true" /></button>
          </div>
        </div>,
        document.body
      )}
      {away &&
        createPortal(
          <div data-testid="notes-window" className="grid min-h-screen grid-cols-[3fr_2fr] gap-6 bg-background p-6 text-foreground">
            <section className="flex flex-col gap-4">
              <p className="flex items-baseline gap-4 tabular-nums">
                <span className="text-3xl font-semibold">{clock}</span>
                <span className="text-muted">{at + 1} / {last + 1}</span>
              </p>
              <h1 className="text-lg font-semibold">{slide?.title}</h1>
              <p data-testid="notes-window-text" className="text-xl leading-relaxed">{slide?.notes || t("noNotes")}</p>
            </section>
            <section className="flex flex-col gap-3">
              <p className="text-sm text-muted">{next ? t("upNext") : t("lastSlide")}</p>
              {next && <SlideCanvas deck={deck} index={at + 1} imageUrl={imageUrlFor(next)} />}
            </section>
          </div>,
          away
        )}
    </>
  );
}
