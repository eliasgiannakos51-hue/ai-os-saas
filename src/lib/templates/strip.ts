import { readFlow, type Box, type FlowEdge } from "@/lib/automations/boxes";
import { findPersonal, type Found } from "@/lib/ready/personal";

/**
 * SOMEBODY'S AUTOMATION OR HELPER, WITHOUT THEM IN IT (docs/BUILD-SPECS.md 2.14 Ζ.2 and scenario 14). What is KEPT is written here, field by field, and everything else
 * is left behind: an address, an account, a file, a sheet, a code, the place of a box on the canvas, the names of its boxes. A kind of box that is not here (code, a server,
 * a query) makes the whole thing not one to offer. What is left of free words is read by the rules (lib/ready/personal.ts) and then by a model, its maker reads all of it
 * before it goes, and the owner reads it before anybody is shown it.
 *
 * Pure: scripts/tests/shared-templates.test.mjs runs it.
 */
export const WORKED_TIMES = 5;
export const MOST_NAME = 60, MOST_ABOUT = 300, MOST_TEXT = 3_000;
export type FlowBody = { boxes: Box[]; edges: FlowEdge[] | null };
export type HelperTemplate = { does: string; asks: string[] };

/** The fields of each kind that go, and which of them are words that somebody wrote. */
const KEPT: Partial<Record<Box["kind"], { as: readonly string[]; words?: readonly string[] }>> = {
  start: { as: ["when", "every", "at", "weekday", "monthDay"] },
  read: { as: ["source"] },
  ai: { as: [], words: ["instruction"] },
  transform: { as: [], words: ["instruction"] },
  condition: { as: ["test"] }, approval: { as: [] }, no_op: { as: [] }, sentiment: { as: [] },
  wait: { as: ["duration", "unit"] }, delay: { as: ["delay", "unit"] }, merge: { as: ["mode"] }, loop: { as: ["maxIterations"] }, split: { as: ["batchSize"] }, limit: { as: ["maxItems"] },
  summarization_chain: { as: ["maxLength"] }, error_handler: { as: ["fallbackAction", "retryCount", "retryDelay"] },
  action: { as: ["do"] },
};
/** What an automation is without its maker; null when it has a kind that is not given to others. */
export function stripFlow(boxes: readonly Box[], edges: readonly FlowEdge[] | null): FlowBody | null {
  const names = new Map(boxes.map((b, i) => [b.id, `b${i + 1}`])), out: Record<string, unknown>[] = [];
  for (const b of boxes) {
    const rule = KEPT[b.kind];
    if (!rule) return null;
    const from = b as unknown as Record<string, unknown>;
    out.push({ id: names.get(b.id)!, kind: b.kind, ...Object.fromEntries([...rule.as, ...(rule.words ?? [])].filter((f) => from[f] !== undefined).map((f) => [f, from[f]])) });
  }
  const read = readFlow(out);
  if (!read.ok) return null;
  const kept = (edges ?? []).filter((e) => names.has(e.from) && names.has(e.to)).map((e, i) => ({ id: `e${i + 1}`, from: names.get(e.from)!, fromPort: e.fromPort, to: names.get(e.to)!, toPort: e.toPort }));
  return { boxes: read.boxes, edges: edges && kept.length > 0 ? kept : null };
}
/** The words that somebody wrote in it, in order: what is shown to be read, and may be changed before it goes. */
export function wordsOf(body: FlowBody): { box: string; field: string; text: string }[] {
  return body.boxes.flatMap((b) => (KEPT[b.kind]?.words ?? []).map((field) => ({ box: b.id, field, text: String((b as unknown as Record<string, unknown>)[field] ?? "") })));
}
/** With the words as its maker left them. Null when they no longer make an automation. */
export function withWords(body: FlowBody, texts: readonly string[]): FlowBody | null {
  const at = wordsOf(body);
  if (texts.length !== at.length) return null;
  const read = readFlow(body.boxes.map((b) => { const own = at.map((w, i) => [w, texts[i]] as const).filter(([w]) => w.box === b.id); return own.length ? { ...b, ...Object.fromEntries(own.map(([w, text]) => [w.field, text])) } : b; }));
  return read.ok ? { ...body, boxes: read.boxes } : null;
}
/** What of somebody's the rules find in words that are to be given. «Μου» is not enough here («οι πελάτες μου»): it is how an instruction is written. */
export const foundIn = (text: string): Found[] => findPersonal(text).filter((f) => f !== "own_life");
/** Every line with something in it, by its place. */
export const whereFound = (lines: readonly string[]): { at: number; what: Found[] }[] => lines.flatMap((text, at) => { const what = foundIn(text); return what.length ? [{ at, what }] : []; });

const line = (v: unknown, most: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, most).trim() : "");
/** The name and the sentence it is shown with. */
export function readLabel(raw: { name?: unknown; about?: unknown }): { name: string; about: string } | null {
  const name = line(raw.name, MOST_NAME), about = line(raw.about, MOST_ABOUT);
  return name && about ? { name, about } : null;
}
/** What is kept in the table, read again before it is used: a row is never trusted to be what this file wrote. */
export function readBody(kind: unknown, raw: unknown): { kind: "automation"; body: FlowBody } | { kind: "helper"; body: HelperTemplate } | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (kind === "automation") {
    const read = readFlow(r.boxes);
    if (!read.ok) return null;
    const body = stripFlow(read.boxes, Array.isArray(r.edges) ? (r.edges as FlowEdge[]) : null);
    return body ? { kind, body } : null;
  }
  if (kind !== "helper") return null;
  const does = typeof r.does === "string" ? r.does.slice(0, MOST_TEXT).trim() : "";
  return does ? { kind, body: { does, asks: (Array.isArray(r.asks) ? r.asks : []).filter((a): a is string => typeof a === "string").slice(0, 4).map((a) => a.slice(0, 160)) } } : null;
}
