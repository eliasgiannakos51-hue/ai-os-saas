import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { workSignal } from "@/lib/work/stop";
import { attachmentInputChars, loadAttachmentContent } from "@/lib/chat/attachments";
import { readChatAttachments } from "@/lib/chat/attachment-types";
import { languageNameFor } from "@/lib/text/language-name";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { localNow } from "@/lib/business/profile";
import { profileFor } from "@/lib/business/store";
import { readEntry, receiptSystem } from "@/lib/finance/receipt";
import { isMissingColumn } from "@/lib/assistant/missing-table";
import { RECEIPT_MODEL, lookAtReceipt } from "@/lib/finance/receipt-read";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

async function who() {
  const supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return { no: NextResponse.json({ ok: false, code: "not_authenticated" }, { status: 401 }) };
  if (!(await isFeatureOn("receipt-photo", user))) return { no: NextResponse.json({ ok: false, code: "not_enabled" }, { status: 404 }) };
  const { allowed } = await checkRateLimit({ scope: "receipt", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  return allowed ? { user, supabase } : { no: NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 }) };
}
const todayIn = (zone: string) => localNow(new Date(), zone).date;
const zoneOf = (v: unknown): string => { try { return typeof v === "string" && v.length <= 60 ? new Intl.DateTimeFormat("en", { timeZone: v }).resolvedOptions().timeZone : "Europe/Athens"; } catch { return "Europe/Athens"; } };

/** ONE RECEIPT, READ FROM ITS PHOTOGRAPH (lib/finance/receipt.ts). POST { attachments, timezone, locale }: charged like any model call, and nothing is written. */
export async function POST(request: Request) {
  const me = await who();
  if (me.no) return me.no;
  const { user, supabase } = me;
  try {
    const body = (await request.json().catch(() => null)) as { attachments?: unknown; timezone?: unknown; locale?: unknown } | null, named = readChatAttachments(body?.attachments, user.id);
    if (!named.ok || !named.list.length) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });
    const files = await loadAttachmentContent(supabase, user.id, named.list.slice(0, 1), "/api/finance/receipt");
    const picture = files.blocks.find((b) => b.type === "image");
    if (!picture || picture.source.type !== "base64" || picture.source.media_type === "image/gif") return NextResponse.json({ ok: false, code: "file_unread" }, { status: 422 });
    const locale = SUPPORTED_LOCALES.find((l) => l === body?.locale) ?? "el", system = receiptSystem(languageNameFor(locale), (await profileFor(supabase, user.id))?.name ?? "");
    const signal = await workSignal(request, user), image = { media_type: picture.source.media_type, data: picture.source.data }, today = todayIn(zoneOf(body?.timezone));
    const step = await chargedStep({
      user, action: "receiptRead", feature: "business_receipt", model: RECEIPT_MODEL, route: "/api/finance/receipt",
      inputChars: system.length + attachmentInputChars({ textChars: 0, imageCount: 1 }), fingerprint: JSON.stringify(named.list[0]), metadata: {},
      run: (costs) => lookAtReceipt({ system, image, today, userId: user.id, signal, costs }),
    });
    if (!step.ok) return step.response;
    // Whether the books can keep the VAT and the tax number yet (20270120000000_receipt_tax.sql): the screen asks for neither before that.
    const { error } = await supabase.from("finance_entries").select("vat, tax_number").eq("user_id", user.id).limit(1);
    return NextResponse.json({ ok: true, receipt: step.value, tax: !isMissingColumn(error), creditsCharged: step.creditsCharged });
  } catch (err) {
    logApiError("/api/finance/receipt", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

/** PUT { entry, timezone, again? }: what the person saw and pressed «save» for, written once. The same amount from the same place on the same day is asked about before it is written again. No model, no charge. */
export async function PUT(request: Request) {
  const me = await who();
  if (me.no) return me.no;
  const { user, supabase } = me, body = (await request.json().catch(() => null)) as { entry?: unknown; timezone?: unknown; again?: unknown } | null, read = readEntry(body?.entry, todayIn(zoneOf(body?.timezone)));
  if (!read.ok) return NextResponse.json({ ok: false, code: "wrong", field: read.wrong }, { status: 400 });
  const { description, amount, day, type, vat, taxNumber } = read.entry, at = `${day}T12:00:00.000Z`;
  try {
    if (body?.again !== true) {
      const { data: same, error } = await supabase.from("finance_entries").select("id").eq("user_id", user.id).eq("type", type).eq("amount", amount).gte("occurred_at", `${day}T00:00:00.000Z`).lte("occurred_at", `${day}T23:59:59.999Z`).limit(1);
      if (error) throw error;
      if (same?.length) return NextResponse.json({ ok: false, code: "same", id: same[0].id }, { status: 409 });
    }
    const { data, error } = await supabase.from("finance_entries").insert({ user_id: user.id, description, type, amount, occurred_at: at, ...(vat !== null ? { vat } : {}), ...(taxNumber ? { tax_number: taxNumber } : {}) }).select("id, description, type, amount").single();
    if (error || !data) throw error ?? new Error("no row returned");
    return NextResponse.json({ ok: true, entry: data });
  } catch (err) {
    logApiError("/api/finance/receipt", err, { userId: user.id });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
