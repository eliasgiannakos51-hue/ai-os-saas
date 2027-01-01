"use client";

import { useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { PaperLine, Preview } from "@/lib/my-stuff/preview";

const SlideCanvas = dynamic(() => import("@/components/presentations/slide-canvas").then((m) => m.SlideCanvas), { ssr: false });
const WIDE = 1280;

/** A page of somebody's site, whole and small: drawn as wide as a screen and brought down to its frame. */
function SmallPage({ html, title }: { html: string; title: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / WIDE);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={frame} className="relative aspect-[4/3] w-full overflow-hidden rounded-item bg-paper">
      {/* No scripts and no clicks: it is a picture of the page, and "Open" is the page. */}
      {scale > 0 && <iframe title={title} srcDoc={html} sandbox="" tabIndex={-1} loading="lazy" className="pointer-events-none absolute start-0 top-0 border-0" style={{ width: WIDE, height: (WIDE * 3) / 4, transform: `scale(${scale})`, transformOrigin: "top left" }} />}
    </div>
  );
}

function Lines({ lines }: { lines: readonly PaperLine[] }) {
  return lines.map((l, i) =>
    l.kind === "title" ? <p key={i} className="pb-1 text-[17px] font-semibold leading-snug">{l.text}</p>
      : l.kind === "heading" ? <p key={i} className="pt-1.5 text-[12px] font-semibold">{l.text}</p>
        : <p key={i} className={`text-[11px] leading-relaxed opacity-70 ${l.kind === "item" ? "ps-3 -indent-3 before:pe-1.5 before:content-['•']" : ""}`}>{l.text}</p>
  );
}

/**
 * How one thing looks, in the frame at the top of its panel (docs/design/approved/01-MyStuff.png).
 * What is drawn is decided in src/lib/my-stuff/preview.ts; `small` is the same thing on a card
 * of a project, where nothing in it can be played or pressed.
 */
export function StuffPreview({ preview, title, small = false }: { preview: Preview; title: string; small?: boolean }) {
  switch (preview.as) {
    case "page": return <SmallPage html={preview.html} title={title} />;
    case "slide": return <div className="w-full overflow-hidden rounded-item" aria-hidden={small || undefined}><SlideCanvas deck={preview.deck} index={0} imageUrl={(() => { const image = preview.deck.slides[0]?.image; return image?.kind === "unsplash" ? image.url : null; })()} label={small ? undefined : title} /></div>;
    // A signed address of the person's own file, which the image optimiser may not fetch.
    // eslint-disable-next-line @next/next/no-img-element
    case "picture": return <img src={preview.url} alt={small ? "" : title} className={small ? "h-full w-full object-cover" : "max-h-[420px] w-auto max-w-full rounded-item object-contain"} />;
    case "clip": return <video src={preview.url} controls={!small} muted={small} playsInline preload="metadata" aria-label={title} className={small ? "h-full w-full object-cover" : "max-h-[420px] w-full rounded-item"} />;
    case "sound": return <div className="flex w-full flex-col gap-4">{preview.lines.length > 0 && <div dir="auto" className="stuff-paper"><Lines lines={preview.lines} /></div>}{!small && <audio src={preview.url} controls preload="metadata" aria-label={title} className="w-full" />}</div>;
    case "table": return (
      <div className="stuff-paper overflow-x-auto p-4">
        <table className="w-full text-[11px]" dir="auto">
          <thead><tr>{preview.head.map((c, i) => <th key={i} scope="col" className="paper-cell max-w-[9rem] truncate p-1.5 text-start font-semibold">{c}</th>)}</tr></thead>
          <tbody>{preview.rows.map((r, i) => <tr key={i}>{r.map((c, n) => <td key={n} className="paper-cell max-w-[9rem] truncate p-1.5 opacity-70">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
    case "code": return <pre dir="ltr" className="max-h-[360px] w-full overflow-hidden rounded-item bg-background p-4 text-[11px] leading-relaxed text-body">{preview.text}</pre>;
    case "talk": return <div className="flex w-full flex-col gap-2">{preview.turns.map((turn, i) => <p key={i} dir="auto" className={`max-w-[85%] rounded-card px-3 py-2 text-[12px] leading-relaxed ${turn.mine ? "self-end bg-tag text-foreground" : "self-start text-body"}`}>{turn.text}</p>)}</div>;
    case "paper": return <div dir="auto" className="stuff-paper"><Lines lines={preview.lines} /></div>;
  }
}
