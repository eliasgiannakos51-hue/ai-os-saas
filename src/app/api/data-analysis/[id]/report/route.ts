import React from "react";
import { NextResponse } from "next/server";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { createClient } from "@/lib/supabase/server";
import { emailTranslator } from "@/lib/email/email-locale";
import { allowExport } from "@/lib/export-guard";
import { isFeatureOn } from "@/lib/flags/flags";
import { recordOrigin } from "@/lib/origin/store";
import type { User } from "@supabase/supabase-js";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { reportBlocks, reportDeck, reportSheets, type ReportInput } from "@/lib/data-analysis/report";
import type { AskRecord } from "@/lib/data-analysis/view";
import { blocksToHtml } from "@/lib/documents/writer";
import { safeFilename } from "@/lib/pdf/blocks";
import { PdfDocument } from "@/lib/pdf/document";
import { pdfResponse } from "@/lib/pdf/render";
import { buildXlsx } from "@/lib/sheets/xlsx";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Opened = { ok: false; response: NextResponse } | { ok: true; supabase: Awaited<ReturnType<typeof createClient>>; user: User; userId: string; input: ReportInput };

async function openReport(id: string): Promise<Opened> {
  const refuse = (error: string, status: number): Opened => ({ ok: false, response: NextResponse.json({ error }, { status }) });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!(await isFeatureOn("analyze-stage", user))) return refuse("not_enabled", 404);
  if (!(await allowExport(user.id))) return refuse("too_many_exports", 429);
  const [{ data: analysis, error }, { data: asked, error: askedError }] = await Promise.all([
    supabase.from("data_analyses").select("id, title, file_name, row_count").eq("id", id).eq("user_id", user.id).maybeSingle(),
    supabase.from("data_analysis_questions").select("id, question, answer, evidence").eq("analysis_id", id).eq("user_id", user.id).order("created_at", { ascending: false }).limit(30),
  ]);
  if (error ?? askedError) throw error ?? askedError;
  if (!analysis) return refuse("not_found", 404);
  const questions: AskRecord[] = (asked ?? []).map((q) => ({ id: String(q.id), question: String(q.question ?? ""), answer: (q.answer as string | null) ?? null, evidence: (q.evidence as AskRecord["evidence"]) ?? null }));
  return { ok: true, supabase, user, userId: user.id, input: { id: String(analysis.id), title: String(analysis.title ?? ""), fileName: String(analysis.file_name ?? ""), rowCount: Number(analysis.row_count ?? 0), questions } };
}

const localeOf = (v: unknown) => (typeof v === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(v) ? v : "en");
function saying(locale: string) {
  const t = emailTranslator(locale);
  return (key: string, vars?: Record<string, string>) => t(`dataAnalysis.stage.${key}`, vars);
}

/** The answers as a PDF or an Excel file (lib/data-analysis/report.ts). No model, no charge. */
export async function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  try {
    const open = await openReport(id);
    if (!open.ok) return open.response;
    const params = new URL(request.url).searchParams;
    const locale = localeOf(params.get("locale"));
    const say = saying(locale);
    if (params.get("format") === "xlsx") {
      const sheets = reportSheets(open.input, locale, say);
      if (sheets.length === 0) return NextResponse.json({ error: "not_ready" }, { status: 409 });
      const bytes = buildXlsx(sheets);
      return new NextResponse(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${safeFilename(open.input.title, "analysis")}.xlsx"`,
          "Cache-Control": "private, no-store",
        },
      });
    }
    const blocks = reportBlocks(open.input, locale, say);
    if (blocks.length < 2) return NextResponse.json({ error: "not_ready" }, { status: 409 });
    return await pdfResponse(React.createElement(PdfDocument, { title: open.input.title, blocks, locale }), { filename: open.input.title, fallbackName: "analysis" });
  } catch (err) {
    logApiError("/api/data-analysis/[id]/report", err, { stage: "download" });
    return NextResponse.json({ error: "export_failed" }, { status: 500 });
  }
}

/** The answers as a document or a deck of the person's own, to go on with there. No model, no charge. */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const body = (await request.json().catch(() => null)) as { to?: unknown; locale?: unknown } | null;
  const to = body?.to;
  if (to !== "document" && to !== "slides") return NextResponse.json({ error: "invalid" }, { status: 400 });
  try {
    const open = await openReport(id);
    if (!open.ok) return open.response;
    const { allowed } = await checkRateLimit({ scope: "analysis_send", identifier: open.userId, maxAttempts: 60, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    const locale = localeOf(body?.locale);
    const say = saying(locale);
    if (to === "document") {
      const blocks = reportBlocks(open.input, locale, say);
      if (blocks.length < 2) return NextResponse.json({ error: "not_ready" }, { status: 409 });
      const { data, error } = await open.supabase.from("user_documents").insert({ user_id: open.userId, title: open.input.title, content: { html: blocksToHtml(blocks), source: "analysis", locale } }).select("id").single();
      if (error || !data) throw error ?? new Error("no row");
      await recordOrigin(open.supabase, open.user, { kind: "document", id: String(data.id) }, { kind: "analysis", id });
      return NextResponse.json({ ok: true, href: `/dashboard/documents?record=${data.id}` });
    }
    const deck = reportDeck(open.input, locale, say);
    if (!deck) return NextResponse.json({ error: "not_ready" }, { status: 409 });
    const { data, error } = await open.supabase
      .from("ai_presentations")
      .insert({ user_id: open.userId, title: deck.title, description: open.input.fileName, slide_count: deck.slides.length, status: "draft", slides: deck, locale, image_source: "none", source: "generated", credits_charged: 0 })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error("no row");
    await recordOrigin(open.supabase, open.user, { kind: "slides", id: String(data.id) }, { kind: "analysis", id });
    return NextResponse.json({ ok: true, href: `/dashboard/presentations?record=${data.id}` });
  } catch (err) {
    logApiError("/api/data-analysis/[id]/report", err, { stage: "send" });
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
