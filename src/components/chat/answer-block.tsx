"use client";

import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Minus, Plus, RotateCcw, X } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { KeepIt } from "@/components/chat/keep-it";
import { formatNumber } from "@/lib/format-number";
import { rowsOf, treeAsFlow, type Link } from "@/lib/chat/flow-layout";
import { amountFor, parseAnswerBlock, type AnswerBlock, type CompareBlock, type QuizBlock, type RecipeBlock, type StepsBlock, type TimelineBlock, type TreeBlock, type TreeNode } from "@/lib/chat/answer-blocks";

/**
 * A DRAWING OR A CARD IN THE PLACE OF THE ANSWER WHERE IT BELONGS (lib/chat/answer-blocks.ts
 * reads it, and says why the model never decides how it looks). components/chat/message-content.tsx
 * hands it the inside of an `ionexa` fence; until the fence is closed there is a line that says
 * one is being drawn, never half a JSON on the screen.
 *
 * The boxes of a drawing are laid out by the browser, in whatever language and width they are
 * in, and the lines are drawn to where they ended up.
 */
/** Whether the last fence of this answer is still being written. */
export const OpenFence = createContext(false);
/** «Κράτα το» is offered where the Chat said so (the switch "chat-stage"). */
export const KeepOffered = createContext(false);

type Box = { id: string; text: string; note?: string };
type Wire = Link & { label?: string };

function Flow({ boxes, wires }: { boxes: Box[]; wires: Wire[] }) {
  const rows = useMemo(() => rowsOf(boxes.map((b) => b.id), wires), [boxes, wires]), by = useMemo(() => new Map(boxes.map((b) => [b.id, b])), [boxes]);
  // A way back goes round the side: room is left for it.
  const rank = useMemo(() => new Map(rows.flatMap((r, i) => r.map((id) => [id, i] as const))), [rows]), round = wires.some((x) => rank.get(x.to)! <= rank.get(x.from)!);
  const field = useRef<HTMLDivElement>(null), cells = useRef(new Map<string, HTMLDivElement>());
  const [lines, setLines] = useState<{ d: string; x: number; y: number; label: string }[]>([]), [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    const draw = () => {
      const w = el.scrollWidth, h = el.scrollHeight;
      setSize((was) => (was.w === w && was.h === h ? was : { w, h }));
      setLines(wires.flatMap((wire) => {
        const a = cells.current.get(wire.from), b = cells.current.get(wire.to);
        if (!a || !b) return [];
        const ax = a.offsetLeft + a.offsetWidth / 2, bx = b.offsetLeft + b.offsetWidth / 2, ab = a.offsetTop + a.offsetHeight, label = wire.label ?? "";
        if (rank.get(wire.to)! > rank.get(wire.from)!) {
          const bt = b.offsetTop - 2, mid = Math.max(14, (bt - ab) / 2);
          return [{ d: `M${ax} ${ab}C${ax} ${ab + mid} ${bx} ${bt - mid} ${bx} ${bt}`, x: (ax + bx) / 2, y: (ab + bt) / 2, label }];
        }
        // A way back goes round the nearest side, so it is not taken for the way forward and passes behind nobody.
        const ay = a.offsetTop + a.offsetHeight / 2, by2 = b.offsetTop + b.offsetHeight / 2, left = ax < w / 2 - 1;
        const from = left ? a.offsetLeft : a.offsetLeft + a.offsetWidth, to = left ? b.offsetLeft - 2 : b.offsetLeft + b.offsetWidth + 2, out = left ? Math.max(4, Math.min(from, to) - 22) : Math.min(w - 4, Math.max(from, to) + 22);
        return [{ d: `M${from} ${ay}C${out} ${ay} ${out} ${by2} ${to} ${by2}`, x: left ? Math.max(30, out) : Math.min(w - 30, out), y: (ay + by2) / 2, label }];
      }));
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    return () => watch.disconnect();
  }, [rank, wires]);
  const wide = Math.max(...rows.map((r) => r.length)), tip = `tip-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <div className="-mx-1 overflow-x-auto px-1" data-testid="answer-flow">
      <div ref={field} className="relative flex flex-col gap-10 py-1" style={{ minWidth: wide > 2 ? wide * 118 : undefined, paddingInline: round ? 26 : undefined }}>
        <svg aria-hidden="true" width={size.w} height={size.h} className="pointer-events-none absolute top-0 text-muted" style={{ left: 0 }}>
          {lines.map((l, i) => <path key={i} d={l.d} fill="none" stroke="currentColor" strokeWidth={1.25} markerEnd={`url(#${tip})`} />)}
          <defs><marker id={tip} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0.5L7 4L0 7.5z" fill="context-stroke" /></marker></defs>
        </svg>
        {rows.map((r, i) => (
          <div key={i} className="flex items-stretch justify-center gap-3">
            {r.map((id) => (
              <div key={id} ref={(el) => { if (el) cells.current.set(id, el); else cells.current.delete(id); }} data-testid="answer-flow-box" className={`relative z-[1] flex max-w-[15rem] flex-col justify-center rounded-item border bg-background px-3 py-2 text-center text-[13px] leading-snug text-foreground ${i === 0 ? "border-foreground/60" : "border-border"}`}>
                <span>{by.get(id)!.text}</span>
                {by.get(id)!.note ? <span className="mt-0.5 text-[11px] text-muted">{by.get(id)!.note}</span> : null}
              </div>
            ))}
          </div>
        ))}
        {lines.map((l, i) => l.label ? <span key={i} className="absolute z-[2] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-panel px-1.5 text-[11px] text-muted" style={{ left: l.x, top: l.y }}>{l.label}</span> : null)}
      </div>
    </div>
  );
}

function Branch({ node }: { node: TreeNode }) {
  return (
    <li>
      <span className="text-[13px] text-foreground">{node.text}</span>{node.note && <span className="text-[12px] text-muted"> · {node.note}</span>}
      {node.children.length > 0 && <ul className="ms-1.5 mt-1.5 space-y-1.5 border-s border-border ps-4">{node.children.map((c, i) => <Branch key={i} node={c} />)}</ul>}
    </li>
  );
}
function Tree({ block }: { block: TreeBlock }) {
  const flow = useMemo(() => treeAsFlow(block.root), [block]), widest = useMemo(() => Math.max(...rowsOf(flow.nodes.map((n) => n.id), flow.edges).map((r) => r.length)), [flow]);
  // More than three side by side do not fit a phone, and more than five nobody's column.
  return (
    <>
      {widest <= 5 && <div className={widest > 3 ? "max-sm:hidden" : ""}><Flow boxes={flow.nodes} wires={flow.edges} /></div>}
      {widest > 3 && <ul className={widest <= 5 ? "sm:hidden" : ""} data-testid="answer-tree"><Branch node={block.root} /></ul>}
    </>
  );
}

function Timeline({ block }: { block: TimelineBlock }) {
  return (
    <ol className="relative ms-1.5 space-y-4 border-s border-border ps-5">
      {block.events.map((e, i) => (
        <li key={i} className="relative">
          <span aria-hidden="true" className="absolute -start-[1.53rem] top-1.5 h-2 w-2 rounded-full bg-foreground" />
          <p className="text-xs font-semibold tabular-nums text-muted">{e.when}</p>
          <p className="text-sm text-foreground">{e.what}</p>
          {e.note && <p className="text-[13px] text-muted">{e.note}</p>}
        </li>
      ))}
    </ol>
  );
}

function Compare({ block }: { block: CompareBlock }) {
  const many = block.columns.length > 2;
  return (
    <>
      <div className={`overflow-x-auto ${many ? "max-sm:hidden" : ""}`}>
        <table className="w-full border-collapse text-[13px]">
          <thead><tr><td />{block.columns.map((c, i) => <th key={i} scope="col" className="px-2 py-2 text-start font-semibold text-foreground">{c}</th>)}</tr></thead>
          <tbody>{block.rows.map((r, i) => <tr key={i} className="odd:bg-background/50"><th scope="row" className="rounded-s-item px-2 py-2 text-start align-top font-normal text-muted">{r.label}</th>{r.values.map((v, k) => <td key={k} className="px-2 py-2 align-top last:rounded-e-item text-foreground">{v}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {many && <div className="space-y-4 sm:hidden">{block.columns.map((c, i) => <div key={i}><p className="text-[13px] font-semibold text-foreground">{c}</p><dl className="mt-1">{block.rows.map((r, k) => <div key={k} className="-mx-2 flex gap-3 rounded-item px-2 py-1.5 text-[13px] odd:bg-background/50"><dt className="w-2/5 shrink-0 text-muted">{r.label}</dt><dd className="min-w-0 text-foreground">{r.values[i]}</dd></div>)}</dl></div>)}</div>}
    </>
  );
}

/** One line that is ticked when it is done. The ticks are this visit's and are not kept. */
function Tick({ on, onTurn, children }: { on: boolean; onTurn: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={onTurn} className="flex min-h-[44px] w-full items-start gap-3 rounded-item px-2 py-2.5 text-start transition-colors hover:bg-panel-hover">
      <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? "border-success bg-success/20 text-success" : "border-border text-transparent"}`}><Check className="h-3 w-3" /></span>
      <span className={`min-w-0 text-[13px] leading-relaxed ${on ? "text-muted line-through decoration-1" : "text-foreground"}`}>{children}</span>
    </button>
  );
}
function useTicks() {
  const [done, setDone] = useState<ReadonlySet<number>>(new Set());
  return { done, turn: (i: number) => setDone((was) => { const next = new Set(was); if (!next.delete(i)) next.add(i); return next; }) };
}

function Steps({ block }: { block: StepsBlock }) {
  const t = useTranslations("dashboard.chat.blocks"), { done, turn } = useTicks();
  return (
    <>
      <p className="mb-1 text-xs tabular-nums text-muted" aria-live="polite">{t("done", { done: done.size, all: block.steps.length })}</p>
      <ol className="-mx-2">{block.steps.map((s, i) => <li key={i}><Tick on={done.has(i)} onTurn={() => turn(i)}><span className="tabular-nums text-muted">{i + 1}.</span> <span className={s.text ? "font-semibold" : ""}>{s.title}</span>{s.text && <span className="block font-normal text-muted">{s.text}</span>}</Tick></li>)}</ol>
    </>
  );
}

function Recipe({ block }: { block: RecipeBlock }) {
  const t = useTranslations("dashboard.chat.blocks"), locale = useLocale(), { done, turn } = useTicks();
  const [people, setPeople] = useState(block.servings);
  const round = "flex h-11 w-11 items-center justify-center rounded-full bg-panel-hover text-foreground transition-opacity hover:opacity-80 disabled:opacity-40";
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex items-center gap-2" role="group" aria-label={t("servings")}>
          <button type="button" onClick={() => setPeople((n) => Math.max(1, n - 1))} disabled={people <= 1} aria-label={t("fewer")} data-testid="recipe-fewer" className={round}><Minus className="h-4 w-4" aria-hidden="true" /></button>
          <span className="min-w-[5.5rem] text-center text-sm tabular-nums text-foreground" aria-live="polite" data-testid="recipe-servings">{t("people", { count: people })}</span>
          <button type="button" onClick={() => setPeople((n) => Math.min(99, n + 1))} disabled={people >= 99} aria-label={t("more")} data-testid="recipe-more" className={round}><Plus className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        {block.minutes !== null && <span className="text-sm text-muted">{t("minutes", { count: block.minutes })}</span>}
      </div>
      <ul className="-mx-2 sm:grid sm:grid-cols-2">{block.ingredients.map((x, i) => <li key={i}><Tick on={done.has(i)} onTurn={() => turn(i)}><span data-testid="recipe-amount" className="font-semibold tabular-nums">{x.amount === null ? "" : formatNumber(amountFor(x.amount, block.servings, people), locale)} {x.unit}</span> {x.name}</Tick></li>)}</ul>
      <ol className="mt-3 space-y-2">{block.steps.map((s, i) => <li key={i} className="flex gap-3 text-[13px] leading-relaxed text-foreground"><span className="shrink-0 tabular-nums text-muted">{i + 1}.</span><span className="min-w-0">{s}</span></li>)}</ol>
    </>
  );
}

function Quiz({ block }: { block: QuizBlock }) {
  const t = useTranslations("dashboard.chat.blocks"), [at, setAt] = useState(0), [picked, setPicked] = useState<number | null>(null), [right, setRight] = useState(0);
  const q = block.questions[at], all = block.questions.length;
  if (!q) return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-foreground" role="status" data-testid="quiz-score">{t("score", { right, all })}</p>
      <button type="button" onClick={() => { setAt(0); setPicked(null); setRight(0); }} className="inline-flex min-h-[44px] items-center gap-2 rounded-item bg-panel-hover px-3 text-[13px] text-foreground transition-opacity hover:opacity-80"><RotateCcw className="h-4 w-4" aria-hidden="true" />{t("again")}</button>
    </div>
  );
  return (
    <>
      <p className="text-xs tabular-nums text-muted">{t("question", { at: at + 1, all })}</p>
      <p className="mt-1 text-sm font-semibold text-foreground">{q.q}</p>
      <div className="mt-2 grid gap-2">
        {q.options.map((o, i) => {
          const shown = picked !== null, ok = i === q.answer;
          return (
            <button key={i} type="button" disabled={shown} onClick={() => { setPicked(i); if (ok) setRight((n) => n + 1); }} data-testid="quiz-option" className={`flex min-h-[44px] items-center gap-2 rounded-item border px-3 py-2 text-start text-[13px] transition-colors ${shown && ok ? "border-success text-foreground" : shown && i === picked ? "border-danger text-foreground" : shown ? "border-border text-muted" : "border-border text-foreground hover:bg-panel-hover"}`}>
              <span className="min-w-0 flex-1">{o}</span>
              {shown && ok && <Check className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />}{shown && !ok && i === picked && <X className="h-4 w-4 shrink-0 text-danger" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-foreground" role="status"><span className="font-semibold">{picked === q.answer ? t("right") : t("wrong")}</span>{q.why ? ` ${q.why}` : ""}</p>
          <button type="button" onClick={() => { setAt(at + 1); setPicked(null); }} data-testid="quiz-next" className="min-h-[44px] rounded-item bg-panel-hover px-4 text-[13px] font-semibold text-foreground transition-opacity hover:opacity-80">{at + 1 < all ? t("next") : t("finish")}</button>
        </div>
      )}
    </>
  );
}

function Inside({ block }: { block: AnswerBlock }) {
  if (block.kind === "flow") return <Flow boxes={block.nodes} wires={block.edges} />;
  if (block.kind === "timeline") return <Timeline block={block} />;
  if (block.kind === "tree") return <Tree block={block} />;
  if (block.kind === "compare") return <Compare block={block} />;
  if (block.kind === "steps") return <Steps block={block} />;
  if (block.kind === "recipe") return <Recipe block={block} />;
  return <Quiz block={block} />;
}

export function AnswerBlockView({ source }: { source: string }) {
  const t = useTranslations("dashboard.chat.blocks"), writing = useContext(OpenFence), keep = useContext(KeepOffered);
  const block = useMemo(() => parseAnswerBlock(source), [source]);
  // Only what is finished is shown, and once shown it does not go back to being drawn.
  const [late, setLate] = useState(false);
  useEffect(() => { if (block || !writing) return; const timer = window.setTimeout(() => setLate(true), 250); return () => window.clearTimeout(timer); }, [block, writing]);
  if (!block) return writing ? <p role="status" data-testid="answer-block-drawing" className={`surface-tight my-3 flex min-h-[44px] items-center gap-2 text-[13px] text-muted ${late ? "" : "invisible"}`}><ThinkingIndicator size="sm" />{t("drawing")}</p> : <p data-testid="answer-block-broken" className="my-2 text-[13px] text-muted">{t("broken")}</p>;
  return (
    <figure data-testid="answer-block" data-kind={block.kind} className="surface-tight my-3">
      <figcaption className="mb-3 text-sm font-semibold text-foreground">{block.title}</figcaption>
      <Inside block={block} />
      {keep && !writing && <KeepIt what={{ block }} />}
    </figure>
  );
}
