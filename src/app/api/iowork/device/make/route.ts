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
import { EMAILS_MAKER, EMAILS_SYSTEM_PROMPT, IMAGE_SOURCE_KINDS, MAKER, WRITE_EMAILS_TOOL, keepListEmails, MAKE_SOURCES, MAX_MADE_BYTES, MAX_SOURCE_BYTES, makeKindOf, slidesAsked, sourceKindOf, taskWithSources, type MakeKind, type SourceKind } from "@/lib/iowork/make";
import { ExtractionError, extractText } from "@/lib/files/extract";
import { sniffFileType } from "@/lib/files/file-types";
import { writeDocument } from "@/lib/documents/write-call";
import { renderDocx } from "@/lib/documents/docx";
import { docEstimateInputChars } from "@/lib/documents/writer";
import { DOCUMENT_MODEL } from "@/lib/documents/writer-prompt";
import { PdfDocument } from "@/lib/pdf/document";
import { pdfBytes } from "@/lib/pdf/render";
import type { PdfBlock } from "@/lib/pdf/blocks";
import { BUILD_SHEET_TOOL, SHEET_BUILD_MAX_TOKENS, SHEET_BUILD_MODEL, WORKBOOK_MAX_TOKENS, WORKBOOK_TOOL, buildSheetMessage, buildSheetSystemPrompt, buildWorkbookSystemPrompt, readBuild, readWorkbook } from "@/lib/sheets/build";
import { buildXlsx, sheetRows } from "@/lib/sheets/xlsx";
import { toCSV } from "@/lib/download/table-csv";
import { generateDeck } from "@/lib/presentations/generate";
import { renderDeckPptx } from "@/lib/presentations/pptx";
import { deckEstimateInputChars } from "@/lib/presentations/deck";
import { PRESENTATION_MODEL } from "@/lib/presentations/prompt";
import sharp from "sharp";
import { DRAW_SVG_TOOL, GRAPHIC_SYSTEM_PROMPT, plainSvg } from "@/lib/iowork/svg";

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

/** The model that writes personal emails to a list. */
const EMAILS_MODEL = "claude-sonnet-4-6";

/** The model that draws a logo or graphic as SVG. */
const GRAPHIC_MODEL = "claude-sonnet-4-6";
/** A .png of a drawing: this wide, in pixels (sharp renders the SVG). */
const GRAPHIC_PNG_WIDTH = 2048;

/** The model that reads a picture among the sources (a photo, a scan). */
const READ_IMAGE_MODEL = "claude-sonnet-4-6";
/** A file's words, or why it could not be read — said to the person. */
type Read = { ok: true; name: string; text: string } | { ok: false; say: string };

export async function POST(request: Request) {
  try {
    if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "no_provider" }, { status: 500 });
    const audiences = await readFlagAudiences();
    if (audiences["iowork-tool"] === "off") return NextResponse.json({ ok: false, code: "not_enabled" }, { status: 403 });

    const admin = createAdminClient();
    const device = await authenticateDevice(admin, request);
    if (!device) return NextResponse.json({ ok: false, code: "not_paired" }, { status: 401 });

    const body = (await request.json().catch(() => ({}))) as { commandId?: unknown; stepIndex?: unknown; sources?: unknown };
    if (typeof body.commandId !== "string") return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });

    const { data: command } = await admin
      .from("iowork_commands")
      .select("id, user_id, kind, args, status")
      .eq("id", body.commandId)
      .eq("device_id", device.id)
      .in("kind", ["make_file", "email_many", "batch"])
      .maybeSingle();
    if (!command || command.status !== "running") return NextResponse.json({ ok: false, code: "not_running" }, { status: 409 });
    const stepIndex = typeof body.stepIndex === "number" && Number.isInteger(body.stepIndex) ? body.stepIndex : null;
    const stored = command.kind === "batch"
      ? (stepIndex !== null ? (command.args as { steps?: { kind?: unknown; args?: { task?: unknown; path?: unknown; sources?: unknown } }[] })?.steps?.[stepIndex] : undefined)
      : { kind: "make_file", args: command.args as { task?: unknown; path?: unknown; sources?: unknown } };
    // An email_many step (2026-12-18) is made here too: its sources are the
    // person's list, and it comes back as emails, not a file.
    const many = stored?.kind === "email_many";
    const task = (stored?.kind === "make_file" || many) && typeof stored?.args?.task === "string" ? stored.args.task : "";
    const kind: MakeKind | null = stored?.kind === "make_file" && typeof stored.args?.path === "string" ? makeKindOf(stored.args.path) : null;
    if (!task || (!kind && !many)) return NextResponse.json({ ok: false, code: "not_running" }, { status: 409 });
    // The files it is made from: ONLY those named in the step the person
    // confirmed — a name the computer adds is refused, a named one it did
    // not send is refused — and never more than the computer may send.
    const named = Array.isArray(stored?.args?.sources) ? (stored.args.sources as unknown[]).filter((f): f is string => typeof f === "string").slice(0, MAKE_SOURCES) : [];
    const sent = Array.isArray(body.sources) ? (body.sources as { name?: unknown; data?: unknown }[]) : [];
    if (sent.length !== named.length || sent.some((f) => typeof f?.name !== "string" || typeof f.data !== "string" || !named.includes(f.name))) {
      return NextResponse.json({ ok: false, code: "bad_request", say: "Τα αρχεία που στάλθηκαν δεν είναι αυτά που επιβεβαίωσες." }, { status: 400 });
    }
    const files = sent.map((f) => ({ name: String(f.name), bytes: Buffer.from(String(f.data), "base64") }));
    if (files.reduce((n, f) => n + f.bytes.length, 0) > MAX_SOURCE_BYTES) {
      return NextResponse.json({ ok: false, code: "too_big", say: "Τα αρχεία μαζί ξεπερνούν τα 3 MB." }, { status: 413 });
    }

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
    const slides = slidesAsked(task);
    // Words of the sources, approximated before reading them (3 MB of a
    // .docx is far fewer words; the cap in taskWithSources is the ceiling).
    const sourceChars = files.length ? 60_000 : 0;
    const how = many || !kind ? EMAILS_MAKER : MAKER[kind];
    const plan = await resolveEffectivePlan(user);
    const pricingConfig = resolvePricingConfig();
    const sheetSystem = kind === "xlsx" ? buildWorkbookSystemPrompt(locale) : buildSheetSystemPrompt(locale);
    const sheetMessageEstimate = buildSheetMessage(task, {}, null).length + sourceChars;
    const estimate =
      how.maker === "emails"
        ? estimateForAction("ioworkEmails", { model: EMAILS_MODEL, inputChars: EMAILS_SYSTEM_PROMPT.length + task.length + sourceChars, planSlug: plan?.slug ?? null }, pricingConfig, plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined)
        : how.maker === "document"
        ? estimateForAction("documentGenerate", { model: DOCUMENT_MODEL, inputChars: docEstimateInputChars(task.length + sourceChars), planSlug: plan?.slug ?? null }, pricingConfig, plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined)
        : how.maker === "sheet"
          ? estimateForAction("sheetBuild", { model: SHEET_BUILD_MODEL, inputChars: sheetSystem.length + sheetMessageEstimate + 12_000, planSlug: plan?.slug ?? null }, pricingConfig, plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined)
          : how.maker === "graphic"
            ? estimateForAction("ioworkGraphic", { model: GRAPHIC_MODEL, inputChars: GRAPHIC_SYSTEM_PROMPT.length + task.length + sourceChars, planSlug: plan?.slug ?? null }, pricingConfig, plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined)
          : estimateForAction("presentationGenerate", { model: PRESENTATION_MODEL, inputChars: deckEstimateInputChars(task.length + sourceChars, slides), planSlug: plan?.slug ?? null }, pricingConfig, plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined);

    let reservationId = "";
    if (!bypassCredits && plan) {
      const check = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!check.ok) return NextResponse.json({ ok: false, code: "insufficient_credits", say: "Δεν φτάνουν τα credits για να φτιαχτεί αυτό το αρχείο." }, { status: 402 });
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, how.feature, { kind: kind ?? "emails" });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    let made: Made;
    try {
      const read: Read[] = [];
      for (const f of files) read.push(await readSource(f.name, f.bytes, costs, user.id));
      const unread = read.find((r): r is { ok: false; say: string } => !r.ok);
      if (unread) {
        await settleReservation({ userId: user.id, reservationId, feature: how.feature, costs, plan, bypassCharge: bypassCredits, metadata: { via: "iowork_make", kind: kind ?? "emails", outcome: "unreadable_source", bytes: 0 } });
        return NextResponse.json({ ok: false, code: "unreadable", say: unread.say }, { status: 422 });
      }
      const texts = read.filter((r): r is { ok: true; name: string; text: string } => r.ok);
      const full = taskWithSources(task, texts);
      if (many || !kind) {
        const out = await makeEmails(full, texts.map((t) => t.text).join("\n"), costs, user.id);
        if (!out.ok && out.kind !== "unusable") {
          await releaseReservation(user.id, reservationId);
          logApiError("/api/iowork/device/make", new Error(out.detail), { kind: "emails" });
          return NextResponse.json({ ok: false, code: "no_answer", say: "Το IONEXA δεν μπόρεσε να γράψει τα email αυτή τη στιγμή — ξαναστείλ' το σε λίγο." }, { status: 502 });
        }
        await settleReservation({ userId: user.id, reservationId, feature: how.feature, costs, plan, bypassCharge: bypassCredits, metadata: { via: "iowork_make", kind: "emails", outcome: out.ok ? "made" : "unusable", emails: out.ok ? out.emails.length : 0 } });
        if (!out.ok) return NextResponse.json({ ok: false, code: "unusable", say: "Δεν βρέθηκαν διευθύνσεις email στο αρχείο — βάλε μια στήλη με τα email και ξαναστείλ' το." }, { status: 422 });
        return NextResponse.json({ ok: true, kind: "emails", emails: out.emails });
      }
      made =
        how.maker === "document"
          ? await makeDocument(kind, full, locale, costs, user.id)
          : how.maker === "sheet"
            ? await makeSheet(kind, sheetSystem, buildSheetMessage(full, {}, null), costs, user.id)
            : how.maker === "graphic"
              ? await makeGraphic(kind, full, costs, user.id)
              : await makeDeck(full, slides, locale, costs, user.id);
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
  const out = await writeDocument({ description: task, kind: "free", locale, costs, userId });
  if (!out.ok) return out;
  const { title, blocks } = out.value;
  if (kind === "docx") return { ok: true, bytes: renderDocx(title, blocks, locale) };
  if (kind === "pdf") {
    const element = React.createElement(PdfDocument, { title, subtitle: new Date().toISOString().slice(0, 10), blocks, locale });
    return { ok: true, bytes: await pdfBytes(element) };
  }
  return { ok: true, bytes: new TextEncoder().encode(blocksToMarkdown(title, blocks)) };
}

/**
 * Excel or CSV: the Sheets maker, then the file. An .xlsx is a whole
 * workbook (sheets, a pivot-style summary in formulas, real charts —
 * lib/sheets/build.ts WORKBOOK_TOOL, lib/sheets/xlsx.ts); a .csv is one table.
 */
async function makeSheet(kind: MakeKind, system: string, message: string, costs: CostAccumulator, userId: string): Promise<Made> {
  const book = kind === "xlsx";
  const tool = book ? WORKBOOK_TOOL : BUILD_SHEET_TOOL;
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: SHEET_BUILD_MODEL,
      maxTokens: book ? WORKBOOK_MAX_TOKENS : SHEET_BUILD_MAX_TOKENS,
      system: [{ type: "text", text: system }],
      messages: [{ role: "user", content: message }],
      tools: [tool],
      toolChoice: { type: "tool", name: tool.name },
      requires: ["tool_calling"],
    },
    { userId },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const input = outcome.toolCalls.find((c) => c.name === tool.name)?.input;
  if (book) {
    const wb = readWorkbook(input);
    if (!wb) return { ok: false, kind: "unusable", detail: "no sheet" };
    // The model's own tab names: its formulas and charts refer to them.
    const sheets = wb.sheets.map((s) => ({ name: s.name, data: s.data, charts: wb.charts.filter((c) => c.sheet.toLowerCase() === s.name.toLowerCase()) }));
    return { ok: true, bytes: buildXlsx(sheets) };
  }
  const built = readBuild(input);
  if (!built || Object.keys(built.cells).length === 0) return { ok: false, kind: "unusable", detail: "no cells" };
  const rows = sheetRows(built.cells);
  // The one CSV exporter, which defuses every cell; a BOM so Excel reads Greek.
  const csv = "\uFEFF" + toCSV((rows[0] ?? []).map((v) => (v === null ? "" : String(v))), rows.slice(1));
  return { ok: true, bytes: new TextEncoder().encode(csv) };
}

/** PowerPoint: the Slides maker, then the file (no pictures: nothing to fetch on a computer's behalf). */
async function makeDeck(task: string, slides: number, locale: string, costs: CostAccumulator, userId: string): Promise<Made> {
  const out = await generateDeck({ description: task, slideCount: slides, locale, imageSource: "none", costs, userId });
  if (!out.ok) return { ok: false, kind: out.kind === "aborted" ? "aborted" : out.kind === "provider" ? "provider" : "unusable", detail: out.detail };
  return { ok: true, bytes: new Uint8Array(await renderDeckPptx(out.deck, new Map())) };
}

/**
 * One source file's words. A document is read by lib/files/extract.ts —
 * the same reader as Files, which runs nothing inside it. A picture (a
 * photo of a receipt, a scanned page saved as an image) is read by the
 * model's eyes and written out as text, charged with the rest. A scanned
 * PDF has no words to extract: the person is told to save its pages as
 * pictures, which IOWork then reads.
 */
async function readSource(name: string, bytes: Buffer, costs: CostAccumulator, userId: string): Promise<Read> {
  const short = name.split("/").pop() ?? name;
  const kind: SourceKind | null = sourceKindOf(name);
  if (!kind) return { ok: false, say: `«${short}»: αυτό το είδος αρχείου δεν διαβάζεται.` };
  if (IMAGE_SOURCE_KINDS.includes(kind)) {
    const media = bytes[0] === 0x89 && bytes[1] === 0x50 ? "image/png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.subarray(8, 12).toString("latin1") === "WEBP" ? "image/webp" : null;
    if (!media) return { ok: false, say: `«${short}»: δεν είναι εικόνα PNG, JPEG ή WEBP.` };
    const outcome = await runCompletion(
      {
        purpose: "create",
        model: READ_IMAGE_MODEL,
        maxTokens: 8000,
        system: [{ type: "text", text: "Write out ALL the text in this picture exactly as it is, in its own language — every line, number, date, name and total — keeping tables as rows with columns separated by ' | '. Then, after a line '---', one sentence on what the picture is. Nothing else." }],
        messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: media, data: bytes.toString("base64") } }, { type: "text", text: `The picture «${short}».` }] }],
        requires: ["vision"],
      },
      { userId },
    );
    if (!outcome.ok) return { ok: false, say: `«${short}»: η εικόνα δεν διαβάστηκε αυτή τη στιγμή — ξαναστείλ' το σε λίγο.` };
    costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
    return { ok: true, name: short, text: outcome.text.trim() };
  }
  const fileKind = sniffFileType(new Uint8Array(bytes), short);
  if (!fileKind || fileKind === "other") return { ok: false, say: `«${short}»: το περιεχόμενο δεν μοιάζει με ${kind.toUpperCase()}.` };
  try {
    const out = extractText(bytes, fileKind);
    return { ok: true, name: short, text: out.pages.map((p) => `[${p.label}]\n${p.text}`).join("\n\n") };
  } catch (err) {
    const why = err instanceof ExtractionError ? err.message : "";
    if (/no text layer/.test(why)) return { ok: false, say: `«${short}»: είναι σαρωμένο PDF χωρίς κείμενο. Αποθήκευσε τις σελίδες του ως εικόνες (Προεπισκόπηση → Εξαγωγή → PNG) και ζήτα το ξανά από τις εικόνες.` };
    return { ok: false, say: `«${short}»: δεν διαβάστηκε (${why || "άγνωστο σφάλμα"}).` };
  }
}

/**
 * A logo, poster, banner, diagram or storyboard: drawn as SVG by one
 * forced-tool call, kept only if it is one plain picture
 * (lib/iowork/svg.ts plainSvg — nothing that runs or reaches out), and for
 * a .png rendered by sharp at GRAPHIC_PNG_WIDTH on a transparent ground.
 */
async function makeGraphic(kind: MakeKind, task: string, costs: CostAccumulator, userId: string): Promise<Made> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: GRAPHIC_MODEL,
      maxTokens: 16000,
      system: [{ type: "text", text: GRAPHIC_SYSTEM_PROMPT }],
      messages: [{ role: "user", content: task }],
      tools: [DRAW_SVG_TOOL],
      toolChoice: { type: "tool", name: DRAW_SVG_TOOL.name },
      requires: ["tool_calling"],
    },
    { userId },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const input = outcome.toolCalls.find((c) => c.name === DRAW_SVG_TOOL.name)?.input as { svg?: unknown } | undefined;
  const svg = typeof input?.svg === "string" ? plainSvg(input.svg) : null;
  if (!svg) return { ok: false, kind: "unusable", detail: "not one plain svg" };
  if (kind === "svg") return { ok: true, bytes: new TextEncoder().encode(svg) };
  try {
    const png = await sharp(new TextEncoder().encode(svg), { density: 300, limitInputPixels: 100_000_000 }).resize({ width: GRAPHIC_PNG_WIDTH, withoutEnlargement: false }).png().toBuffer();
    return { ok: true, bytes: new Uint8Array(png) };
  } catch (err) {
    return { ok: false, kind: "unusable", detail: `png: ${String(err)}` };
  }
}

/**
 * Personal emails to the person's list: one forced-tool call, then only
 * emails whose address is a plain one AND appears in the list's own words
 * (never one the model made up), each once, at most MAX_LIST_EMAILS.
 */
async function makeEmails(task: string, listText: string, costs: CostAccumulator, userId: string): Promise<{ ok: true; emails: { to: string; subject: string; body: string }[] } | { ok: false; kind: "aborted" | "provider" | "unusable"; detail: string }> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: EMAILS_MODEL,
      maxTokens: 16000,
      system: [{ type: "text", text: EMAILS_SYSTEM_PROMPT }],
      messages: [{ role: "user", content: task }],
      tools: [WRITE_EMAILS_TOOL],
      toolChoice: { type: "tool", name: WRITE_EMAILS_TOOL.name },
      requires: ["tool_calling"],
    },
    { userId },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const input = outcome.toolCalls.find((c) => c.name === WRITE_EMAILS_TOOL.name)?.input as { emails?: unknown } | undefined;
  const emails = keepListEmails(input?.emails, listText);
  return emails.length ? { ok: true, emails } : { ok: false, kind: "unusable", detail: "no address from the list" };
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
