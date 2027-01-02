"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Copy, Plus, Trash2, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { SlideCanvas } from "@/components/presentations/slide-canvas";
import { ACTION } from "@/components/shell/tool-shell-styles";
import { MAX_BULLET_CHARS, MAX_NOTES_CHARS, MAX_TITLE_CHARS, type Deck, type Slide, type SlideChart } from "@/lib/presentations/deck";
import { addSlide, bulletsMost, canAdd, copySlide, indexAfterMove, moveSlide, removeSlide, writeOn } from "@/lib/presentations/by-hand";
import { DECK_THEMES, THEME_COLOURS } from "@/lib/presentations/themes";

/**
 * THE SLIDES SCREEN THE OWNER APPROVED (docs/design/approved/12-Slides.png,
 * «4. SLIDES: ΝΕΑ ΟΘΟΝΗ»), behind the switch "slides-stage": every slide small
 * at the side, one open in the middle, its speaker notes under it.
 *
 * WHAT IS DONE BY HAND COSTS NOTHING AND IS SAVED BY ITSELF: a slide dragged to
 * another place or moved with the arrows, a new one, a copy, one taken out, and
 * the words on it typed over. The parent keeps the deck and saves it
 * (components/presentations/presentations-shell.tsx, `handChange`); «Undo» is
 * its list of what the deck was before.
 */
export function SlidesStage({
  deck,
  at,
  onAt,
  onChange,
  onUndo,
  canUndo,
  saving,
  imageUrlFor,
  sourceText,
  wide,
  busy,
  own = true,
}: {
  deck: Deck;
  at: number;
  onAt: (index: number) => void;
  onChange: (next: Deck, at?: number) => void;
  onUndo: () => void;
  canUndo: boolean;
  /** Whether the last change by hand has reached the account. */
  saving: "saved" | "saving" | "failed" | null;
  imageUrlFor: (slide: Slide) => string | null;
  sourceText: (chart: SlideChart) => string;
  /** The editor layout: the small slides stand at the side on a computer. In the narrower old pane they lie on top. */
  wide: boolean;
  /** A change by words is under way: nothing is changed by hand under it. */
  busy: boolean;
  /** False for a presentation that somebody else has (components/team/team-slides.tsx): the file its chart is drawn from is not theirs to open. */
  own?: boolean;
}) {
  const t = useTranslations("presentations");
  const strip = useRef<HTMLOListElement>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const slide = deck.slides[at];
  const n = deck.slides.length;

  // The open slide's small picture is kept in sight, also when an arrow key moves it.
  useEffect(() => {
    strip.current?.querySelector(`[data-index="${at}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [at]);

  function move(from: number, to: number) {
    if (busy || to < 0 || to >= n || from === to) return;
    onChange(moveSlide(deck, from, to), indexAfterMove(at, from, to));
  }

  // Literal keys, so the message slicer can bound them.
  const themeNames = { warm: t("stage.themes.warm"), plain: t("stage.themes.plain"), night: t("stage.themes.night"), sea: t("stage.themes.sea") };
  const tool = `${ACTION} disabled:opacity-40`;

  return (
    <div className={`flex min-h-0 w-full flex-col gap-4 ${wide ? "lg:flex-row lg:gap-7" : ""}`} data-testid="slides-stage">
      <nav aria-label={t("stage.all")} className={wide ? "lg:w-[170px] lg:shrink-0" : ""}>
        <ol ref={strip} className={`flex gap-2.5 overflow-x-auto p-1 ${wide ? "lg:sticky lg:top-0 lg:max-h-[calc(100vh-14rem)] lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto" : ""}`}>
          {deck.slides.map((s, i) => (
            <li
              key={i}
              data-index={i}
              draggable={!busy}
              onDragStart={(e) => {
                setDragged(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i));
              }}
              onDragOver={(e) => {
                if (dragged === null) return;
                e.preventDefault();
                setOver(i);
              }}
              onDragEnd={() => { setDragged(null); setOver(null); }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged !== null) move(dragged, i);
                setDragged(null);
                setOver(null);
              }}
              className={`flex w-[150px] shrink-0 items-start gap-2 text-[11px] text-muted ${wide ? "lg:w-full" : ""} ${dragged === i ? "opacity-40" : ""}`}
            >
              <span className={`w-4 shrink-0 pt-0.5 text-end tabular-nums ${i === at ? "text-foreground" : ""}`} aria-hidden="true">{i + 1}</span>
              <button
                type="button"
                onClick={() => onAt(i)}
                onKeyDown={(e) => {
                  if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                  e.preventDefault();
                  move(i, i + (e.key === "ArrowUp" ? -1 : 1));
                }}
                aria-current={i === at ? "true" : undefined}
                aria-label={t("stage.openSlide", { n: i + 1, title: s.title || s.bullets[0] || "" })}
                data-testid="slide-thumb"
                className={`block min-w-0 flex-1 overflow-hidden rounded-item text-start outline outline-2 outline-offset-2 ${i === at ? "outline-foreground" : over === i && dragged !== i ? "outline-muted" : "outline-transparent hover:outline-border"}`}
              >
                <SlideCanvas deck={deck} index={i} imageUrl={imageUrlFor(s)} />
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {slide && (
        <div className="mx-auto flex w-full min-w-0 max-w-[840px] flex-col gap-3">
          <div role="toolbar" aria-label={t("stage.tools")} className="flex flex-wrap items-center gap-1" data-testid="slides-tools">
            <button type="button" disabled={busy || !canAdd(deck)} onClick={() => onChange(addSlide(deck, at, t("stage.newTitle")), at + 1)} aria-label={t("stage.add")} title={t("stage.add")} data-testid="slide-add" className={tool}><Plus className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" disabled={busy || !canAdd(deck)} onClick={() => onChange(copySlide(deck, at), at + 1)} aria-label={t("stage.copy")} title={t("stage.copy")} data-testid="slide-copy" className={tool}><Copy className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" disabled={busy || at === 0} onClick={() => move(at, at - 1)} aria-label={t("stage.earlier")} title={t("stage.earlier")} data-testid="slide-earlier" className={tool}><ChevronUp className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" disabled={busy || at === n - 1} onClick={() => move(at, at + 1)} aria-label={t("stage.later")} title={t("stage.later")} data-testid="slide-later" className={tool}><ChevronDown className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" disabled={busy || n <= 1} onClick={() => onChange(removeSlide(deck, at), Math.min(at, n - 2))} aria-label={t("stage.remove")} title={t("stage.remove")} data-testid="slide-remove" className={tool}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" disabled={busy || !canUndo} onClick={onUndo} aria-label={t("stage.undo")} title={t("stage.undo")} data-testid="slide-undo" className={tool}><Undo2 className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /></button>
            <span role="status" data-testid="slides-saved" data-state={saving ?? "none"} className={`px-2 text-xs ${saving === "failed" ? "text-danger" : "text-muted"}`}>
              {saving === "saving" ? t("stage.saving") : saving === "saved" ? t("stage.saved") : saving === "failed" ? t("stage.notSaved") : ""}
            </span>
            <div role="radiogroup" aria-label={t("stage.colours")} className="ms-auto flex items-center">
              {DECK_THEMES.map((name) => {
                const on = (deck.theme ?? "plain") === name;
                const c = THEME_COLOURS[name];
                return (
                  <button key={name} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => !on && onChange({ ...deck, theme: name })} aria-label={themeNames[name]} title={themeNames[name]} data-testid="slides-theme" data-theme-name={name} className="flex h-11 w-9 items-center justify-center disabled:opacity-40">
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full border outline outline-2 outline-offset-1 ${on ? "outline-foreground" : "outline-transparent"}`} style={{ background: `#${c.ground}`, borderColor: `#${c.line}` }}>
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: `#${c.accent}` }} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-hidden rounded-card outline outline-2 outline-offset-2 outline-foreground" data-testid="slide-open">
            <SlideCanvas
              deck={deck}
              index={at}
              imageUrl={imageUrlFor(slide)}
              sourceText={slide.chart ? sourceText(slide.chart) : undefined}
              label={t("stage.slideOf", { n: at + 1, total: n })}
              onWrite={busy ? undefined : (patch) => onChange(writeOn(deck, at, patch))}
            />
          </div>
          {slide.chart && own && (
            <Link href={`/dashboard/data-analysis?id=${encodeURIComponent(slide.chart.source.dataId)}`} className="inline-flex min-h-[44px] items-center self-start text-xs text-muted underline underline-offset-2 hover:text-foreground">
              {t("chart.openFile")}
            </Link>
          )}

          <NotesField value={slide.notes} label={t("result.notes")} hint={t("stage.notesHint")} disabled={busy} onDone={(notes) => onChange(writeOn(deck, at, { notes }))} />

          {/* THE SAME WORDS, IN FIELDS, on a phone: on a slide 350 pixels
              wide the points are 7 pixels tall, too small to press or type in. */}
          <details className="rounded-card bg-panel px-4 lg:hidden" data-testid="slide-fields">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm text-foreground">{t("stage.words")}</summary>
            <SlideFields slide={slide} disabled={busy} onDone={(patch) => onChange(writeOn(deck, at, patch))} />
          </details>
        </div>
      )}
    </div>
  );
}

function NotesField({ value, label, hint, disabled, onDone }: { value: string; label: string; hint: string; disabled: boolean; onDone: (v: string) => void }) {
  const [text, setText] = useState(value), box = useRef<HTMLTextAreaElement>(null);
  // Never under the hand of whoever is writing in it: another may have written in the same notes.
  useEffect(() => { if (document.activeElement !== box.current) setText(value); }, [value]);
  return (
    <label className="flex flex-col gap-1 rounded-card border border-border bg-panel px-3.5 py-3">
      <span className="text-xs text-muted">{label}</span>
      <textarea
        ref={box}
        value={text}
        disabled={disabled}
        rows={2}
        maxLength={MAX_NOTES_CHARS}
        placeholder={hint}
        data-testid="slide-notes"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text.trim() !== value && onDone(text)}
        className="w-full resize-y bg-transparent text-sm leading-relaxed text-foreground outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-foreground/40"
      />
    </label>
  );
}

function SlideFields({ slide, disabled, onDone }: { slide: Slide; disabled: boolean; onDone: (patch: { title?: string; bullets?: string[] }) => void }) {
  const tStage = useTranslations("presentations.stage");
  const [title, setTitle] = useState(slide.title);
  const [points, setPoints] = useState(slide.bullets.join("\n"));
  const all = useRef<HTMLDivElement>(null), stored = slide.bullets.join("\n");
  useEffect(() => { if (!all.current?.contains(document.activeElement)) { setTitle(slide.title); setPoints(stored); } }, [slide.title, stored]);
  const box = "w-full rounded-item bg-background px-3 py-2 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-foreground/40";
  return (
    <div ref={all} className="flex flex-col gap-3 pb-4">
      <label className="flex flex-col gap-1 text-xs text-muted">
        {tStage("titleWords")}
        <input value={title} disabled={disabled} maxLength={MAX_TITLE_CHARS} data-testid="slide-field-title" onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== slide.title && onDone({ title })} className={`${box} min-h-[44px]`} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        {tStage("pointsWords")}
        <textarea value={points} disabled={disabled} rows={5} data-testid="slide-field-points" onChange={(e) => setPoints(e.target.value.split("\n").slice(0, bulletsMost(slide)).map((l) => l.slice(0, MAX_BULLET_CHARS)).join("\n"))} onBlur={() => points !== slide.bullets.join("\n") && onDone({ bullets: points.split("\n") })} className={box} />
      </label>
    </div>
  );
}
