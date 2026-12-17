/**
 * The browser half of «Stop, or just a closed page?» (src/lib/work/stop.ts).
 *
 * A WorkController is an AbortController with a name. Its request carries
 * the name (`headers: work.headers(…)`); `stop()` — the Stop button — first
 * tells IONEXA «this one was stopped» (api/work/stop, by sendBeacon so it
 * leaves even as the page goes) and then aborts. A plain `abort()` — the
 * page going away, a new request replacing this one — tells nothing, so the
 * server carries the work on and saves it where the tool saves it.
 */
export const WORK_HEADER = "x-work-id";

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Older browsers: a v4-shaped id from Math.random (a name, not a secret).
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export class WorkController extends AbortController {
  readonly id = newId();

  /** The request's headers, with this request's name added. */
  headers(extra?: Record<string, string>): Record<string, string> {
    return { ...(extra ?? {}), [WORK_HEADER]: this.id };
  }

  /** The Stop button: say it was a stop, then abort. */
  stop(): void {
    const body = JSON.stringify({ id: this.id });
    let sent = false;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        sent = navigator.sendBeacon("/api/work/stop", new Blob([body], { type: "text/plain" }));
      }
    } catch {
      sent = false;
    }
    if (!sent) void fetch("/api/work/stop", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    this.abort();
  }
}

/** Stop a controller that may or may not be a WorkController. */
export function stopWork(controller: AbortController | null | undefined): void {
  if (!controller) return;
  if (controller instanceof WorkController) controller.stop();
  else controller.abort();
}
