import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { accountHasCapability } from "@/lib/billing/capability-gate";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { chargedStep } from "@/lib/billing/charged-step";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { isMissingTable } from "@/lib/assistant/missing-table";
import { businessBlock } from "@/lib/business/store";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { workSignal } from "@/lib/work/stop";
import { isUuid } from "@/lib/projects/project";
import { languageNameFor } from "@/lib/text/language-name";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { normalisePlatforms } from "@/lib/posts/platforms";
import { POSTS_MODEL } from "@/lib/posts/prompt";
import { MONTH_MAX_TOKENS, askForPosts } from "@/lib/posts/month-call";
import { MAX_ABOUT, MAX_WORDS, MONTH_TOOL, changeAsk, isDay, isPerWeek, monthAsk, monthSystem, namedDays, plusDays, readChange, readMonth, readRows, slotsOf, type MonthRow } from "@/lib/posts/month";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * THE PLAN OF A MONTH OF POSTS (lib/posts/month.ts), behind "posts-month".
 *
 * GET: the plans there are. POST { about, from, perWeek, platforms, zone, locale }: a new one; POST { id, words }: that one changed
 * with words. Both are charged as spent. PATCH { id, rows }: as the person left it by hand. DELETE { id }. NO POST IS WRITTEN
 * AND NOTHING IS PUBLISHED FROM HERE: a post is written when its own line is pressed, at the price of a post.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
const failed = (err: unknown) => { logApiError("/api/posts/month", err); return no("failed", 500); };
const COLUMNS = "id, about, locale, rows, created_at";
type Row = { id: string; about: string; locale: string; rows: unknown; created_at: string };
const shown = (r: Row) => ({ id: r.id, about: r.about, rows: readRows(r.rows), at: r.created_at });

async function who(most: number) {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_signed_in", 401);
  if (!(await isFeatureOn("posts-month", user))) return no("not_enabled", 404);
  if (!accountHasCapability(await resolveEffectivePlanSlug(user), "posts", isAdminEmail(user.email))) return no("not_included", 403);
  const { allowed } = await checkRateLimit({ scope: "posts_month", identifier: user.id, maxAttempts: most, windowMinutes: 60 });
  return allowed ? { supabase, user } : no("rate_limited", 429);
}
async function planOf(supabase: SupabaseClient, userId: string, id: unknown): Promise<Row | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await supabase.from("post_plans").select(COLUMNS).eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data as Row | null;
}

export async function GET() {
  try {
    const a = await who(600);
    if (a instanceof NextResponse) return a;
    const { data, error } = await a.supabase.from("post_plans").select(COLUMNS).eq("user_id", a.user.id).order("created_at", { ascending: false }).limit(12);
    if (error && isMissingTable(error)) return NextResponse.json({ ok: true, ready: false, plans: [] });
    if (error) throw error;
    return NextResponse.json({ ok: true, ready: true, plans: (data as Row[]).map(shown) });
  } catch (err) { return failed(err); }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, a = await who(60);
    if (a instanceof NextResponse) return a;
    const { supabase, user } = a, before = await planOf(supabase, user.id, body?.id);
    if (!body || (body.id !== undefined && !before)) return no(body ? "not_found" : "invalid", body ? 404 : 400);
    const about = before ? before.about : typeof body.about === "string" ? body.about.trim().slice(0, MAX_ABOUT) : "", words = before && typeof body.words === "string" ? body.words.trim().slice(0, MAX_WORDS) : "";
    const today = new Date().toISOString().slice(0, 10), from = body.from, per = body.perWeek;
    // A day that has gone is no day to post on; yesterday is let through for who is behind the server's clock.
    if (about.length < 3 || (before ? words.length < 3 : !isDay(from) || from < plusDays(today, -1) || from > plusDays(today, 366) || !isPerWeek(per))) return no("invalid", 400);
    if (!anyProviderConfigured(process.env)) return no("not_configured", 503);
    const locale = before ? before.locale : SUPPORTED_LOCALES.find((l) => l === body.locale) ?? "el", facts = await businessBlock(supabase, user.id), rows = before ? readRows(before.rows) : [];
    const slots = before || !isDay(from) || !isPerWeek(per) ? [] : slotsOf(from, per, normalisePlatforms(body.platforms));
    const system = monthSystem(languageNameFor(locale), facts), ask = before ? changeAsk(about, rows, words) : monthAsk(about, slots, namedDays(slots[0]!.day, body.zone)), signal = await workSignal(request, user);
    const step = await chargedStep<MonthRow[]>({
      user, action: "postsMonth", feature: "posts_generate", model: POSTS_MODEL, route: "/api/posts/month",
      inputChars: system.length + ask.length, fingerprint: JSON.stringify([before?.id ?? "new", about, words, from, per]), metadata: { month: true, posts: before ? rows.length : slots.length },
      run: (costs) => askForPosts({ system, ask, tool: MONTH_TOOL, maxTokens: MONTH_MAX_TOKENS, read: (raw) => (before ? readChange(raw, rows) : readMonth(raw, slots)), userId: user.id, signal, costs }),
    });
    if (!step.ok) return step.response;
    const admin = createAdminClient();
    const { data, error } = before
      ? await admin.from("post_plans").update({ rows: step.value, updated_at: new Date().toISOString() }).eq("id", before.id).eq("user_id", user.id).select(COLUMNS).single()
      : await admin.from("post_plans").insert({ user_id: user.id, about, locale, rows: step.value }).select(COLUMNS).single();
    if (error) {
      // It is paid for and it is here: the screen has it, and says that it was not kept.
      logApiError("/api/posts/month", error, { stage: "save" });
      return NextResponse.json({ ok: true, kept: false, plan: { id: before?.id ?? null, about, rows: step.value, at: new Date().toISOString() }, creditsCharged: step.creditsCharged });
    }
    return NextResponse.json({ ok: true, kept: true, plan: shown(data as Row), creditsCharged: step.creditsCharged });
  } catch (err) { return failed(err); }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, a = await who(600);
    if (a instanceof NextResponse) return a;
    if (!body || !isUuid(body.id) || !Array.isArray(body.rows)) return no("invalid", 400);
    const { data, error } = await createAdminClient().from("post_plans").update({ rows: readRows(body.rows), updated_at: new Date().toISOString() }).eq("id", body.id).eq("user_id", a.user.id).select("id").maybeSingle();
    if (error) throw error;
    return data ? NextResponse.json({ ok: true }) : no("not_found", 404);
  } catch (err) { return failed(err); }
}

export async function DELETE(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, a = await who(600);
    if (a instanceof NextResponse) return a;
    if (!isUuid(body?.id)) return no("invalid", 400);
    const { error } = await a.supabase.from("post_plans").delete().eq("id", body!.id as string).eq("user_id", a.user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) { return failed(err); }
}
