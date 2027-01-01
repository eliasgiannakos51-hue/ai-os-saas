import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Phone } from "lucide-react";
import { GlobeMark } from "@/components/ui/globe-mark";
import { LookAgain } from "@/components/business/card-desk";
import { callHref, cardLook } from "@/lib/business/card-look";
import { whenText } from "@/lib/business/desk";
import { bookingAt } from "@/lib/business/desk-store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ionexa", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** WHAT CAME OF A REQUEST, for the one who made it (src/app/b/[slug]/page.tsx): waiting, yes or no, and what the shop wrote back. The address is theirs alone, and is the only way here. */
export default async function BookingPage(props: { params: Promise<{ slug: string; token: string }> }) {
  const { slug, token } = await props.params, found = await bookingAt(slug, token);
  if (!found) notFound();
  const { booking: b, profile: p } = found, t = await getTranslations("cardDesk.request"), locale = await getLocale(), look = cardLook(p.colours);
  return (
    <main className="business-card flex min-h-[100dvh] flex-col bg-background text-body" style={{ "--card-accent": look.accent, "--card-ink": look.ink } as React.CSSProperties}>
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-5 px-6 py-12">
        <p className="text-sm text-muted">{p.name}</p>
        <h1 data-testid="request-state" data-status={b.status} className="text-balance text-3xl font-semibold leading-tight text-foreground">{t(`state.${b.status}`)}</h1>
        <p data-testid="request-when" className="text-lg text-foreground">{[whenText(b, locale), ...(b.people ? [t("people", { count: b.people })] : []), b.name].join(" · ")}</p>
        {b.reply && <p data-testid="request-reply" className="whitespace-pre-line rounded-card bg-panel p-4 leading-relaxed">{b.reply}</p>}
        <p className="leading-relaxed">{t(`why.${b.status}`)}</p>
        {p.phone && <p><a href={callHref(p.phone)} className="business-card-main inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 font-semibold"><Phone className="h-4 w-4" aria-hidden="true" /><bdi>{p.phone}</bdi></a></p>}
        <p><Link href={`/b/${slug}`} className="inline-flex min-h-[44px] items-center font-semibold text-foreground underline underline-offset-4">{t("back", { name: p.name })}</Link></p>
      </div>
      <p className="flex justify-center pb-8 text-xs text-muted"><Link href="/" className="inline-flex min-h-[44px] items-center gap-2"><GlobeMark size={18} />{t("madeWith")}</Link></p>
      {b.status === "waiting" && <LookAgain />}
    </main>
  );
}
