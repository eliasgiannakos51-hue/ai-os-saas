import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import type { AiContentBlock } from "@/lib/ai/providers/types";
import { wrapUntrusted } from "@/lib/agents/agent-config";
import { chargedStep } from "@/lib/billing/charged-step";
import { workSignal } from "@/lib/work/stop";
import { isUuid } from "@/lib/projects/project";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { attachmentInputChars, loadAttachmentContent } from "@/lib/chat/attachments";
import { readChatAttachments } from "@/lib/chat/attachment-types";
import { textOfHtml } from "@/lib/library/sources";
import { loadMemories } from "@/lib/memory/store";
import { readPublicHtml } from "@/lib/rebuild/reference";
import { firstUrl } from "@/lib/rebuild/structure";
import { BUSINESS_MODEL, MAX_BUSINESS_WORDS, businessSystem, readBusiness } from "@/lib/business/read";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/** What is read of one page: a menu of a few hundred lines. */
const MAX_PAGE_CHARS = 40_000;

/**
 * WHAT SOMETHING SAYS ABOUT THE PERSON'S BUSINESS: their words, an address in them, photographs
 * and files, a site they made here, or what Ionexa remembers of their conversations. Charged like
 * any model call and stored nowhere: the page shows each thing that was found, and api/business
 * keeps what they ticked.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 });
  if (!(await isFeatureOn("business-profile", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 });
  const { allowed } = await checkRateLimit({ scope: "business_read", identifier: user.id, maxAttempts: 40, windowMinutes: 60 });
  if (!allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
  try {
    const body = (await request.json().catch(() => null)) as { words?: unknown; attachments?: unknown; siteId?: unknown; remembered?: unknown; locale?: unknown } | null;
    const words = typeof body?.words === "string" ? body.words.trim().slice(0, MAX_BUSINESS_WORDS) : "", locale = SUPPORTED_LOCALES.find((l) => l === body?.locale) ?? "en";
    const named = readChatAttachments(body?.attachments, user.id);
    if (!named.ok) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });

    const blocks: AiContentBlock[] = [];
    const give = (label: string, text: string) => void (text.trim() && blocks.push({ type: "text", text: `${label}\n${wrapUntrusted(text.slice(0, MAX_PAGE_CHARS))}` }));
    const address = firstUrl(words);
    if (address) {
      const page = await readPublicHtml(address);
      if (!page.ok) return NextResponse.json({ ok: false, code: "page_unread" }, { status: 422 });
      give(`The page ${page.url}:`, textOfHtml(page.html));
    }
    if (isUuid(body?.siteId)) {
      const { data, error } = await supabase.from("user_websites").select("html_content").eq("id", body!.siteId as string).eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });
      give("Their own site:", textOfHtml(String(data.html_content ?? "")));
    }
    if (body?.remembered === true) give("What they have said in earlier conversations:", (await loadMemories(supabase, user.id, 200)).map((m) => `- ${m.text}`).join("\n"));
    const files = await loadAttachmentContent(supabase, user.id, named.list, "/api/business/read");
    if (files.missing.length) return NextResponse.json({ ok: false, code: "file_unread", names: files.missing }, { status: 422 });
    for (const b of files.blocks) {
      if (b.type === "text") blocks.push({ type: "text", text: b.text });
      else if (b.type === "image" && b.source.type === "base64" && b.source.media_type !== "image/gif") blocks.push({ type: "image", source: { type: "base64", media_type: b.source.media_type, data: b.source.data } });
    }
    if (words) blocks.push({ type: "text", text: `What the person says about their business:\n${words}` });
    if (!blocks.length || (blocks.length === 1 && words.length > 0 && words.length < 10)) return NextResponse.json({ ok: false, code: "too_short" }, { status: 400 });
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });

    const signal = await workSignal(request, user), textChars = blocks.reduce((n, b) => n + (b.type === "text" ? b.text.length : 0), 0);
    const step = await chargedStep({
      user, action: "businessRead", feature: "business_read", model: BUSINESS_MODEL, route: "/api/business/read",
      inputChars: businessSystem(locale).length + textChars + attachmentInputChars({ textChars: 0, imageCount: files.imageCount }), fingerprint: JSON.stringify([words.slice(0, 1_000), named.list, body?.siteId ?? null, body?.remembered === true]), metadata: { images: files.imageCount, page: !!address },
      run: (costs) => readBusiness(blocks, locale, { userId: user.id, signal, costs }),
    });
    if (!step.ok) return step.response;
    return NextResponse.json({ ok: true, found: step.value, creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/business/read", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
