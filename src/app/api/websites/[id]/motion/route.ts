import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { normalisePages } from "@/lib/publishing/website-pages";
import { checkRateLimit } from "@/lib/rate-limit";
import { nextVersionNumber } from "@/lib/website-versioning";
import { isSiteMotion, withMotion } from "@/lib/website-builder/site-motion";

export const dynamic = "force-dynamic";

/** The edit route's own lock lifetime (api/websites/edit). */
const EDIT_LOCK_MS = 2 * 60 * 1000;
const fail = (code: "not_authenticated" | "not_enabled" | "invalid_request" | "not_found" | "busy" | "rate_limited" | "failed", status: number) => NextResponse.json({ ok: false, code }, { status });

/**
 * HOW A SITE MOVES (lib/website-builder/site-motion.ts), behind "site-stage". POST
 * { way, page, part }: the whole site when `part` is null, or one part of one page. Free: CSS
 * is written into the stored page and a version is kept, so Undo takes it back. Ownership is
 * the session's (RLS); the site is written by the server, as an undo is
 * (api/websites/[id]/undo), and never while a change is being made to it.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return fail("invalid_request", 400);
  }
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return fail("not_authenticated", 401);
    if (!(await isFeatureOn("site-stage", user))) return fail("not_enabled", 403);
    const part = body.part === null || body.part === undefined ? null : Number(body.part), slug = typeof body.page === "string" ? body.page : "";
    if (!isSiteMotion(body.way) || (part !== null && (!Number.isInteger(part) || part < 0))) return fail("invalid_request", 400);
    const way = body.way;
    const limited = await checkRateLimit({ scope: "site_motion", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
    if (!limited.allowed) return fail("rate_limited", 429);

    const { data: site, error } = await supabase.from("user_websites").select("id, status, html_content, pages").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) {
      logApiError("/api/websites/[id]/motion", error, { stage: "load_site", websiteId: id });
      return fail("failed", 500);
    }
    if (!site || typeof site.html_content !== "string") return fail("not_found", 404);
    if (site.status !== "completed") return fail("busy", 409);
    const stored = normalisePages(site.pages).pages;
    if (slug && !stored.some((p) => p.slug === slug)) return fail("invalid_request", 400);
    const html = part === null || slug === "" ? withMotion(site.html_content, way, part) : site.html_content;
    const pages = stored.map((p) => (part === null || p.slug === slug ? { ...p, html: withMotion(p.html, way, part) } : p));
    const kept = pages.length > 0 ? pages : null;

    const { data: written, error: updateError } = await createAdminClient()
      .from("user_websites")
      .update({ html_content: html, pages: kept })
      .eq("id", site.id)
      .eq("user_id", user.id)
      .or(`editing_started_at.is.null,editing_started_at.lt.${new Date(Date.now() - EDIT_LOCK_MS).toISOString()}`)
      .select("*");
    if (updateError) {
      logApiError("/api/websites/[id]/motion", updateError, { stage: "update_site", websiteId: site.id });
      return fail("failed", 500);
    }
    if (!written?.[0]) return fail("busy", 409);
    const { count } = await supabase.from("website_versions").select("id", { count: "exact", head: true }).eq("website_id", site.id).eq("user_id", user.id);
    const { error: versionError } = await supabase.from("website_versions").insert({ user_id: user.id, website_id: site.id, version_number: nextVersionNumber(count ?? 0), html_content: html, pages: kept, change_description: `Motion: ${way}` });
    if (versionError) logApiError("/api/websites/[id]/motion", versionError, { stage: "insert_version", websiteId: site.id });
    return NextResponse.json({ ok: true, record: written[0] });
  } catch (err) {
    logApiError("/api/websites/[id]/motion", err);
    return fail("failed", 500);
  }
}
