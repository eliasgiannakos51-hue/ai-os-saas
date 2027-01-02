import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { accountHasCapability } from "@/lib/billing/capability-gate";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { chargedStep } from "@/lib/billing/charged-step";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { logApiError } from "@/lib/log-error";
import { workSignal } from "@/lib/work/stop";
import { isUuid } from "@/lib/projects/project";
import { keepVersion } from "@/lib/work/versions";
import { languageNameFor } from "@/lib/text/language-name";
import { isPostPlatform, parseStoredPostSet, type PostSet } from "@/lib/posts/platforms";
import { POSTS_MODEL } from "@/lib/posts/prompt";
import { VERSIONS_MAX_TOKENS, askForPosts } from "@/lib/posts/month-call";
import { VERSIONS_TOOL, readVersions, versionsAsk, versionsSystem, withVersions } from "@/lib/posts/versions";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

/**
 * POST { platform }: two other versions of one post, kept beside it (lib/posts/versions.ts), behind "posts-month"; charged as
 * spent. The post itself stays as it is and as it was approved: another version takes its place only when its person presses it
 * (PUT /api/posts/[id] with its letter), and then it is approved anew.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, body = (await request.json().catch(() => null)) as { platform?: unknown } | null;
  try {
    const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
    if (!user) return no("not_signed_in", 401);
    if (!(await isFeatureOn("posts-month", user))) return no("not_enabled", 404);
    if (!accountHasCapability(await resolveEffectivePlanSlug(user), "posts", isAdminEmail(user.email))) return no("not_included", 403);
    if (!isUuid(id) || !isPostPlatform(body?.platform)) return no("invalid", 400);
    if (!anyProviderConfigured(process.env)) return no("not_configured", 503);
    const { data: row, error } = await supabase.from("generated_posts").select("id, posts").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    const stored = parseStoredPostSet(row?.posts), platform = body.platform, post = stored?.posts.find((p) => p.platform === platform);
    if (!stored || !post) return no("not_found", 404);
    const system = versionsSystem(languageNameFor(stored.locale), platform), ask = versionsAsk(post), signal = await workSignal(request, user);
    const step = await chargedStep({
      user, action: "postVersions", feature: "posts_generate", model: POSTS_MODEL, route: "/api/posts/[id]/versions",
      inputChars: system.length + ask.length, fingerprint: JSON.stringify([id, platform, post.text]), metadata: { postsId: id, platforms: [platform], versions: true },
      run: (costs) => askForPosts({ system, ask, tool: VERSIONS_TOOL, maxTokens: VERSIONS_MAX_TOKENS, read: (raw) => readVersions(raw, post), userId: user.id, signal, costs }),
    });
    if (!step.ok) return step.response;
    const set: PostSet = { ...stored, posts: stored.posts.map((p) => (p.platform === platform ? withVersions(p, step.value) : p)) };
    await keepVersion(supabase, { userId: user.id, tool: "posts", itemId: id, title: "", content: stored });
    const { error: saveError } = await supabase.from("generated_posts").update({ posts: set }).eq("id", id).eq("user_id", user.id);
    if (saveError) logApiError("/api/posts/[id]/versions", saveError, { stage: "save" });
    return NextResponse.json({ ok: true, kept: !saveError, set, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/posts/[id]/versions", err);
    return no("failed", 500);
  }
}
