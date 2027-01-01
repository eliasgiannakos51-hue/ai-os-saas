import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { DashboardsShell } from "@/components/dashboards/dashboards-shell";
import { isFeatureOn } from "@/lib/flags/flags";
import { readRequestedId } from "@/lib/library/requested";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.dashboards");
}

/**
 * DASHBOARDS (2026-12-23): a grid of numbers and charts from the person's own data (components/dashboards/dashboards-shell.tsx). Behind the switch "dashboards-tool"; anyone it is not open to gets the
 * Coming Soon screen, and the All tools tile follows the same switch
 * (src/lib/nav/all-tools.ts).
 */
export default async function DashboardsPage(props: { searchParams: Promise<{ record?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await isFeatureOn("dashboards-tool", user)) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <DashboardsShell openId={readRequestedId((await props.searchParams).record)} link={await isFeatureOn("view-link", user)} live={await isFeatureOn("dashboard-live", user)} />
      </div>
    );
  }
  const t = await getTranslations();
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <ComingSoonShell
        toolKey="dashboards"
        name={t("dashboard.tools.names.dashboards")}
        examples={[t("dashboard.comingSoon.examples.dashboards.a"), t("dashboard.comingSoon.examples.dashboards.b"), t("dashboard.comingSoon.examples.dashboards.c")]}
      />
    </div>
  );
}
