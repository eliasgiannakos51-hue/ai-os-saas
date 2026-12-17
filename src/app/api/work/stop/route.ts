import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";

/**
 * «Stop» was pressed for one request (src/lib/work/stop.ts says why this
 * is a row and not just the abort). Sent by WorkController.stop() in
 * src/lib/work/client.ts just before it aborts — with sendBeacon, so it
 * still leaves when the press is the last thing the page does. Writes with
 * the person's own session: the policies of 20261217000000_work_stops.sql
 * are the boundary. Idempotent: pressing twice is one row.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
    // sendBeacon sends text/plain; a fetch sends JSON. Both are read as text.
    const raw = await request.text().catch(() => "");
    let id = "";
    try { id = String((JSON.parse(raw) as { id?: unknown })?.id ?? ""); } catch { id = ""; }
    if (!UUID.test(id)) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    const { error } = await supabase.from("work_stops").upsert({ work_id: id, user_id: user.id }, { onConflict: "work_id", ignoreDuplicates: true });
    if (error) {
      logApiError("/api/work/stop", error);
      return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/work/stop", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
