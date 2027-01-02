import { NextResponse } from "next/server";
import { anyProviderConfigured } from "@/lib/ai/providers/registry";
import { createClient } from "@/lib/supabase/server";
import { logApiError } from "@/lib/log-error";
import { hasActiveBetaBypass } from "@/lib/beta";
import { checkBypassCeiling } from "@/lib/billing/bypass-ceiling";
import { checkAiCallAllowed, fingerprintRequest, recordAiCallForDailySpend } from "@/lib/ai-circuit-breaker";
import { getPurchasedPackCreditPriceEur, hasEnoughCredits, insufficientCreditsMessage } from "@/lib/billing/credits";
import { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/billing/reservations";
import { resolveLanguage } from "@/lib/text/resolve-language";
import { businessBlock } from "@/lib/business/store";
import { memoryPromptFor } from "@/lib/memory/store";
import { memoryActiveFor } from "@/lib/memory/memory-policy";
import { htmlToBlocks } from "@/lib/pdf/blocks";
import {
  MAX_DOC_INSTRUCTION_CHARS,
  MIN_DOC_INSTRUCTION_CHARS,
  blockText,
  blocksToHtml,
  docEditEstimateInputChars,
  keepAroundSection,
  keepOnlyBlock,
  readBlockIndex,
  readSection,
} from "@/lib/documents/writer";
import { DOCUMENT_MODEL } from "@/lib/documents/writer-prompt";
import { rewriteBlock, rewriteDocument, rewriteSection } from "@/lib/documents/write-call";
import { isFeatureOn } from "@/lib/flags/flags";
import { createAdminClient } from "@/lib/supabase/admin";
import { keepVersion } from "@/lib/work/versions";
import { commonDocument, putAround } from "@/lib/team/together-store";
import { writerGate } from "@/lib/documents/writer-access";
import { workSignal } from "@/lib/work/stop";

export const dynamic = "force-dynamic";
export const maxDuration = 120; // @function-limit 120

/**
 * A DOCUMENT CHANGED WITH WORDS (MASTER 16, package 14: «αλλάζω μία
 * παράγραφο με λόγια»), behind the switch "document-writer".
 *
 * With `blockIndex`, ONE block changes: the model is shown the whole
 * document and returns only that block's new text (rewrite_block), and the
 * document saved is every other block exactly as it was read
 * (keepOnlyBlock). With `from` and `to` (the page of the switch
 * "document-stage"), those blocks change and the rest is kept the same way
 * (keepAroundSection). With neither, the whole document is rewritten. What it
 * was before is kept as a version (src/lib/work/versions.ts).
 *
 * Any document of the person's own: one the writer made, or one typed in
 * the editor — both are read the same way, from the editor's HTML
 * (lib/pdf/blocks.ts htmlToBlocks), by id AND owner.
 */
export async function POST(request: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  // NOT "is the Anthropic key set" any more: the call below goes through
  // the router, which can be served by any configured provider
  // (lib/ai/providers/registry.ts). Still refused before the hold.
  if (!anyProviderConfigured(process.env)) return NextResponse.json({ ok: false, code: "not_configured" }, { status: 503 });

  let instruction = "";
  let blockIndex: unknown;
  let sectionFrom: unknown;
  let sectionTo: unknown;
  try {
    const body = await request.json();
    instruction = typeof body?.instruction === "string" ? body.instruction.trim() : "";
    blockIndex = body?.blockIndex;
    sectionFrom = body?.from;
    sectionTo = body?.to;
  } catch {
    return NextResponse.json({ ok: false, code: "invalid_body" }, { status: 400 });
  }
  if (instruction.length < MIN_DOC_INSTRUCTION_CHARS) return NextResponse.json({ ok: false, code: "too_short", limit: MIN_DOC_INSTRUCTION_CHARS }, { status: 400 });
  if (instruction.length > MAX_DOC_INSTRUCTION_CHARS) return NextResponse.json({ ok: false, code: "too_long", limit: MAX_DOC_INSTRUCTION_CHARS }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, code: "not_signed_in" }, { status: 401 });
  // A Stop, told apart from a closed page (src/lib/work/stop.ts).
  const work = await workSignal(request, user);

  const gate = await writerGate(user);
  if (!gate.ok) return NextResponse.json({ ok: false, code: gate.code }, { status: 403 });

  const { data: row, error: readError } = await supabase
    .from("user_documents")
    .select("id, title, content")
    .eq("id", params.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (readError) {
    logApiError("/api/documents/[id]/edit", readError, { stage: "read" });
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
  if (!row) return NextResponse.json({ ok: false, code: "not_found" }, { status: 404 });

  const content = (row.content ?? {}) as { html?: unknown; locale?: unknown; source?: unknown; kind?: unknown };
  const stored = htmlToBlocks(typeof content.html === "string" ? content.html : "");
  if (stored.length === 0) return NextResponse.json({ ok: false, code: "empty" }, { status: 409 });
  const box = readBlockIndex(blockIndex, stored.length);
  // ONE SECTION, on the page of the switch "document-stage": a heading and what is under it, a table among it.
  const page = await isFeatureOn("document-stage", user);
  const section = page ? readSection(sectionFrom, sectionTo, stored.length) : null;
  if (section === "bad") return NextResponse.json({ ok: false, code: "bad_block" }, { status: 400 });
  if (box === "bad" || (box !== null && !("runs" in stored[box]))) return NextResponse.json({ ok: false, code: "bad_block" }, { status: 400 });
  const title = String(row.title ?? "");
  // THE DOCUMENT'S OWN LANGUAGE, not the instruction's: "shorter", typed in
  // English about a Greek letter, is a shorter Greek letter.
  const locale = typeof content.locale === "string" && content.locale ? content.locale : resolveLanguage(stored.map(blockText).join(" "), "en");

  try {
    const breaker = await checkAiCallAllowed(user.id, "document_edit", fingerprintRequest(params.id, instruction, box ?? (section ? `${section.from}-${section.to}` : null)));
    if (!breaker.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    const isBeta = await hasActiveBetaBypass(user);
    const bypass = gate.isAdmin || isBeta;
    if (bypass) {
      const ceiling = await checkBypassCeiling(user.id, gate.isAdmin, isBeta);
      if (!ceiling.allowed) return NextResponse.json({ ok: false, code: "rate_limited" }, { status: 429 });
    }

    const plan = gate.plan;
    const pricingConfig = resolvePricingConfig();
    const estimate = estimateForAction(
      box === null ? "documentEdit" : "documentBlockEdit",
      { model: DOCUMENT_MODEL, inputChars: docEditEstimateInputChars(stored, instruction.length), planSlug: plan?.slug ?? null },
      pricingConfig,
      plan ? effectiveCreditPriceEurForAccount(plan, await getPurchasedPackCreditPriceEur(user.id), pricingConfig) : undefined
    );
    let reservationId = "";
    if (!bypass && plan) {
      const enough = await hasEnoughCredits(user.id, estimate.reserveCredits, plan);
      if (!enough.ok) {
        return NextResponse.json({ ok: false, code: "insufficient_credits", detail: insufficientCreditsMessage(enough.remaining, estimate.reserveCredits) }, { status: 402 });
      }
      const reservation = await reserveCredits(user.id, estimate.reserveCredits, "document_edit", { documentId: params.id, block: box, instructionChars: instruction.length });
      if (!reservation.ok) return NextResponse.json({ ok: false, code: "insufficient_credits" }, { status: 402 });
      reservationId = reservation.reservationId;
    }

    const costs = new CostAccumulator();
    void recordAiCallForDailySpend(estimate.estimatedCredits);
    // WHAT THE PERSON TOLD CHAT, read and never written: the writer
    // records nothing in memory, so it follows Chat's own switch on
    // /dashboard/ai-memory (a surface of its own would need a value the
    // database's chat_memory_surface_check does not allow).
    // What they wrote on «Η επιχείρησή μου» is not memory: it is there whether or not memory is on (lib/business/store.ts).
    const memoryBlock = (memoryActiveFor({ surface: "chat", user, planLimit: plan?.capabilities.chatMemoryLimit ?? 0 })
      ? await memoryPromptFor(supabase, user.id, plan?.capabilities.chatMemoryLimit ?? 0, { user, surface: "document" })
      : "") + (await businessBlock(supabase, user.id));

    let nextTitle = title;
    let next: ReturnType<typeof keepOnlyBlock> = null;
    let failure: { kind: "aborted" | "provider" | "unusable"; detail: string } | null = null;
    if (box !== null) {
      const out = await rewriteBlock({ title, blocks: stored, index: box, instruction, locale, memoryBlock, costs, userId: user.id, signal: work });
      if (out.ok) {
        next = keepOnlyBlock(stored, box, out.value);
        if (!next) failure = { kind: "unusable", detail: "the rewritten block could not take its place" };
      } else failure = out;
    } else if (section) {
      const out = await rewriteSection({ title, blocks: stored, ...section, instruction, locale, memoryBlock, costs, userId: user.id, signal: work });
      if (out.ok) {
        next = keepAroundSection(stored, section.from, section.to, out.value);
        if (!next) failure = { kind: "unusable", detail: "the rewritten section could not take its place" };
      } else failure = out;
    } else {
      const out = await rewriteDocument({ title, blocks: stored, instruction, locale, page, memoryBlock, costs, userId: user.id, signal: work });
      if (out.ok) {
        next = out.value.blocks;
        nextTitle = out.value.title;
      } else failure = out;
    }

    if (failure && (failure.kind === "aborted" || failure.kind === "provider")) {
      await releaseReservation(user.id, reservationId);
      if (failure.kind === "aborted") return NextResponse.json({ ok: false, code: "stopped" }, { status: 499 });
      logApiError("/api/documents/[id]/edit", new Error(failure.detail), { kind: failure.kind });
      return NextResponse.json({ ok: false, code: "ai_unavailable" }, { status: 503 });
    }
    if (!next) {
      // An answer that is not a change: paid for, and the document left as it was.
      logApiError("/api/documents/[id]/edit", new Error(failure?.detail), { kind: "unusable" });
      const settlement = await settleReservation({ userId: user.id, reservationId, feature: "document_edit", costs, plan, bypassCharge: bypass, metadata: { documentId: params.id, block: box, outcome: "unusable" } });
      return NextResponse.json({ ok: false, code: "unusable", creditsCharged: settlement.creditsCharged }, { status: 502 });
    }

    const settlement = await settleReservation({
      userId: user.id,
      reservationId,
      feature: "document_edit",
      costs,
      plan,
      bypassCharge: bypass,
      metadata: { documentId: params.id, block: box, blocksBefore: stored.length, blocks: next.length, locale },
    });
    await keepVersion(supabase, { userId: user.id, tool: "document", itemId: params.id, title, content, note: instruction });
    // Their team writes it too (docs/QUEUE.md CO51.1): whatever it became while the model was writing stays, and this goes in around it.
    const common = await commonDocument(createAdminClient, user, params.id);
    if (common) {
      const put = await putAround(createAdminClient(), { item: common, user, was: typeof content.html === "string" ? content.html : "", made: blocksToHtml(next), title: nextTitle });
      if (!put) return NextResponse.json({ ok: false, code: "not_saved", creditsCharged: settlement.creditsCharged }, { status: 500 });
      return NextResponse.json({ ok: true, id: params.id, title: put.title, blocks: htmlToBlocks(put.html), html: put.html, locale, creditsCharged: settlement.creditsCharged });
    }
    const { error: saveError } = await supabase
      .from("user_documents")
      .update({ title: nextTitle, content: { ...content, html: blocksToHtml(next), locale }, updated_at: new Date().toISOString() })
      .eq("id", params.id)
      .eq("user_id", user.id);
    if (saveError) {
      // SAID, NOT SWALLOWED: the document on screen is the stored one.
      logApiError("/api/documents/[id]/edit", saveError, { stage: "save" });
      return NextResponse.json({ ok: false, code: "not_saved", creditsCharged: settlement.creditsCharged }, { status: 500 });
    }
    return NextResponse.json({ ok: true, id: params.id, title: nextTitle, blocks: next, html: blocksToHtml(next), locale, creditsCharged: settlement.creditsCharged });
  } catch (err) {
    logApiError("/api/documents/[id]/edit", err);
    return NextResponse.json({ ok: false, code: "failed" }, { status: 500 });
  }
}
