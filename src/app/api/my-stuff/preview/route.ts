import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isFeatureOn } from "@/lib/flags/flags";
import { readRequestedId } from "@/lib/library/requested";
import { isMyStuffKind } from "@/lib/my-stuff/sources";
import { loadPreview, loadWords } from "@/lib/my-stuff/preview-load";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/**
 * What one thing of this person's looks like, and what is known of it: pages, versions,
 * minutes (src/lib/my-stuff/preview-load.ts); with `words=1`, its words instead, for
 * «Send to…» (src/lib/my-stuff/send.ts). Read only, and nothing is paid. It signs
 * addresses of their own files, so it is limited by the hour.
 */
export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ ok: false, code: "unauthenticated" }, { status: 401 });
    // My Stuff's panel, and the cards of a project.
    if (!(await isFeatureOn("stuff-stage", user)) && !(await isFeatureOn("projects-stage", user))) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    const url = new URL(request.url), kind = url.searchParams.get("kind"), id = readRequestedId(url.searchParams.get("id"));
    if (!isMyStuffKind(kind) || !id) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
    const limited = await checkRateLimit({ scope: "stuff_preview", identifier: user.id, maxAttempts: 1200, windowMinutes: 60 });
    if (!limited.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    if (url.searchParams.get("words") === "1") {
      const words = await loadWords(supabase, user.id, kind, id);
      return words === null ? NextResponse.json({ ok: false, code: "not_found" }, { status: 404 }) : NextResponse.json({ ok: true, words });
    }
    const shown = await loadPreview(supabase, user.id, kind, id);
    if (!shown) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
    return NextResponse.json({ ok: true, ...shown });
  } catch (err) {
    logApiError("/api/my-stuff/preview", err);
    return NextResponse.json({ ok: false, code: "server_error" }, { status: 500 });
  }
}
