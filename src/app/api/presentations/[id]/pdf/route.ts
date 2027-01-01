import { NextResponse } from "next/server";
import React from "react";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { allowExport } from "@/lib/export-guard";
import { pdfResponse } from "@/lib/pdf/render";
import { PdfDeck } from "@/lib/pdf/deck";
import { parseStoredDeck } from "@/lib/presentations/deck";
import { dressed } from "@/lib/presentations/by-hand";
import { isFeatureOn } from "@/lib/flags/flags";
import { loadDeckImages } from "@/lib/presentations/images";
import { chartSourceText } from "@/lib/presentations/deck-charts";
import { emailTranslator } from "@/lib/email/email-locale";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * A deck as a PDF — one landscape page per slide, laid out on the same
 * canvas as the .pptx (lib/pdf/deck.tsx), in the deck's own language's
 * font order (lib/pdf/font-stack.ts).
 *
 * Same posture as the .pptx route beside it: the person's own session
 * client reads the row, so RLS decides; no model call, no charge.
 */
export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_signed_in" }, { status: 401 });

  try {
    // Free on purpose — this was paid for when it was written — but not
    // unbounded: see lib/export-guard.ts for why those are two questions.
    if (!(await allowExport(user.id))) {
      return NextResponse.json({ error: "too_many_exports" }, { status: 429 });
    }

    const { data: row, error } = await supabase
      .from("ai_presentations")
      .select("title, slides")
      .eq("id", params.id)
      .maybeSingle();
    if (error) throw error;
    if (!row) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const kept = parseStoredDeck(row.slides);
    if (!kept) return NextResponse.json({ error: "not_ready" }, { status: 409 });
    // As the screen shows it (lib/presentations/layout.ts), or as before with the switch off.
    const deck = dressed(kept, await isFeatureOn("slides-stage", user));

    const images = await loadDeckImages(deck, supabase, "/api/presentations/[id]/pdf");
    // Where each chart's numbers came from, in the deck's own language.
    const say = emailTranslator(deck.locale);
    const element = React.createElement(PdfDeck, { deck, images, sourceText: (chart) => chartSourceText(chart, say) });
    return await pdfResponse(element, { filename: deck.title, fallbackName: "presentation" });
  } catch (err) {
    logApiError("/api/presentations/[id]/pdf", err);
    return NextResponse.json({ error: "export_failed" }, { status: 500 });
  }
}
