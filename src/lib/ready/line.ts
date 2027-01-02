/** What the line under a ready answer says: what it took the first time (and will take again with «Ξαναρώτα»), and what it took now. Read defensively: it comes from a stream or from a row. */
export type ReadyLine = { id: string; credits: number; charged: number };
export function readReady(raw: unknown): ReadyLine | null {
  const r = raw as { id?: unknown; credits?: unknown; charged?: unknown } | null | undefined;
  return r && typeof r === "object" && typeof r.id === "string" && Number.isFinite(r.credits) && Number.isFinite(r.charged) ? { id: r.id, credits: Number(r.credits), charged: Number(r.charged) } : null;
}
