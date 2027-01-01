import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { asWritten } from "@/lib/dashboards/sources";
import { MAX_UPLOAD_BYTES, readUpload } from "@/lib/data-analysis/store";

export const dynamic = "force-dynamic";

/**
 * A DASHBOARD'S FILE, READ (2026-12-23): a CSV or an Excel file in, its
 * headers and rows out, with the same readers Analyze uses
 * (lib/data-analysis/store.ts readUpload). No model, no charge, nothing
 * stored: the page keeps the table, and saves it with the dashboard
 * through api/canvases. Behind "dashboards-tool".
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("dashboards-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  // A file is read once per dashboard started: 60 an hour is far above that.
  const { allowed } = await checkRateLimit({ scope: "dashboards_read", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, code: "no_file" }, { status: 400 });
    if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ ok: false, code: "too_large", limitBytes: MAX_UPLOAD_BYTES }, { status: 400 });
    const outcome = readUpload(Buffer.from(await file.arrayBuffer()));
    if (!outcome.ok) return NextResponse.json({ ok: false, code: "unreadable", detail: outcome.reason }, { status: 400 });
    const { dataset } = outcome;
    // An Excel file holds numbers, not words for them: its 1.125 is never a thousand and more.
    const rows = /\.xlsx$/i.test(file.name) ? dataset.rows.map((r) => r.map(asWritten)) : dataset.rows;
    return NextResponse.json({ ok: true, table: { headers: dataset.headers, rows }, truncated: dataset.truncated, name: file.name.slice(0, 120) });
  } catch (err) {
    logApiError("/api/dashboards/read", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
