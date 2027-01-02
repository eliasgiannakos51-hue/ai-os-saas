import { NextResponse } from "next/server";
import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { withGraph } from "@/lib/automations/graph-store";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { isFeatureOn } from "@/lib/flags/flags";
import { checkRateLimit } from "@/lib/rate-limit";
import { FLOW_COLUMNS, MAX_FLOWS, UUID, flowGate, readTimeZone, refuse } from "@/lib/automations/flow-access";
import { isTemplateId, templateFlow, templateEdges, type TemplateId } from "@/lib/automations/templates";
import type { Box, FlowEdge } from "@/lib/automations/boxes";
import { takeShared } from "@/lib/templates/store";
import type { FlowBody } from "@/lib/templates/strip";

export const dynamic = "force-dynamic";

/**
 * AN AUTOMATION FROM A READY-MADE ONE, WITH ONE PRESS (the owner,
 * 2026-11-05, after the automation videos; the switch
 * "automation-templates").
 *
 * {template, timeZone}: the template is a key from lib/automations/
 * templates.ts, never boxes — the browser names WHICH ready-made one, and
 * the rows are written here, from this product's own list. Its name, its
 * sentence and its AI box's words are the reader's language
 * (messages/<locale>.json, dashboard.automations.templates), so the model
 * answers in it when it runs.
 *
 * NO MODEL IS CALLED AND NOTHING IS CHARGED: the boxes are written out,
 * not made. So the bounds are the ones that bound a free insert — the
 * person's MAX_FLOWS, and a limit per hour on the presses — and not a
 * hold. Each RUN is priced and held per AI box by the runner, as for any
 * other automation, and the gallery card says that price before the press.
 *
 * It is made OFF, with version 1, exactly as POST /api/automations/flows
 * makes one from a sentence (src/app/api/automations/flows/route.ts):
 * switching on is its own press, after the boxes have been seen, and
 * from here on it is an ordinary automation — every box changes, by
 * words or by hand, and «Αναίρεση» takes a change back.
 *
 * THE ROWS ARE WRITTEN THROUGH THE SERVICE ROLE, with user_id from the
 * session: automation_flows revokes insert and update from authenticated
 * (20261021000000_automation_flows.sql).
 */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return refuse("invalid_body", 400);
  }
  // {shared}: one that worked for somebody and that the owner said others may begin from (lib/templates/store.ts), by its id and never by its boxes.
  const sharedId = typeof body.shared === "string" && UUID.test(body.shared) ? body.shared : null;
  if (!sharedId && !isTemplateId(body.template)) return refuse("bad_template", 400);
  const template = (sharedId ?? body.template) as TemplateId;
  const timeZone = readTimeZone(body.timeZone);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return refuse("not_signed_in", 401);
  const gate = await flowGate(user);
  if (gate instanceof NextResponse) return gate;
  if (!(await isFeatureOn("automation-templates", user)) || (sharedId && !(await isFeatureOn("shared-templates", user)))) return refuse("not_enabled", 403);

  // Twenty presses an hour per account: a person starting from the
  // gallery makes one or two; a script making rows is what this stops.
  const limited = await checkRateLimit({ scope: "automation_template", identifier: user.id, maxAttempts: 20, windowMinutes: 60 });
  if (!limited.allowed) return refuse("rate_limited", 429);

  const { count, error: countError } = await supabase
    .from("automation_flows")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);
  if (countError) {
    logApiError("/api/automations/templates", countError, { stage: "count" });
    return refuse("load_failed", 500);
  }
  if ((count ?? 0) >= MAX_FLOWS) return refuse("too_many", 409, { limit: MAX_FLOWS });

  // Every key written out, not built from the id: a computed key is one
  // nothing can check exists (scripts/check-i18n.js reads literals).
  const t = await getTranslations("dashboard.automations.templates");
  // The automation's sentence (automation_flows.said) is the card's own
  // description: what the person read before the press is what it says it is.
  // Hardcoded English fallbacks for new templates (i18n keys will be added).
  const complex: Record<string, { name: string; said: string; instruction: string }> = {
    data_pipeline: { name: "Data Pipeline", said: "Scrape a website daily, extract and clean the data, and save to Google Sheets.", instruction: "Extract the key data points from this content. Format as a clean table with columns for name, value, date and source. Remove any irrelevant or duplicate entries." },
    customer_onboarding: { name: "Customer Onboarding", said: "When a new customer signs up via webhook, send welcome email, create tasks, and update CRM.", instruction: "Write a warm, professional welcome email for this new customer. Include their name, mention their plan, and list 3 quick-start steps. Keep it under 200 words." },
    social_monitor: { name: "Social Media Monitor", said: "Track social mentions daily, analyze sentiment, classify feedback, and report to Slack.", instruction: "Analyze these social mentions. For each, identify the sentiment, the main topic, and whether it needs a response. Prioritize complaints." },
    invoice_processor: { name: "Invoice Processor", said: "When an email arrives with an invoice, extract all fields and save to accounting.", instruction: "Extract all invoice details: vendor name, invoice number, date, due date, line items, subtotal, tax, and total amount." },
    competitor_tracker: { name: "Competitor Tracker", said: "Daily scrape competitor websites, compare changes, and send analysis report.", instruction: "Compare today's data with the previous version. Highlight pricing changes, new features, removed features, or messaging changes." },
    report_generator: { name: "Weekly Report Generator", said: "Every Monday, compile data from Sheets, analyze trends, generate PDF and distribute.", instruction: "Create a comprehensive weekly business report with executive summary, key metrics, top performers, areas of concern, and recommended actions." },
    webhook_processor: { name: "Webhook Processor", said: "Receive webhooks, validate, process with AI, store results, and respond.", instruction: "Process this webhook payload. Validate the data, extract the relevant fields, determine the appropriate action, and format a structured response." },
    crm_sync: { name: "CRM Sync", said: "Daily sync between Salesforce and HubSpot: find new contacts, enrich, and update.", instruction: "For each new contact, enrich with available data: company size, industry, likely role, and engagement score (1-100). Flag high-priority leads." },
    content_pipeline: { name: "Content Pipeline", said: "Read RSS feeds, create social media posts for all platforms, get approval, and publish.", instruction: "Create 3 social media posts from this content: LinkedIn (professional), Twitter/X (280 chars), Facebook (casual). Each with a different angle." },
    parallel_research: { name: "Parallel Research", said: "Every morning: read orders, contacts and issues at the same time, join them, and email one summary.", instruction: "Summarise the three sources above in one short morning brief: what changed in orders, what changed in contacts, and which issues need attention today. Keep it under 150 words." },
    alert_system: { name: "Alert System", said: "Monitor APIs, detect failures, classify severity, and alert the team.", instruction: "Analyze this API response. If there are errors, diagnose the cause, assess severity (critical/warning/info), and suggest remediation steps." },
  };
  const words: Record<TemplateId, { name: string; said: string; instruction: string }> = {
    finance_daily: { name: t("finance_daily.name"), said: t("finance_daily.description"), instruction: t("finance_daily.instruction") },
    finance_weekly: { name: t("finance_weekly.name"), said: t("finance_weekly.description"), instruction: t("finance_weekly.instruction") },
    ecommerce_daily: { name: t("ecommerce_daily.name"), said: t("ecommerce_daily.description"), instruction: t("ecommerce_daily.instruction") },
    support_triage: { name: t("support_triage.name"), said: t("support_triage.description"), instruction: t("support_triage.instruction") },
    content_repurpose: { name: t("content_repurpose.name"), said: t("content_repurpose.description"), instruction: t("content_repurpose.instruction") },
    lead_enrich: { name: t("lead_enrich.name"), said: t("lead_enrich.description"), instruction: t("lead_enrich.instruction") },
    // Complex templates use English hardcoded (i18n keys pending):
    ...complex as Record<string, { name: string; said: string; instruction: string }>,
  } as Record<TemplateId, { name: string; said: string; instruction: string }>;
  let name: string, said: string, boxes: Box[] | null, edges: FlowEdge[] | null;
  if (sharedId) {
    const taken = await takeShared("automation", sharedId).catch((err) => { logApiError("/api/automations/templates", err, { stage: "shared" }); return null; });
    if (!taken) return refuse("bad_template", 404);
    const flow = taken.body as FlowBody;
    ({ name, about: said } = taken);
    boxes = flow.boxes;
    edges = flow.edges;
  } else {
    const own = words[template];
    name = own.name;
    said = own.said;
    boxes = templateFlow(template, own.instruction);
    edges = templateEdges(template);
  }
  if (!boxes) {
    // The template's own words did not make a row: a translation shorter
    // than an AI box allows. scripts/tests/automations.test.mjs §12 holds
    // every language against this, so this is a bug, said as one.
    logApiError("/api/automations/templates", new Error("template is not a row"), { template });
    return refuse("bad_template", 500);
  }

  try {
    const admin = createAdminClient();
    const id = crypto.randomUUID();
    const { data: row, error: saveError } = await admin
      .from("automation_flows")
      .insert({ id, user_id: user.id, name: name.slice(0, 60), said, boxes, version: 1, is_active: false, time_zone: timeZone, ...(edges ? { edges } : {}) })
      .select(FLOW_COLUMNS)
      .single();
    if (saveError || !row) {
      logApiError("/api/automations/templates", saveError ?? new Error("no row"), { stage: "save", template });
      return refuse("save_failed", 500);
    }
    const { error: versionError } = await admin.from("automation_flow_versions").insert({ flow_id: id, user_id: user.id, version: 1, boxes, said });
    if (versionError) logApiError("/api/automations/templates", versionError, { stage: "version", template });
    return NextResponse.json({ ok: true, flow: await withGraph(row, id, user.id) });
  } catch (err) {
    logApiError("/api/automations/templates", err, { template });
    return refuse("save_failed", 500);
  }
}
