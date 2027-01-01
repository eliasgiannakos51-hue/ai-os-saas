import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { HELPERS_ICON } from "@/lib/module-icons";
import { pageTitle } from "@/lib/page-title";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { PageHeader } from "@/components/dashboard/page-header";
import { HelpersDesk } from "@/components/helpers/helpers-desk";
import { loadHelpers } from "@/lib/helpers/load";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("helpers.title");
}

/** «ΟΙ ΒΟΗΘΟΙ ΣΟΥ» (lib/helpers/helper.ts), behind the switch "own-helpers". */
export default async function HelpersPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isFeatureOn("own-helpers", user))) notFound();
  const supabase = await createClient();
  const t = await getTranslations("helpers");
  const [{ ready, helpers }, { data: documents }] = await Promise.all([
    loadHelpers(supabase, user.id),
    supabase.from("user_documents").select("id, title").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(40),
  ]);
  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <PageHeader icon={HELPERS_ICON} title={t("title")} description={t("why")} helpKey="help.helpers" />
      <HelpersDesk ready={ready} initial={helpers} documents={(documents ?? []).map((d) => ({ id: String(d.id), title: String(d.title ?? "") }))} />
    </div>
  );
}
