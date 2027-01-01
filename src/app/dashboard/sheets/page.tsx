import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { readRequestedId } from "@/lib/library/requested";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isFeatureOn } from "@/lib/flags/flags";
import { SheetsShell } from "@/components/sheets/sheets-shell";
import { SheetsStage } from "@/components/sheets/sheets-stage";
import { getTranslations } from "next-intl/server";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.sheets");
}

/**
 * SHEETS (the owner's «28. SHEETS: ΠΙΝΑΚΕΣ ΜΕ ΠΡΑΓΜΑΤΙΚΟΥΣ ΤΥΠΟΥΣ»,
 * 2026-10-31), Κομμάτι 1 ONLY, behind the switch "sheets-tool".
 *
 * THE COMING SOON SCREEN for anyone the switch is not open to, the way
 * Notes and 3D do (2026-12-18). Until then this page answered notFound(),
 * because Sheets had no square and its «Ειδοποίησέ με» could never have
 * been answered; the owner gave it its square on 2026-12-17
 * (lib/nav/all-tools.ts), so the notify row now reaches
 * scripts/notify-tool-ready.mjs like every other tile's.
 *
 * No plan-gate and no Supabase fetch, same as 3D's and Films' own pages:
 * there is no billing wall and no table for Sheets yet (Κομμάτι 5 needs
 * one; this piece is the screen).
 */
export default async function SheetsPage(props: { searchParams: Promise<{ record?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isFeatureOn("sheets-tool", user))) {
    const t = await getTranslations();
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <ComingSoonShell
          toolKey="sheets"
          name={t("dashboard.tools.names.sheets")}
          examples={[t("dashboard.comingSoon.examples.sheets.a"), t("dashboard.comingSoon.examples.sheets.b"), t("dashboard.comingSoon.examples.sheets.c")]}
        />
      </div>
    );
  }

  // The whole tool (docs/QUEUE.md SH1), before the switch "sheets-stage" is open to everyone.
  if (await isFeatureOn("sheets-stage", user)) return <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]"><SheetsStage openId={readRequestedId((await props.searchParams).record)} link={await isFeatureOn("view-link", user)} /></div>;

  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <SheetsShell openId={readRequestedId((await props.searchParams).record)} />
    </div>
  );
}
