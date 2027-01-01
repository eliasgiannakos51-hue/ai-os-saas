import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { isUuid } from "@/lib/projects/project";
import { readReminder } from "@/lib/sales/stages";
import { MAX_CONTACT_NAME, MAX_NOTE, MOST_CONTACTS, contactsFor, stageAfter, withNote, type Contact } from "@/lib/meetings/meeting-contact";

export const dynamic = "force-dynamic";

/**
 * A MEETING'S CONTACT (lib/meetings/meeting-contact.ts), behind "meeting-contact" and, because it writes
 * in the Sales pipeline, "finance-sales". GET: the person's contacts, those the meeting names first.
 * POST { leadId | name, note, remindAt }: the note goes on top of what their card says, they move to
 * «met» if they were not that far, and the reminder is set. `name` makes a new contact.
 *
 * Through the person's own client, by id AND owner. No model, no charge.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function asked(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("unauthenticated", 401);
  if (!(await isFeatureOn("meeting-contact", user)) || !(await isFeatureOn("finance-sales", user))) return no("not_enabled", 404);
  if (!isUuid(id)) return no("not_found", 404);
  const { data: meeting, error } = await supabase.from("meetings").select("id, title, transcript, summary").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (error) {
    logApiError("/api/meetings/[id]/contact", error, { stage: "meeting" });
    return no("failed", 500);
  }
  return meeting ? { supabase, userId: user.id, meeting } : no("not_found", 404);
}

export async function GET(_request: Request, props: { params: Promise<{ id: string }> }) {
  const a = await asked(props);
  if (a instanceof NextResponse) return a;
  const { data, error } = await a.supabase.from("leads").select("id, lead_name, stage").eq("user_id", a.userId).order("updated_at", { ascending: false }).limit(MOST_CONTACTS);
  if (error) {
    logApiError("/api/meetings/[id]/contact", error, { stage: "contacts" });
    return no("failed", 500);
  }
  return NextResponse.json({ ok: true, contacts: contactsFor(`${a.meeting.title} ${a.meeting.summary ?? ""} ${a.meeting.transcript}`, (data ?? []) as Contact[]) });
}

export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, MAX_NOTE) : "", name = typeof body?.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, MAX_CONTACT_NAME) : "";
  const reminder = readReminder(body?.remindAt, new Date());
  if (!note || !reminder.ok || (!isUuid(body?.leadId) && !name)) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  const a = await asked(props);
  if (a instanceof NextResponse) return a;
  const { allowed } = await checkRateLimit({ scope: "meeting_actions", identifier: a.userId, maxAttempts: 120, windowMinutes: 60 });
  if (!allowed) return no("rate_limited", 429);
  try {
    const now = new Date().toISOString(), remind = reminder.at ? { remind_at: reminder.at, reminded_at: null } : {};
    if (!isUuid(body?.leadId)) {
      const { data, error } = await a.supabase.from("leads").insert({ user_id: a.userId, lead_name: name, next_steps: note, stage: "meeting", stage_changed_at: now, ...remind }).select("id, lead_name, stage").single();
      if (error || !data) throw error ?? new Error("no row");
      return NextResponse.json({ ok: true, contact: data });
    }
    const { data: was, error: readError } = await a.supabase.from("leads").select("next_steps, stage").eq("id", body!.leadId as string).eq("user_id", a.userId).maybeSingle();
    if (readError) throw readError;
    if (!was) return no("no_contact", 404);
    const met = stageAfter(was.stage as string | null);
    const { data, error } = await a.supabase.from("leads").update({ next_steps: withNote(was.next_steps as string | null, note), updated_at: now, ...(met ? { stage: met, stage_changed_at: now } : {}), ...remind }).eq("id", body!.leadId as string).eq("user_id", a.userId).select("id, lead_name, stage").single();
    if (error || !data) throw error ?? new Error("no row");
    return NextResponse.json({ ok: true, contact: data });
  } catch (err) {
    logApiError("/api/meetings/[id]/contact", err);
    return no("failed", 500);
  }
}
