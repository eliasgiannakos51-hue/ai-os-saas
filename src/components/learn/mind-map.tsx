"use client";

import { useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Minus, Plus } from "lucide-react";
import { OPTION } from "@/components/shell/tool-shell";
import { layoutMap } from "@/lib/learn/map-layout";
import type { MapNode } from "@/lib/learn/lesson";

/**
 * A MIND MAP, DRAWN (2026-12-22). The layout is lib/learn/map-layout.ts;
 * this draws it as SVG in the theme's colours (one chart colour per main
 * branch), lets the person zoom, and exports it: SVG keeps the text as
 * text, PNG at twice the size for a slide or a print. A note shows on
 * hover and is read out by screen readers (title).
 */
// The design has no hues: branches are told apart by the chart shades of the text colour (globals.css).
const BRANCH = ["rgb(var(--chart-1))", "rgb(var(--chart-2))", "rgb(var(--chart-4))", "rgb(var(--chart-3))", "rgb(var(--chart-5))"];
const INK = "rgb(var(--foreground))";
const PAPER = "rgb(var(--background))";
const PANEL = "rgb(var(--panel))";

export function MindMap({ title, nodes }: { title: string; nodes: MapNode[] }) {
  const t = useTranslations("dashboard.learn.map");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const { placed, width, height, minX, minY } = useMemo(() => layoutMap(title, nodes), [title, nodes]);
  const byId = useMemo(() => new Map(placed.map((p) => [p.id, p])), [placed]);

  /** The SVG as a file: the theme's colours written in, since a file has no page to read them from. */
  function serialise(): string {
    const svg = svgRef.current!.cloneNode(true) as SVGSVGElement;
    const css = getComputedStyle(svgRef.current!);
    // "rgb(var(--chart-2))" becomes "rgb(141,150,168)", which every SVG reader understands.
    const resolve = (v: string) => v.replace(/var\((--[a-z0-9-]+)\)/g, (_, name: string) => (css.getPropertyValue(name).trim() || "0 0 0").split(/\s+/).join(","));
    svg.querySelectorAll("*").forEach((el) => {
      for (const attr of ["fill", "stroke"]) {
        const v = el.getAttribute(attr);
        if (v?.includes("var(")) el.setAttribute(attr, resolve(v));
      }
    });
    svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    svg.setAttribute("width", String(Math.round(width)));
    svg.setAttribute("height", String(Math.round(height)));
    svg.removeAttribute("style");
    return new XMLSerializer().serializeToString(svg);
  }

  function save(blob: Blob, ext: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "map"}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function savePng() {
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([serialise()], { type: "image/svg+xml" }));
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * 2);
    canvas.height = Math.round(height * 2);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = `rgb(${(getComputedStyle(svgRef.current!).getPropertyValue("--background").trim() || "255 255 255").split(/\s+/).join(",")})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(img.src);
    canvas.toBlob((b) => b && save(b, "png"), "image/png");
  }

  return (
    <div className="space-y-2" data-testid="learn-map">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))} className={OPTION} aria-label={t("zoomOut")}>
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => setZoom((z) => Math.min(2.5, z + 0.2))} className={OPTION} aria-label={t("zoomIn")}>
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => save(new Blob([serialise()], { type: "image/svg+xml" }), "svg")} className={OPTION} data-testid="learn-map-svg">
          <Download className="h-4 w-4" aria-hidden="true" />
          SVG
        </button>
        <button type="button" onClick={() => void savePng()} className={OPTION} data-testid="learn-map-png">
          <Download className="h-4 w-4" aria-hidden="true" />
          PNG
        </button>
      </div>
      <div className="max-h-[70vh] overflow-auto rounded-card bg-panel" dir="ltr">
        <svg
          ref={svgRef}
          viewBox={`${minX} ${minY} ${width} ${height}`}
          style={{ width: width * zoom * 0.85, height: height * zoom * 0.85, maxWidth: "none" }}
          className="mx-auto block"
          role="img"
          aria-label={t("aria", { title, count: placed.length - 1 })}
          fontFamily="system-ui, -apple-system, Segoe UI, sans-serif"
        >
          {placed.map((p) => {
            const parent = p.parent ? byId.get(p.parent) : null;
            if (!parent) return null;
            const colour = BRANCH[p.branch % BRANCH.length];
            // A gentle curve from the parent out to the idea.
            const mx = (parent.x + p.x) / 2, my = (parent.y + p.y) / 2;
            return <path key={`l${p.id}`} d={`M${parent.x},${parent.y} Q${mx * 1.08},${my * 1.08} ${p.x},${p.y}`} fill="none" stroke={colour} strokeWidth={p.depth === 1 ? 3 : 1.6} strokeOpacity={0.75} />;
          })}
          {placed.map((p) => {
            const colour = BRANCH[Math.max(0, p.branch) % BRANCH.length];
            // The centre is solid ink; a main branch a panel ringed in its shade; an idea a hairline in its shade.
            const fill = p.depth === 0 ? INK : p.depth === 1 ? PANEL : PAPER;
            return (
              <g key={`n${p.id}`} data-depth={p.depth}>
                <title>{p.note ? `${p.label}: ${p.note}` : p.label}</title>
                <rect x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} rx={p.h / 2} fill={fill} stroke={p.depth === 0 ? INK : colour} strokeWidth={p.depth === 1 ? 2.5 : 1.5} />
                <text
                  x={p.x}
                  y={p.y}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={p.depth === 0 ? 17 : p.depth === 1 ? 14 : 13}
                  fontWeight={p.depth <= 1 ? 600 : 400}
                  fill={p.depth === 0 ? PAPER : INK}
                >
                  {p.label}
                  {p.note ? " ·" : ""}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="text-[11px] text-muted">{t("hint")}</p>
    </div>
  );
}
