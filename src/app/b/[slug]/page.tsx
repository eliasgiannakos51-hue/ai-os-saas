import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { BusinessCard } from "@/components/business/business-card";
import { GlobeMark } from "@/components/ui/globe-mark";
import { CardDesk } from "@/components/business/card-desk";
import { CardShop } from "@/components/business/card-shop";
import { ReportLink } from "@/components/reports/report-link";
import { PausedPage } from "@/components/publishing/paused-page";
import { loadCard, type PublicCard } from "@/lib/business/card";
import { frontOf } from "@/lib/business/desk-store";
import { inLanguage, languageFor, spoken } from "@/lib/business/other-languages";

export const dynamic = "force-dynamic";

/** The card in the language of who reads it, where its owner has one (lib/business/other-languages.ts); else as it was written. */
function said(p: PublicCard["profile"], page: string): { profile: PublicCard["profile"]; language: string } {
  const to = languageFor(p, page);
  return to ? { profile: inLanguage(p, to), language: to } : { profile: p, language: spoken(p, page) };
}

/** THE CARD OF A BUSINESS, FOR ANYBODY WHO HAS ITS ADDRESS OR ITS CODE (lib/business/card.ts decides whether it answers). It is meant to be found, so search engines may keep it. */
export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const card = await loadCard((await props.params).slug).catch(() => null);
  if (!card || card.paused) return { title: "Ionexa", robots: { index: false, follow: false } };
  const { name, kind, about } = said(card.profile, await getLocale()).profile, title = kind ? `${name}, ${kind}` : name;
  return { title, description: about || undefined, openGraph: { title, description: about || undefined } };
}

export default async function BusinessCardPage(props: { params: Promise<{ slug: string }> }) {
  const card = await loadCard((await props.params).slug);
  if (!card) notFound();
  if (card.paused) return <PausedPage />;
  // What its owner turned on (lib/business/desk.ts). The card stands without it, whatever happens to it.
  const desk = (await frontOf((await props.params).slug).catch(() => null))?.desk;
  const t = await getTranslations("business.card"), locale = await getLocale(), { profile, language } = said(card.profile, locale);
  return (
    <main lang={language} className="business-card flex min-h-[100dvh] flex-col bg-background">
      <div className="flex-1"><BusinessCard profile={profile} logo={card.logo} locale={locale} now={new Date().toISOString()} live /></div>
      {card.sold.length > 0 && <CardShop sold={card.sold} colours={profile.colours} locale={locale} />}
      {desk && (desk.answers || desk.bookings) && <CardDesk slug={(await props.params).slug} profile={{ name: profile.name, phone: profile.phone, hours: profile.hours, closed: profile.closed, timezone: profile.timezone, colours: profile.colours }} answers={desk.answers} bookings={desk.bookings} people={desk.people} now={new Date().toISOString()} />}
      {profile !== card.profile && <p data-testid="card-translated" className="px-6 text-center text-xs text-muted">{t("translated")}</p>}
      <p className="flex justify-center pb-8 pt-2 text-xs text-muted">
        <Link href="/" className="inline-flex min-h-[44px] items-center gap-2"><GlobeMark size={18} />{t("madeWith")}</Link><ReportLink path={`/b/${(await props.params).slug}`} className="ms-5" />
      </p>
    </main>
  );
}
