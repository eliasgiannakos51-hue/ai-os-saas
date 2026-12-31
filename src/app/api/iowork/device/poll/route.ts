import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { readFlagAudiences } from "@/lib/flags/flags";
import { authenticateDevice } from "@/lib/iowork/device-auth";
import { readLoad } from "@/lib/iowork/load";
import { isMissingColumn } from "@/lib/assistant/missing-table";
import { COMMAND_RETENTION_DAYS, COMMAND_TTL_MINUTES, POLL_BATCH } from "@/lib/iowork/commands";

export const dynamic = "force-dynamic";

/** How long a new copy of the app has to take a command before an old copy closes it. */
const OLD_COPY_GRACE_MS = 30_000;

/** How long a stop is repeated to the computer: past the longest a list can run. */
const STOPPED_TELL_MS = 24 * 60 * 60 * 1000;
export const fetchCache = "force-no-store";

// @service-role-justified token-auth — the computer has no session; its
// device token (src/lib/iowork/device-auth.ts) is the authorisation, and
// every query below is bound to that one device's id.
//
// THE COMPUTER ASKS "ANYTHING FOR ME?" — outbound HTTPS only, no port open
// on the computer (plan §3). Answers the pending commands for THIS device,
// oldest first, and marks them delivered so a second poll does not hand
// them out twice. A command older than COMMAND_TTL_MINUTES is expired, not
// delivered: something asked ten minutes ago is not run now.
export async function POST(request: Request) {
  try {
    const audiences = await readFlagAudiences();
    if (audiences["iowork-tool"] === "off") return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const admin = createAdminClient();
    const device = await authenticateDevice(admin, request);
    if (!device) return NextResponse.json({ ok: false, code: "not_paired" }, { status: 401 });

    const { allowed } = await checkRateLimit({ scope: "iowork_device_poll", identifier: device.id, maxAttempts: 2400, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });

    const now = Date.now();
    // The app's first poll since it opened. What it had taken and not
    // finished (a waiting approval lives only in its memory, a running list
    // died with it) can never be answered now: close it with the reason,
    // instead of the chat waiting for it (2026-12-06 review — the owner
    // quit and reinstalled the app several times that day).
    const body = (await request.json().catch(() => ({}))) as { started?: unknown; load?: unknown };
    // AN OLD COPY OF THE APP gets no commands (2026-12-07). Every build
    // from 980c3f1 on sends "started" (Client::poll, in the agent crate's
    // client.rs); one that does not is from before
    // the fixes, and it kept taking the owner's list ahead of the new copy
    // and refusing it whole. It is told to update — the message shows in
    // its own window — and after OLD_COPY_GRACE_MS a command that no new
    // copy took is closed with the reason, so the chat says what to do
    // instead of waiting ten minutes.
    if (typeof body.started !== "boolean") {
      await admin.from("iowork_commands")
        .update({ status: "refused", finished_at: new Date(now).toISOString(), result: { reason: "this IOWork is an old copy — install the new one from IONEXA → IOWork → Computers" } })
        .eq("device_id", device.id).eq("status", "pending").lt("created_at", new Date(now - OLD_COPY_GRACE_MS).toISOString());
      return NextResponse.json(
        { ok: false, code: "update_required", message: "Αυτό το IOWork είναι παλιό. Κατέβασε το νέο: IONEXA → IOWork → Computers. / This IOWork is old: install the new one from IONEXA → IOWork → Computers." },
        { status: 426 },
      );
    }
    if (body.started === true) {
      await admin.from("iowork_commands")
        .update({ status: "failed", finished_at: new Date(now).toISOString(), result: { reason: "IOWork was closed before it finished — send it again" } })
        .eq("device_id", device.id).in("status", ["delivered", "awaiting_approval", "running"]);
    }
    // How busy the computer is, when the app sent a reading (every 15 seconds).
    // Only the last is kept. Before its migration the column is not there: the
    // reading is dropped, and the commands below go out all the same.
    const load = readLoad(body.load);
    if (load) {
      const { error } = await admin.from("iowork_devices").update({ load, load_at: new Date(now).toISOString() }).eq("id", device.id);
      if (error && !isMissingColumn(error)) logApiError("/api/iowork/device/poll", error, { stage: "load" });
    }
    const staleBefore = new Date(now - COMMAND_TTL_MINUTES * 60 * 1000).toISOString();
    await admin.from("iowork_commands").update({ status: "expired", finished_at: new Date(now).toISOString() })
      .eq("device_id", device.id).eq("status", "pending").lt("created_at", staleBefore);
    await admin.from("iowork_commands").delete()
      .eq("device_id", device.id).lt("created_at", new Date(now - COMMAND_RETENTION_DAYS * 86_400_000).toISOString());

    const { data: pending } = await admin
      .from("iowork_commands")
      .select("id, kind, args, summary, created_at")
      .eq("device_id", device.id)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(POLL_BATCH);
    const ids = (pending ?? []).map((c) => c.id as string);
    let handed: typeof pending = [];
    if (ids.length > 0) {
      // Only rows still pending are handed out: two polls racing cannot both get one.
      const { data: claimed } = await admin
        .from("iowork_commands")
        .update({ status: "delivered", delivered_at: new Date(now).toISOString() })
        .in("id", ids).eq("device_id", device.id).eq("status", "pending")
        .select("id");
      const got = new Set((claimed ?? []).map((c) => c.id as string));
      handed = (pending ?? []).filter((c) => got.has(c.id as string));
    }
    // STOPPED FROM IONEXA (the owner, 2026-12-08: a Stop button like the
    // other tools'): what this computer was given and the person stopped
    // since. The app drops it if it is still waiting for a press, and a
    // running list or screen task ends at its next step.
    const { data: stopped } = await admin
      .from("iowork_commands")
      .select("id")
      .eq("device_id", device.id)
      .eq("status", "cancelled")
      .gt("finished_at", new Date(now - STOPPED_TELL_MS).toISOString())
      .limit(50);
    return NextResponse.json({ ok: true, device: { id: device.id, label: device.label }, commands: handed, cancelled: (stopped ?? []).map((r) => r.id as string) });
  } catch (err) {
    logApiError("/api/iowork/device/poll", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
