import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { chargedStep } from "@/lib/billing/charged-step";
import { RESEARCH_MODEL } from "@/lib/files/file-models";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { rewriteSection, type ResearchFinding, type ResearchSection } from "@/lib/research/research";
import { sectionEditChars, validResearchSections, validResearchSources } from "@/lib/research/stage";
import { languageNameFor } from "@/lib/text/language-name";
import { workSignal } from "@/lib/work/stop";
import { keepVersion } from "@/lib/work/versions";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

const MIN_WORDS = 3;
const MAX_WORDS = 1_000;

/**
 * ONE SECTION OF A REPORT, CHANGED WITH WORDS (the owner's «7. DEEP RESEARCH:
 * ΝΕΑ ΟΘΟΝΗ»), behind the switch "research-stage". It is written again from what
 * the research had already found, so nothing new is searched and no source is
 * added; every other section is the stored one. What was there is kept as a
 * version (lib/work/versions.ts).
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
  const body = (await request.json().catch(() => null)) as { instruction?: unknown; section?: unknown } | null;
  const instruction = typeof body?.instruction === "string" ? body.instruction.trim() : "";
  if (instruction.length < MIN_WORDS) return NextResponse.json({ ok: false, code: "too_short" }, { status: 400 });
  if (instruction.length > MAX_WORDS) return NextResponse.json({ ok: false, code: "too_long" }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("research-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const work = await workSignal(request, user);

  try {
    const { data: row, error } = await supabase.from("research_reports").select("id, topic, language, status, sections, sources, partial_findings").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!row || row.status !== "ready") return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const sections = validResearchSections(row.sections);
    const sources = validResearchSources(row.sources);
    const index = body?.section;
    if (typeof index !== "number" || !Number.isInteger(index) || !sections[index]) return NextResponse.json({ ok: false, code: "bad_section" }, { status: 400 });

    const step = await chargedStep<ResearchSection>({
      user,
      action: "researchSection",
      feature: "deep_research",
      model: RESEARCH_MODEL,
      inputChars: sectionEditChars(sections, index, sources, instruction.length),
      fingerprint: `${id}:${index}:${instruction}`,
      route: "/api/research/[id]/edit",
      metadata: { reportId: id, section: index, edit: true },
      run: (costs) =>
        rewriteSection({
          topic: String(row.topic ?? ""),
          sections,
          index,
          sources,
          findings: (Array.isArray(row.partial_findings) ? row.partial_findings : []) as ResearchFinding[],
          instruction,
          language: languageNameFor(String(row.language ?? "en")),
          costs,
          userId: user.id,
          signal: work,
        }),
    });
    if (!step.ok) return step.response;

    const next = sections.map((s, i) => (i === index ? step.value : s));
    await keepVersion(supabase, { userId: user.id, tool: "research", itemId: id, title: String(row.topic ?? ""), content: sections, note: instruction });
    // The server's write: the account may not update its reports.
    const { error: saveError } = await createAdminClient().from("research_reports").update({ sections: next }).eq("id", id).eq("user_id", user.id);
    if (saveError) {
      logApiError("/api/research/[id]/edit", saveError, { stage: "save" });
      return NextResponse.json({ ok: false, code: "not_saved", creditsCharged: step.creditsCharged }, { status: 500 });
    }
    return NextResponse.json({ ok: true, sections: next, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/research/[id]/edit", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
