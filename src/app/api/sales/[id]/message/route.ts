import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { logApiError } from "@/lib/log-error";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { chargedStep } from "@/lib/billing/charged-step";
import { workSignal } from "@/lib/work/stop";
import { isUuid } from "@/lib/projects/project";
import { businessFacts } from "@/lib/business/profile";
import { profileFor } from "@/lib/business/store";
import { languageNameFor } from "@/lib/text/language-name";
import { SUPPORTED_LOCALES } from "@/i18n/constants";
import { MAX_ASK, columnOf, isPurpose, isShape, keptText, messageAsk, messageSystem, notGiven, readDraft, stageOf } from "@/lib/sales/message";
import { MESSAGE_MODEL, writeMessage } from "@/lib/sales/write-message";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // @function-limit 60

/**
 * A MESSAGE FOR A CONTACT (lib/sales/message.ts), behind "sales-drafts". POST { purpose, shape, ask, locale }: a draft, charged as
 * spent, and nothing is kept. PUT { purpose, shape, subject, body }: the words as the person left them, on their contact; no
 * model, no charge. NOTHING IS SENT FROM HERE, by either.
 */
const no = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
async function who(request: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, body = (await request.json().catch(() => null)) as Record<string, unknown> | null, supabase = await createClient(), { data: { user } } = await supabase.auth.getUser();
  if (!user) return no("not_authenticated", 401);
  if (!(await isFeatureOn("sales-drafts", user))) return no("not_enabled", 404);
  if (!body || !isUuid(id) || !isPurpose(body.purpose) || !isShape(body.shape)) return no("invalid", 400);
  const { allowed } = await checkRateLimit({ scope: "sales_message", identifier: user.id, maxAttempts: 120, windowMinutes: 60 });
  return allowed ? { id, body, supabase, user, purpose: body.purpose, shape: body.shape } : no("rate_limited", 429);
}
const failed = (err: unknown) => { logApiError("/api/sales/[id]/message", err); return no("failed", 500); };

export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const a = await who(request, props);
    if (a instanceof NextResponse) return a;
    const { data: lead, error } = await a.supabase.from("leads").select("lead_name, stage, next_steps, cold_email, follow_up_email").eq("id", a.id).eq("user_id", a.user.id).maybeSingle();
    if (error) throw error;
    if (!lead) return no("not_found", 404);
    if (!anyProviderConfigured(process.env)) return no("not_configured", 503);
    const locale = SUPPORTED_LOCALES.find((l) => l === a.body.locale) ?? "el", profile = await profileFor(a.supabase, a.user.id), facts = profile ? businessFacts(profile) : "", wish = typeof a.body.ask === "string" ? a.body.ask.trim().slice(0, MAX_ASK) : "";
    const contact = { lead_name: String(lead.lead_name).slice(0, 200), stage: stageOf(lead.stage), next_steps: String(lead.next_steps ?? "").slice(0, 2_000), before: a.purpose === "first" ? "" : String(lead.follow_up_email || lead.cold_email || "").slice(0, 2_000) };
    const system = messageSystem(languageNameFor(locale), facts, a.shape), ask = messageAsk(contact, a.purpose, wish), signal = await workSignal(request, a.user);
    const step = await chargedStep({
      user: a.user, action: "salesMessage", feature: "sales_message", model: MESSAGE_MODEL, route: "/api/sales/[id]/message",
      inputChars: system.length + ask.length, fingerprint: JSON.stringify([a.id, a.purpose, a.shape, wish]), metadata: { leadId: a.id },
      run: (costs) => writeMessage({ system, ask, shape: a.shape, userId: a.user.id, signal, costs }),
    });
    return step.ok ? NextResponse.json({ ok: true, draft: step.value, notGiven: notGiven(step.value, `${facts}\n${contact.next_steps}\n${contact.before}\n${wish}`), creditsCharged: step.creditsCharged }) : step.response;
  } catch (err) { return failed(err); }
}

export async function PUT(request: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const a = await who(request, props);
    if (a instanceof NextResponse) return a;
    const draft = readDraft(a.body, a.shape);
    if (!draft) return no("invalid", 400);
    const { data, error } = await a.supabase.from("leads").update({ [columnOf(a.purpose)]: keptText(draft) }).eq("id", a.id).eq("user_id", a.user.id).select("id").maybeSingle();
    if (error) throw error;
    return data ? NextResponse.json({ ok: true }) : no("not_found", 404);
  } catch (err) { return failed(err); }
}
