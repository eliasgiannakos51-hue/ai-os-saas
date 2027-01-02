import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { aiGeneratedNotice } from "@/lib/agents/ai-disclosure";
import { emailTranslator } from "@/lib/email/email-locale";
import { isFeatureOn } from "@/lib/flags/flags";
import { recordOrigin } from "@/lib/origin/store";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { researchReportToDocumentHtml } from "@/lib/research/report-to-html";
import { sectionsToMarkdown, validResearchSections, validResearchSources } from "@/lib/research/stage";
import { annotateDanglingCitations } from "@/lib/verification/citations";

export const dynamic = "force-dynamic";

/**
 * «MAKE A DOCUMENT» (docs/design/approved/05-DeepResearch.png): the report as it
 * reads now, as a document of the person's own with its sources at the end. No
 * model, no charge. The run already wrote one when it finished; that one is
 * opened while it still says the same, and a new one is made once a section
 * has been changed or the document has.
 */
export async function POST(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("research-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "research_document", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const { data: row, error } = await supabase.from("research_reports").select("id, topic, language, status, sections, sources").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    const sections = validResearchSections(row?.sections);
    if (!row || row.status !== "ready" || sections.length === 0) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const sources = validResearchSources(row.sources);
    const locale = String(row.language ?? "en");
    const html = researchReportToDocumentHtml({
      markdown: annotateDanglingCitations(sectionsToMarkdown(sections), sources.length, 0),
      sources,
      disclosure: aiGeneratedNotice(locale),
      sourcesHeading: emailTranslator(locale)("dashboard.deepResearch.sources"),
    });
    const title = String(row.topic ?? "").slice(0, 200);
    const { data: same } = await supabase.from("user_documents").select("id, content").eq("user_id", user.id).eq("title", title).order("updated_at", { ascending: false }).limit(5);
    const found = (same ?? []).find((d) => (d.content as { html?: unknown } | null)?.html === html);
    if (found) return NextResponse.json({ ok: true, href: `/dashboard/documents?record=${found.id}` });
    const { data: made, error: saveError } = await supabase.from("user_documents").insert({ user_id: user.id, title, content: { html, source: "research", locale } }).select("id").single();
    if (saveError || !made) throw saveError ?? new Error("no row");
    await recordOrigin(supabase, user, { kind: "document", id: String(made.id) }, { kind: "research", id });
    return NextResponse.json({ ok: true, href: `/dashboard/documents?record=${made.id}` });
  } catch (err) {
    logApiError("/api/research/[id]/document", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
