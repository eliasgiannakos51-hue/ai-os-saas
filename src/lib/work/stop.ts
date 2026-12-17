import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";

/**
 * A STOP, TOLD APART FROM A CLOSED PAGE (2026-12-17).
 *
 * Twenty-six routes hand their model call an abort signal so the Stop
 * button ends the work and nothing more is charged. A refresh aborts the
 * request in exactly the same way, so it threw the work away too — the
 * owner's question of 2026-12-08, answered «build it».
 *
 * The browser now names each request (the `x-work-id` header, made by
 * WorkController in src/lib/work/client.ts) and, when the person presses
 * Stop, writes that name to public.work_stops (api/work/stop) BEFORE it
 * aborts. Here, when the request is aborted, the row is looked for twice —
 * at once after a short wait, and again a few seconds later for a slow
 * network. Found: it was the button, and the work stops as before. Not
 * found: the page was closed or refreshed, and the work carries on to the
 * end and is saved where each tool already saves it.
 *
 * Unchanged, so nothing is lost: with the `background-work` switch off for
 * this person, or a request without a name (an older page), the signal IS
 * the request's own and a closed page stops the work as it always did.
 */
export const WORK_HEADER = "x-work-id";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** When the stop row is looked for after an abort: the press writes it first. */
export const STOP_LOOKS_MS = [1500, 5000] as const;

export async function workSignal(request: Request, user: Pick<User, "id" | "email">): Promise<AbortSignal> {
  const id = request.headers.get(WORK_HEADER) ?? "";
  if (!UUID.test(id) || !(await isFeatureOn("background-work", user as User))) return request.signal;

  const controller = new AbortController();
  const onAbort = () => {
    void (async () => {
      for (const wait of STOP_LOOKS_MS) {
        await new Promise((r) => setTimeout(r, wait));
        if (await stopPressed(id, user.id)) {
          controller.abort(new DOMException("Stopped by the person", "AbortError"));
          return;
        }
      }
      // No press: the page went away. The work goes on.
    })();
  };
  if (request.signal.aborted) onAbort();
  else request.signal.addEventListener("abort", onAbort, { once: true });
  return controller.signal;
}

/**
 * Was Stop pressed for this request? A failed read is «yes» — the old
 * behaviour, a closed page stops — so a missing table or an outage can
 * never turn a real Stop into work that goes on being charged.
 */
async function stopPressed(workId: string, userId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from("work_stops")
    .select("work_id")
    .eq("work_id", workId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    logApiError("work-stop:read", error, { workId });
    return true;
  }
  return !!data;
}
