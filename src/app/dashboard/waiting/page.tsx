import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { WAITING_ICON } from "@/lib/module-icons";
import { pageTitle } from "@/lib/page-title";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { PageHeader } from "@/components/dashboard/page-header";
import { WaitingList } from "@/components/waiting/waiting-list";
import { waitingFor } from "@/lib/waiting/load";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("waiting.title");
}

/** «ΠΕΡΙΜΕΝΟΥΝ ΤΟ ΝΑΙ ΣΟΥ» (lib/waiting/list.ts), behind the switch "waiting-list". */
export default async function WaitingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isFeatureOn("waiting-list", user))) notFound();
  const t = await getTranslations("waiting");
  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <PageHeader icon={WAITING_ICON} title={t("title")} description={t("why")} helpKey="help.waiting" />
      <WaitingList initial={await waitingFor(await createClient(), user.id)} />
    </div>
  );
}
