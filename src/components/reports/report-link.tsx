import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { isFeatureOn } from "@/lib/flags/flags";
import { getSiteUrl } from "@/lib/site-url";

/** «Αναφορά» at the foot of a page somebody published here: it opens the form with this page's address in it (src/app/report/page.tsx). Nothing where the switch is closed. */
export async function ReportLink({ path, className = "" }: { path: string; className?: string }) {
  if (!(await isFeatureOn("help-desk", await getCurrentUser()))) return null;
  const t = await getTranslations("reports.content");
  return <Link href={`/report?about=${encodeURIComponent(`${getSiteUrl()}${path}`)}`} rel="nofollow" data-testid="report-link" className={`inline-flex min-h-[44px] items-center ${className}`}>{t("link")}</Link>;
}
