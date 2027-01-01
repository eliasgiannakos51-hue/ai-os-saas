import React from "react";
import { Document, Page, Text, View, Image as PdfImage, Link, StyleSheet, Svg, Rect, Polyline, Path, Line } from "@react-pdf/renderer";
import { pdfFontFamily } from "@/lib/pdf/font-stack";
import { isRtlLocale } from "@/lib/pdf/rtl";
import { breakCjkRuns, cjkCharsPerLine } from "@/lib/pdf/cjk-wrap";
import { UNSPLASH_HOME_URL, withUnsplashUtm } from "@/lib/website-image-placeholders";
import type { Deck, Slide, SlideChart } from "@/lib/presentations/deck";
import { chartShapes, formatChartValue } from "@/lib/presentations/chart-geometry";
import type { LoadedImage } from "@/lib/presentations/images";
import { THEME_COLOURS, type DeckTheme } from "@/lib/presentations/themes";
import { truncate } from "@/lib/text/truncate";
import { CREDIT_BOX, layoutSlide, tallestPoint } from "@/lib/presentations/layout";

/**
 * THE SECOND PAGE SHAPE THIS APP DRAWS, AND WHY IT IS NOT THE FIRST.
 *
 * lib/pdf/document.tsx is an A4 portrait page of prose: headings,
 * paragraphs, lists. A slide is a 16:9 landscape canvas with one title
 * and a handful of lines on it, and forcing it through the document
 * renderer would give a person a PDF that reads like a memo about their
 * presentation rather than the presentation.
 *
 * WHAT IS THE SAME, because it is the part that goes wrong quietly. The
 * font family is derived from the deck's own language through
 * pdfFontFamily(locale) — never named here — so an Arabic deck leads
 * with the Arabic face and its spaces shape correctly, and Chinese is
 * broken onto lines by cjk-wrap.ts because the engine's breaker cannot.
 * scripts/tests/pdf-font-stack.test.mjs checks this file for both, in
 * the same clause it checks document.tsx.
 *
 * THE CANVAS IS THE .PPTX CANVAS: 10 x 5.625 inches, here in points
 * (720 x 405), so the two exports of one deck lay out alike.
 */
const PAGE_W = 720;
const PAGE_H = 405;
const PAD = 36;
const COLUMN_W = PAGE_W - PAD * 2;

function sheetFor(fontFamily: string[]) {
  return StyleSheet.create({
    page: { fontFamily, backgroundColor: "#ffffff", color: "#1a1a1a", padding: PAD },
    title: { fontFamily, fontSize: 26, fontWeight: 700 },
    subtitle: { fontFamily, fontSize: 13, color: "#6b7280", marginTop: 8 },
    sectionTitle: { fontFamily, fontSize: 24, fontWeight: 700 },
    heading: { fontFamily, fontSize: 18, fontWeight: 700, marginBottom: 10 },
    bulletRow: { flexDirection: "row", marginBottom: 5 },
    bulletMarker: { fontFamily, width: 14, color: "#6b7280", fontSize: 11 },
    bulletText: { fontFamily, flex: 1, fontSize: 11 },
    quote: { fontFamily, fontSize: 17, fontStyle: "italic" },
    quoteBy: { fontFamily, fontSize: 11, color: "#6b7280", marginTop: 10 },
    caption: { fontFamily, fontSize: 11, fontWeight: 700, marginTop: 6 },
    notes: { fontFamily, fontSize: 7.5, color: "#6b7280" },
    credit: { fontFamily, fontSize: 7, color: "#9ca3af" },
    chartValues: { fontFamily, fontSize: 8, color: "#1a1a1a", marginTop: 6 },
    footer: { position: "absolute", bottom: 12, left: PAD, right: PAD, fontFamily, fontSize: 7, color: "#9ca3af" },
    accentBar: { width: 6, backgroundColor: "#f97316", marginRight: 12 },
  });
}
type Sheet = ReturnType<typeof sheetFor>;

function imageSrc(image: LoadedImage) {
  return { data: Buffer.from(image.base64, "base64"), format: image.mediaType === "image/png" ? ("png" as const) : ("jpg" as const) };
}

function wrap(text: string, width: number, fontSize: number): string {
  return breakCjkRuns(text, cjkCharsPerLine(width, fontSize));
}

function Bullets({ slide, styles, width, align }: { slide: Slide; styles: Sheet; width: number; align: "left" | "right" }) {
  return (
    <View>
      {slide.bullets.map((b, i) => (
        <View key={i} style={[styles.bulletRow, align === "right" ? { flexDirection: "row-reverse" } : {}]}>
          <Text style={[styles.bulletMarker, { textAlign: align }]}>•</Text>
          <Text style={[styles.bulletText, { textAlign: align }]}>{wrap(b, width - 14, 11)}</Text>
        </View>
      ))}
    </View>
  );
}

function Credit({ slide, styles, align }: { slide: Slide; styles: Sheet; align: "left" | "right" }) {
  if (!slide.image || slide.image.kind !== "unsplash") return null;
  return (
    <Text style={[styles.credit, { textAlign: align, marginTop: 4 }]}>
      <CreditWords image={slide.image} />
    </Text>
  );
}

/** Whose photo it is, as Unsplash asks for it: the same words in the old layout and in the laid-out one. */
function CreditWords({ image }: { image: { photographerUrl: string; photographerName: string } }) {
  return (
    <>
      Photo by <Link src={withUnsplashUtm(image.photographerUrl)}>{image.photographerName}</Link> on <Link src={UNSPLASH_HOME_URL}>Unsplash</Link>
    </>
  );
}

const CHART_COLOURS = ["#f97316", "#1a1a1a", "#6b7280", "#fdba74", "#9ca3af", "#c2410c", "#d1d5db", "#fed7aa"];

/**
 * A CHART, DRAWN: the shapes from lib/presentations/chart-geometry.ts (the
 * same the page draws), then every point with its value in words under it
 * — on paper there is no hover, and a bar without its number is a claim
 * the reader cannot check — then where the numbers came from.
 */
function ChartBlock({ chart, width, height, styles, align, locale, source }: { chart: SlideChart; width: number; height: number; styles: Sheet; align: "left" | "right"; locale: string; source: string }) {
  const shapes = chartShapes(chart, width, height);
  return (
    <View>
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {chart.kind !== "pie" ? <Line x1={0} y1={shapes.zero} x2={width} y2={shapes.zero} stroke="#d1d5db" strokeWidth={0.75} /> : null}
        {shapes.bars.map((b, i) => (
          <Rect key={i} x={b.x} y={b.y} width={b.w} height={Math.max(b.h, 0.5)} fill="#f97316" />
        ))}
        {shapes.line.length > 0 ? <Polyline points={shapes.line.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ")} stroke="#f97316" strokeWidth={2} fill="none" /> : null}
        {shapes.slices.map((sl, i) => (
          <Path key={i} d={sl.path} fill={CHART_COLOURS[i % CHART_COLOURS.length]} />
        ))}
      </Svg>
      <Text style={[styles.chartValues, { textAlign: align }]}>
        {wrap(chart.points.map((p) => `${p.label}: ${formatChartValue(p.value, locale)}`).join("   ·   "), width, 8)}
      </Text>
      <Text style={[styles.credit, { textAlign: align, marginTop: 3 }]}>{wrap(source, width, 7)}</Text>
    </View>
  );
}

function SlidePage({
  slide,
  image,
  index,
  total,
  styles,
  rtl,
  locale,
  sourceText,
}: {
  slide: Slide;
  image: LoadedImage | undefined;
  index: number;
  total: number;
  styles: Sheet;
  rtl: boolean;
  locale: string;
  sourceText: (chart: SlideChart) => string;
}) {
  const align = rtl ? ("right" as const) : ("left" as const);
  let body: React.ReactNode;
  switch (slide.layout) {
    case "title":
      body = (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <Text style={[styles.title, { textAlign: align }]}>{wrap(slide.title, COLUMN_W, 26)}</Text>
          {slide.bullets[0] ? <Text style={[styles.subtitle, { textAlign: align }]}>{wrap(slide.bullets[0], COLUMN_W, 13)}</Text> : null}
        </View>
      );
      break;
    case "section":
      body = (
        <View style={{ flex: 1, justifyContent: "center", flexDirection: rtl ? "row-reverse" : "row" }}>
          <View style={styles.accentBar} />
          <View style={{ flex: 1, justifyContent: "center" }}>
            <Text style={[styles.sectionTitle, { textAlign: align }]}>{wrap(slide.title, COLUMN_W - 18, 24)}</Text>
            {slide.bullets.length > 0 ? (
              <Text style={[styles.subtitle, { textAlign: align }]}>{wrap(slide.bullets.join("  ·  "), COLUMN_W - 18, 13)}</Text>
            ) : null}
          </View>
        </View>
      );
      break;
    case "quote":
      body = (
        <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 30 }}>
          <Text style={[styles.quote, { textAlign: align }]}>“{wrap(slide.bullets[0] ?? slide.title, COLUMN_W - 60, 17)}”</Text>
          {slide.bullets[0] ? <Text style={[styles.quoteBy, { textAlign: align }]}>{slide.title}</Text> : null}
        </View>
      );
      break;
    case "image":
      body = image ? (
        <View style={{ flex: 1 }}>
          <View style={{ flex: 1, overflow: "hidden" }}>
            <PdfImage src={imageSrc(image)} style={{ width: COLUMN_W, height: PAGE_H - PAD * 2 - 40, objectFit: "cover" }} />
          </View>
          <Text style={[styles.caption, { textAlign: align }]}>{wrap(slide.title, COLUMN_W, 11)}</Text>
          <Credit slide={slide} styles={styles} align={align} />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <Text style={[styles.heading, { textAlign: align }]}>{wrap(slide.title, COLUMN_W, 18)}</Text>
          <Bullets slide={slide} styles={styles} width={COLUMN_W} align={align} />
        </View>
      );
      break;
    case "chart": {
      if (!slide.chart) {
        body = (
          <View style={{ flex: 1 }}>
            <Text style={[styles.heading, { textAlign: align }]}>{wrap(slide.title, COLUMN_W, 18)}</Text>
            <Bullets slide={slide} styles={styles} width={COLUMN_W} align={align} />
          </View>
        );
        break;
      }
      const chartW = slide.bullets.length > 0 ? COLUMN_W * 0.62 : COLUMN_W;
      const textW = COLUMN_W - chartW - 16;
      body = (
        <View style={{ flex: 1 }}>
          <Text style={[styles.heading, { textAlign: align }]}>{wrap(slide.title, COLUMN_W, 18)}</Text>
          <View style={{ flexDirection: rtl ? "row-reverse" : "row" }}>
            <ChartBlock chart={slide.chart} width={chartW} height={slide.notes ? 170 : 200} styles={styles} align={align} locale={locale} source={sourceText(slide.chart)} />
            {slide.bullets.length > 0 ? (
              <View style={{ width: textW, marginLeft: rtl ? 0 : 16, marginRight: rtl ? 16 : 0 }}>
                <Bullets slide={slide} styles={styles} width={textW} align={align} />
              </View>
            ) : null}
          </View>
        </View>
      );
      break;
    }
    default: {
      const textW = image ? COLUMN_W * 0.56 : COLUMN_W;
      body = (
        <View style={{ flex: 1, flexDirection: rtl ? "row-reverse" : "row" }}>
          <View style={{ width: textW }}>
            <Text style={[styles.heading, { textAlign: align }]}>{wrap(slide.title, textW, 18)}</Text>
            <Bullets slide={slide} styles={styles} width={textW} align={align} />
          </View>
          {image ? (
            <View style={{ width: COLUMN_W * 0.4, marginLeft: rtl ? 0 : COLUMN_W * 0.04, marginRight: rtl ? COLUMN_W * 0.04 : 0 }}>
              <PdfImage src={imageSrc(image)} style={{ width: COLUMN_W * 0.4, height: PAGE_H - PAD * 2 - 30, objectFit: "cover" }} />
              <Credit slide={slide} styles={styles} align={align} />
            </View>
          ) : null}
        </View>
      );
    }
  }
  return (
    <Page size={[PAGE_W, PAGE_H]} style={styles.page}>
      {body}
      {slide.notes ? (
        <Text style={[styles.notes, { textAlign: align, marginTop: 6 }]}>{wrap(slide.notes, COLUMN_W, 7.5)}</Text>
      ) : null}
      <Text style={[styles.footer, { textAlign: rtl ? "left" : "right" }]}>
        {index + 1} / {total}
      </Text>
    </Page>
  );
}

/**
 * A SLIDE OF A DECK THAT HAS COLOURS: the boxes the screen and the .pptx draw
 * (lib/presentations/layout.ts), in points. Its speaker notes are not printed
 * on it: they are what the speaker says, and this is the page the room gets.
 */
function LaidOutPage({ deck, index, theme, image, fontFamily, rtl, sourceText }: { deck: Deck; index: number; theme: DeckTheme; image: LoadedImage | undefined; fontFamily: string[]; rtl: boolean; sourceText: (chart: SlideChart) => string }) {
  const slide = deck.slides[index];
  const c = THEME_COLOURS[theme];
  const tones = { ink: `#${c.ink}`, body: `#${c.body}`, muted: `#${c.muted}`, photo: "#ffffff", photoMuted: "#e5e7eb" };
  const align = rtl ? ("right" as const) : ("left" as const);
  return (
    <Page size={[PAGE_W, PAGE_H]} style={{ fontFamily, backgroundColor: `#${c.ground}` }}>
      {layoutSlide(deck, index, { rtl, hasImage: Boolean(image), source: slide.chart ? sourceText(slide.chart) : undefined }).map((box, i) => {
        const at = { position: "absolute" as const, left: box.x * 72, top: box.y * 72, width: box.w * 72, height: box.h * 72 };
        if (box.kind === "image") return image ? <PdfImage key={i} src={imageSrc(image)} style={{ ...at, objectFit: "cover" }} /> : null;
        if (box.kind === "band") return <View key={i} style={{ ...at, backgroundColor: "#000000", opacity: 0.62 }} />;
        if (box.kind === "bar") return <View key={i} style={{ ...at, backgroundColor: `#${c.accent}` }} />;
        if (box.kind === "chart") return slide.chart ? <View key={i} style={at}><LaidOutChart chart={slide.chart} width={box.w * 72} height={box.h * 72} theme={theme} fontFamily={fontFamily} locale={deck.locale} /></View> : null;
        const type = { fontFamily, fontSize: box.size, lineHeight: 1.2, color: tones[box.tone], textAlign: align, fontWeight: box.bold ? (700 as const) : (400 as const), ...(box.italic ? { fontStyle: "italic" as const } : {}) };
        return (
          <View key={i} style={{ ...at, justifyContent: box.valign === "middle" ? "center" : box.valign === "bottom" ? "flex-end" : "flex-start" }}>
            {box.lines.map((line, n) =>
              box.bulleted ? (
                <View key={n} style={{ flexDirection: rtl ? "row-reverse" : "row", marginBottom: n < box.lines.length - 1 ? box.size * 0.42 : 0 }}>
                  <Text style={{ ...type, width: box.size * 1.35, color: `#${c.accent}` }}>•</Text>
                  <Text style={{ ...type, flex: 1 }}>{wrap(line, box.w * 72 - box.size * 1.35, box.size)}</Text>
                </View>
              ) : (
                <Text key={n} style={type}>{wrap(line, box.w * 72, box.size)}</Text>
              )
            )}
          </View>
        );
      })}
      {image && slide.image?.kind === "unsplash" ? (
        <Text style={{ position: "absolute", left: CREDIT_BOX.x * 72, top: CREDIT_BOX.y * 72, width: CREDIT_BOX.w * 72, fontFamily, fontSize: CREDIT_BOX.size, textAlign: align, color: slide.layout === "title" ? tones.photoMuted : tones.muted }}>
          <CreditWords image={slide.image} />
        </Text>
      ) : null}
    </Page>
  );
}

/** The chart as the screen draws it: a value over every bar and its name under it, a pie with its list beside it. */
function LaidOutChart({ chart, width, height, theme, fontFamily, locale }: { chart: SlideChart; width: number; height: number; theme: DeckTheme; fontFamily: string[]; locale: string }) {
  const c = THEME_COLOURS[theme];
  const small = { fontFamily, fontSize: chart.points.length > 10 ? 6 : 8, lineHeight: 1.2 };
  if (chart.kind === "pie") {
    const side = Math.min(height, width * 0.5);
    return (
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Svg width={side} height={side} viewBox={`0 0 ${side} ${side}`}>
          {chartShapes(chart, side, side).slices.map((sl, i) => <Path key={i} d={sl.path} fill={`#${c.slices[i % c.slices.length]}`} />)}
        </Svg>
        <View style={{ flex: 1, marginLeft: 12 }}>
          {chart.points.map((p, i) => (
            <View key={i} style={{ flexDirection: "row", alignItems: "center", marginBottom: 2 }}>
              <View style={{ width: 6, height: 6, marginRight: 5, backgroundColor: `#${c.slices[i % c.slices.length]}` }} />
              <Text style={{ ...small, flex: 1, color: `#${c.body}` }}>{`${p.label}: ${formatChartValue(p.value, locale)}`}</Text>
            </View>
          ))}
        </View>
      </View>
    );
  }
  const plotH = height - 34;
  const shapes = chartShapes(chart, width, plotH);
  const tallest = tallestPoint(chart.points);
  const slot = width / Math.max(1, chart.points.length);
  const topOf = (i: number) => (chart.kind === "line" ? (shapes.line[i]?.y ?? 0) : (shapes.bars[i]?.y ?? 0));
  const centre = (i: number) => (chart.kind === "line" ? (shapes.line[i]?.x ?? 0) : (shapes.bars[i]?.x ?? 0) + (shapes.bars[i]?.w ?? 0) / 2);
  return (
    <View>
      <Svg width={width} height={plotH + 14} viewBox={`0 -14 ${width} ${plotH + 14}`}>
        {shapes.bars.map((b, i) => <Rect key={i} x={b.x} y={b.y} width={b.w} height={Math.max(b.h, 0.5)} fill={`#${i === tallest ? c.accent : c.tint}`} />)}
        {shapes.line.length > 0 ? <Polyline points={shapes.line.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ")} stroke={`#${c.accent}`} strokeWidth={2} fill="none" /> : null}
        <Line x1={0} y1={shapes.zero} x2={width} y2={shapes.zero} stroke={`#${c.line}`} strokeWidth={1} />
      </Svg>
      {chart.points.map((p, i) => {
        const left = Math.min(Math.max(0, centre(i) - slot / 2), width - slot);
        return (
          <React.Fragment key={i}>
            <Text style={{ ...small, position: "absolute", left, width: slot, top: Math.max(0, topOf(i)), textAlign: "center", color: `#${c.ink}` }}>{formatChartValue(p.value, locale)}</Text>
            <Text style={{ ...small, position: "absolute", left, width: slot, top: plotH + 17, textAlign: "center", color: `#${c.muted}` }}>{wrap(truncate(p.label, 16), slot, small.fontSize)}</Text>
          </React.Fragment>
        );
      })}
    </View>
  );
}

/** Where a chart's numbers came from, in English when the caller has no
 *  translator for the deck's language. The route passes one. */
function englishSource(chart: SlideChart): string {
  const { file, rows, aggregation, x, y } = chart.source;
  return `From ${file} (${rows} rows): ${aggregation === "count" ? `rows counted for each ${x}` : `the ${aggregation} of ${y} for each ${x}`}`;
}

export function PdfDeck({
  deck,
  images,
  sourceText = englishSource,
}: {
  deck: Deck;
  images: Map<number, LoadedImage>;
  sourceText?: (chart: SlideChart) => string;
}) {
  const rtl = isRtlLocale(deck.locale);
  const fontFamily = pdfFontFamily(deck.locale);
  const styles = sheetFor(fontFamily);
  return (
    <Document title={deck.title}>
      {deck.slides.map((slide, index) => deck.theme ? (
        <LaidOutPage key={index} deck={deck} index={index} theme={deck.theme} image={images.get(index)} fontFamily={fontFamily} rtl={rtl} sourceText={sourceText} />
      ) : (
        <SlidePage
          key={index}
          slide={slide}
          image={images.get(index)}
          index={index}
          total={deck.slides.length}
          styles={styles}
          rtl={rtl}
          locale={deck.locale}
          sourceText={sourceText}
        />
      ))}
    </Document>
  );
}
