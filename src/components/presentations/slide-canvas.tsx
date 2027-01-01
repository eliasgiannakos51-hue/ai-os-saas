"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { isRtlLocale } from "@/lib/pdf/rtl";
import { UNSPLASH_HOME_URL, withUnsplashUtm } from "@/lib/website-image-placeholders";
import { MAX_BULLET_CHARS, MAX_TITLE_CHARS, type Deck, type SlideChart } from "@/lib/presentations/deck";
import { bulletsMost } from "@/lib/presentations/by-hand";
import { chartShapes, formatChartValue } from "@/lib/presentations/chart-geometry";
import { CANVAS_H, CANVAS_W, CREDIT_BOX, layoutSlide, splitGaps, tallestPoint, type TextBox } from "@/lib/presentations/layout";
import { truncate } from "@/lib/text/truncate";
import { THEME_COLOURS, type DeckTheme } from "@/lib/presentations/themes";

/** Points as a share of the slide's own width, so one drawing is right at 170px and at 1920px. */
const pt = (n: number) => `${((n / (CANVAS_W * 72)) * 100).toFixed(4)}cqw`;
const pctX = (n: number) => `${((n / CANVAS_W) * 100).toFixed(4)}%`;
const pctY = (n: number) => `${((n / CANVAS_H) * 100).toFixed(4)}%`;
const hex = (v: string) => `#${v}`;

/**
 * ONE SLIDE, DRAWN (docs/design/approved/12-Slides.png): the small picture at
 * the side, the open one in the middle and the one on the wall are this
 * component at three sizes. Its boxes are lib/presentations/layout.ts's, which
 * PowerPoint and the PDF draw too, so what is seen is what is downloaded.
 *
 * With `onWrite`, its title and its points are typed over where they stand: a
 * press opens the words, leaving them or Ctrl/Cmd+Enter keeps them, Esc does not.
 */
export function SlideCanvas({
  deck,
  index,
  imageUrl,
  sourceText,
  onWrite,
  label,
}: {
  deck: Deck;
  index: number;
  imageUrl: string | null;
  /** Where the slide's chart came from, in words. */
  sourceText?: string;
  onWrite?: (patch: { title?: string; bullets?: string[] }) => void;
  /** What it is called to somebody who cannot see it; none on a small picture whose button is named. */
  label?: string;
}) {
  const t = useTranslations("presentations");
  const [open, setOpen] = useState<"title" | "bullets" | null>(null);
  useEffect(() => setOpen(null), [index]);
  const slide = deck.slides[index];
  if (!slide) return null;
  const theme: DeckTheme = deck.theme ?? "plain";
  const c = THEME_COLOURS[theme];
  const rtl = isRtlLocale(deck.locale);
  const tones = { ink: hex(c.ink), body: hex(c.body), muted: hex(c.muted), photo: "#ffffff", photoMuted: "#e5e7eb" };
  const photo = slide.image?.kind === "unsplash" ? slide.image : null;

  const words = (text: string): ReactNode =>
    splitGaps(text).map((piece, i) =>
      piece.gap ? (
        <span key={i} data-testid="slide-gap" style={{ border: `max(1px, ${pt(0.75)}) dashed ${hex(c.accent)}`, borderRadius: pt(3), padding: `0 ${pt(4)}` }}>
          {piece.text}
        </span>
      ) : (
        <span key={i}>{piece.text}</span>
      )
    );

  function textBox(box: TextBox, key: number) {
    const at: CSSProperties = { position: "absolute", left: pctX(box.x), top: pctY(box.y), width: pctX(box.w), height: pctY(box.h) };
    const type: CSSProperties = { fontSize: pt(box.size), lineHeight: 1.2, color: tones[box.tone], fontWeight: box.bold ? 700 : 400, fontStyle: box.italic ? "italic" : undefined, textAlign: "start" };
    const valign: CSSProperties = { display: "flex", flexDirection: "column", justifyContent: box.valign === "middle" ? "center" : box.valign === "bottom" ? "flex-end" : "flex-start" };
    const body = box.bulleted ? (
      <ul style={{ ...type, margin: 0, padding: 0, listStyle: "none", width: "100%" }}>
        {box.lines.map((line, i) => (
          <li key={i} style={{ display: "flex", marginBottom: i < box.lines.length - 1 ? pt(box.size * 0.42) : 0 }}>
            <span aria-hidden="true" style={{ flex: "none", width: pt(box.size * 1.35), color: hex(c.accent) }}>•</span>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{words(line)}</span>
          </li>
        ))}
      </ul>
    ) : (
      box.lines.map((line, i) => (
        <span key={i} role={box.id === "title" && label ? "heading" : undefined} aria-level={box.id === "title" && label ? 2 : undefined} style={{ ...type, display: "block", width: "100%", overflowWrap: "anywhere" }}>
          {words(line)}
        </span>
      ))
    );
    const field = box.field;
    if (!onWrite || !field) return <div key={key} data-box={box.id} style={{ ...at, ...valign }}>{body}</div>;
    if (open === field) {
      return (
        <WordsBox
          key={key}
          style={{ ...at, ...type, color: tones[box.tone] }}
          ground={hex(c.ground)}
          line={hex(c.accent)}
          initial={field === "title" ? slide.title : slide.bullets.join("\n")}
          lines={field === "title" ? 1 : bulletsMost(slide)}
          max={field === "title" ? MAX_TITLE_CHARS : MAX_BULLET_CHARS}
          label={field === "title" ? t("stage.titleWords") : t("stage.pointsWords")}
          onDone={(value) => {
            setOpen(null);
            if (value !== null) onWrite(field === "title" ? { title: value } : { bullets: value.split("\n") });
          }}
        />
      );
    }
    return (
      <button
        key={key}
        type="button"
        data-box={box.id}
        data-testid={`slide-write-${field}`}
        aria-label={`${field === "title" ? t("stage.titleWords") : t("stage.pointsWords")}: ${box.lines.join(" · ")}`}
        onClick={() => setOpen(field)}
        className="cursor-text outline-offset-4 hover:outline hover:outline-1"
        style={{ ...at, ...valign, outlineColor: hex(c.line) }}
      >
        {body}
      </button>
    );
  }

  return (
    <div
      role={label ? "group" : undefined}
      aria-label={label}
      dir={rtl ? "rtl" : "ltr"}
      lang={deck.locale}
      data-testid="slide-canvas"
      data-theme-name={theme}
      style={{ position: "relative", width: "100%", aspectRatio: "16 / 9", containerType: "inline-size", background: hex(c.ground), overflow: "hidden" }}
    >
      {layoutSlide(deck, index, { rtl, hasImage: Boolean(imageUrl), source: sourceText }).map((box, i) => {
        const at: CSSProperties = { position: "absolute", left: pctX(box.x), top: pctY(box.y), width: pctX(box.w), height: pctY(box.h) };
        if (box.kind === "text") return textBox(box, i);
        if (box.kind === "band") return <div key={i} style={{ ...at, background: "rgb(0 0 0 / 0.62)" }} />;
        if (box.kind === "bar") return <div key={i} style={{ ...at, background: hex(c.accent) }} />;
        if (box.kind === "chart") return slide.chart ? <div key={i} style={at}><CanvasChart chart={slide.chart} w={box.w} h={box.h} theme={theme} locale={deck.locale} /></div> : null;
        return imageUrl ? (
          <div key={i} style={at}>
            <Image src={imageUrl} alt={label ? (slide.imageQuery ?? slide.title) : ""} fill unoptimized sizes="100vw" style={{ objectFit: "cover" }} />
          </div>
        ) : null;
      })}
      {imageUrl && photo && (
        <p style={{ position: "absolute", margin: 0, left: pctX(CREDIT_BOX.x), top: pctY(CREDIT_BOX.y), width: pctX(CREDIT_BOX.w), fontSize: pt(CREDIT_BOX.size), color: slide.layout === "title" ? tones.photoMuted : tones.muted }}>
          {t.rich("result.photoBy", {
            name: photo.photographerName,
            // A link inside a small picture that is itself a button would be a link inside a button.
            author: (chunks) => (label ? <a href={withUnsplashUtm(photo.photographerUrl)} target="_blank" rel="noreferrer" className="underline">{chunks}</a> : <span>{chunks}</span>),
            unsplash: (chunks) => (label ? <a href={UNSPLASH_HOME_URL} target="_blank" rel="noreferrer" className="underline">{chunks}</a> : <span>{chunks}</span>),
          })}
        </p>
      )}
    </div>
  );
}

function WordsBox({ style, ground, line, initial, lines, max, label, onDone }: { style: CSSProperties; ground: string; line: string; initial: string; lines: number; max: number; label: string; onDone: (value: string | null) => void }) {
  const [value, setValue] = useState(initial);
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  function finish(keep: boolean) {
    if (done.current) return;
    done.current = true;
    onDone(keep && value !== initial ? value : null);
  }
  return (
    <textarea
      ref={field}
      value={value}
      aria-label={label}
      data-testid="slide-words"
      // The points are one to a line; a title is one line.
      onChange={(e) => setValue(e.target.value.split("\n").slice(0, lines).map((l) => l.slice(0, max)).join("\n"))}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") finish(false);
        else if (e.key === "Enter" && (lines === 1 || e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          finish(true);
        }
      }}
      className="resize-none outline-none"
      style={{ ...style, background: ground, boxShadow: `0 0 0 2px ${line}`, padding: 0 }}
    />
  );
}

/** The slide's chart: a value over every bar and its name under it, or a pie with its list beside it. */
function CanvasChart({ chart, w, h, theme, locale }: { chart: SlideChart; w: number; h: number; theme: DeckTheme; locale: string }) {
  const c = THEME_COLOURS[theme];
  // Drawn in points, so the type in it is the slide's own.
  const width = w * 72;
  const height = h * 72;
  const size = chart.points.length > 10 ? 6.5 : 9;
  const said = `${chart.title}. ${chart.points.map((p) => `${p.label}: ${formatChartValue(p.value, locale)}`).join(", ")}`;
  if (chart.kind === "pie") {
    const side = Math.min(height, width * 0.5);
    const row = Math.min(14, height / chart.points.length);
    return (
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={said} data-testid="canvas-chart" data-kind="pie" style={{ width: "100%", height: "100%" }} direction="ltr">
        <g transform={`translate(0 ${(height - side) / 2})`}>
          {chartShapes(chart, side, side).slices.map((s, i) => <path key={i} d={s.path} fill={hex(c.slices[i % c.slices.length])} />)}
        </g>
        {chart.points.map((p, i) => {
          const y = (height - row * chart.points.length) / 2 + row * i;
          return (
            <g key={i}>
              <rect x={side + 14} y={y + row / 2 - 3.5} width={7} height={7} fill={hex(c.slices[i % c.slices.length])} />
              <text x={side + 26} y={y + row / 2 + size * 0.35} fontSize={Math.min(size, row * 0.75)} fill={hex(c.body)}>{`${p.label}: ${formatChartValue(p.value, locale)}`}</text>
            </g>
          );
        })}
      </svg>
    );
  }
  const plotH = height - 34;
  const shapes = chartShapes(chart, width, plotH);
  const tallest = tallestPoint(chart.points);
  const slot = width / Math.max(1, chart.points.length);
  const most = Math.max(3, Math.floor(slot / (size * 0.56)));
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={said} data-testid="canvas-chart" data-kind={chart.kind} style={{ width: "100%", height: "100%" }} direction="ltr">
      <g transform="translate(0 14)">
        {shapes.bars.map((b, i) => <rect key={i} x={b.x} y={b.y} width={b.w} height={Math.max(b.h, 0.5)} rx={2} fill={hex(i === tallest ? c.accent : c.tint)} />)}
        {shapes.line.length > 0 && <polyline points={shapes.line.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={hex(c.accent)} strokeWidth={2} strokeLinejoin="round" />}
        <line x1={0} y1={shapes.zero} x2={width} y2={shapes.zero} stroke={hex(c.line)} strokeWidth={1} />
        {chart.points.map((p, i) => {
          const line = chart.kind === "line";
          const x = line ? (shapes.line[i]?.x ?? 0) : (shapes.bars[i]?.x ?? 0) + (shapes.bars[i]?.w ?? 0) / 2;
          const y = line ? (shapes.line[i]?.y ?? 0) : (shapes.bars[i]?.y ?? 0);
          // The first and last point of a line stand on the chart's edges; their words stay inside.
          const anchor = line && i === 0 ? "start" : line && i === chart.points.length - 1 ? "end" : "middle";
          return (
            <g key={i}>
              <text x={x} y={y - 4} textAnchor={anchor} fontSize={size} fill={hex(c.ink)}>{formatChartValue(p.value, locale)}</text>
              <text x={x} y={plotH + 13} textAnchor={anchor} fontSize={size} fill={hex(c.muted)}>{truncate(p.label, most)}</text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
