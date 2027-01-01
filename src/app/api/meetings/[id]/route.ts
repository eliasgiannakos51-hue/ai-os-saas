import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { UNNAMED, MAX_NAME, readLines, readNames, transcriptOf } from "@/lib/meetings/stage";
import { isUuid } from "@/lib/projects/project";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const maxDuration = 60; // @function-limit 60

/**
 * THE WAY OUT.
 *
 * The audio was never kept, but the TRANSCRIPT is — and a transcript is
 * what the people in the room actually said, which is the thing they
 * would most want gone. A feature that makes a careful promise about the
 * recording and then offers no way to remove the words is making half a
 * promise.
 *
 * The delete goes through the user's own session client, so the row's RLS
 * policy is what decides whether it is theirs; `meeting_actions` has
 * `on delete cascade` on meeting_id, so the actions kept from it go with
 * it in the same statement rather than being left as orphans pointing at
 * a meeting that no longer exists.
 */
export async function DELETE(_request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json(
        { ok: false, code: "unauthenticated" },
        { status: 401 }
      );
    }

    const { data, error } = await supabase
      .from("meetings")
      .delete()
      .eq("id", params.id)
      .select("id");
    if (error) {
      logApiError("/api/meetings/[id]", error, { stage: "delete" });
      return NextResponse.json(
        { ok: false, code: "failed" },
        { status: 500 }
      );
    }
    // A delete that matched nothing is a 404, not a silent success: "it is
    // gone" and "it was never yours to delete" are different sentences,
    // and a user who is told the first when the second is true stops
    // checking.
    if (!data || data.length === 0) {
      return NextResponse.json(
        { ok: false, code: "not_found" },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, deleted: data.length });
  } catch (err) {
    logApiError("/api/meetings/[id]", err);
    return NextResponse.json(
      { ok: false, code: "failed" },
      { status: 500 }
    );
  }
}

/**
 * WHAT THE PERSON PUTS RIGHT (docs/design/approved/03-Meetings.png): its title, who a
 * speaker is, or the words of a line. The text that the summary and the questions read
 * (`transcript`) is written again from the lines, so they know the names too.
 */
export async function PATCH(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "unauthenticated" }, { status: 401 });
  if (!(await isFeatureOn("meeting-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  if (!isUuid(id)) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { title?: unknown; who?: unknown; name?: unknown; line?: unknown; text?: unknown } | null;
  const words = (v: unknown, most: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, most) : "");
  try {
    const { data: row, error } = await supabase.from("meetings").select("id, language, lines, speakers").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!row) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    let lines = readLines(row.lines);
    const speakers = readNames(row.speakers);
    const change: Record<string, unknown> = {};
    if (body?.title !== undefined) {
      const title = words(body.title, 120);
      if (!title) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
      change.title = title;
    } else if (body?.who !== undefined) {
      const who = Number(body.who), name = words(body.name, MAX_NAME);
      if (!Number.isInteger(who) || !lines.some((l) => l.who === who)) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
      while (speakers.length <= who) speakers.push("");
      speakers[who] = name;
      change.speakers = speakers;
    } else {
      const i = Number(body?.line), text = words(body?.text, 2000);
      if (!Number.isInteger(i) || !lines[i] || !text) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
      lines = lines.map((l, n) => (n === i ? { ...l, text } : l));
      change.lines = lines;
    }
    if (change.title === undefined) change.transcript = transcriptOf(lines, speakers, UNNAMED(row.language));
    const { data: saved, error: failed } = await supabase.from("meetings").update(change).eq("id", id).eq("user_id", user.id).select("id, title, lines, speakers").maybeSingle();
    if (failed || !saved) throw failed ?? new Error("no row");
    return NextResponse.json({ ok: true, title: saved.title, lines: readLines(saved.lines), speakers: readNames(saved.speakers) });
  } catch (err) {
    logApiError("/api/meetings/[id]", err, { stage: "edit" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
