import "server-only";
import type { User } from "@supabase/supabase-js";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { planMeetsMinimum, type Plan } from "@/lib/billing/plans";
import { DOCUMENT_WRITER_MIN_PLAN } from "@/lib/documents/writer-access";
import { isFeatureOn } from "@/lib/flags/flags";
import { imageApiKey } from "@/lib/images/gemini-image";
import { IMAGE_MIN_PLAN } from "@/lib/images/image-access";
import { planIncludes } from "@/lib/flows/plan-includes";
import type { FlowAvailability } from "@/lib/flows/plan";

/**
 * WHICH STEPS THIS PERSON CAN RUN (package 36), each asked as its own
 * route asks it before it spends anything, so the plan offers no step its
 * tool would refuse:
 *
 *   - what the plan includes, for everything but the pictures
 *     (lib/flows/plan-includes.ts);
 *   - the pictures on exactly what api/images/generate checks
 *     (lib/images/image-access.ts imageGate): its plan, its provider's
 *     key;
 *   - the poster and the letter of a campaign, where its switch is open, on the plan that
 *     api/images/design and api/documents/generate each ask for;
 *   - a deck made FROM a research, which api/presentations/generate
 *     makes for everybody whose plan includes Slides (package 11).
 *
 * What is left is answered by each tool for its own credits and caps when
 * its step runs.
 */
export async function flowAvailability(user: User, plan: Plan | null): Promise<FlowAvailability> {
  const isAdmin = isAdminEmail(user.email);
  const images = Boolean(imageApiKey()) && (isAdmin || planMeetsMinimum(plan?.slug ?? "free", IMAGE_MIN_PLAN));
  const slug = plan?.slug ?? "free", campaign = await isFeatureOn("campaign", user);
  // A design is drawn by a text model: the same plan as the pictures, and no key of a picture provider.
  const ofCampaign = { campaign, poster: campaign && (isAdmin || planMeetsMinimum(slug, IMAGE_MIN_PLAN)), letter: campaign && (isAdmin || planMeetsMinimum(slug, DOCUMENT_WRITER_MIN_PLAN)) };
  return { ...planIncludes(slug, isAdmin), ...ofCampaign, images, slidesFromResearch: true };
}
