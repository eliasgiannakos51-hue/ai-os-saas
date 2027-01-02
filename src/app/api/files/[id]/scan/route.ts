import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { workSignal } from "@/lib/work/stop";
import { attachmentInputChars } from "@/lib/chat/attachments";
import { isUuid } from "@/lib/projects/project";
import { deserialisePages, serialisePages } from "@/lib/files/extract";
import { AT_ONCE, MOST_BYTES, MOST_PAGES, SCAN_SYSTEM, partly, together, unclearIn, type Read } from "@/lib/files/scan";
import { SCAN_MODEL, readScan } from "@/lib/files/scan-read";

export const dynamic = "force-dynamic";
export const maxDuration = 180; // @function-limit 180

/**
 * UP TO THREE PAGES OF A SCAN (lib/files/scan.ts), behind "read-scan". POST { total, pages: [{ page, data }] }, with each page as
 * the JPEG that the person's browser drew of their own file: read, charged as spent, and put with the file's words,
 * where whatever reads a file finds them. Each call keeps what it read, so a stop or a lost line loses three pages and not sixty.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
  const { id } = await props.params, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!(await isFeatureOn("read-scan", user))) return no("not_enabled", 404);
  if (Number(request.headers.get("content-length") ?? 0) > AT_ONCE * MOST_BYTES * 1.4) return no("too_large", 413);
  const body = (await request.json().catch(() => null)) as { total?: unknown; pages?: unknown } | null, total = Number(body?.total);
  const pages = (Array.isArray(body?.pages) ? (body.pages as Record<string, unknown>[]) : []).flatMap((p) => (p && Number.isInteger(p.page) && typeof p.data === "string" && p.data.length < MOST_BYTES * 1.4 && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(p.data) ? [{ page: Number(p.page), data: p.data }] : []));
  if (!isUuid(id) || !Number.isInteger(total) || total < 1 || total > 2_000 || !pages.length || pages.length > AT_ONCE || new Set(pages.map((p) => p.page)).size !== pages.length || pages.some((p) => p.page < 1 || p.page > Math.min(total, MOST_PAGES))) return no("invalid", 400);
  const { allowed } = await checkRateLimit({ scope: "read_scan", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  if (!anyProviderConfigured(process.env)) return no("not_configured", 503);
  try {
    const file = async () => { const { data, error } = await supabase.from("user_files").select("id, file_type, extracted_text").eq("id", id).eq("user_id", user.id).maybeSingle(); if (error) throw error; return data; };
    const before = await file();
    if (!before || before.file_type !== "pdf") return no("not_found", 404);
    const signal = await workSignal(request, user), step = await chargedStep({
      user, action: "readScan", feature: "file_scan", model: SCAN_MODEL, route: "/api/files/[id]/scan",
      inputChars: SCAN_SYSTEM.length + attachmentInputChars({ textChars: 0, imageCount: pages.length }), fingerprint: JSON.stringify([id, pages.map((p) => p.page)]), metadata: { pages: pages.length },
      run: (costs) => readScan({ pages, userId: user.id, signal, costs }),
    });
    if (!step.ok) return step.response;
    // Read again just before it is written: another tab may have added its own pages meanwhile.
    const had: Read[] = deserialisePages(String((await file())?.extracted_text ?? "")).map((p) => ({ page: p.pageNumber, text: p.text.trim() })), all = together(had, step.value), words = all.some((p) => p.text.trim().length > 0);
    const text = serialisePages(all.map((p) => ({ pageNumber: p.page, label: `Page ${p.page}`, text: `${p.text}\n` })));
    const { data: row, error } = await createAdminClient().from("user_files").update(words ? { extracted_text: text, char_count: text.length, page_count: total, processing_status: "ready", error: partly(all.length, total) } : { extracted_text: text, page_count: total }).eq("id", id).eq("user_id", user.id).select("id, filename, file_type, size_bytes, page_count, char_count, processing_status, error, uploaded_at").single();
    if (error) throw error;
    return NextResponse.json({ ok: true, file: row, read: all.map((p) => p.page), unclear: unclearIn(step.value), creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/files/[id]/scan", err, { userId: user.id });
    return no("failed", 500);
  }
}
