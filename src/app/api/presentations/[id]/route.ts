import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { parseStoredDeck } from "@/lib/presentations/deck";
import { acceptByHand, sameDeck } from "@/lib/presentations/by-hand";
import { SITTING_MINUTES, keepVersion } from "@/lib/work/versions";
import { createAdminClient } from "@/lib/supabase/admin";
import { commonOf } from "@/lib/team/together-store";

export const dynamic = "force-dynamic";

/** A deck of twenty full slides is under 60 KB; past this it is not a deck. */
const MAX_BODY_CHARS = 200_000;

/**
 * A DECK SAVED AS THE PERSON CHANGED IT BY HAND (components/presentations/
 * slides-stage.tsx, behind the switch "slides-stage"). No model, no charge:
 * what is typed is theirs. Read and written on the person's own client, so
 * RLS decides whose deck it is, and what comes is checked against the stored
 * deck (lib/presentations/by-hand.ts, acceptByHand).
 */
export async function PUT(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("slides-stage", user))) return NextResponse.json({ error: "not_enabled" }, { status: 404 });
  // Saves come a moment after typing stops: six hundred an hour is one every six seconds.
  const { allowed } = await checkRateLimit({ scope: "deck_by_hand", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return NextResponse.json({ error: "too_long" }, { status: 413 });
    let body: { deck?: unknown } | null = null;
    try { body = JSON.parse(text) as { deck?: unknown }; } catch { /* answered below */ }

    const { data: row, error } = await supabase.from("ai_presentations").select("id, slides").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    const stored = parseStoredDeck(row?.slides);
    if (!row || !stored) return NextResponse.json({ error: "no_deck" }, { status: 404 });

    const verdict = acceptByHand(stored, body?.deck, user.id);
    if (!verdict.ok) return NextResponse.json({ error: verdict.reason }, { status: 400 });
    const { deck } = verdict;
    if (sameDeck(stored, deck)) return NextResponse.json({ ok: true, deck });
    // One that the team writes too is written where it is put together with what the others make (docs/QUEUE.md CO51.1).
    const common = await commonOf(createAdminClient, user, "slides", id);
    if (common) return NextResponse.json({ error: "together", item: common.id }, { status: 409 });
    await keepVersion(supabase, { userId: user.id, tool: "slides", itemId: id, title: stored.title, content: stored, everyMinutes: SITTING_MINUTES });
    const { error: saveError } = await supabase
      .from("ai_presentations")
      .update({ title: deck.title, slide_count: deck.slides.length, slides: deck })
      .eq("id", id)
      .eq("user_id", user.id);
    if (saveError) throw saveError;
    return NextResponse.json({ ok: true, deck });
  } catch (err) {
    logApiError("/api/presentations/[id]", err, { stage: "by_hand" });
    return NextResponse.json({ error: "not_saved" }, { status: 500 });
  }
}
