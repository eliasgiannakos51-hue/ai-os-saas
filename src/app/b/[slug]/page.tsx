import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { BusinessCard } from "@/components/business/business-card";
import { GlobeMark } from "@/components/ui/globe-mark";
import { ReportLink } from "@/components/reports/report-link";
import { PausedPage } from "@/components/publishing/paused-page";
import { loadCard } from "@/lib/business/card";

export const dynamic = "force-dynamic";

/** THE CARD OF A BUSINESS, FOR ANYBODY WHO HAS ITS ADDRESS OR ITS CODE (lib/business/card.ts decides whether it answers). It is meant to be found, so search engines may keep it. */
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const card = await loadCard((await props.params).slug).catch(() => null);
  if (!card || card.paused) return { title: "Ionexa", robots: { index: false, follow: false } };
  const { name, kind, about } = card.profile, title = kind ? `${name}, ${kind}` : name;
  return { title, description: about || undefined, openGraph: { title, description: about || undefined } };
}

export default async function BusinessCardPage(props: { params: Promise<{ slug: string }> }) {
  const card = await loadCard((await props.params).slug);
  if (!card) notFound();
  if (card.paused) return <PausedPage />;
  const t = await getTranslations("business.card");
  return (
    <main className="business-card flex min-h-[100dvh] flex-col bg-background">
      <div className="flex-1"><BusinessCard profile={card.profile} logo={card.logo} locale={await getLocale()} now={new Date().toISOString()} live /></div>
      <p className="flex justify-center pb-8 pt-2 text-xs text-muted">
        <Link href="/" className="inline-flex min-h-[44px] items-center gap-2"><GlobeMark size={18} />{t("madeWith")}</Link><ReportLink path={`/b/${(await props.params).slug}`} className="ms-5" />
      </p>
    </main>
  );
}
