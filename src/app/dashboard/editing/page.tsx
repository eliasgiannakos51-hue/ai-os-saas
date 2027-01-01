import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isFeatureOn } from "@/lib/flags/flags";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { CutStage } from "@/components/editing/cut-stage";
import { EditingShell } from "@/components/editing/editing-shell";
import { editStart } from "@/lib/editing/page-data";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.editing");
}

/**
 * EDITING (the owner's "18. EDITING: ΛΕΙΤΟΥΡΓΙΚΟ, ΜΕ ΜΗΧΑΝΗ REMOTION",
 * 2026-10-30), Κομμάτι 2 ONLY, behind the switch "editing-tool".
 *
 * THE SWITCH, NOT `ready`. The All tools tile keeps its «Σύντομα» mark
 * from src/lib/nav/all-tools.ts until every piece passes, and this page
 * does not read that flag: anyone the switch is not open to gets the
 * same Coming Soon screen the tile promised, so a half-built piece is
 * never reachable by a customer.
 *
 * No plan-gate and no Supabase fetch here, unlike Apps' own page — there
 * is no billing wall and no data table for Editing yet (pieces 3+ need
 * one; this piece is chrome only).
 */
export default async function EditingPage({ searchParams }: { searchParams: Promise<{ cine?: string; from?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const t = await getTranslations();
  const sp = await searchParams;

  if (!(await isFeatureOn("editing-tool", user))) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <ComingSoonShell
          toolKey="editing"
          name={t("dashboard.tools.names.editing")}
          examples={[t("dashboard.comingSoon.examples.editing.a"), t("dashboard.comingSoon.examples.editing.b"), t("dashboard.comingSoon.examples.editing.c")]}
        />
      </div>
    );
  }

  // «Αυτόματο μοντάζ» (the owner, 2026-12-30), the Iron-Man auto edit, has
  // its own switch so it reaches customers only when the owner opens it.
  const [cineAuto, stage] = await Promise.all([isFeatureOn("cine-edit", user), isFeatureOn("edit-stage", user)]);
  // The Assistant opens the Auto Edit here with ?cine=1 (and &from=computer
  // when the person asked for a video from files on their computer).
  const cineOpen = sp.cine === "1";
  const cineFromComputer = sp.from === "computer";
  // THE APPROVED SCREEN (docs/design/approved/17-Editing.png) for whoever "edit-stage" is open to.
  const start = stage ? await editStart(user) : null;
  if (start) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <CutStage listen={start.listen} cine={{ auto: cineAuto, open: cineAuto && cineOpen, fromComputer: cineFromComputer }} />
      </div>
    );
  }
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <EditingShell cineAuto={cineAuto} cineOpen={cineOpen} cineFromComputer={cineFromComputer} />
    </div>
  );
}
