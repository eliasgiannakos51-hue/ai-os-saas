import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { JarvisApp } from "@/components/assistant/jarvis-app";
import { isFeatureOn } from "@/lib/flags/flags";
import { cleanAssistantName, DEFAULT_ASSISTANT_NAME, type ToolName } from "@/lib/assistant/decide";
import { readPrefs } from "@/lib/assistant/prefs";
import { readView } from "@/lib/assistant/skills";
import { assistantTierForPlan } from "@/lib/assistant/tiers";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { resolveEffectivePlanSlug } from "@/lib/billing/credits";
import { ALL_TOOLS } from "@/lib/nav/all-tools";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.assistant");
}

/**
 * THE ASSISTANT (2026-12-29): speak or type; it answers aloud, opens and
 * fills tools, and sends computer jobs through IOWork
 * (components/assistant/jarvis-app.tsx). Each person names and shapes their
 * own; the name and the rest (lib/assistant/prefs.ts) are kept in the account's own metadata, so no table is needed.
 * Behind the switch "assistant-tool"; anyone it is not open to gets the
 * Coming Soon screen, and the All tools tile follows the same switch.
 */
export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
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
    // The owner sees every package's tools, as he does everywhere.
    const owner = isAdminEmail(user.email);
    const tier = owner ? "ultimate" : assistantTierForPlan(await resolveEffectivePlanSlug(user));
    return (
      <JarvisApp
        initialName={name}
        initialPrefs={readPrefs(user.user_metadata?.assistant_prefs)}
        initialView={readView((await searchParams).view)}
        tools={tools}
        toolLabels={toolLabels}
        tier={tier}
        unlimited={owner}
        vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null}
      />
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
