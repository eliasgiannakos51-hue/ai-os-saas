import type { TreeNode } from "@/lib/chat/answer-blocks";

/**
 * WHERE EACH BOX OF A DRAWING GOES, from who leads to whom (components/chat/answer-block.tsx
 * draws it). Every box is in the row after the last box that leads to it; a way back is not
 * followed, or a loop would have no end; and in a row the boxes stand under what they come from,
 * so the lines cross as little as they can. Pure.
 */
export type Link = { from: string; to: string };
export function rowsOf(ids: readonly string[], links: readonly Link[]): string[][] {
  const out = new Map<string, string[]>(ids.map((id) => [id, []])), into = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const l of links) out.get(l.from)?.push(l.to);
  const state = new Map<string, 1 | 2>(), order: string[] = [];
  const visit = (id: string) => {
    state.set(id, 1);
    for (const to of out.get(id) ?? []) {
      if (state.get(to) === 1) continue;
      into.get(to)?.push(id);
      if (!state.has(to)) visit(to);
    }
    state.set(id, 2);
    order.unshift(id);
  };
  const led = new Set(links.map((l) => l.to));
  for (const id of [...ids.filter((i) => !led.has(i)), ...ids]) if (!state.has(id)) visit(id);
  const row = new Map<string, number>();
  for (const id of order) row.set(id, Math.max(0, ...(into.get(id) ?? []).map((p) => (row.get(p) ?? 0) + 1)));
  const rows: string[][] = [];
  for (const id of ids) (rows[row.get(id) ?? 0] ??= []).push(id);
  const at = new Map<string, number>();
  const place = (r: string[]) => r.forEach((id, i) => at.set(id, (i + 0.5) / r.length));
  const solid = rows.filter((r) => r && r.length > 0);
  solid.forEach((r, i) => {
    if (i > 0) {
      const pull = (id: string) => { const from = into.get(id) ?? []; return from.length > 0 ? from.reduce((n, p) => n + (at.get(p) ?? 0.5), 0) / from.length : 0.5; };
      const was = new Map(r.map((id, k) => [id, k]));
      r.sort((a, b) => pull(a) - pull(b) || was.get(a)! - was.get(b)!);
    }
    place(r);
  });
  return solid;
}

/** A hierarchy as the same kind of drawing. */
export function treeAsFlow(root: TreeNode): { nodes: { id: string; text: string; note: string }[]; edges: Link[] } {
  const nodes: { id: string; text: string; note: string }[] = [], edges: Link[] = [];
  const walk = (n: TreeNode, id: string) => {
    nodes.push({ id, text: n.text, note: n.note });
    n.children.forEach((c, i) => { edges.push({ from: id, to: `${id}.${i}` }); walk(c, `${id}.${i}`); });
  };
  walk(root, "0");
  return { nodes, edges };
}
