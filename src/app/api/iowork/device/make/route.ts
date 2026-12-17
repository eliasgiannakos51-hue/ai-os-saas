import { NextResponse } from "next/server";
import React from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { runCompletion } from "@/lib/ai/providers/complete";
import { logApiError } from "@/lib/log-error";
import { checkRateLimit } from "@/lib/rate-limit";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { hasActiveBetaBypass } from "@/lib/beta";
import { isFeatureOn, readFlagAudiences } from "@/lib/flags/flags";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkDailyPlatformCap, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, resolveEffectivePlan } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { reserveCredits, settleReservation, releaseReservation } from "@/lib/billing/reservations";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { authenticateDevice } from "@/lib/iowork/device-auth";
import { DECK_SLIDES, MAKER, MAX_MADE_BYTES, makeKindOf, type MakeKind } from "@/lib/iowork/make";
import { writeDocument } from "@/lib/documents/write-call";
import { renderDocx } from "@/lib/documents/docx";
import { docEstimateInputChars } from "@/lib/documents/writer";
import { DOCUMENT_MODEL } from "@/lib/documents/writer-prompt";
import { PdfDocument } from "@/lib/pdf/document";
import { pdfBytes } from "@/lib/pdf/render";
import type { PdfBlock } from "@/lib/pdf/blocks";
import { BUILD_SHEET_TOOL, SHEET_BUILD_MAX_TOKENS, SHEET_BUILD_MODEL, buildSheetMessage, buildSheetSystemPrompt, readBuild } from "@/lib/sheets/build";
import { buildXlsx, sheetRows } from "@/lib/sheets/xlsx";
import { toCSV } from "@/lib/download/table-csv";
import { generateDeck } from "@/lib/presentations/generate";
import { renderDeckPptx } from "@/lib/presentations/pptx";
import { deckEstimateInputChars } from "@/lib/presentations/deck";
import { PRESENTATION_MODEL } from "@/lib/presentations/prompt";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // @function-limit 300

// @service-role-justified token-auth — the desktop app has no session; its
// device token (src/lib/iowork/device-auth.ts) is the authorisation, the
// command is looked up by id AND that device's id, and the account charged
// is the device's own. The same shape as api/iowork/device/research.
//
// A FILE MADE FOR THE PERSON'S COMPUTER (2026-12-17: the owner's list
// «Αρχεία, έγγραφα και Office» — Word, Excel, PowerPoint, CSV, PDF and
// reports, made on HIS computer). A `make_file` step names the file and says
// what goes in it (lib/iowork/make.ts); IONEXA writes it with the maker that
// already makes that kind — Documents (lib/documents/write-call.ts), Sheets
// (lib/sheets/build.ts, formulas kept), Slides (lib/presentations/generate.ts)
// — and answers with the bytes, which the desktop app saves as a new file
// that never overwrites (run_make → Worker::save_bytes).
//
// The task's words and the file's name come from what was stored when the
// person confirmed, never from the computer: stepIndex only says which step.
// Charged on the maker's own estimate and feature, reserved before the
// model, settled on what was used, released when nothing came back.
/** Files one list may ask for, per hour (against a runaway only). */
const MAKES_PER_COMMAND = 100;

type Made = { ok: true; bytes: Uint8Array } | { ok: false; kind: "aborted" | "provider" | "unusable"; detail: string };

export async function POST(request: Request) {
  try {
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "no_provider" }, { status: 500 });
    const audiences = await readFlagAudiences();
    if (audiences["iowork-tool"] === "off") return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const admin = createAdminClient();
    const device = await authenticateDevice(admin, request);
    if (!device) return NextResponse.json({ ok: false, code: "not_paired" }, { status: 401 });

    const body = (await request.json().catch(() => ({}))) as { commandId?: unknown; stepIndex?: unknown };
    if (typeof body.commandId !== "string") return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });

    const { data: command } = await admin
      .from("iowork_commands")
      .select("id, user_id, kind, args, status")
      .eq("id", body.commandId)
      .eq("device_id", device.id)
      .in("kind", ["make_file", "batch"])
      .maybeSingle();
    if (!command || command.status !== "running") return NextResponse.json({ ok: false, code: "not_running" }, { status: 409 });
    const stepIndex = typeof body.stepIndex === "number" && Number.isInteger(body.stepIndex) ? body.stepIndex : null;
    const stored = command.kind === "batch"
      ? (stepIndex !== null ? (command.args as { steps?: { kind?: unknown; args?: { task?: unknown; path?: unknown } }[] })?.steps?.[stepIndex] : undefined)
      : { kind: "make_file", args: command.args as { task?: unknown; path?: unknown } };
    const task = stored?.kind === "make_file" && typeof stored.args?.task === "string" ? stored.args.task : "";
    const kind: MakeKind | null = stored?.kind === "make_file" && typeof stored.args?.path === "string" ? makeKindOf(stored.args.path) : null;
    if (!task || !kind) return NextResponse.json({ ok: false, code: "not_running" }, { status: 409 });

    const { allowed } = await checkRateLimit({ scope: "iowork_device_make", identifier: command.id, maxAttempts: MAKES_PER_COMMAND, windowMinutes: 60 });
    if (!allowed) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });

    const { data: account } = await admin.auth.admin.getUserById(device.user_id);
    const user = account?.user;
    if (!user || !(await isFeatureOn("iowork-tool", user))) return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const daily = await checkDailyPlatformCap();
    if (!daily.allowed) return NextResponse.json({ ok: false, code: daily.code, retryAt: daily.retryAt }, { status: 429 });

    const isAdmin = isAdminEmail(user.email);
    const bypassCredits = isAdmin || (await hasActiveBetaBypass(user));
    if (bypassCredits) {
      const ceiling = await checkBypassCeiling(user.id, isAdmin, bypassCredits && !isAdmin);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "bypass_ceiling" }, { status: 429 });
    }

    const locale = resolveLanguage(task, "el");
    const how = MAKER[kind];
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const sheetSystem = buildSheetSystemPrompt(locale);
    const sheetMessage = buildSheetMessage(task, {}, null);
    const estimate =
      how.maker === "document"
        ? estimateForAction("documentGenerate", { model: DOCUMENT_MODEL, inputChars: docEstimateInputChars(task.length), planSlug: plan?.slug ?? null }, pricingConfig, plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined)
        : how.maker === "sheet"
          ? estimateForAction("sheetBuild", { model: SHEET_BUILD_MODEL, inputChars: sheetSystem.length + sheetMessage.length + 12_000, planSlug: plan?.slug ?? null }, pricingConfig, plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined)
          : estimateForAction("presentationGenerate", { model: PRESENTATION_MODEL, inputChars: deckEstimateInputChars(task.length, DECK_SLIDES), planSlug: plan?.slug ?? null }, pricingConfig, plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined);

    let reservationId = "";
    if (!bypassCredits && plan) {
      const check = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!check.ok) return NextResponse.json({ ok: false, code: "insufficient_credits", say: "Δεν φτάνουν τα credits για να φτιαχτεί αυτό το αρχείο." }, { status: 402 });
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, how.feature, { kind });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    let made: Made;
    try {
      made =
        how.maker === "document"
          ? await makeDocument(kind, task, locale, costs, user.id)
          : how.maker === "sheet"
            ? await makeSheet(kind, task, sheetSystem, sheetMessage, costs, user.id)
            : await makeDeck(task, locale, costs, user.id);
    } catch (err) {
      logApiError("/api/iowork/device/make", err, { stage: "make", kind });
      made = { ok: false, kind: "provider", detail: String(err) };
    }

    if (!made.ok && made.kind !== "unusable") {
      await releaseReservation(user.id, reservationId);
      logApiError("/api/iowork/device/make", new Error(made.detail), { kind });
      return NextResponse.json({ ok: false, code: "no_answer", say: "Το IONEXA δεν μπόρεσε να φτιάξει αυτό το αρχείο αυτή τη στιγμή — ξαναστείλ' το σε λίγο." }, { status: 502 });
    }
    await settleReservation({
      userId: user.id,
      reservationId,
      feature: how.feature,
      costs,
      plan,
      bypassCharge: bypassCredits,
      metadata: { via: "iowork_make", kind, outcome: made.ok ? "made" : "unusable", bytes: made.ok ? made.bytes.length : 0 },
    });
    if (!made.ok) return NextResponse.json({ ok: false, code: "unusable", say: "Η απάντηση δεν έβγαζε σωστό αρχείο — ξαναστείλ' το." }, { status: 502 });
    if (made.bytes.length > MAX_MADE_BYTES) return NextResponse.json({ ok: false, code: "too_big", say: "Το αρχείο βγήκε πολύ μεγάλο για να σταλεί στον υπολογιστή." }, { status: 413 });
    return NextResponse.json({ ok: true, kind, data: Buffer.from(made.bytes).toString("base64") });
  } catch (err) {
    logApiError("/api/iowork/device/make", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}

/** Word, PDF or a text report: the Documents writer, then the file. */
async function makeDocument(kind: MakeKind, task: string, locale: string, costs: CostAccumulator, userId: string): Promise<Made> {
  const out = await writeDocument({ description: task.slice(0, 4000), kind: "free", locale, costs, userId });
  if (!out.ok) return out;
  const { title, blocks } = out.value;
  if (kind === "docx") return { ok: true, bytes: renderDocx(title, blocks, locale) };
  if (kind === "pdf") {
    const element = React.createElement(PdfDocument, { title, subtitle: new Date().toISOString().slice(0, 10), blocks, locale });
    return { ok: true, bytes: await pdfBytes(element) };
  }
  return { ok: true, bytes: new TextEncoder().encode(blocksToMarkdown(title, blocks)) };
}

/** Excel with its formulas, or CSV: the Sheets maker, then the file. */
async function makeSheet(kind: MakeKind, task: string, system: string, message: string, costs: CostAccumulator, userId: string): Promise<Made> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: SHEET_BUILD_MODEL,
      maxTokens: SHEET_BUILD_MAX_TOKENS,
      system: [{ type: "text", text: system }],
      messages: [{ role: "user", content: message }],
      tools: [BUILD_SHEET_TOOL],
      toolChoice: { type: "tool", name: BUILD_SHEET_TOOL.name },
      requires: ["tool_calling"],
    },
    { userId },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const built = readBuild(outcome.toolCalls.find((c) => c.name === BUILD_SHEET_TOOL.name)?.input);
  if (!built || Object.keys(built.cells).length === 0) return { ok: false, kind: "unusable", detail: "no cells" };
  if (kind === "xlsx") return { ok: true, bytes: buildXlsx([{ name: "Sheet1", data: built.cells }]) };
  const rows = sheetRows(built.cells);
  // The one CSV exporter, which defuses every cell; a BOM so Excel reads Greek.
  const csv = "\uFEFF" + toCSV((rows[0] ?? []).map((v) => (v === null ? "" : String(v))), rows.slice(1));
  return { ok: true, bytes: new TextEncoder().encode(csv) };
}

/** PowerPoint: the Slides maker, then the file (no pictures: nothing to fetch on a computer's behalf). */
async function makeDeck(task: string, locale: string, costs: CostAccumulator, userId: string): Promise<Made> {
  const out = await generateDeck({ description: task.slice(0, 4000), slideCount: DECK_SLIDES, locale, imageSource: "none", costs, userId });
  if (!out.ok) return { ok: false, kind: out.kind === "aborted" ? "aborted" : out.kind === "provider" ? "provider" : "unusable", detail: out.detail };
  return { ok: true, bytes: new Uint8Array(await renderDeckPptx(out.deck, new Map())) };
}

/** A written document as Markdown text, for a .md or .txt report. */
function blocksToMarkdown(title: string, blocks: readonly PdfBlock[]): string {
  const text = (b: PdfBlock) => ("runs" in b ? b.runs.map((r) => r.text).join("") : "");
  const lines = [`# ${title}`, ""];
  for (const b of blocks) {
    if (b.kind === "heading") lines.push(`${"#".repeat(Math.min(b.level + 1, 4))} ${text(b)}`, "");
    else if (b.kind === "paragraph") lines.push(text(b), "");
    else if (b.kind === "listItem") lines.push(`${b.marker === "•" ? "-" : b.marker} ${text(b)}`);
    else lines.push("---", "");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
