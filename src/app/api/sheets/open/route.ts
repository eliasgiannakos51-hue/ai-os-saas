import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { MAX_UPLOAD_BYTES, looksLikeXlsx } from "@/lib/data-analysis/store";
import { decodeText, openCsv, openXlsx } from "@/lib/sheets/open";
import { withExtras } from "@/lib/sheets/extras";
import { writesComma } from "@/lib/sheets/move";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { MAX_SHEET_TITLE, type Books } from "@/lib/sheets/saved";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

/**
 * AN EXCEL FILE OR A CSV, AS A WORKBOOK OF SHEETS (src/lib/sheets/open.ts), behind
 * "sheets-stage". No model is asked and nothing is charged: it is reading. Nothing is kept here
 * either; the page that asked keeps the workbook as it keeps any other (api/sheets). Which reader
 * is used goes by the bytes and never by the name.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("sheets-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "sheets_open", identifier: user.id, maxAttempts: 40, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const form = await request.formData().catch(() => null), file = form?.get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, code: "no_file" }, { status: 400 });
    if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ ok: false, code: "too_large" }, { status: 413 });
    const said = String(form?.get("locale") ?? ""), locale = (SUPPORTED_LOCALES as readonly string[]).includes(said) ? said : "en";
    const bytes = Buffer.from(await file.arrayBuffer());
    const zip = looksLikeXlsx(bytes);
    // A picture or a PDF with .csv on its name has bytes no text has.
    if (!zip && bytes.subarray(0, 4000).includes(0) && !(bytes[0] === 0xff && bytes[1] === 0xfe)) return NextResponse.json({ ok: false, code: "not_a_sheet" }, { status: 400 });
    const opened = zip ? openXlsx(bytes) : openCsv(decodeText(bytes, locale), writesComma(locale));
    if (!opened.ok) return NextResponse.json({ ok: false, code: opened.reason }, { status: 400 });
    const cells: Books = Object.fromEntries(opened.sheets.map((s, i) => [i + 1, s]));
    const books = withExtras(cells, { title: file.name.replace(/\.[a-z0-9]{1,5}$/i, "").trim().slice(0, MAX_SHEET_TITLE), names: Object.fromEntries(opened.names.map((n, i) => [i + 1, n])), charts: [] });
    return NextResponse.json({ ok: true, books, kept: opened.kept, cut: opened.cut });
  } catch (err) {
    logApiError("/api/sheets/open", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
