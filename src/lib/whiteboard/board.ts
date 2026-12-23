/**
 * WHITEBOARD (2026-12-23, the owner's specification 50: «καμβάς με
 * σημειώσεις, σχήματα, βέλη, κείμενο»; «από περιγραφή: ροή, brainstorm,
 * οργανόγραμμα, χάρτης ιδεών»; «επιλέγεις κομμάτια και τα αλλάζεις με
 * λόγια»; «εξαγωγή PNG»; «δουλεύει με το δάχτυλο»).
 *
 * The model writes the IDEAS and how they connect; this file places them
 * (layoutBoard), so a flow reads top to bottom, an org chart is a tree, a
 * brainstorm is columns of notes and a map of ideas sits around its
 * centre — never boxes piled at the model's guessed coordinates. The page
 * is components/whiteboard/whiteboard-shell.tsx; the model's route is
 * api/whiteboard; boards are saved in public.user_canvases.
 *
 * Pure and client-safe; scripts/tests/whiteboard-dashboards.test.mjs runs it.
 */

export const ITEM_KINDS = ["note", "rect", "ellipse", "diamond", "text", "arrow"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const LAYOUTS = ["flow", "org", "brainstorm", "mind"] as const;
export type Layout = (typeof LAYOUTS)[number];
/** Five shades of the theme (globals.css --chart-1..5), never a hue: the design has none. */
export const TONES = 5;

export type Item = {
  id: string;
  kind: ItemKind;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
  tone: number;
  /** Arrows only: the ids of the items they join. */
  from?: string;
  to?: string;
};
export type Board = { title: string; items: Item[] };

export const MAX_ITEMS = 120;
export const MAX_TEXT = 200;
export const BOARD_MODEL = "claude-sonnet-4-6";
export const BOARD_MAX_TOKENS = 6000;
export const MAX_BOARD_ASK = 4000;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

/** A saved or edited board, checked again: known kinds, sizes in range, arrows only between items that exist. */
export function readItems(raw: unknown): Item[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: Item[] = [];
  const ids = new Set<string>();
  for (const r of list) {
    if (!r || typeof r !== "object" || out.length >= MAX_ITEMS) continue;
    const o = r as Record<string, unknown>;
    const kind = (ITEM_KINDS as readonly string[]).includes(String(o.kind)) ? (o.kind as ItemKind) : "note";
    let id = str(o.id, 40) || `i${out.length + 1}`;
    while (ids.has(id)) id = `${id}_`;
    ids.add(id);
    out.push({
      id,
      kind,
      x: num(o.x, -20000, 20000, 0),
      y: num(o.y, -20000, 20000, 0),
      w: num(o.w, 20, 2000, 180),
      h: num(o.h, 20, 2000, 100),
      text: str(o.text, MAX_TEXT),
      tone: Math.round(num(o.tone, 0, TONES - 1, 0)),
      ...(kind === "arrow" ? { from: str(o.from, 40), to: str(o.to, 40) } : {}),
    });
  }
  // An arrow whose end is gone is dropped, so a deleted note never leaves a line pointing at nothing.
  return out.filter((i) => i.kind !== "arrow" || (i.from && i.to && i.from !== i.to && ids.has(i.from) && ids.has(i.to) && out.find((x) => x.id === i.from)?.kind !== "arrow" && out.find((x) => x.id === i.to)?.kind !== "arrow"));
}

export function readBoard(raw: unknown): Board {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { title: str(o.title, 120), items: readItems(o.items) };
}

/** What the model writes: ideas, groups and links, no coordinates. */
export type Plan = {
  title: string;
  layout: Layout;
  nodes: { id: string; label: string; shape: Exclude<ItemKind, "arrow" | "text">; group: string }[];
  links: { from: string; to: string; label: string }[];
};

export function readPlan(raw: unknown): Plan | null {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const layout = (LAYOUTS as readonly string[]).includes(String(o.layout)) ? (o.layout as Layout) : "brainstorm";
  const nodes: Plan["nodes"] = [];
  const seen = new Set<string>();
  for (const r of Array.isArray(o.nodes) ? o.nodes : []) {
    if (!r || typeof r !== "object" || nodes.length >= MAX_ITEMS / 2) continue;
    const n = r as Record<string, unknown>;
    const id = str(n.id, 40);
    const label = str(n.label, MAX_TEXT);
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    const shape = ["note", "rect", "ellipse", "diamond"].includes(String(n.shape)) ? (n.shape as Plan["nodes"][number]["shape"]) : layout === "brainstorm" ? "note" : "rect";
    nodes.push({ id, label, shape, group: str(n.group, 60) });
  }
  if (nodes.length === 0) return null;
  const links: Plan["links"] = [];
  for (const r of Array.isArray(o.links) ? o.links : []) {
    if (!r || typeof r !== "object" || links.length >= MAX_ITEMS / 2) continue;
    const l = r as Record<string, unknown>;
    const from = str(l.from, 40), to = str(l.to, 40);
    if (from && to && from !== to && seen.has(from) && seen.has(to)) links.push({ from, to, label: str(l.label, 60) });
  }
  return { title: str(o.title, 120), layout, nodes, links };
}

const NODE_W = 200;
const NODE_H = 84;
const GAP_X = 60;
const GAP_Y = 90;

/** Levels of a graph from its roots (nodes nothing points to), breadth first; a cycle's leftover nodes go one level below the deepest. */
function levels(plan: Plan): Map<string, number> {
  const into = new Map<string, number>();
  for (const n of plan.nodes) into.set(n.id, 0);
  for (const l of plan.links) into.set(l.to, (into.get(l.to) ?? 0) + 1);
  const level = new Map<string, number>();
  const queue = plan.nodes.filter((n) => (into.get(n.id) ?? 0) === 0).map((n) => n.id);
  if (queue.length === 0) queue.push(plan.nodes[0].id);
  for (const id of queue) level.set(id, 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const l of plan.links)
      if (l.from === id && !level.has(l.to)) {
        level.set(l.to, (level.get(id) ?? 0) + 1);
        queue.push(l.to);
      }
  }
  const deepest = Math.max(0, ...level.values());
  for (const n of plan.nodes) if (!level.has(n.id)) level.set(n.id, deepest + 1);
  return level;
}

/** The ideas placed on the board for their kind of layout, with an arrow for each link. */
export function layoutBoard(plan: Plan): Board {
  const items: Item[] = [];
  const groups = [...new Set(plan.nodes.map((n) => n.group || ""))];
  const toneOf = (group: string) => Math.max(0, groups.indexOf(group || "")) % TONES;
  const place = (id: string, x: number, y: number) => {
    const n = plan.nodes.find((m) => m.id === id)!;
    items.push({ id, kind: n.shape, x: Math.round(x), y: Math.round(y), w: NODE_W, h: NODE_H, text: n.label, tone: toneOf(n.group) });
  };
  if (plan.layout === "flow" || plan.layout === "org") {
    // Rows by level, each row centred under the widest; a flow and an org chart differ in what the model links, not here.
    const lv = levels(plan);
    const rows = new Map<number, string[]>();
    for (const n of plan.nodes) rows.set(lv.get(n.id)!, [...(rows.get(lv.get(n.id)!) ?? []), n.id]);
    const widest = Math.max(...[...rows.values()].map((r) => r.length));
    for (const [row, ids] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
      const offset = ((widest - ids.length) * (NODE_W + GAP_X)) / 2;
      ids.forEach((id, i) => place(id, offset + i * (NODE_W + GAP_X), row * (NODE_H + GAP_Y)));
    }
  } else if (plan.layout === "mind") {
    // The first node in the middle, the rest on a ring around it, a wider ring when there are many.
    const [centre, ...rest] = plan.nodes;
    place(centre.id, 0, 0);
    const r = Math.max(320, (rest.length * (NODE_W + GAP_X)) / (2 * Math.PI));
    rest.forEach((n, i) => {
      const a = -Math.PI / 2 + (2 * Math.PI * i) / rest.length;
      place(n.id, Math.cos(a) * r, Math.sin(a) * r * 0.75);
    });
  } else {
    // Brainstorm: a column of notes per group, the group's name above it.
    groups.forEach((g, col) => {
      const x = col * (NODE_W + GAP_X);
      if (g) items.push({ id: `group-${col}`, kind: "text", x, y: -60, w: NODE_W, h: 40, text: g, tone: col % TONES });
      plan.nodes.filter((n) => (n.group || "") === g).forEach((n, row) => place(n.id, x, row * (NODE_H + 24)));
    });
  }
  plan.links.forEach((l, i) => items.push({ id: `a${i + 1}`, kind: "arrow", x: 0, y: 0, w: 20, h: 20, text: l.label, tone: 0, from: l.from, to: l.to }));
  return { title: plan.title, items: readItems(items) };
}

/** Where an arrow starts and ends: on the edge of each box, along the line between their centres. */
export function arrowEnds(a: Item, b: Item): { x1: number; y1: number; x2: number; y2: number } {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2;
  const edge = (cx: number, cy: number, w: number, h: number, dx: number, dy: number) => {
    const sx = dx === 0 ? Infinity : w / 2 / Math.abs(dx);
    const sy = dy === 0 ? Infinity : h / 2 / Math.abs(dy);
    const s = Math.min(sx, sy);
    return [cx + dx * s, cy + dy * s];
  };
  const [x1, y1] = edge(ax, ay, a.w, a.h, bx - ax, by - ay);
  const [x2, y2] = edge(bx, by, b.w, b.h, ax - bx, ay - by);
  return { x1, y1, x2, y2 };
}

export const BOARD_TOOL = {
  name: "draw_board",
  description: "The ideas of a whiteboard and how they connect; the page places them.",
  inputSchema: {
    type: "object",
    properties: {
      title: { type: "string" },
      layout: { type: "string", enum: [...LAYOUTS], description: "flow: steps and decisions top to bottom; org: a hierarchy; brainstorm: notes in columns by group; mind: one idea in the centre, the rest around it" },
      nodes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            label: { type: "string", description: "a few words, at most 200 characters" },
            shape: { type: "string", enum: ["note", "rect", "ellipse", "diamond"], description: "diamond for a decision, ellipse for a start or end, note for a brainstorm idea" },
            group: { type: "string", description: "optional: the column of a brainstorm, the team of an org chart" },
          },
          required: ["id", "label"],
        },
      },
      links: {
        type: "array",
        items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, label: { type: "string", description: "optional, e.g. «ναι» / «όχι» after a decision" } }, required: ["from", "to"] },
      },
    },
    required: ["layout", "nodes"],
  },
} as const;

export function boardSystemPrompt(language: string): string {
  return [
    "You draw whiteboards: a flow (steps and decisions), an org chart, a brainstorm or a map of ideas.",
    `Write every label in the language with code "${language}", short: a few words each.`,
    `At most ${MAX_ITEMS / 2} ideas. Pick the layout that fits what was asked. In a flow, decisions are diamonds with two labelled links; in an org chart, every person or team links from who they report to; in a brainstorm, group the notes into 3-6 columns; in a map of ideas the first node is the centre.`,
    "Never invent facts about real people or companies; for a plan, write steps a person can act on.",
    "When a board and selected items are given, change ONLY what the instruction asks and return the whole board's ideas again, keeping every id that stays.",
  ].join("\n");
}

/** The board as the model reads it for an edit: ideas and links, the selected ones marked. */
export function boardForEdit(board: Board, selected: string[]): string {
  const nodes = board.items.filter((i) => i.kind !== "arrow").map((i) => `${selected.includes(i.id) ? "* " : ""}${i.id} [${i.kind}] ${i.text}`);
  const links = board.items.filter((i) => i.kind === "arrow").map((i) => `${i.from} -> ${i.to}${i.text ? ` (${i.text})` : ""}`);
  return `Board «${board.title}». Ideas (selected marked *):\n${nodes.join("\n")}\nLinks:\n${links.join("\n") || "(none)"}`;
}

/**
 * An edit's plan put back onto the board: an idea that stays keeps where
 * the person put it; a new one goes to the right of everything; arrows are
 * the plan's links. So «άλλαξε αυτό» never scrambles a board arranged by hand.
 */
export function mergeEdit(board: Board, plan: Plan): Board {
  const old = new Map(board.items.filter((i) => i.kind !== "arrow").map((i) => [i.id, i]));
  const right = Math.max(0, ...board.items.filter((i) => i.kind !== "arrow").map((i) => i.x + i.w)) + GAP_X;
  let fresh = 0;
  const items: Item[] = plan.nodes.map((n) => {
    const was = old.get(n.id);
    if (was) return { ...was, text: n.label, kind: was.kind === "text" ? "text" : n.shape };
    return { id: n.id, kind: n.shape, x: right, y: fresh++ * (NODE_H + 24), w: NODE_W, h: NODE_H, text: n.label, tone: 0 };
  });
  // Group titles of a brainstorm are not ideas the model returns; they stay.
  for (const i of board.items) if (i.kind === "text" && !items.find((x) => x.id === i.id)) items.push(i);
  plan.links.forEach((l, i) => items.push({ id: `a${i + 1}`, kind: "arrow", x: 0, y: 0, w: 20, h: 20, text: l.label, tone: 0, from: l.from, to: l.to }));
  return { title: plan.title || board.title, items: readItems(items) };
}

/**
 * Where a new piece goes: the nearest place to (x, y) where it touches
 * nothing already on the board, searched in rings outward. Without this a
 * note added from the toolbar lands on the middle of the view, which is
 * where the drawing already is (seen in the browser walk of 2026-12-23).
 * Arrows are lines between pieces, not areas, so they never block.
 */
export function freeSpot(items: readonly Item[], x: number, y: number, w: number, h: number): { x: number; y: number } {
  const GAP = 24;
  const boxes = items.filter((i) => i.kind !== "arrow");
  const clear = (px: number, py: number) =>
    boxes.every((b) => px + w + GAP <= b.x || b.x + b.w + GAP <= px || py + h + GAP <= b.y || b.y + b.h + GAP <= py);
  if (clear(x, y)) return { x, y };
  const STEP = 40;
  for (let ring = 1; ring <= 60; ring++) {
    const r = ring * STEP;
    const around = Math.max(8, ring * 8);
    for (let k = 0; k < around; k++) {
      const a = (k / around) * Math.PI * 2;
      const px = Math.round(x + Math.cos(a) * r), py = Math.round(y + Math.sin(a) * r);
      if (clear(px, py)) return { x: px, y: py };
    }
  }
  return { x, y };
}
