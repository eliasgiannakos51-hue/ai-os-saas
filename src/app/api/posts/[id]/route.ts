import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isMissingColumn, isMissingTable } from "@/lib/assistant/missing-table";
import { PLATFORMS, isPostPlatform, parseStoredPostSet, type Post, type PostSet } from "@/lib/posts/platforms";
import { acceptPosts } from "@/lib/posts/plan";
import { SITTING_MINUTES, keepVersion } from "@/lib/work/versions";

export const dynamic = "force-dynamic";

/**
 * POSTS SAVED AS THE PERSON CHANGED THEM BY HAND, AND APPROVED ONE BY ONE
 * (components/posts/posts-board.tsx, the switch "posts-stage"). No model, no
 * charge. `approve` names the networks the person pressed «Approve» for in this
 * very request; lib/posts/plan.ts takes an approval away from a post whose
 * words or hour changed after it.
 *
 * AN APPROVED POST RINGS AT ITS HOUR, as a timed row of assistant_tasks that
 * api/cron/assistant-reminders sends. It is never published from here: no
 * network is connected. `reminders: false` says there was nowhere to put them
 * (the Assistant's migration is not run), and the screen offers the calendar.
 */
export async function PUT(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("posts-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "posts_by_hand", identifier: user.id, maxAttempts: 600, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  const body = (await request.json().catch(() => null)) as { posts?: unknown; approve?: unknown; unapprove?: unknown } | null;
  if (!body || !Array.isArray(body.posts) || body.posts.length > 20) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  try {
    const { data: row, error } = await supabase.from("generated_posts").select("id, posts").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    const stored = parseStoredPostSet(row?.posts);
    if (!stored) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });

    const networks = (v: unknown) => (Array.isArray(v) ? v.filter(isPostPlatform) : []);
    const next = acceptPosts(stored, body.posts, networks(body.approve), new Date(), networks(body.unapprove));
    const { set, reminders } = await ring(supabase, user.id, id, stored, next);
    await keepVersion(supabase, { userId: user.id, tool: "posts", itemId: id, title: "", content: stored, everyMinutes: SITTING_MINUTES });
    const { error: saveError } = await supabase.from("generated_posts").update({ posts: set }).eq("id", id).eq("user_id", user.id);
    if (saveError) throw saveError;
    return NextResponse.json({ ok: true, set, reminders });
  } catch (err) {
    logApiError("/api/posts/[id]", err, { stage: "by_hand" });
    return NextResponse.json({ ok: false, code: "not_saved" }, { status: 500 });
  }
}

/** Puts a reminder for each post just approved, and takes away the one of a post that no longer is. */
async function ring(supabase: SupabaseClient, userId: string, id: string, stored: PostSet, next: PostSet): Promise<{ set: PostSet; reminders: boolean }> {
  let reminders = true;
  const posts: Post[] = [];
  for (const post of next.posts) {
    const before = stored.posts.find((p) => p.platform === post.platform);
    let kept: Post = post;
    if (post.reminderId && post.approvedAt !== before?.approvedAt) {
      const { error } = await supabase.from("assistant_tasks").delete().eq("id", post.reminderId).eq("user_id", userId);
      if (error && !isMissingTable(error)) logApiError("/api/posts/[id]", error, { stage: "reminder_off" });
      const { reminderId: _gone, ...rest } = kept;
      void _gone;
      kept = rest;
    }
    if (post.approvedAt && post.approvedAt !== before?.approvedAt) {
      const task = { user_id: userId, title: `${PLATFORMS[post.platform].label}: ${post.text.replace(/\s+/g, " ").trim()}`.slice(0, 200), due_at: post.at, timed: true };
      const url = `/dashboard/posts?record=${id}`;
      let made = await supabase.from("assistant_tasks").insert({ ...task, url }).select("id").single();
      if (isMissingColumn(made.error)) made = await supabase.from("assistant_tasks").insert(task).select("id").single();
      if (made.error || !made.data) {
        // The approval stands: it is the person's word, and the calendar still carries it.
        reminders = false;
        if (!isMissingTable(made.error)) logApiError("/api/posts/[id]", made.error, { stage: "reminder" });
      } else kept = { ...kept, reminderId: String(made.data.id) };
    }
    posts.push(kept);
  }
  return { set: { ...next, posts }, reminders };
}
