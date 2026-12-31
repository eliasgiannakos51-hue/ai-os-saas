/**
 * THE ASSISTANT'S HAND ON THE COMPUTER — IOWork's own chain, nothing new.
 *
 * A sentence decided as "the computer's" (lib/assistant/decide.ts) goes
 * where the IOWork page sends the same sentence
 * (components/pilot/pilot-shell.tsx):
 *
 *   1. api/pilot/plan       the model turns it into ONE named operation
 *                           (lib/pilot/ai-plan.ts narrows what it may
 *                           return) or a web address — charged there;
 *   2. api/iowork/commands  stored for the account's own computer; the
 *                           computer checks it against its own rules and
 *                           waits for a press on the computer for any change;
 *   3. GET ?id=             followed until it ends; DELETE stops it.
 *
 * So the safety is the computer's, not this file's: what IOWork refuses
 * (passwords, codes, terminals, sending email, the Section 12 list) it
 * refuses here too, because it is the same request on the same wire.
 */
import type { PilotAiPlan } from "@/lib/pilot/ai-plan";
import { LOAD_FRESH_MS, readLoad, type ComputerLoad } from "@/lib/iowork/load";

/** A computer that asked for work this recently is listening (the IOWork page's own figure). */
export const LIVE_WITHIN_MS = 90_000;
/** Not taken by then: IOWork is not open on the computer (the IOWork page's own figure). */
export const NOT_PICKED_MS = 20_000;
const POLL_MS = 1500;
/** The assistant follows a job for ten minutes; IOWork's page keeps the longer watch. */
export const FOLLOW_MS = 10 * 60 * 1000;

/** `load`: how busy it is now (lib/iowork/load.ts); null from an app that does not say, or said it a while ago. */
export type Device = { id: string; label: string; load?: ComputerLoad | null };

export async function liveDevice(): Promise<Device | null> {
  const res = await fetch("/api/iowork/devices").catch(() => null);
  const body = res ? ((await res.json().catch(() => null)) as { devices?: { id: string; label: string; last_seen_at: string; load?: unknown; load_at?: string | null }[] } | null) : null;
  const newest = [...(body?.devices ?? [])].sort((a, b) => Date.parse(b.last_seen_at) - Date.parse(a.last_seen_at))[0];
  if (!newest || Date.now() - Date.parse(newest.last_seen_at) >= LIVE_WITHIN_MS) return null;
  const fresh = Date.now() - Date.parse(newest.load_at ?? "") < LOAD_FRESH_MS;
  return { id: newest.id, label: newest.label, load: fresh ? readLoad(newest.load) : null };
}

export type PlanResult =
  | { ok: true; plan: PilotAiPlan; device: Device | null }
  | { ok: false; reason: "no_credits" | "not_enabled" | "failed"; detail?: string };

export async function planFor(command: string): Promise<PlanResult> {
  const res = await fetch("/api/pilot/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ command, previous: null }),
  }).catch(() => null);
  if (!res) return { ok: false, reason: "failed" };
  const data = (await res.json().catch(() => null)) as { ok?: boolean; code?: string; reason?: string; plan?: PilotAiPlan } | null;
  if (res.status === 402) return { ok: false, reason: "no_credits" };
  if (res.status === 403 || res.status === 404 || data?.code === "not_enabled") return { ok: false, reason: "not_enabled" };
  if (!res.ok || !data?.ok || !data.plan) return { ok: false, reason: "failed", detail: typeof data?.reason === "string" ? data.reason.slice(0, 200) : `HTTP ${res.status}` };
  const device = data.plan.kind === "computer" ? await liveDevice() : null;
  return { ok: true, plan: data.plan, device };
}

export type JobStatus = "waiting" | "notPicked" | "approve" | "running" | "done" | "refused" | "failed" | "stopped" | "expired";
const FINAL: ReadonlySet<JobStatus> = new Set(["done", "refused", "failed", "stopped", "expired"]);

/** Sends one planned operation; the id to follow, or the server's code. */
export async function send(device: Device, command: { kind: string; args: unknown }): Promise<{ id: string } | { code: string }> {
  const res = await fetch("/api/iowork/commands", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceId: device.id, kind: command.kind, args: command.args }),
  }).catch(() => null);
  const data = res ? ((await res.json().catch(() => null)) as { ok?: boolean; id?: string; code?: string } | null) : null;
  if (!res || !res.ok || !data?.ok || !data.id) return { code: data?.code ?? (res ? `HTTP ${res.status}` : "offline") };
  return { id: data.id };
}

/** Follows a job to its end, calling `on` at every change; stops early when `cancelled()` says so. */
export async function follow(id: string, on: (status: JobStatus, reason?: string) => void, cancelled: () => boolean): Promise<JobStatus> {
  const started = Date.now();
  let last: JobStatus | null = null;
  const tell = (s: JobStatus, reason?: string) => {
    if (s !== last) { last = s; on(s, reason); }
    return s;
  };
  while (Date.now() - started < FOLLOW_MS) {
    if (cancelled()) return tell("stopped");
    await new Promise((r) => window.setTimeout(r, POLL_MS));
    const res = await fetch(`/api/iowork/commands?id=${encodeURIComponent(id)}`).catch(() => null);
    const body = res ? ((await res.json().catch(() => null)) as { command?: { status: string; result: Record<string, unknown> | null } } | null) : null;
    const c = body?.command;
    if (!c) continue;
    const reason = typeof c.result?.reason === "string" ? c.result.reason.slice(0, 200) : undefined;
    const s: JobStatus | null =
      c.status === "pending" ? (Date.now() - started > NOT_PICKED_MS ? "notPicked" : "waiting")
      : c.status === "delivered" ? "waiting"
      : c.status === "awaiting_approval" ? "approve"
      : c.status === "running" ? "running"
      : c.status === "done" ? "done"
      : c.status === "refused" ? "refused"
      : c.status === "failed" ? "failed"
      : c.status === "cancelled" ? "stopped"
      : c.status === "expired" ? "expired"
      : null;
    if (s) tell(s, reason);
    if (s && FINAL.has(s)) return s;
  }
  return tell("expired");
}

/** Stop: in IONEXA at once, on the computer at its next step. */
export async function stop(id: string): Promise<void> {
  await fetch(`/api/iowork/commands?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
}
