import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isMyStuffKind, sourceForKind } from "@/lib/my-stuff/sources";
import { loadLinkedEntities, type LinkedEntity } from "@/lib/entity-links";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { originsOf, type OriginLine } from "@/lib/origin/store";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * «1. MY STUFF: ΝΕΑ ΟΘΟΝΗ», Κομμάτι 4 (the owner's message, 2026-10-28) —
 * the two things the details pane cannot already have from `MyStuffItem`
 * alone: "Used in" (what links to/from this record) and "Made from"
 * (what it was generated from), fetched only once something is actually
 * selected — the same lazy, on-demand shape Κομμάτι 2's ask already uses,
 * rather than paying for every one of up to 200 rows on every page load.
 *
 * "USED IN" IS lib/entity-links.ts's OWN loadLinkedEntities(), the exact
 * bidirectional read the 20-odd classic module pages already call — My
 * Stuff did not have its own concept of this and does not invent one.
 *
 * "MADE FROM" AND "USED FOR" ARE RECORDED, never guessed (2027-01-02, docs/QUEUE.md Β.1, the switch "made-from"): lib/origin/store.ts reads
 * the edges that were written when one thing was made from another. Older than them is research_reports.document_id, set when a report was
 * saved into Documents, which is read as before and is the first of `from`.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_signed_in" }, { status: 401 });

  const url = new URL(request.url);
  const kind = url.searchParams.get("kind");
  const id = url.searchParams.get("id");
  if (!isMyStuffKind(kind) || !id) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const source = sourceForKind(kind);
  if (!source) return NextResponse.json({ error: "invalid" }, { status: 400 });

  const byRecord = await loadLinkedEntities(supabase, user.id, source.table, [id]);
  const usedIn: LinkedEntity[] = byRecord[id] ?? [];

  const origins = (await isFeatureOn("made-from", user)) ? await originsOf(supabase, user.id, { kind, id }).catch((err) => { logApiError("/api/my-stuff/details", err, { stage: "origins" }); return null; }) : null;
  let madeFrom: { title: string; href: string } | null = null;
  const from: OriginLine[] = origins?.madeFrom ?? [];
  if (kind === "document") {
    const { data } = await supabase
      .from("research_reports")
      .select("id, topic")
      .eq("document_id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    const research = sourceForKind("research");
    if (data && research) {
      madeFrom = { title: String(data.topic ?? ""), href: research.hrefFor(String(data.id)) };
      if (!from.some((o) => o.id === String(data.id))) from.unshift({ kind: "research", id: String(data.id), ...madeFrom, changed: false });
    }
  }

  return NextResponse.json({ ok: true, usedIn, madeFrom: madeFrom ?? from[0] ?? null, from, into: origins?.usedIn ?? [] });
}
