import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { readFlagAudiences } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { authenticateDevice } from "@/lib/iowork/device-auth";
import { DEVICE_STATUSES, FINAL_STATUSES } from "@/lib/iowork/commands";

export const dynamic = "force-dynamic";

// @service-role-justified token-auth — the computer has no session; its
// device token (src/lib/iowork/device-auth.ts) is the authorisation, and
// the update below matches only rows of that one device.
//
// THE COMPUTER SAYS HOW A COMMAND ENDED: waiting for the person's press,
// done, refused (by its rules or by the person), or failed. A final status
// is never overwritten, so a late or replayed answer cannot turn "refused"
// into "done".
const MAX_RESULT_CHARS = 200_000;

export async function POST(request: Request) {
  try {
    const audiences = await readFlagAudiences();
    if (audiences["iowork-tool"] === "off") return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const admin = createAdminClient();
    const device = await authenticateDevice(admin, request);
    if (!device) return NextResponse.json({ ok: false, code: "not_paired" }, { status: 401 });

    const { allowed } = await checkRateLimit({ scope: "iowork_device_result", identifier: device.id, maxAttempts: 2400, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });

    const body = (await request.json().catch(() => ({}))) as { id?: unknown; status?: unknown; result?: unknown };
    const status = typeof body.status === "string" && (DEVICE_STATUSES as readonly string[]).includes(body.status) ? body.status : null;
    if (typeof body.id !== "string" || !status) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    const result = body.result === undefined ? null : body.result;
    if (result !== null && JSON.stringify(result).length > MAX_RESULT_CHARS) return NextResponse.json({ ok: false, code: "too_large" }, { status: 413 });

    const update: Record<string, unknown> = { status, result };
    if (FINAL_STATUSES.has(status)) update.finished_at = new Date().toISOString();
    const { data, error } = await admin
      .from("iowork_commands")
      .update(update)
      .eq("id", body.id)
      .eq("device_id", device.id)
      .not("status", "in", `(${[...FINAL_STATUSES].join(",")})`)
      .select("id");
    if (error) {
      logApiError("/api/iowork/device/result", error, { stage: "update" });
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    if (!data || data.length === 0) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/iowork/device/result", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
