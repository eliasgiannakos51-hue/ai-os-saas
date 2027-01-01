import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { logApiError } from "@/lib/log-error";
import { contentDomain, publishedAppBase } from "@/lib/publishing/content-origin";
import { previewLinksReady, previewToken } from "@/lib/publishing/preview-link";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

/**
 * POST: a link that shows this site as it is being worked on, to somebody with no account
 * (lib/publishing/preview-link.ts; served by src/app/preview/[token]/[[...page]]/route.ts).
 * On the domain of its own that published sites have, when there is one. Nothing is
 * written. The site is read with the caller's own session, so RLS says whose it is.
 */
export async function POST(_request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
    if (!(await isFeatureOn("site-stage", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });
    if (!previewLinksReady()) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
    const { data: site, error } = await supabase.from("user_websites").select("id, status").eq("id", id).eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    if (!site) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    if (site.status !== "completed") return NextResponse.json({ ok: false, code: "not_ready" }, { status: 409 });
    const { token, until } = previewToken(site.id);
    return NextResponse.json({ ok: true, url: `${(publishedAppBase(contentDomain(process.env.PUBLISHED_SITE_DOMAIN)) ?? getSiteUrl()).replace(/\/+$/, "")}/preview/${token}`, until });
  } catch (err) {
    logApiError("/api/websites/[id]/preview-link", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
