import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isUuid } from "@/lib/projects/project";
import { isLeadStage, readReminder } from "@/lib/sales/stages";
import { readValue } from "@/lib/sales/pipeline";

export const dynamic = "force-dynamic";

/**
 * ONE CONTACT OF THE BOARD (lib/sales/pipeline.ts), behind "sales-board". PATCH: any of its stage, its worth, its next step and
 * its reminder; what is not sent stays as it is. POST: what a contact that was won is worth, written once as income in the
 * finances, because its person pressed it. No model, no charge, and nothing is sent to anybody.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
const COLUMNS = "id, lead_name, stage, value, next_steps, remind_at, touched_at, income_id";
async function who(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("unauthenticated", 401);
  if (!(await isFeatureOn("sales-board", user))) return no("not_enabled", 404);
  if (!isUuid(id)) return no("not_found", 404);
  const { allowed } = await checkRateLimit({ scope: "lead_board", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  return allowed ? { id, supabase, user } : no("rate_limited", 429);
}
const failed = (err: unknown) => { logApiError("/api/sales/[id]", err); return no("failed", 500); };

export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null, a = await who(props);
    if (a instanceof NextResponse) return a;
    if (!body) return no("bad_request", 400);
    const change: Record<string, unknown> = {}, now = new Date();
    if (body.stage !== undefined) {
      if (!isLeadStage(body.stage)) return no("bad_request", 400);
      Object.assign(change, { stage: body.stage, stage_changed_at: now.toISOString() });
      // A contact that is closed rings no more.
      if (body.stage === "won" || body.stage === "lost") Object.assign(change, { remind_at: null, reminded_at: null });
    }
    if (body.value !== undefined) {
      const value = readValue(body.value);
      if (value === undefined) return no("bad_value", 400);
      change.value = value;
    }
    if (body.nextSteps !== undefined) {
      if (typeof body.nextSteps !== "string") return no("bad_request", 400);
      change.next_steps = body.nextSteps.trim().slice(0, 2_000) || null;
    }
    if (body.remindAt !== undefined) {
      const reminder = readReminder(body.remindAt, now);
      if (!reminder.ok) return no("bad_reminder", 400);
      Object.assign(change, { remind_at: reminder.at, reminded_at: null });
    }
    if (Object.keys(change).length === 0) return no("bad_request", 400);
    const { data, error } = await a.supabase.from("leads").update(change).eq("id", a.id).eq("user_id", a.user.id).select(COLUMNS).maybeSingle();
    if (error) throw error;
    return data ? NextResponse.json({ ok: true, lead: data }) : no("not_found", 404);
  } catch (err) { return failed(err); }
}

export async function POST(_request: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const a = await who(props);
    if (a instanceof NextResponse) return a;
    const { data: lead, error } = await a.supabase.from("leads").select(COLUMNS).eq("id", a.id).eq("user_id", a.user.id).maybeSingle();
    if (error) throw error;
    if (!lead) return no("not_found", 404);
    if (lead.stage !== "won" || !(Number(lead.value) > 0)) return no("not_won", 409);
    if (lead.income_id) return NextResponse.json({ ok: true, lead });
    const { data: entry, error: writeError } = await a.supabase.from("finance_entries").insert({ user_id: a.user.id, description: String(lead.lead_name).slice(0, 200), type: "income", amount: Number(lead.value), occurred_at: new Date().toISOString() }).select("id").single();
    if (writeError || !entry) throw writeError ?? new Error("no row");
    // Only over nothing: of two presses at once one keeps its entry, and the other takes its own back.
    const { data: kept, error: keepError } = await a.supabase.from("leads").update({ income_id: entry.id }).eq("id", a.id).eq("user_id", a.user.id).is("income_id", null).select(COLUMNS).maybeSingle();
    if (keepError || !kept) await a.supabase.from("finance_entries").delete().eq("id", entry.id).eq("user_id", a.user.id);
    if (keepError) throw keepError;
    return NextResponse.json({ ok: true, lead: kept ?? { ...lead, income_id: entry.id } });
  } catch (err) { return failed(err); }
}
