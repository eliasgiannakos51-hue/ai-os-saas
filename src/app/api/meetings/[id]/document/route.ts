import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { blocksToHtml } from "@/lib/documents/writer";
import { emailTranslator } from "@/lib/email/email-locale";
import { isFeatureOn } from "@/lib/flags/flags";
import { recordOrigin } from "@/lib/origin/store";
import { logApiError } from "@/lib/log-error";
import type { ProposedAction } from "@/lib/meetings/meeting-analysis";
import { UNNAMED, clockOf, minutesOf, readLines, readNames } from "@/lib/meetings/stage";
import { readOutcome } from "@/lib/meetings/outcome";
import { isUuid } from "@/lib/projects/project";
import { checkRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** «SEND TO… A DOCUMENT» (docs/design/approved/03-Meetings.png): the minutes as a document of the person's own, to go on with there. No model, no charge. */
export async function POST(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "unauthenticated" }, { status: 401 });
  if (!(await isFeatureOn("meeting-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  if (!isUuid(id)) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "meeting_document", identifier: user.id, maxAttempts: 60, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const { data: m, error } = await supabase.from("meetings").select("id, title, language, summary, proposed_actions, lines, speakers, duration_seconds, created_at").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!m) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const locale = String(m.language ?? "en"), say = emailTranslator(locale);
    // By itself: before its column is there the minutes are the ones they always were.
    const { data: more } = (await isFeatureOn("meeting-outcome", user)) ? await supabase.from("meetings").select("outcome").eq("id", id).eq("user_id", user.id).maybeSingle() : { data: null };
    const html = blocksToHtml(minutesOf(
      { summary: m.summary as string | null, outcome: readOutcome(more?.outcome), actions: (Array.isArray(m.proposed_actions) ? m.proposed_actions : []) as ProposedAction[], lines: readLines(m.lines), names: readNames(m.speakers), facts: `${new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(String(m.created_at)))} · ${clockOf(Number(m.duration_seconds) || 0)}` },
      { summary: say("dashboard.meeting.summary"), decisions: say("meetingOutcome.decisions"), open: say("meetingOutcome.open"), actions: say("dashboard.meeting.actions"), transcript: say("dashboard.meeting.transcript"), unnamed: UNNAMED(m.language as string | null) },
    ));
    const { data: made, error: failed } = await supabase.from("user_documents").insert({ user_id: user.id, title: String(m.title ?? "").slice(0, 200), content: { html, source: "meeting", locale } }).select("id").single();
    if (failed || !made) throw failed ?? new Error("no row");
    await recordOrigin(supabase, user, { kind: "document", id: String(made.id) }, { kind: "meetings", id });
    return NextResponse.json({ ok: true, href: `/dashboard/documents?record=${made.id}` });
  } catch (err) {
    logApiError("/api/meetings/[id]/document", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
