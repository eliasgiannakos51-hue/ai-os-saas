import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { createClient } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { accountHasCapability } from "@/lib/billing/capability-gate";
import { chargedStep, type StepOutcome } from "@/lib/billing/charged-step";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { editPosts } from "@/lib/posts/generate";
import { unapproved } from "@/lib/posts/plan";
import { isPostPlatform, parseStoredPostSet, postClipboardText, postsEstimateInputChars, type Post, type PostSet } from "@/lib/posts/platforms";
import { POSTS_MODEL } from "@/lib/posts/prompt";
import { workSignal } from "@/lib/work/stop";
import { keepVersion } from "@/lib/work/versions";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

const MIN_WORDS = 3;
const MAX_WORDS = 1_000;

/**
 * ONE POST CHANGED WITH WORDS, OR ALL OF THEM (the owner's «5. POSTS: ΝΕΑ
 * ΟΘΟΝΗ»), behind the switch "posts-stage". With `platform` the model is shown
 * that post alone and the others are the stored ones, untouched. A post it
 * changed is no longer approved: nobody has read it yet.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
  const body = (await request.json().catch(() => null)) as { instruction?: unknown; platform?: unknown } | null;
  const instruction = typeof body?.instruction === "string" ? body.instruction.trim() : "";
  if (instruction.length < MIN_WORDS) return NextResponse.json({ ok: false, code: "too_short", limit: MIN_WORDS }, { status: 400 });
  if (instruction.length > MAX_WORDS) return NextResponse.json({ ok: false, code: "too_long", limit: MAX_WORDS }, { status: 400 });
  if (body?.platform !== undefined && !isPostPlatform(body.platform)) return NextResponse.json({ ok: false, code: "bad_platform" }, { status: 400 });
  const only = isPostPlatform(body?.platform) ? body.platform : null;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  if (!(await isFeatureOn("posts-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  if (!accountHasCapability(await resolveEffectivePlanSlug(user), "posts", isAdminEmail(user.email))) return NextResponse.json({ ok: false, code: "not_included" }, { status: 403 });
  const work = await workSignal(request, user);

  try {
    const { data: row, error } = await supabase.from("generated_posts").select("id, posts").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    const stored = parseStoredPostSet(row?.posts);
    const asked = stored?.posts.filter((p) => !only || p.platform === only) ?? [];
    if (!stored || asked.length === 0) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });

    const step = await chargedStep<Post[]>({
      user,
      action: "postsGenerate",
      feature: "posts_generate",
      model: POSTS_MODEL,
      inputChars: postsEstimateInputChars(instruction.length + asked.reduce((n, p) => n + postClipboardText(p).length, 0), asked.map((p) => p.platform)),
      fingerprint: `${id}:${only ?? "all"}:${instruction}`,
      route: "/api/posts/[id]/edit",
      metadata: { postsId: id, platforms: asked.map((p) => p.platform), edit: true },
      run: async (costs): Promise<StepOutcome<Post[]>> => {
        const out = await editPosts({ posts: asked, instruction, locale: stored.locale, costs, userId: user.id, signal: work });
        if (out.ok) return { ok: true, value: out.set.posts };
        return { ok: false, kind: out.kind === "no_tool_use" ? "unusable" : out.kind, detail: out.detail };
      },
    });
    if (!step.ok) return step.response;

    const changed = new Map(step.value.map((p) => [p.platform, p]));
    const set: PostSet = {
      ...stored,
      posts: stored.posts.map((p) => {
        const now = changed.get(p.platform);
        return now ? unapproved({ ...p, text: now.text, hashtags: now.hashtags }) : p;
      }),
    };
    // A reminder for words nobody has approved would ring for the wrong post.
    const silent = set.posts.flatMap((p) => (p.reminderId && !p.approvedAt ? [p.reminderId] : []));
    if (silent.length > 0) await supabase.from("assistant_tasks").delete().in("id", silent).eq("user_id", user.id);
    set.posts = set.posts.map((p) => {
      if (!p.reminderId || p.approvedAt) return p;
      const { reminderId: _gone, ...rest } = p;
      void _gone;
      return rest;
    });
    await keepVersion(supabase, { userId: user.id, tool: "posts", itemId: id, title: "", content: stored, note: instruction });
    const { error: saveError } = await supabase.from("generated_posts").update({ posts: set }).eq("id", id).eq("user_id", user.id);
    if (saveError) {
      logApiError("/api/posts/[id]/edit", saveError, { stage: "save" });
      return NextResponse.json({ ok: false, code: "not_saved", creditsCharged: step.creditsCharged }, { status: 500 });
    }
    return NextResponse.json({ ok: true, set, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/posts/[id]/edit", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
