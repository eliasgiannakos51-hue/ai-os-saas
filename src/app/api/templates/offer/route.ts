import { NextResponse } from "next/server";
import { getLocale } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { HELPER_ID } from "@/lib/helpers/helper";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { secondLook } from "@/lib/ready/second-look";
import { foundIn, readLabel, whereFound, withWords, wordsOf, type FlowBody, type HelperTemplate } from "@/lib/templates/strip";
import { enough, offerOf, saveOffer, sourceOf, takeBack, type Kind, type Source } from "@/lib/templates/store";

export const dynamic = "force-dynamic";
export const maxDuration = 30; // @function-limit 30

/**
 * «IT WORKED FIVE TIMES. MAY OTHERS HAVE IT?» (docs/BUILD-SPECS.md 2.14 Ζ.2, the switch "shared-templates"). Nothing goes by itself: GET says whether it may be asked and
 * shows, word for word, what would go; POST is their yes, with the words as they left them; DELETE takes it back, from others too. After a yes the owner says his own
 * before anybody is shown it (api/system-health/templates).
 */
const no = (code: string, status: number, more: object = {}) => NextResponse.json({ ok: false, code, ...more }, { status });
async function asked(request: Request) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!(await isFeatureOn("shared-templates", user))) return no("not_enabled", 404);
  const q = new URL(request.url).searchParams, kind = q.get("kind"), id = q.get("id") ?? "";
  if ((kind !== "automation" && kind !== "helper") || !HELPER_ID.test(id)) return no("invalid", 400);
  return { userId: user.id, kind: kind as Kind, id };
}
/** Every free word of it, in the order the screen shows them. */
const textsOf = (s: Source): string[] => (s.kind === "automation" ? wordsOf(s.body).map((w) => w.text) : [s.body.does, ...s.body.asks]);
function withTexts(s: Source, texts: string[]): FlowBody | HelperTemplate | null {
  if (s.kind === "automation") return withWords(s.body, texts);
  return texts.length === 1 + s.body.asks.length && texts[0].trim() ? { does: texts[0].trim(), asks: texts.slice(1).map((a) => a.trim()).filter(Boolean) } : null;
}

export async function GET(request: Request) {
  const a = await asked(request);
  if (a instanceof NextResponse) return a;
  try {
    const offer = await offerOf(a.userId, a.kind, a.id);
    if (offer === "not_ready") return NextResponse.json({ ok: true, ask: false });
    if (offer) return NextResponse.json({ ok: true, ask: false, offer });
    const found = await sourceOf(a.userId, a.kind, a.id);
    if (!found || !enough(found.times)) return NextResponse.json({ ok: true, ask: false });
    const texts = textsOf(found.source);
    return NextResponse.json({ ok: true, ask: true, times: found.times, name: found.source.name, about: found.source.about, texts, boxes: found.source.kind === "automation" ? found.source.body.boxes : null, found: whereFound([found.source.name, found.source.about, ...texts]) });
  } catch (err) {
    logApiError("/api/templates/offer", err, { userId: a.userId, stage: "ask" });
    return no("failed", 500);
  }
}

export async function POST(request: Request) {
  const a = await asked(request);
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "template_offer", identifier: a.userId, maxAttempts: 30, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  const raw = (await request.json().catch(() => null)) as { name?: unknown; about?: unknown; texts?: unknown } | null, label = raw ? readLabel(raw) : null;
  const texts = Array.isArray(raw?.texts) ? raw.texts.map((t) => (typeof t === "string" ? t.slice(0, 3_000) : "")) : null;
  if (!label || !texts) return no("invalid", 400);
  try {
    const found = await sourceOf(a.userId, a.kind, a.id);
    if (!found || !enough(found.times)) return no("not_yet", 409);
    const body = withTexts(found.source, texts);
    if (!body) return no("invalid", 400);
    const lines = [label.name, label.about, ...texts], rules = whereFound(lines);
    if (rules.length > 0) return no("somebody", 422, { found: rules });
    const look = await secondLook(a.userId, lines.join("\n"));
    // What the model names and the rules do not is said to its maker, who changes it. A «somebody» with nothing named is left to the owner, who reads all of it.
    const named = look.answer === "somebody" ? lines.flatMap((text, at) => (look.what.some((w) => text.includes(w)) ? [{ at, what: ["name"] }] : [])) : [];
    if (named.length > 0) return no("somebody", 422, { found: named });
    await saveOffer({ userId: a.userId, kind: a.kind, sourceId: a.id, locale: await getLocale(), ...label, body, looked: look.answer === "nobody" && foundIn(lines.join("\n")).length === 0 });
    return NextResponse.json({ ok: true, offer: await offerOf(a.userId, a.kind, a.id) });
  } catch (err) {
    if ((err as { code?: string } | null)?.code === "23505") return no("already", 409);
    logApiError("/api/templates/offer", err, { userId: a.userId, stage: "offer" });
    return no("failed", 500);
  }
}

export async function DELETE(request: Request) {
  const a = await asked(request);
  if (a instanceof NextResponse) return a;
  try {
    await takeBack(a.userId, a.kind, a.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    logApiError("/api/templates/offer", err, { userId: a.userId, stage: "back" });
    return no("failed", 500);
  }
}
