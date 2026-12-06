import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { readCommand } from "@/lib/iowork/commands";

export const dynamic = "force-dynamic";

/**
 * PILOT ASKS ONE OF THE ACCOUNT'S COMPUTERS FOR ONE NAMED OPERATION
 * (src/lib/iowork/commands.ts). POST stores the request; GET ?id= reads
 * how it ended. Behind the switch "iowork-tool", like the rest of iowork.
 *
 * The admin client writes the row because iowork_commands has no insert
 * policy on purpose (supabase/migrations/20261204000000_iowork_commands.sql):
 * every row is bound here to user.id, and the device must be one of that
 * user's — checked with the user's own RLS-scoped read first.
 *
 * Storing a request runs nothing. The computer checks it against its own
 * rules and, for any change, waits for a press on the computer itself.
 */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const body = (await request.json().catch(() => ({}))) as { deviceId?: unknown; kind?: unknown; args?: unknown };
    const command = readCommand(body.kind, body.args);
    if (!command || typeof body.deviceId !== "string") return NextResponse.json({ ok: false, code: "bad_command" }, { status: 400 });

    const { allowed } = await checkRateLimit({ scope: "iowork_command", identifier: user.id, maxAttempts: 300, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });

    // The person's own read, under RLS: a device id of another account is simply not found.
    const { data: device } = await supabase.from("iowork_devices").select("id").eq("id", body.deviceId).eq("user_id", user.id).maybeSingle();
    if (!device) return NextResponse.json({ ok: false, code: "no_device" }, { status: 404 });

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("iowork_commands")
      .insert({ user_id: user.id, device_id: device.id, kind: command.kind, args: command.args, summary: command.summary })
      .select("id")
      .single();
    if (error || !data) {
      logApiError("/api/iowork/commands", error, { stage: "insert" });
      // The table not existing yet is the one failure the owner can fix in a
      // minute, so it is named (2026-12-06: his first «Send it now» said only
      // «It did not happen»). PGRST205 / 42P01 = no such table.
      const missing = error && (error.code === "PGRST205" || error.code === "42P01" || /does not exist|schema cache/i.test(error.message ?? ""));
      return NextResponse.json({ ok: false, code: missing ? "migration_missing" : "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true, id: data.id, summary: command.summary });
  } catch (err) {
    logApiError("/api/iowork/commands", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  const { data } = await supabase
    .from("iowork_commands")
    .select("id, kind, summary, status, result, created_at, finished_at")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, command: data });
}
