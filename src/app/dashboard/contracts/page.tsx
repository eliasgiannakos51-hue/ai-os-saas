import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { ContractsShell } from "@/components/contracts/contracts-shell";
import { isFeatureOn } from "@/lib/flags/flags";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.contracts");
}

/**
 * CONTRACTS (2026-12-20): review one contract, compare two, or check one
 * against a list, every quoted clause checked against the text
 * (components/contracts/contracts-shell.tsx). Behind the switch
 * "contracts-tool"; anyone it is not open to gets the Coming Soon screen,
 * and the All tools tile follows the same switch (src/lib/nav/all-tools.ts).
 */
export default async function ContractsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("contracts-tool", user)) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <ContractsShell />
      </div>
    );
  }
  const t = await getTranslations();
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ComingSoonShell
        toolKey="contracts"
        name={t("dashboard.tools.names.contracts")}
        examples={[t("dashboard.comingSoon.examples.contracts.a"), t("dashboard.comingSoon.examples.contracts.b"), t("dashboard.comingSoon.examples.contracts.c")]}
      />
    </div>
  );
}
