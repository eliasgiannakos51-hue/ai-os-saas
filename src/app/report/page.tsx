import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ReportContentForm } from "@/components/reports/report-content-form";
import { Logo } from "@/components/logo";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isFeatureOn } from "@/lib/flags/flags";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reports.content");
  return { title: `${t("title")} — Ionexa`, robots: { index: false, follow: false } };
}

/**
 * «ΑΝΑΦΟΡΑ» (docs/QUEUE.md CM43.4): anybody says that something published with Ionexa should not be
 * there. Every published page links here with its own address. Open to visitors when the switch
 * "help-desk" is at everyone.
 */
export default async function ReportPage(props: { searchParams: Promise<{ about?: string }> }) {
  const user = await getCurrentUser();
  if (!(await isFeatureOn("help-desk", user))) notFound();
  const { about } = await props.searchParams, t = await getTranslations("reports.content");
  return (
    <main className="mx-auto w-full max-w-xl px-5 pb-16 pt-6">
      <Link href="/" aria-label="Ionexa" className="inline-flex min-h-[44px] items-center"><Logo /></Link>
      <h1 className="mt-8 text-2xl font-semibold text-foreground">{t("title")}</h1>
      <p className="mt-3 text-base leading-relaxed text-body">{t("why")}</p>
      <ReportContentForm about={typeof about === "string" ? about.slice(0, 300) : ""} email={user?.email ?? ""} />
    </main>
  );
}
