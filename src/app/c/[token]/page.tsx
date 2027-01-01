import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ClientPageView } from "@/components/client-link/client-page";
import { SharedView } from "@/components/client-link/shared-view";
import { ReportLink } from "@/components/reports/report-link";
import { PausedPage } from "@/components/publishing/paused-page";
import { GlobeMark } from "@/components/ui/globe-mark";
import { cardLook } from "@/lib/business/card-look";
import { isViewOnly } from "@/lib/client-link/rules";
import { loadClientPage, markOf } from "@/lib/client-link/store";

export const dynamic = "force-dynamic";

/** It is for whoever was given the address and for nobody else: no search engine keeps it, and where it is opened from is told to no other site. */
export const metadata: Metadata = { title: "Ionexa", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** A RESULT, FOR THE CUSTOMER (docs/MASTER.md, Part 18 §5.9; lib/client-link/store.ts reads it). */
export default async function ClientPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params, page = await loadClientPage(token);
  if (!page) notFound();
  if (page.paused) return <PausedPage />;
  const t = await getTranslations("clientLink.page"), { brand, item, link } = page, look = cardLook(brand.colours);
  const kinds = { document: t("kinds.document"), slides: t("kinds.slides"), posts: t("kinds.posts"), image: t("kinds.image"), chat: t("kinds.chat"), dashboard: t("kinds.dashboard"), sheet: t("kinds.sheet") };
  return (
    <main data-testid="client-page" className="business-card flex min-h-[100dvh] flex-col bg-background text-body" style={{ "--card-accent": look.accent, "--card-ink": look.ink } as React.CSSProperties}>
      <header className="business-card-band py-8">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-4 px-5 sm:px-8">
          {/* eslint-disable-next-line @next/next/no-img-element -- inside the page itself, as on the business's card */}
          {brand.logo && <img src={brand.logo} alt="" className="h-14 w-14 shrink-0 rounded-item bg-paper object-contain p-1.5" />}
          <div className="min-w-0">
            {brand.name && <p className="break-words text-sm font-semibold opacity-90">{brand.name}</p>}
            <h1 className="break-words text-2xl font-semibold leading-tight">{item.title || kinds[link.kind]}</h1>
          </div>
        </div>
      </header>
      <div className="flex-1">{isViewOnly(link.kind) ? <SharedView item={item} kind={link.kind} /> : <ClientPageView token={token} item={item} kind={link.kind} first={page.comments} firstApproved={page.approved} mark={markOf(item)} />}</div>
      <p className="flex justify-center pb-8 pt-2 text-xs text-muted">
        <Link href="/" className="inline-flex min-h-[44px] items-center gap-2"><GlobeMark size={18} />{t("madeWith")}</Link><ReportLink path={`/c/${token}`} className="ms-5" />
      </p>
    </main>
  );
}
