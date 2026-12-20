import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { ExtractionError, extractText } from "@/lib/files/extract";
import { sniffFileType } from "@/lib/files/file-types";
import { MAX_CONTRACT_CHARS } from "@/lib/contracts/review";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

// The host refuses a request body over about 4.5MB before this route runs
// (the same ceiling lib/files/upload-file.ts names), so the limit said to
// the person is the one that is real.
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * A CONTRACT'S TEXT, FROM ITS FILE (2026-12-20, the Contracts tile, behind
 * "contracts-tool"). PDF, Word or plain text in, the text out — read by
 * the same extractor Analyze uses (lib/files/extract.ts), no model, no
 * charge, nothing stored: the file is read in memory and dropped. The
 * text goes back to the page, which sends it with the request to
 * api/contracts/review, so the review reads exactly what the person saw.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("contracts-tool", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const limited = await checkRateLimit({ scope: "contracts_read", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!limited.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BYTES + 64 * 1024) return NextResponse.json({ ok: false, code: "too_large" }, { status: 413 });
  let file: File | null = null;
  try {
    const form = await request.formData();
    const f = form.get("file");
    file = f instanceof File ? f : null;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  if (!file) return NextResponse.json({ ok: false, code: "no_file" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ ok: false, code: "too_large" }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = sniffFileType(new Uint8Array(bytes), file.name);
  if (kind !== "pdf" && kind !== "docx" && kind !== "txt" && kind !== "md") return NextResponse.json({ ok: false, code: "unsupported" }, { status: 415 });
  try {
    const out = extractText(bytes, kind);
    const text = out.pages.map((p) => p.text).join("\n\n").trim();
    if (!text) return NextResponse.json({ ok: false, code: "no_text" }, { status: 422 });
    return NextResponse.json({ ok: true, name: file.name.slice(0, 180), text: text.slice(0, MAX_CONTRACT_CHARS), truncated: out.truncated || text.length > MAX_CONTRACT_CHARS, pages: out.pageCount });
  } catch (err) {
    // Our own extractor's sentence (lib/files/extract.ts), read for one
    // phrase and turned into a code; never sent on.
    const why = err instanceof ExtractionError ? err.message : null;
    if (why !== null) return NextResponse.json({ ok: false, code: /no text layer/.test(why) ? "scanned" : "unreadable" }, { status: 422 });
    logApiError("/api/contracts/read", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
