import sharp from "sharp";
import { runCompletion } from "@/lib/ai/providers/complete";
import type { CostAccumulator } from "@/lib/billing/cost-accumulator";
import { DRAW_SVG_TOOL, GRAPHIC_SYSTEM_PROMPT, plainSvg } from "@/lib/iowork/svg";
import type { ImageAspect } from "@/lib/images/image-studio";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import type { Plan } from "@/lib/billing/plans";

/**
 * A DESIGN IN THE IMAGE TOOL, WITHOUT AN IMAGE KEY (2026-12-19, the owner's
 * list of 510: «λογότυπα, αφίσες, εξώφυλλα, infographics, γραφιστικά,
 * thumbnails, κατόψεις, τεχνικά σχέδια, vector» — 99–104, 277, 322, 326,
 * 469, 470). The model draws each design as SVG (the same draw_svg call and
 * the same safety check as IOWork's made graphics, lib/iowork/svg.ts); the
 * picture shown is that SVG rendered to PNG by sharp, and the "largest
 * size" download is the SVG itself — a vector, sharp at any size.
 *
 * Used by api/images/design (two designs from one description) and by
 * api/images/[id]/edit for a design row (the stored SVG redrawn with the
 * person's words), so a design is changed like a photo is.
 */

export const DESIGN_MODEL = "claude-sonnet-4-6";
/** Designs made per description: two directions, side by side. */
export const DESIGN_VARIANTS = 2;
/** The billing feature and estimate a design is charged under. */
export const DESIGN_FEATURE = "image_design";
/** The PNG shown and downloaded: this wide, in pixels. */
export const DESIGN_PNG_WIDTH = 2048;

/** The canvas for each aspect, as the SVG's viewBox. */
const CANVAS: Record<ImageAspect, string> = {
  "1:1": "0 0 1024 1024",
  "4:5": "0 0 1080 1350",
  "16:9": "0 0 1920 1080",
  "9:16": "0 0 1080 1920",
};

/** The two directions of one description. */
const DIRECTIONS = [
  "Direction A: bold and simple — strong shapes, generous space, one striking accent colour.",
  "Direction B: refined and detailed — a more elaborate composition, a richer palette, careful typography.",
];

export function designPrompt(description: string, index: number, aspect: ImageAspect): string {
  return [
    description,
    "",
    `Canvas: viewBox="${CANVAS[aspect]}" (keep everything inside it).`,
    DIRECTIONS[index % DIRECTIONS.length],
  ].join("\n");
}

export function redrawPrompt(previousSvg: string, instruction: string): string {
  return [
    "Here is a design you drew earlier, as SVG:",
    previousSvg,
    "",
    `Change it as the person asks, keeping everything else as it is (same canvas, palette and layout unless the change is about them): ${instruction}`,
  ].join("\n");
}

export type Drawn = { ok: true; svg: string; png: Buffer } | { ok: false; kind: "aborted" | "provider" | "unusable"; detail: string };

/** One design: drawn, checked plain, rendered. Its cost is recorded on `costs`. */
export async function drawDesign(prompt: string, costs: CostAccumulator, userId: string, signal?: AbortSignal): Promise<Drawn> {
  const outcome = await runCompletion(
    {
      purpose: "create",
      model: DESIGN_MODEL,
      maxTokens: 16000,
      system: [{ type: "text", text: GRAPHIC_SYSTEM_PROMPT }],
      messages: [{ role: "user", content: prompt }],
      tools: [DRAW_SVG_TOOL],
      toolChoice: { type: "tool", name: DRAW_SVG_TOOL.name },
      requires: ["tool_calling"],
    },
    { userId, signal },
  );
  if (!outcome.ok) return { ok: false, kind: outcome.kind === "aborted" ? "aborted" : "provider", detail: `${outcome.kind}: ${outcome.detail}` };
  costs.record("generation", outcome.usage, outcome.reportedModel || outcome.model);
  const input = outcome.toolCalls.find((c) => c.name === DRAW_SVG_TOOL.name)?.input as { svg?: unknown } | undefined;
  const svg = typeof input?.svg === "string" ? plainSvg(input.svg) : null;
  if (!svg) return { ok: false, kind: "unusable", detail: "not one plain svg" };
  try {
    const png = await sharp(new TextEncoder().encode(svg), { density: 300, limitInputPixels: 100_000_000 }).resize({ width: DESIGN_PNG_WIDTH }).png().toBuffer();
    return { ok: true, svg, png };
  } catch (err) {
    return { ok: false, kind: "unusable", detail: `png: ${String(err)}` };
  }
}

/** A stored design's picture paths: the PNG shown and the SVG downloaded. */
export function designPaths(userId: string, imageId: string, name: string): { png: string; svg: string } {
  return { png: `${userId}/${imageId}/${name}.png`, svg: `${userId}/${imageId}/${name}-full.svg` };
}

/** A variant is a design when its full file is the SVG it was drawn as. */
export function isDesign(variant: { fullPath: string | null }): boolean {
  return !!variant.fullPath && variant.fullPath.endsWith(".svg");
}

/**
 * The credits ONE design is held at, for this account: the imageDesign
 * estimate (lib/billing/estimate.ts) over the drawing prompt. Two designs
 * hold twice this (api/images/design); a change holds it once
 * (api/images/[id]/edit). The screen quotes the same numbers.
 */
export async function designCredits(plan: Plan | null, packPriceEur: number | null, descriptionChars = 400): Promise<number> {
  const pricing = await resolvePricingConfig();
  return estimateForAction(
    "imageDesign",
    { model: DESIGN_MODEL, inputChars: GRAPHIC_SYSTEM_PROMPT.length + descriptionChars + 200, planSlug: plan?.slug ?? null },
    pricing,
    plan ? effectiveCreditPriceEurForAccount(plan, packPriceEur, pricing) : undefined,
  ).reserveCredits;
}
