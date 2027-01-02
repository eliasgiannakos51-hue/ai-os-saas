import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { dispatchNotification } from "@/lib/notify/dispatch";
import { logApiError } from "@/lib/log-error";
import { whyItFailed, worthTelling } from "@/lib/automations/failed-run";
import type { StartedBy } from "@/lib/automations/start-run";
import type { RunResult } from "@/lib/automations/runner";

/**
 * A RUN THAT NOBODY WAS WATCHING HAS FAILED, AND ITS PERSON IS TOLD (2027-01-02): in the bell, and by email, Telegram or Discord as they chose in
 * Settings (lib/notify/types.ts). Once: an automation that fails every quarter of an hour says so the first time, and again only
 * after it has worked in between. Until this day the screen had three boxes to tick for it, and none of them did anything.
 *
 * Never throws: a message that did not go is no reason for a run to look worse than it was.
 */
export async function tellIfItFailed(p: { flowId: string; flowName: string; runId: string; userId: string; startedBy: StartedBy; result: Pick<RunResult, "status" | "steps" | "error"> }): Promise<void> {
  const { userId } = p;
  try {
    if (!worthTelling(p.startedBy, p.result)) return;
    const { data, error } = await createAdminClient().from("automation_runs").select("status, steps").eq("flow_id", p.flowId).eq("user_id", userId).in("started_by", ["time", "event"]).neq("id", p.runId).not("finished_at", "is", null).order("finished_at", { ascending: false }).limit(1);
    if (error) throw error;
    const before = data?.[0];
    if (before && worthTelling("time", { status: before.status, steps: Array.isArray(before.steps) ? before.steps : [] })) return;
    const t = emailTranslator(await emailLocaleFor(userId)), note = whyItFailed(p.result.steps);
    await dispatchNotification({
      userId,
      type: "error_needs_attention",
      title: p.flowName,
      body: t("dashboard.automations.notify.failed", { reason: t(`dashboard.automations.notes.${note}`) }),
      url: `/dashboard/automation?run=${p.runId}`,
      facts: { actionable: true },
    });
  } catch (err) {
    logApiError("automations:tell", err, { flowId: p.flowId, runId: p.runId });
  }
}
