import { getLocale, getTranslations } from "next-intl/server";
import { SharedAnswer } from "@/components/client-link/shared-answer";
import { BarChart, LineChart } from "@/components/dashboards/charts";
import type { SharedItem, SharedPart } from "@/lib/client-link/store";

/**
 * WHAT IS ONLY SEEN (docs/QUEUE.md PAR-20 and DB49.5): a talk as it was written, a dashboard's numbers, a
 * sheet's tables. No form and nothing to press: whoever has the address reads. A page of its own beside
 * client-page.tsx, which is for work that waits for a customer's word.
 */
function Part({ part, format, more }: { part: SharedPart; format: (v: number) => string; more: (count: number) => string }) {
  if (part.is === "said") return <p data-testid="view-said" className="ms-auto max-w-[85%] whitespace-pre-line break-words rounded-card bg-panel px-4 py-3 text-base text-foreground" dir="auto">{part.text}</p>;
  if (part.is === "answer") return <div data-testid="view-answer" className="min-w-0 break-words text-base leading-relaxed text-foreground" dir="auto"><SharedAnswer content={part.text} /></div>;
  if (part.is === "number") return <p data-testid="view-number" className="mt-1 text-3xl font-semibold tabular-nums text-foreground">{format(part.value)}</p>;
  if (part.is === "chart") {
    return (
      <>
        {part.as === "line" && <LineChart points={part.points} format={format} />}
        {part.as === "bar" && <BarChart points={part.points} format={format} />}
        {part.as === "table" && <table className="mt-2 w-full text-sm"><tbody>{part.points.map((p) => <tr key={p.label}><td className="py-1.5 text-foreground" dir="auto">{p.label}</td><td className="py-1.5 text-end tabular-nums text-foreground">{format(p.value)}</td></tr>)}</tbody></table>}
        {part.cut > 0 && <p className="mt-2 text-xs text-muted">{more(part.cut)}</p>}
      </>
    );
  }
  if (part.is !== "cells") return null;
  return (
    <>
      <div className="mt-3 overflow-x-auto" data-testid="view-cells" tabIndex={0} role="region" aria-label={part.name}>
        <table className="w-full text-sm">
          <tbody>{part.rows.map((row, r) => <tr key={r} className={r === 0 ? "font-semibold" : "odd:bg-background/60"}>{row.map((cell, c) => <td key={c} dir="auto" className={`px-2.5 py-1.5 align-top text-foreground ${/^-?[\d.]+$/.test(cell) ? "text-end tabular-nums" : "text-start"}`}>{/^-?\d+(\.\d+)?$/.test(cell) && r > 0 ? format(Number(cell)) : cell}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {part.more > 0 && <p className="mt-2 text-xs text-muted">{more(part.more)}</p>}
    </>
  );
}

export async function SharedView({ item, kind }: { item: SharedItem; kind: "chat" | "dashboard" | "sheet" }) {
  const t = await getTranslations("clientLink.view"), number = new Intl.NumberFormat(await getLocale(), { maximumFractionDigits: 2 });
  return (
    <div data-testid="shared-view" data-kind={kind} className={`mx-auto flex w-full flex-col px-5 py-8 sm:px-8 ${kind === "chat" ? "max-w-3xl gap-6" : "max-w-5xl gap-4"}`}>
      {item.parts.map((p) => (
        <section key={p.key} data-testid="view-part" aria-label={p.name || undefined} className={kind === "chat" ? "" : "rounded-card bg-panel p-4"}>
          {p.name && <h2 className="break-words text-sm font-semibold text-muted" dir="auto">{p.name}</h2>}
          <Part part={p} format={(v) => number.format(v)} more={(count) => t("more", { count })} />
        </section>
      ))}
      {item.cut && <p className="text-sm text-muted">{t("cut")}</p>}
      {kind === "chat" && <p className="text-xs text-muted">{t("byAi")}</p>}
    </div>
  );
}
