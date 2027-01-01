import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { loadProfile } from "@/lib/business/store";
import { apartIn, isSpreadTool, placesOf, putPrices } from "@/lib/business/spread";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

async function who(maxAttempts: number) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { refused: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) };
  if (!(await isFeatureOn("business-profile", user))) return { refused: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 }) };
  const { allowed } = await checkRateLimit({ scope: "business_prices", identifier: user.id, maxAttempts, windowMinutes: 60 });
  return allowed ? { supabase, user } : { refused: NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 }) };
}

/** Where the person's own work says another price than their profile (lib/business/spread.ts); with ?tool= and ?id=, in that one alone, and with &all=1 also its hours, its phone, its email and its links (lib/business/before.ts). Looks only. */
export async function GET(request: Request) {
  const me = await who(600);
  if (me.refused) return me.refused;
  try {
    const { profile } = await loadProfile(me.supabase, me.user.id);
    const q = new URL(request.url).searchParams, tool = q.get("tool"), id = q.get("id"), all = q.get("all") === "1";
    if ((tool || id) && !(isSpreadTool(tool) && isUuid(id))) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    // Before it goes out everything is held beside the profile, and not its prices alone.
    const more = all && (tool === "site" || tool === "posts") && isUuid(id) ? await apartIn(me.supabase, me.user.id, tool, id, profile) : null;
    return NextResponse.json({ ok: true, currency: profile.currency, ...(more ? { apart: more } : {}), places: await placesOf(me.supabase, me.user.id, profile.products, isSpreadTool(tool) && isUuid(id) ? { tool, id } : undefined) });
  } catch (err) {
    logApiError("/api/business/prices", err, { userId: me.user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

/** The profile's prices, written into the pieces the person pressed, each kept as it was first. The digits and nothing else; no model, no charge. */
export async function POST(request: Request) {
  const me = await who(240);
  if (me.refused) return me.refused;
  const body = (await request.json().catch(() => null)) as { items?: unknown; note?: unknown } | null;
  const items = (Array.isArray(body?.items) ? body.items : []).filter((i): i is { tool: string; id: string } => !!i && typeof i === "object" && isSpreadTool((i as { tool?: unknown }).tool) && isUuid((i as { id?: unknown }).id)).slice(0, 40);
  if (!items.length) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    const { profile } = await loadProfile(me.supabase, me.user.id), priced = profile.products.filter((p) => p.price !== null), note = typeof body?.note === "string" ? body.note.trim().slice(0, 120) : "";
    const done: { tool: string; id: string; count: number }[] = [], left: { tool: string; id: string }[] = [];
    for (const { tool, id } of items) {
      const count = isSpreadTool(tool) ? await putPrices(me.supabase, me.user.id, tool, id, priced, note) : null;
      if (count === null) left.push({ tool, id });
      else done.push({ tool, id, count });
    }
    return NextResponse.json({ ok: true, done, left });
  } catch (err) {
    logApiError("/api/business/prices", err, { userId: me.user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
