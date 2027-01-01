import "server-only";
import type { User } from "@supabase/supabase-js";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { getPurchasedPackCreditPriceEur, resolveEffectivePlan } from "@/lib/billing/credits";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import { estimateForAction } from "@/lib/billing/estimate";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { isFeatureOn } from "@/lib/flags/flags";
import { ALL_TOOLS } from "@/lib/nav/all-tools";
import { MY_STUFF_MAX_CONTEXT_CHARS, MY_STUFF_MODEL, buildMyStuffPrompt } from "@/lib/my-stuff/ask-context";
import { SEND_TARGETS, type SendTarget } from "@/lib/my-stuff/send";

/**
 * What the approved screen of My Stuff needs besides the list: about what a question costs
 * this person, and which tools «Send to…» may offer them. A tool that says «Coming soon» to
 * somebody is not offered to them here either.
 */
async function isOpen(name: SendTarget["id"] | "video", user: User): Promise<boolean> {
  const tool = ALL_TOOLS.find((x) => x.name === name);
  return tool?.ready === true && (!tool.switch || (await isFeatureOn(tool.switch, user)));
}

/** A question of ordinary length, over as much of their own things as is ever read for one (ask-context.ts). */
async function priceOf(user: User): Promise<number | null> {
  if (isAdminEmail(user.email)) return null;
  const [plan, pack] = await Promise.all([resolveEffectivePlan(user), getPurchasedPackCreditPriceEur(user.id)]);
  const config = resolvePricingConfig(), prompt = buildMyStuffPrompt("?".repeat(80), "");
  const inputChars = (prompt.ok ? prompt.system.length : 0) + MY_STUFF_MAX_CONTEXT_CHARS + 80;
  return estimateForAction("myStuffAsk", { model: MY_STUFF_MODEL, inputChars, planSlug: plan?.slug ?? null }, config, plan ? effectiveCreditPriceEurForAccount(plan, pack, config) : undefined).estimatedCredits;
}

export async function stageStart(user: User): Promise<{ askPrice: number | null; sendable: SendTarget["id"][]; toVideo: boolean }> {
  const [askPrice, toVideo, ...open] = await Promise.all([priceOf(user), isOpen("video", user), ...SEND_TARGETS.map((x) => isOpen(x.id, user))]);
  return { askPrice, toVideo, sendable: SEND_TARGETS.filter((_, i) => open[i]).map((x) => x.id) };
}
