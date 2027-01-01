import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { GAME_SANDBOX } from "@/lib/games/game-html";
import { ReportLink } from "@/components/reports/report-link";
import { PausedPage } from "@/components/publishing/paused-page";
import { loadPublicGame } from "@/lib/games/game-public";

export const dynamic = "force-dynamic";

/**
 * A GAME, PLAYED BY ANYBODY WHO HAS ITS ADDRESS (lib/games/game-public.ts
 * decides whether it answers at all). The game fills the page inside the same
 * sealed frame its owner plays it in. Not in search results: it is reached by
 * its link.
 */
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await props.params;
  const game = await loadPublicGame(slug).catch(() => null);
  return { title: game?.title ?? "Ionexa", robots: { index: false, follow: false } };
}

export default async function PublicGamePage(props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params;
  const game = await loadPublicGame(slug);
  if (!game) notFound();
  if (game.paused) return <PausedPage />;
  const t = await getTranslations("dashboard.games.stage");
  return (
    <main className="flex h-[100dvh] flex-col bg-background">
      <h1 className="sr-only">{game.title}</h1>
      <iframe title={game.title} data-testid="public-game" srcDoc={game.html} sandbox={GAME_SANDBOX} allow="fullscreen" className="min-h-0 w-full flex-1" />
      <p className="flex min-h-[44px] items-center justify-center px-4 text-xs text-muted">
        <Link href="/" className="inline-flex min-h-[44px] items-center hover:text-foreground">{t("madeWith")}</Link><ReportLink path={`/g/${slug}`} className="ms-5 hover:text-foreground" />
      </p>
    </main>
  );
}
