"use client";

import { truncate } from "@/lib/text/truncate";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Circle, Diamond, Download, Link2, Minus, Plus, Presentation, RotateCcw, Square, StickyNote, Trash2, Type } from "lucide-react";
import { ToolShell, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { useCredits } from "@/components/credits/credits-context";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { WorkController, stopWork } from "@/lib/work/client";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { BOARD_MODEL, TONES, arrowEnds, boardForEdit, freeSpot, boardSystemPrompt, readBoard, type Board, type Item, type ItemKind } from "@/lib/whiteboard/board";
import { pdfOfPicture } from "@/lib/whiteboard/out";

/**
 * WHITEBOARD (2026-12-23, behind "whiteboard-tool"; lib/whiteboard/board.ts).
 * Words in the field draw a board, or change the selected items; the board
 * itself is edited by hand — add, drag, write, join, delete — with a finger
 * or a mouse. Saved as the person works (api/canvases), exported as PNG or
 * SVG. Colours are the theme's chart shades, resolved into an export.
 * `out` (the switch "board-out"; docs/QUEUE.md WB50.4 and WB50.5): a PDF to print, «to slides», and two fingers to zoom.
 */
const SHADE = ["rgb(var(--chart-1))", "rgb(var(--chart-2))", "rgb(var(--chart-4))", "rgb(var(--chart-3))", "rgb(var(--chart-5))"];
const INK = "rgb(var(--foreground))";
const PAPER = "rgb(var(--background))";
/** The two that turn round on paper. */
const ON_PAPER: Record<string, string> = { "--background": "255 255 255", "--foreground": "17 17 17" };
const NEW_SIZE: Record<Exclude<ItemKind, "arrow">, { w: number; h: number }> = { note: { w: 180, h: 120 }, rect: { w: 200, h: 84 }, ellipse: { w: 180, h: 90 }, diamond: { w: 170, h: 110 }, text: { w: 220, h: 40 } };

type Saved = { id: string; title: string; updated_at: string };

export function WhiteboardShell({ openId = null, out = false }: { openId?: string | null; out?: boolean }) {
  const t = useTranslations("dashboard.whiteboard"), tOut = useTranslations("boardOut");
  const tNames = useTranslations("dashboard.tools.names");
  const locale = useLocale();
  const { accountCreditPriceEur, planSlug, refresh: refreshCredits } = useCredits();
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [running, setRunning] = useState(false);
  const [length, setLength] = useState(0);
  const [board, setBoard] = useState<Board | null>(null);
  const [past, setPast] = useState<Board[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [list, setList] = useState<Saved[]>([]);
  const [view, setView] = useState({ x: -60, y: -120, zoom: 1 });
  // The canvas's size on screen, followed as the pane opens and resizes, so the board's view is never stretched.
  const [size, setSize] = useState({ w: 800, h: 500 });
  const abortRef = useRef<AbortController | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ kind: "move" | "pan"; startX: number; startY: number; origin: { id: string; x: number; y: number }[]; view: { x: number; y: number } } | null>(null);
  const savedIdRef = useRef<string | null>(null);
  const [sent, setSent] = useState<{ state: "busy" } | { state: "said"; text: string; href?: string } | null>(null);
  /** The fingers that are down: two of them make the board larger or smaller. */
  const fingers = useRef(new Map<number, { clientX: number; clientY: number }>()), pinch = useRef<{ apart: number; zoom: number; at: { x: number; y: number } } | null>(null);
  savedIdRef.current = savedId;

  const say = (role: "user" | "tool", text: string) => setTurns((l) => [...l, { id: `${role}${l.length}`, role, text }]);

  const open_ = board !== null;
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 800, h: el.clientHeight || 500 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [open_]);

  useEffect(() => {
    void fetch("/api/canvases?kind=whiteboard").then((r) => r.json()).then((d: { ok?: boolean; canvases?: Saved[] }) => d.ok && setList(d.canvases ?? [])).catch(() => undefined);
  }, []);

  /** Every change goes through here, so «Αναίρεση» can take it back. */
  function change(next: Board) {
    setPast((p) => (board ? [...p.slice(-40), board] : p));
    setBoard(readBoard(next));
  }

  /** What is on the screen, stored now: its number, or null when it could not be. */
  async function saveNow(): Promise<string | null> {
    if (!board) return null;
    try {
      const id = savedIdRef.current;
      const r = await fetch(id ? `/api/canvases/${id}` : "/api/canvases", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "whiteboard", title: board.title || t("untitled"), content: board }),
      });
      const d = (await r.json()) as { ok?: boolean; canvas?: Saved };
      if (!d.ok || !d.canvas) throw new Error("save");
      if (!id) setSavedId(d.canvas.id);
      setSaveState("saved");
      return d.canvas.id;
    } catch {
      setSaveState("failed");
      return null;
    }
  }
  // Saved a moment after the last change: the first save makes the row, the rest update it.
  useEffect(() => {
    if (!board) return;
    setSaveState("saving");
    const timer = window.setTimeout(() => void saveNow(), 1200);
    return () => window.clearTimeout(timer);
    // `t` is stable; the board is what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board]);

  async function open(id: string) {
    const r = await fetch(`/api/canvases/${id}`).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return say("tool", t("errors.open"));
    setSavedId(id);
    setPast([]);
    setSelected([]);
    setBoard(readBoard(r.canvas.content));
    fitSoon(readBoard(r.canvas.content));
  }

  /** Once the canvas is on the screen and has a size: a board that opens with it was drawn at full size and cut at the edge of a phone (seen 2027-01-01). */
  const fitSoon = (b: Board) => requestAnimationFrame(() => requestAnimationFrame(() => fit(b)));

  // Opened by its address, once.
  const asked = useRef(false);
  useEffect(() => { if (openId && !asked.current) { asked.current = true; void open(openId); } }); // eslint-disable-line react-hooks/exhaustive-deps

  function fit(b: Board) {
    const boxes = b.items.filter((i) => i.kind !== "arrow");
    if (!boxes.length) return;
    const minX = Math.min(...boxes.map((i) => i.x)) - 60, minY = Math.min(...boxes.map((i) => i.y)) - 80;
    const maxX = Math.max(...boxes.map((i) => i.x + i.w)) + 60, maxY = Math.max(...boxes.map((i) => i.y + i.h)) + 60;
    const rect = svgRef.current?.getBoundingClientRect();
    const zoom = rect ? Math.min(1.2, rect.width / (maxX - minX), rect.height / (maxY - minY)) : 1;
    setView({ x: minX, y: minY, zoom: Math.max(0.2, zoom) });
  }

  async function send(text: string) {
    const said = text.trim();
    if (!said || running) return;
    say("user", said);
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/whiteboard", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ said, board, selected, locale }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; board?: Board } | null;
      if (!response.ok || !data?.ok || !data.board) {
        const code = data?.code ?? "";
        say("tool", code === "insufficient_credits" ? t("errors.credits") : code === "stopped" ? t("errors.stopped") : code === "nothing_drawn" ? t("errors.nothing") : response.status === 429 ? t("errors.busy") : t("errors.failed"));
        return;
      }
      const editing = !!board && board.items.length > 0;
      change(data.board);
      if (!editing) fitSoon(data.board);
      say("tool", editing ? t("changed") : t("drawn", { count: data.board.items.filter((i) => i.kind !== "arrow").length }));
    } catch {
      say("tool", controller.signal.aborted ? t("errors.stopped") : t("errors.failed"));
    } finally {
      setRunning(false);
      abortRef.current = null;
      void refreshCredits();
    }
  }

  /** The pointer's place on the board, in the board's own units. */
  function point(e: { clientX: number; clientY: number }) {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: view.x + (e.clientX - rect.left) / view.zoom, y: view.y + (e.clientY - rect.top) / view.zoom };
  }

  function add(kind: Exclude<ItemKind, "arrow">) {
    const base = board ?? { title: "", items: [] };
    const rect = svgRef.current?.getBoundingClientRect();
    const cx = view.x + (rect ? rect.width / 2 / view.zoom : 300), cy = view.y + (rect ? rect.height / 2 / view.zoom : 200);
    const size = NEW_SIZE[kind];
    const id = `n${Date.now().toString(36)}`;
    const at = freeSpot(base.items, Math.round(cx - size.w / 2), Math.round(cy - size.h / 2), size.w, size.h);
    change({ ...base, items: [...base.items, { id, kind, x: at.x, y: at.y, w: size.w, h: size.h, text: kind === "text" ? t("newText") : "", tone: base.items.length % TONES }] });
    setSelected([id]);
  }

  function join() {
    if (!board || selected.length !== 2) return;
    change({ ...board, items: [...board.items, { id: `a${Date.now().toString(36)}`, kind: "arrow", x: 0, y: 0, w: 20, h: 20, text: "", tone: 0, from: selected[0], to: selected[1] }] });
  }

  function remove() {
    if (!board || !selected.length) return;
    change({ ...board, items: board.items.filter((i) => !selected.includes(i.id)) });
    setSelected([]);
  }

  function setText(text: string) {
    if (!board || selected.length !== 1) return;
    setBoard({ ...board, items: board.items.map((i) => (i.id === selected[0] ? { ...i, text: text.slice(0, 200) } : i)) });
  }

  function setTone(tone: number) {
    if (!board || !selected.length) return;
    change({ ...board, items: board.items.map((i) => (selected.includes(i.id) ? { ...i, tone } : i)) });
  }

  function undo() {
    setPast((p) => {
      if (!p.length) return p;
      setBoard(p[p.length - 1]);
      return p.slice(0, -1);
    });
  }

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    const target = (e.target as Element).closest("[data-item]") as SVGGElement | null;
    const id = target?.dataset.item ?? null;
    svgRef.current?.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    if (out && fingers.current.size === 2) {
      const [a, b] = [...fingers.current.values()];
      // What the first finger began is taken back, so that a pinch never leaves a box moved.
      if (drag.current?.kind === "move" && board) { const moved = drag.current.origin; setBoard({ ...board, items: board.items.map((i) => { const o = moved.find((x) => x.id === i.id); return o ? { ...i, x: o.x, y: o.y } : i; }) }); setPast((p) => p.slice(0, -1)); }
      drag.current = null;
      pinch.current = { apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), zoom: view.zoom, at: point({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }) };
      return;
    }
    if (pinch.current) return;
    if (id && board) {
      const next = e.shiftKey ? (selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]) : selected.includes(id) ? selected : [id];
      setSelected(next);
      setPast((p) => [...p.slice(-40), board]);
      drag.current = { kind: "move", startX: e.clientX, startY: e.clientY, origin: board.items.filter((i) => next.includes(i.id)).map((i) => ({ id: i.id, x: i.x, y: i.y })), view };
    } else {
      if (!e.shiftKey) setSelected([]);
      drag.current = { kind: "pan", startX: e.clientX, startY: e.clientY, origin: [], view };
    }
  }

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    const two = pinch.current, rect = two ? svgRef.current?.getBoundingClientRect() : null;
    if (two && rect) {
      const [a, b] = [...fingers.current.values()];
      if (!a || !b || two.apart < 1) return;
      const zoom = Math.max(0.2, Math.min(3, two.zoom * (Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / two.apart)));
      // What was between the fingers stays between them.
      return setView({ zoom, x: two.at.x - ((a.clientX + b.clientX) / 2 - rect.left) / zoom, y: two.at.y - ((a.clientY + b.clientY) / 2 - rect.top) / zoom });
    }
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / view.zoom, dy = (e.clientY - d.startY) / view.zoom;
    if (d.kind === "pan") setView({ ...view, x: d.view.x - dx, y: d.view.y - dy });
    else if (board) setBoard({ ...board, items: board.items.map((i) => { const o = d.origin.find((x) => x.id === i.id); return o ? { ...i, x: Math.round(o.x + dx), y: Math.round(o.y + dy) } : i; }) });
  }

  function onPointerUp(e: React.PointerEvent<SVGSVGElement>) {
    fingers.current.delete(e.pointerId);
    if (fingers.current.size === 0) pinch.current = null;
    drag.current = null;
  }

  function onWheel(e: React.WheelEvent<SVGSVGElement>) {
    const p = point(e);
    const zoom = Math.max(0.2, Math.min(3, view.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    // Zoom about the pointer, so what is under it stays under it.
    setView({ zoom, x: p.x - (p.x - view.x) * (view.zoom / zoom), y: p.y - (p.y - view.y) * (view.zoom / zoom) });
  }

  /** The board as a file: real colours written in, the whole board in frame. `paper`: dark on white, whatever the screen is, to be printed. */
  function serialise(paper = false): { svg: string; w: number; h: number } | null {
    if (!board || !svgRef.current) return null;
    const boxes = board.items.filter((i) => i.kind !== "arrow");
    const minX = Math.min(...boxes.map((i) => i.x)) - 40, minY = Math.min(...boxes.map((i) => i.y)) - 40;
    const w = Math.max(...boxes.map((i) => i.x + i.w)) + 40 - minX, h = Math.max(...boxes.map((i) => i.y + i.h)) + 40 - minY;
    const clone = svgRef.current.cloneNode(true) as SVGSVGElement;
    const css = getComputedStyle(svgRef.current);
    const resolve = (v: string) => v.replace(/var\((--[a-z0-9-]+)\)/g, (_, n: string) => (paper && n in ON_PAPER ? ON_PAPER[n] : css.getPropertyValue(n).trim() || "0 0 0").split(/\s+/).join(","));
    clone.querySelectorAll("*").forEach((el) => {
      for (const a of ["fill", "stroke"]) {
        const v = el.getAttribute(a);
        if (v?.includes("var(")) el.setAttribute(a, resolve(v));
      }
    });
    clone.querySelectorAll("[data-selection]").forEach((el) => el.remove());
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("viewBox", `${minX} ${minY} ${w} ${h}`);
    clone.setAttribute("width", String(Math.round(w)));
    clone.setAttribute("height", String(Math.round(h)));
    clone.removeAttribute("style");
    clone.removeAttribute("class");
    return { svg: new XMLSerializer().serializeToString(clone), w, h };
  }

  function save(blob: Blob, ext: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(board?.title || "whiteboard").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "whiteboard"}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Drawn on a canvas of its own, twice its size. */
  async function picture(paper: boolean): Promise<HTMLCanvasElement | null> {
    const s = serialise(paper);
    if (!s) return null;
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([s.svg], { type: "image/svg+xml" }));
    await img.decode();
    const c = document.createElement("canvas");
    c.width = Math.round(s.w * 2);
    c.height = Math.round(s.h * 2);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = paper ? "white" : `rgb(${(getComputedStyle(svgRef.current!).getPropertyValue("--background").trim() || "255 255 255").split(/\s+/).join(",")})`;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    return c;
  }
  async function savePng() {
    (await picture(false))?.toBlob((b) => b && save(b, "png"), "image/png");
  }
  async function savePdf() {
    const c = await picture(true), jpeg = c && (await new Promise<Blob | null>((done) => c.toBlob(done, "image/jpeg", 0.92)));
    if (c && jpeg) save(new Blob([pdfOfPicture(new Uint8Array(await jpeg.arrayBuffer()), c.width, c.height, board?.title || t("untitled")) as BlobPart], { type: "application/pdf" }), "pdf");
  }
  async function toSlides() {
    if (sent?.state === "busy") return;
    setSent({ state: "busy" });
    const id = await saveNow();
    const d = id ? await fetch("/api/whiteboard/slides", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, locale }) }).then((r) => r.json()).catch(() => null) : null;
    setSent({ state: "said", ...(d?.ok ? { text: [tOut("made", { count: d.slides }), d.left > 0 ? tOut("left", { count: d.left }) : ""].filter(Boolean).join(" "), href: d.href } : { text: d?.code === "empty" ? tOut("empty") : tOut("failed") }) });
  }

  const byId = useMemo(() => new Map((board?.items ?? []).map((i) => [i.id, i])), [board]);
  const one = selected.length === 1 ? byId.get(selected[0]) : undefined;
  const estimate = useMemo(
    () => estimateForAction("whiteboard", { model: BOARD_MODEL, inputChars: boardSystemPrompt("en").length + length + (board ? boardForEdit(board, selected).length : 0), planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined),
    [length, board, selected, planSlug, accountCreditPriceEur]
  );
  const tools: [Exclude<ItemKind, "arrow">, React.ReactNode, string][] = [
    ["note", <StickyNote key="n" className="h-4 w-4" aria-hidden="true" />, t("add.note")],
    ["rect", <Square key="r" className="h-4 w-4" aria-hidden="true" />, t("add.rect")],
    ["ellipse", <Circle key="e" className="h-4 w-4" aria-hidden="true" />, t("add.ellipse")],
    ["diamond", <Diamond key="d" className="h-4 w-4" aria-hidden="true" />, t("add.diamond")],
    ["text", <Type key="t" className="h-4 w-4" aria-hidden="true" />, t("add.text")],
  ];

  const canvas = (
    <div className="flex h-full min-h-[420px] flex-col gap-2" data-testid="whiteboard">
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label={t("toolbar")}>
        {tools.map(([k, icon, label]) => (
          <button key={k} type="button" onClick={() => add(k)} className={OPTION} aria-label={label} title={label} data-testid="whiteboard-add" data-kind={k}>
            {icon}
          </button>
        ))}
        <button type="button" disabled={selected.length !== 2} onClick={join} className={OPTION} title={t("join")} aria-label={t("join")} data-testid="whiteboard-join">
          <Link2 className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" disabled={!selected.length} onClick={remove} className={OPTION} title={t("delete")} aria-label={t("delete")} data-testid="whiteboard-delete">
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" disabled={!past.length} onClick={undo} className={OPTION} title={t("undo")} aria-label={t("undo")} data-testid="whiteboard-undo">
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => setView((v) => ({ ...v, zoom: Math.max(0.2, v.zoom * 0.85) }))} className={OPTION} aria-label={t("zoomOut")}>
          <Minus className="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={() => setView((v) => ({ ...v, zoom: Math.min(3, v.zoom * 1.15) }))} className={OPTION} aria-label={t("zoomIn")}>
          <Plus className="h-4 w-4" aria-hidden="true" />
        </button>
        {selected.length ? (
          <span className="ms-1 flex items-center gap-1" aria-label={t("tone")}>
            {SHADE.map((c, i) => (
              <button key={i} type="button" onClick={() => setTone(i)} className="h-8 w-8 rounded-full border border-border" style={{ background: c }} aria-label={t("toneN", { n: i + 1 })} />
            ))}
          </span>
        ) : null}
      </div>
      {one && one.kind !== "arrow" ? (
        <input value={one.text} onChange={(e) => setText(e.target.value)} onBlur={() => board && change(board)} className="input min-h-[44px]" placeholder={t("textPlaceholder")} aria-label={t("textLabel")} dir="auto" data-testid="whiteboard-text" />
      ) : one?.kind === "arrow" ? (
        <input value={one.text} onChange={(e) => setText(e.target.value)} onBlur={() => board && change(board)} className="input min-h-[44px]" placeholder={t("arrowPlaceholder")} aria-label={t("textLabel")} dir="auto" data-testid="whiteboard-arrow-text" />
      ) : null}
      <svg
        ref={svgRef}
        className="min-h-0 flex-1 touch-none select-none rounded-card bg-panel"
        viewBox={`${view.x} ${view.y} ${size.w / view.zoom} ${size.h / view.zoom}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        role="img"
        aria-label={t("aria", { count: board?.items.filter((i) => i.kind !== "arrow").length ?? 0 })}
        fontFamily="system-ui, -apple-system, Segoe UI, sans-serif"
        data-testid="whiteboard-canvas"
      >
        <defs>
          <marker id="wb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={INK} />
          </marker>
        </defs>
        {(board?.items ?? []).filter((i) => i.kind === "arrow").map((a) => {
          const from = byId.get(a.from ?? ""), to = byId.get(a.to ?? "");
          if (!from || !to) return null;
          const { x1, y1, x2, y2 } = arrowEnds(from, to);
          return (
            <g key={a.id} data-item={a.id}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={selected.includes(a.id) ? INK : SHADE[1]} strokeWidth={selected.includes(a.id) ? 2.5 : 1.8} markerEnd="url(#wb-arrow)" />
              {a.text ? (
                <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} textAnchor="middle" fontSize={12} fill={INK} paintOrder="stroke" stroke={PAPER} strokeWidth={4}>
                  {a.text}
                </text>
              ) : null}
            </g>
          );
        })}
        {(board?.items ?? []).filter((i) => i.kind !== "arrow").map((i) => (
          <Shape key={i.id} item={i} selected={selected.includes(i.id)} />
        ))}
      </svg>
      {sent?.state === "said" && <p role="status" data-testid="whiteboard-sent" className="flex flex-wrap items-center gap-x-3 text-sm text-foreground">{sent.text}{sent.href && <Link href={sent.href} className="inline-flex min-h-[44px] items-center underline underline-offset-4">{tOut("open")}</Link>}</p>}
      <p className="text-[11px] text-muted">{saveState === "saving" ? t("saving") : saveState === "saved" ? t("saved") : saveState === "failed" ? t("saveFailed") : t("hint")}</p>
    </div>
  );

  return (
    <ToolShell
      name={tNames("whiteboard")}
      turns={turns}
      placeholder={board?.items.length ? (selected.length ? t("placeholderSelected", { count: selected.length }) : t("placeholderEdit")) : t("placeholder")}
      sending={running}
      onSend={(text) => void send(text)}
      onStop={() => stopWork(abortRef.current)}
      onLengthChange={setLength}
      empty={{
        heading: t("empty.heading"),
        why: t("empty.why"),
        examples: [
          { key: "flow", label: t("empty.examples.flow") },
          { key: "org", label: t("empty.examples.org") },
          { key: "brainstorm", label: t("empty.examples.brainstorm") },
        ],
        below: (
          <div className="mt-4 flex flex-col items-center gap-2">
            <button type="button" onClick={() => { setBoard({ title: t("untitled"), items: [] }); setSavedId(null); setPast([]); }} className={OPTION} data-testid="whiteboard-blank">
              <StickyNote className="h-4 w-4" aria-hidden="true" />
              {t("blank")}
            </button>
            {list.length ? (
              <ul className="w-full max-w-sm space-y-1" data-testid="whiteboard-saved">
                {list.slice(0, 8).map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => void open(s.id)} className="flex min-h-[44px] w-full items-center justify-between rounded-item px-3 text-start text-sm text-foreground hover:bg-panel-hover">
                      <span className="truncate">{s.title || t("untitled")}</span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted rtl:rotate-180" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ),
      }}
      footer={!running && length > 0 ? <CostEstimateHint credits={estimate.estimatedCredits} /> : null}
      work={
        board
          ? {
              title: board.title || t("untitled"),
              actions: board.items.length ? (
                <>
                  <button type="button" onClick={() => { const s = serialise(); if (s) save(new Blob([s.svg], { type: "image/svg+xml" }), "svg"); }} className={OPTION} data-testid="whiteboard-svg">
                    <Download className="h-4 w-4" aria-hidden="true" />
                    SVG
                  </button>
                  <button type="button" onClick={() => void savePng()} className={OPTION} data-testid="whiteboard-png">
                    <Download className="h-4 w-4" aria-hidden="true" />
                    PNG
                  </button>
                  {out && (
                    <>
                      <button type="button" onClick={() => void savePdf()} className={OPTION} data-testid="whiteboard-pdf">
                        <Download className="h-4 w-4" aria-hidden="true" />
                        PDF
                      </button>
                      <button type="button" disabled={sent?.state === "busy"} onClick={() => void toSlides()} className={OPTION} data-testid="whiteboard-slides">
                        <Presentation className="h-4 w-4" aria-hidden="true" />
                        {sent?.state === "busy" ? tOut("making") : tOut("toSlides")}
                      </button>
                    </>
                  )}
                </>
              ) : null,
              body: canvas,
            }
          : null
      }
      onCloseWork={() => { setBoard(null); setSavedId(null); setSelected([]); setPast([]); setSent(null); }}
    />
  );
}

function Shape({ item: i, selected }: { item: Item; selected: boolean }) {
  const shade = SHADE[i.tone % SHADE.length];
  const common = { stroke: shade, strokeWidth: selected ? 3 : 1.6 };
  const fill = i.kind === "note" ? shade : PAPER;
  const lines = wrap(i.text, i.w, i.kind === "text" ? 16 : 13);
  return (
    <g data-item={i.id} style={{ cursor: "move" }}>
      {i.kind === "rect" || i.kind === "note" ? (
        <rect x={i.x} y={i.y} width={i.w} height={i.h} rx={i.kind === "note" ? 4 : 10} fill={fill} fillOpacity={i.kind === "note" ? 0.22 : 1} {...common} />
      ) : i.kind === "ellipse" ? (
        <ellipse cx={i.x + i.w / 2} cy={i.y + i.h / 2} rx={i.w / 2} ry={i.h / 2} fill={fill} {...common} />
      ) : i.kind === "diamond" ? (
        <polygon points={`${i.x + i.w / 2},${i.y} ${i.x + i.w},${i.y + i.h / 2} ${i.x + i.w / 2},${i.y + i.h} ${i.x},${i.y + i.h / 2}`} fill={fill} {...common} />
      ) : (
        <rect x={i.x} y={i.y} width={i.w} height={i.h} fill="transparent" stroke={selected ? shade : "transparent"} strokeDasharray="4 4" />
      )}
      <text x={i.x + i.w / 2} y={i.y + i.h / 2 - ((lines.length - 1) * (i.kind === "text" ? 20 : 16)) / 2} textAnchor="middle" dominantBaseline="central" fontSize={i.kind === "text" ? 16 : 13} fontWeight={i.kind === "text" ? 600 : 400} fill={INK}>
        {lines.map((l, n) => (
          <tspan key={n} x={i.x + i.w / 2} dy={n === 0 ? 0 : i.kind === "text" ? 20 : 16}>
            {l}
          </tspan>
        ))}
      </text>
      {selected ? <rect data-selection x={i.x - 5} y={i.y - 5} width={i.w + 10} height={i.h + 10} rx={8} fill="none" stroke={INK} strokeDasharray="5 4" strokeWidth={1.2} /> : null}
    </g>
  );
}

/** A label broken into lines that fit the box, about 0.56 of the font size per character; at most four lines. */
function wrap(text: string, width: number, size: number): string[] {
  const per = Math.max(6, Math.floor((width - 16) / (size * 0.56)));
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if ((line + " " + word).trim().length > per && line) {
      out.push(line);
      line = word;
    } else line = (line + " " + word).trim();
  }
  if (line) out.push(line);
  if (out.length <= 4) return out;
  const [first, second, third] = out;
  return [first, second, third, truncate(out.slice(3).join(" "), per)];
}
