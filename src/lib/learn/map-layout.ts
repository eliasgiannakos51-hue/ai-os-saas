import type { MapNode } from "@/lib/learn/lesson";

/**
 * WHERE EACH IDEA OF A MIND MAP SITS (2026-12-22). The title in the
 * middle; each main branch gets a slice of the circle in proportion to how
 * many ideas end under it, so a full branch is not squeezed into the same
 * angle as an empty one; each level sits on a ring further out. Pure, so
 * scripts/tests/round-1222.test.mjs can measure that no two labels overlap.
 */

export type Placed = { id: string; label: string; note: string; depth: number; branch: number; x: number; y: number; w: number; h: number; parent: string | null };

/** Rings, by depth: the centre, then each level further out. */
export const RINGS = [0, 230, 420, 590];
export const LABEL_H = 30;

/** A label's width in the map's units: about 7.4 per character of 13px text, plus padding, at least 60. */
export function labelWidth(label: string, depth: number): number {
  const per = depth === 0 ? 9.6 : depth === 1 ? 8 : 7.4;
  return Math.max(60, Math.round([...label].length * per + 28));
}

/** How many leaves end under a node (a node with no children is one). */
function leaves(n: MapNode): number {
  return n.children.length ? n.children.reduce((s, c) => s + leaves(c), 0) : 1;
}

export function layoutMap(title: string, nodes: MapNode[]): { placed: Placed[]; width: number; height: number; minX: number; minY: number } {
  const placed: Placed[] = [{ id: "0", label: title, note: "", depth: 0, branch: -1, x: 0, y: 0, w: labelWidth(title, 0), h: LABEL_H + 10, parent: null }];
  const total = nodes.reduce((s, n) => s + leaves(n), 0) || 1;
  // Start at the top and go clockwise, so the first branch reads first.
  let angle = -Math.PI / 2;
  // Each ring at least as long as the labels on it laid end to end, so a big map spreads out rather than piling up.
  const widthAt: number[] = [0, 0, 0, 0];
  const count = (list: MapNode[], depth: number) => list.forEach((n) => { widthAt[depth] += labelWidth(n.label, depth) + 24; count(n.children, depth + 1); });
  count(nodes, 1);
  const rings = [0];
  for (let d = 1; d < RINGS.length; d++) rings[d] = Math.max(RINGS[d], widthAt[d] / (2 * Math.PI), rings[d - 1] + 170);
  const walk = (n: MapNode, depth: number, from: number, span: number, id: string, parent: string, branch: number) => {
    const mid = from + span / 2;
    const r = rings[Math.min(depth, rings.length - 1)];
    placed.push({ id, label: n.label, note: n.note, depth, branch, x: Math.cos(mid) * r, y: Math.sin(mid) * r, w: labelWidth(n.label, depth), h: LABEL_H, parent });
    let at = from;
    const sum = n.children.reduce((s, c) => s + leaves(c), 0) || 1;
    n.children.forEach((c, i) => {
      const part = (span * leaves(c)) / sum;
      walk(c, depth + 1, at, part, `${id}.${i}`, id, branch);
      at += part;
    });
  };
  nodes.forEach((n, i) => {
    const span = (2 * Math.PI * leaves(n)) / total;
    walk(n, 1, angle, span, String(i + 1), "0", i);
    angle += span;
  });
  // Labels that still touch (wide ones at the top and bottom of a ring) are eased outward along their own
  // angle, the deeper or later of the two, until none do; the centre and the main branches never move.
  for (let round = 0; round < 400; round++) {
    const hit = overlaps(placed);
    if (hit.length === 0) break;
    for (const [ia, ib] of hit) {
      const a = placed.find((p) => p.id === ia)!, b = placed.find((p) => p.id === ib)!;
      const move = b.depth >= a.depth ? b : a;
      if (move.depth < 2) continue;
      const len = Math.hypot(move.x, move.y) || 1;
      move.x += (move.x / len) * 14;
      move.y += (move.y / len) * 14;
    }
  }
  const pad = 24;
  const minX = Math.min(...placed.map((p) => p.x - p.w / 2)) - pad;
  const maxX = Math.max(...placed.map((p) => p.x + p.w / 2)) + pad;
  const minY = Math.min(...placed.map((p) => p.y - p.h / 2)) - pad;
  const maxY = Math.max(...placed.map((p) => p.y + p.h / 2)) + pad;
  return { placed, width: maxX - minX, height: maxY - minY, minX, minY };
}

/** Pairs of labels whose boxes overlap: the layout's own measure of whether it can be read. */
export function overlaps(placed: Placed[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < placed.length; i++)
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i], b = placed[j];
      if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2) out.push([a.id, b.id]);
    }
  return out;
}
