import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { AssistantShell } from "@/components/assistant/assistant-shell";
import { isFeatureOn } from "@/lib/flags/flags";
import { cleanAssistantName, DEFAULT_ASSISTANT_NAME, type ToolName } from "@/lib/assistant/decide";
import { assistantTierForPlan } from "@/lib/assistant/tiers";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { ALL_TOOLS } from "@/lib/nav/all-tools";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.assistant");
}

/**
 * THE ASSISTANT (2026-12-29): speak or type; it answers aloud, opens and
 * fills tools, and sends computer jobs through IOWork
 * (components/assistant/assistant-shell.tsx). Each person names their own;
 * the name is kept in the account's own metadata, so no table is needed.
 * Behind the switch "assistant-tool"; anyone it is not open to gets the
 * Coming Soon screen, and the All tools tile follows the same switch.
 */
export default async function AssistantPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("assistant-tool", user)) {
    const name = cleanAssistantName(user.user_metadata?.assistant_name) ?? DEFAULT_ASSISTANT_NAME;
    // Every tile by its name here and in English, so «άνοιξε τις Αναρτήσεις»
    // and "open posts" both reach /dashboard/posts (lib/assistant/decide.ts).
    const here = await getTranslations("dashboard.tools.names");
    const english = (await getLocale()) === "en" ? here : await getTranslations({ locale: "en", namespace: "dashboard.tools.names" });
    const toolLabels: Record<string, string> = {};
    const tools: ToolName[] = ALL_TOOLS.map((tool) => {
      toolLabels[tool.name] = here(tool.name);
      return { key: tool.name, href: tool.href, labels: [here(tool.name), english(tool.name)] };
    });
    // The person's plan decides the tier (Basic/Premium/Ultimate): a lower tier
    // shows fewer «make» buttons (the owner, 2026-12-30).
    const tier = assistantTierForPlan(await resolveEffectivePlanSlug(user));
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <AssistantShell initialName={name} tools={tools} toolLabels={toolLabels} tier={tier} />
      </div>
    );
  }
  const t = await getTranslations();
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ComingSoonShell
        toolKey="assistant"
        name={t("dashboard.tools.names.assistant")}
        examples={[t("dashboard.comingSoon.examples.assistant.a"), t("dashboard.comingSoon.examples.assistant.b"), t("dashboard.comingSoon.examples.assistant.c")]}
      />
    </div>
  );
}
