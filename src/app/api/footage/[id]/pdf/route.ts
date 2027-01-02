import { NextResponse } from "next/server";
import React from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { allowExport } from "@/lib/export-guard";
import { readPlan } from "@/lib/footage/plan";
import { scriptBlocks } from "@/lib/footage/script-pdf";
import { UUID, refuse } from "@/lib/images/image-access";
import { PdfDocument } from "@/lib/pdf/document";
import { pdfResponse } from "@/lib/pdf/render";
import { logApiError } from "@/lib/log-error";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * A film's script, as a PDF (docs/ACCEPTANCE.md Α24). Free: it was paid for when it was written. Read under the person's own session, so row
 * level security decides too. What Ionexa added is marked in the file as it is on the screen, and the footer says it was written with AI.
 */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  if (!UUID.test(id)) return refuse("not_found", 404);
  const { data } = await supabase.from("footage_projects").select("title, plan").eq("id", id).eq("user_id", user.id).eq("kind", "film").maybeSingle();
  if (!data || !(await isFeatureOn("film-stage", user))) return refuse("not_found", 404);
  const project = data as { title: string; plan: unknown }, plan = readPlan(project.plan);
  if (!plan || plan.script.length === 0) return refuse("not_ready", 409);
  try {
    if (!(await allowExport(user.id))) return refuse("too_many_exports", 429);
    const t = await getTranslations("dashboard.footage.film"), locale = await getLocale();
    const title = project.title.trim() || t("steps.script");
    const element = React.createElement(PdfDocument, {
      title,
      subtitle: t("scriptNote"),
      blocks: scriptBlocks(plan.script),
      locale,
      footerNote: t("scriptMadeWith"),
    });
    return await pdfResponse(element, { filename: title, fallbackName: "film-script" });
  } catch (err) {
    logApiError("/api/footage/[id]/pdf", err, { stage: "render" });
    return NextResponse.json({ error: "pdf_failed" }, { status: 500 });
  }
}
