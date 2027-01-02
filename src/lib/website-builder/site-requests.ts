import { arrived } from "@/lib/origin/carry";
import { fetchWithAuthRetry } from "@/lib/fetch-with-auth-retry";
import { ApiError } from "@/lib/errors/api-error";
import { isTimedLimitCode, type ApiErrorPayload } from "@/lib/errors/error-codes";
import type { UserWebsite } from "@/types/user-website";

/**
 * THE SITE'S REQUESTS, ONCE, FOR EVERY SCREEN THAT MAKES A SITE.
 *
 * The Site shell (components/website-builder/website-shell.tsx) and the
 * Site opened beside Chat (components/chat/site-pane.tsx, package 7) make a
 * site the same way: ask /api/websites/generate (which may answer with
 * questions first), hand the row to /api/websites/generate/process, and
 * watch /api/websites/status until it is done; a finished site is changed
 * through /api/websites/edit. Written once here, so the two cannot drift
 * into charging, asking or saving differently. Held by
 * scripts/tests/tool-shell.test.mjs and scripts/tests/chat-opens-tools.test.mjs.
 *
 * Client-safe. A network failure is THROWN (a TypeError from fetch), so
 * each screen says it in its own words; everything the server answered is
 * returned as a value.
 *
 * A REFUSAL IS AN ApiError (lib/errors/api-error.ts): its status, its code
 * and whether the credits came back, so a screen says it through
 * lib/errors/use-error-text.ts in the reader's language. The routes'
 * `error` and `message` are English sentences for logs and a curl; shown
 * as they were, a Greek screen read «Not enough credits (you have: 0,
 * need: 15)» and, when the provider was down, the provider's own JSON
 * (found 2026-10-08 by scripts/tests/site-pages-edges.prodtest.mjs and
 * scripts/tests/tool-shell-edges.prodtest.mjs). Beside it, the route's own
 * `code` and, out of credits, the two numbers it sends, which Chat's Site
 * pane says with the credits notice (components/chat/site-pane.tsx).
 */

export const SITE_POLL_INTERVAL_MS = 2500;

export const isSiteRunning = (w: UserWebsite | null | undefined): boolean =>
  Boolean(w && (w.status === "pending" || w.status === "processing"));

export type SiteStart =
  | { kind: "questions"; questions: string[] }
  | { kind: "started"; record: UserWebsite }
  /**
   * The server answered but made nothing: a brief that is not a website
   * (`offTopic`), or a failure. The classifier's own sentence is NOT
   * carried: it may be its English default (lib/website-builder.ts,
   * DEFAULT_OFF_TOPIC_MESSAGE), and both readers — components/chat/site-pane.tsx
   * and components/website-builder/website-shell.tsx — say it in the
   * reader's language from `offTopic` alone. A field nobody reads is an
   * invitation to put the English back.
   */
  | { kind: "notMade"; offTopic: boolean; serverMessage?: string }
  /**
   * Refused: the plan, the credits, today's limit, the size, a failure.
   * `code` is the route's own ("not_included" when the plan has no Site,
   * "insufficientCredits" when the balance is short, with `available` and
   * `needed`).
   */
  | ({ kind: "refused"; error: ApiError } & RouteSaid);

/** What the route named, beside the ApiError: its own code and, out of credits, the two numbers. */
type RouteSaid = { code: string | null; available: number | null; needed: number | null };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
function routeSaid(data: Record<string, unknown> | null): RouteSaid {
  return { code: str(data?.code), available: num(data?.available), needed: num(data?.needed) };
}

/**
 * A refusal the routes answer with 200 and `rateLimited` — before any work,
 * so nothing was charged. Short credits are a 402 in lib/errors/error-codes.ts
 * terms (the route names them with `code: "insufficientCredits"`); a limit
 * is a 429, by its own name when the route gives one — the 24-hour limit
 * on new sites, the hour's AI requests, the same request repeated, the
 * platform's day (`siteDailyLimit`, `hourlyLimit`, `repeatLimit`,
 * `platformLimit`) — with `retryAt`, when it opens again. Before
 * 2026-10-14 every limit here was `rateLimited`, «wait about a minute».
 */
export function refusedBeforeWork(data: { code?: unknown; message?: unknown; retryAt?: unknown } | null): ApiError {
  const short = data?.code === "insufficientCredits";
  return new ApiError(short ? 402 : 429, {
    error: typeof data?.message === "string" ? data.message : undefined,
    code: short ? "insufficientCredits" : isTimedLimitCode(data?.code) ? data.code : "rateLimited",
    retryAt: typeof data?.retryAt === "string" ? data.retryAt : undefined,
  });
}

/**
 * Any other refusal, as an ApiError whose `message` is the route's own
 * sentence, or empty when it gave none — what `error` was before it became
 * an ApiError.
 *
 * NOBODY SHOWS THAT SENTENCE ANY MORE. Chat's Site pane
 * (components/chat/site-pane.tsx) used to say a refusal through
 * getErrorMessage, which showed the route's message and fell back to a
 * translated one when it was empty; with ApiError's default it read
 * «Request failed with 200» for a change the safety review held back
 * (found 2026-10-09). Since 2026-10-14 both the pane and the shell say
 * every refusal from its status, its code and its credits
 * (lib/errors/use-error-text.ts), in the reader's language. The empty
 * string is kept so a future reader of `message` still gets nothing
 * English rather than ApiError's default.
 */
function refusal(status: number, data: ApiErrorPayload | null, prose: unknown): ApiError {
  return new ApiError(status, { ...(data ?? {}), error: typeof prose === "string" ? prose : "" });
}

export async function startSiteGeneration(input: {
  name: string;
  description: string;
  skipClarification: boolean;
  /**
   * The reference photos already in the account's folder of the reference
   * bucket (lib/website-builder/site-photos.ts). The route re-checks each
   * belongs to the caller and stores them for the worker, which reads them
   * from there — never from this request again. Chat's Site pane sends none.
   */
  referenceImagePaths?: string[];
  /** Starting a site FROM a project auto-joins it (owner's message
   *  2026-10-22, point 6) — read back as the caller's own by the route. */
  projectId?: string | null;
}): Promise<SiteStart> {
  const referenceImagePaths = input.referenceImagePaths ?? [];
  const res = await fetchWithAuthRetry("/api/websites/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      description: input.description,
      referenceImagePaths,
      skipClarification: input.skipClarification,
      ...(input.projectId ? { projectId: input.projectId } : {}),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) return { kind: "refused", error: refusal(res.status, data, data?.error), ...routeSaid(data) };
  if (data.needsClarification) return { kind: "questions", questions: (data.questions as string[]) ?? [] };
  if (!data.generated) {
    if (data.rateLimited) return { kind: "refused", error: refusedBeforeWork(data), ...routeSaid(data) };
    // An off-topic brief carries no sentence: both screens say it from
    // `offTopic` in the reader's language (chat-opens-tools.itest.mjs);
    // any other failure keeps the server's words for the diagnostics.
    if (data.offTopic === true) return { kind: "notMade", offTopic: true };
    return { kind: "notMade", offTopic: false, serverMessage: typeof data.message === "string" ? data.message : `server: ${JSON.stringify(data).slice(0, 200)}` };
  }
  const record = data.record as UserWebsite;
  arrived({ kind: "site", id: String(record.id) }, input.description);
  // THE WORKER, fired and not awaited: it runs for minutes, and the
  // status is watched below. keepalive so leaving the page does not
  // cancel the hand-over. A duplicate the server suppressed already has
  // its worker.
  if (!data.duplicateSuppressed) {
    void fetch("/api/websites/generate/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({ websiteId: record.id, description: input.description, referenceImagePaths }),
    });
  }
  return { kind: "started", record };
}

/**
 * Watch one site until it stops running. `onRecord` hears every state it
 * passes through, `onDone` the last one with the usage to report. A
 * failed read is retried on the next tick; `alive` stops the watch when
 * the screen that started it is gone.
 */
export function watchSite(
  id: string,
  handlers: { alive: () => boolean; onRecord: (record: UserWebsite) => void; onDone: (record: UserWebsite, usage: unknown) => void }
): void {
  async function tick() {
    if (!handlers.alive()) return;
    let record: UserWebsite;
    let usage: unknown = null;
    try {
      const res = await fetch(`/api/websites/status?id=${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (handlers.alive()) setTimeout(tick, SITE_POLL_INTERVAL_MS);
        return;
      }
      record = data.record as UserWebsite;
      usage = data;
    } catch {
      if (handlers.alive()) setTimeout(tick, SITE_POLL_INTERVAL_MS);
      return;
    }
    if (!handlers.alive()) return;
    handlers.onRecord(record);
    if (isSiteRunning(record)) {
      setTimeout(tick, SITE_POLL_INTERVAL_MS);
      return;
    }
    handlers.onDone(record, usage);
  }
  void tick();
}

export type SiteChange =
  | { kind: "changed"; record: UserWebsite }
  /**
   * "pageGone": the page was renamed or removed; "boxLost": the chosen part
   * did not come back; "held": the safety review kept the change back;
   * "busy": another change to this site is still being made; "other":
   * everything else, said from `error`. `code` is "insufficientCredits",
   * with the two numbers, when the balance is short — for a screen to say
   * it in its own language rather than the route's English sentence.
   */
  | ({ kind: "refused"; reason: "pageGone" | "boxLost" | "held" | "busy" | "other"; error: ApiError } & RouteSaid);

/**
 * A change in words. `pageSlug` names the page it is about ("" or absent:
 * the home page); `section` the part of THAT page, by number.
 */
export async function requestSiteChange(input: {
  websiteId: string;
  changeRequest: string;
  section?: number | null;
  pageSlug?: string;
  /** Photos given with this change, as for a new site; the route reads them for this one change. */
  referenceImagePaths?: string[];
}): Promise<SiteChange> {
  const res = await fetchWithAuthRetry("/api/websites/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      websiteId: input.websiteId,
      changeRequest: input.changeRequest,
      referenceImagePaths: input.referenceImagePaths ?? [],
      pageSlug: input.pageSlug ?? "",
      ...(input.section === null || input.section === undefined ? {} : { section: input.section }),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok || !data.edited) return siteChangeRefusal(res, data);
  return { kind: "changed", record: data.record as UserWebsite };
}

/**
 * A change api/websites/edit did not make, read once: by requestSiteChange
 * above and by the Site page that sends its own reference images
 * (components/website-builder/website-builder-workspace.tsx, the older
 * Site page), so both say the same refusal the same way.
 */
export function siteChangeRefusal(res: { ok: boolean; status: number }, data: Record<string, unknown> | null): Extract<SiteChange, { kind: "refused" }> {
  const reason =
    data?.reason === "unknown_page" || data?.reason === "invalid_page"
      ? "pageGone"
      : data?.reason === "box_lost" || data?.reason === "bad_section"
        ? "boxLost"
        : data?.flagged === true
          ? "held"
          : data?.busy === true
            ? "busy"
            : "other";
  const error = res.ok && data?.ok && data.rateLimited ? refusedBeforeWork(data) : refusal(res.status, data as ApiErrorPayload | null, data?.error ?? data?.message);
  return { kind: "refused", reason, error, ...routeSaid(data) };
}

/** Ask the worker to stop a site that is being made. True when the server took the request. */
export async function requestSiteStop(websiteId: string): Promise<boolean> {
  const res = await fetch(`/api/websites/${encodeURIComponent(websiteId)}/cancel`, { method: "POST" });
  return res.ok;
}

export type SiteUndo =
  | { kind: "undone"; record: UserWebsite }
  /** "nothing": the site is as first made; "busy": it is being made or changed. */
  | { kind: "refused"; reason: "nothing" | "busy" | "other" };

/** Take back the last change (api/websites/[id]/undo, package 10). Free. */
export async function requestSiteUndo(websiteId: string): Promise<SiteUndo> {
  const res = await fetchWithAuthRetry(`/api/websites/${encodeURIComponent(websiteId)}/undo`, { method: "POST" });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok || !data.record) {
    return { kind: "refused", reason: data?.code === "nothing_to_undo" ? "nothing" : data?.code === "busy" ? "busy" : "other" };
  }
  return { kind: "undone", record: data.record as UserWebsite };
}
