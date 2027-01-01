import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isFeatureOn } from "@/lib/flags/flags";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { FilmStage } from "@/components/films/film-stage";
import { FilmsShell } from "@/components/films/films-shell";
import { footageStart } from "@/lib/footage/page-data";
import { readRequestedId } from "@/lib/library/requested";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.films");
}

/**
 * FILMS (the owner's "20. FILMS: ΛΕΙΤΟΥΡΓΙΚΟ, ΜΕ ΕΛΕΓΧΟ ΑΝΑ ΠΛΑΝΟ",
 * 2026-10-30), Κομμάτι 2 ONLY, behind the switch "films-tool".
 *
 * THE SWITCH, NOT `ready`. Since 2026-12-30 the tile is ready:true (no
 * «Σύντομα» mark), but this page still reads only the "films-tool" switch:
 * anyone it is not open to gets the Coming Soon screen, so a half-built
 * piece is never reachable by a customer even without the grid mark.
 *
 * THE APPROVED SCREEN, WHOLE (2027-01-03, docs/design/approved/16-Films.png), for whoever
 * "film-stage" is open to as well, once there is a provider's key and its table
 * (components/films/film-stage.tsx). The one above is what the others see: the frame of
 * it, with nothing behind the buttons.
 */
export default async function FilmsPage(props: { searchParams: Promise<{ record?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const t = await getTranslations();

  if (!(await isFeatureOn("films-tool", user))) {
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <ComingSoonShell
          toolKey="films"
          name={t("dashboard.tools.names.films")}
          examples={[t("dashboard.comingSoon.examples.films.a"), t("dashboard.comingSoon.examples.films.b")]}
        />
      </div>
    );
  }

  const start = (await isFeatureOn("film-stage", user)) ? await footageStart(user, "film") : null;
  if (start) {
    const { record } = await props.searchParams;
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <FilmStage prices={start.prices} initialList={start.list} initialId={readRequestedId(record)} />
      </div>
    );
  }

  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <FilmsShell />
    </div>
  );
}
