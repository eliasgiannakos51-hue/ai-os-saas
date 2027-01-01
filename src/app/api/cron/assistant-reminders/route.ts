import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkCronAuth } from "@/lib/cron-auth";
import { logApiError } from "@/lib/log-error";
import { createNotification } from "@/lib/notifications/store";
import { sendPushToUser } from "@/lib/push/web-push";
import { createPushBatch } from "@/lib/push/delivery";
import { emailLocaleFor, emailTranslator } from "@/lib/email/email-locale";
import { suspendedIn, suspendedUserIds } from "@/lib/auth/suspended-accounts";
import { isMissingColumn, isMissingTable } from "@/lib/assistant/missing-table";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60; // @function-limit 60

/** One run's ceiling; the next minute takes the rest. */
const BATCH = 200;
/** How long the run waits for pushes still in flight after the last bell row. */
const PUSH_SETTLE_MS = 20_000;
/** A reminder this late is not sent: after an outage nobody wants this morning's. */
const TOO_LATE_MS = 3_600_000;

/**
 * THE ASSISTANT'S REMINDERS, WITH THE PAGE CLOSED (2026-12-31). Every task
 * whose spoken hour has come rings on the person's devices — push, where they
 * turned it on — and leaves one row in the bell. The same shape as
 * api/cron/lead-reminders: claimed BEFORE it is delivered, so a run that dies
 * half-way leaves one unsent rather than sent twice.
 *
 * An open page also says it aloud (components/assistant/use-brain.ts). Both
 * carry the task's id as the notification's tag, so a device shows one.
 *
 * Every minute (vercel.json), because «σε 20 λεπτά» means twenty.
 * Auth: CRON_SECRET, fail-closed, same as every other cron route.
 */
export async function GET(request: Request) {
  const auth = checkCronAuth(request);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  try {
    const admin = createAdminClient();
    const now = new Date();
    // A SUSPENDED ACCOUNT'S WORK DOES NOT RUN (lib/auth/suspended-accounts.ts).
    const suspended = await suspendedUserIds(admin, "/api/cron/assistant-reminders");
    const read = (columns: string) => admin
      .from("assistant_tasks")
      .select(columns)
      .eq("timed", true)
      .eq("done", false)
      .is("reminded_at", null)
      .lte("due_at", now.toISOString())
      .gte("due_at", new Date(now.getTime() - TOO_LATE_MS).toISOString())
      .not("user_id", "in", suspendedIn(suspended))
      .order("due_at", { ascending: true })
      .limit(BATCH);
    let { data: due, error } = await read("id, user_id, title, url");
    // The page a reminder opens is a later migration (20270101010000_assistant_task_url.sql): without it they still ring.
    if (isMissingColumn(error)) ({ data: due, error } = await read("id, user_id, title"));
    if (error) {
      // Its migration has not been pasted yet: nothing to send, nothing wrong.
      if (isMissingTable(error) || isMissingColumn(error)) return NextResponse.json({ ok: true, code: "not_ready", due: 0, sent: 0 });
      throw error;
    }
    const pushes = createPushBatch();
    let sent = 0;
    for (const task of (due ?? []) as unknown as { id: string; user_id: string; title: string | null; url?: string | null }[]) {
      const { data: claimed } = await admin
        .from("assistant_tasks")
        .update({ reminded_at: now.toISOString() })
        .eq("id", task.id)
        .is("reminded_at", null)
        .select("id")
        .maybeSingle();
      if (!claimed) continue;
      const userId = String(task.user_id);
      const t = emailTranslator(await emailLocaleFor(userId));
      const title = t("dashboard.assistant.task.push");
      const body = String(task.title ?? "").slice(0, 200);
      // Its own page when another tool made it (an approved post), the Assistant's day otherwise.
      const url = task.url?.startsWith("/dashboard/") ? task.url : "/dashboard/assistant?view=day";
      await createNotification({ userId, source: "assistant", title, body, url });
      pushes.add(() => sendPushToUser(userId, "mission_reminders", { title, body, url, tag: String(task.id) }));
      sent++;
    }
    const pushed = await pushes.settle(PUSH_SETTLE_MS);
    if (pushed.abandoned > 0) logApiError("/api/cron/assistant-reminders", new Error(`${pushed.abandoned} push(es) still in flight at the deadline`), { stage: "push" });
    return NextResponse.json({ ok: true, due: due?.length ?? 0, sent });
  } catch (err) {
    logApiError("/api/cron/assistant-reminders", err);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}
