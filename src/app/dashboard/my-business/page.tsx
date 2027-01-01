import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { pageTitle } from "@/lib/page-title";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/flags/flags";
import { getSiteUrl } from "@/lib/site-url";
import { ComingSoonShell } from "@/components/tools/coming-soon-shell";
import { BusinessDay } from "@/components/business/business-day";
import { BusinessToday } from "@/components/business/business-today";
import { BusinessDesk } from "@/components/business/business-desk";
import { loadProfile } from "@/lib/business/store";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("dashboard.tools.names.business");
}

/** «Η ΕΠΙΧΕΙΡΗΣΗ ΜΟΥ» (components/business/business-desk.tsx), behind the switch "business-profile"; the Coming soon screen for whoever it is not open to, as every tile of All tools. */
export default async function BusinessPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!(await isFeatureOn("business-profile", user))) {
    const t = await getTranslations("dashboard");
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <ComingSoonShell toolKey="business" name={t("tools.names.business")} examples={[t("comingSoon.examples.business.a"), t("comingSoon.examples.business.b"), t("comingSoon.examples.business.c")]} />
      </div>
    );
  }
  const supabase = await createClient();
  const [stored, sites, memory] = await Promise.all([
    loadProfile(supabase, user.id),
    supabase.from("user_websites").select("id, name").eq("user_id", user.id).eq("status", "completed").order("created_at", { ascending: false }).limit(3),
    supabase.from("chat_memory").select("id", { count: "exact", head: true }).eq("user_id", user.id),
  ]);
  return (
    <BusinessDesk
      desk={await isFeatureOn("card-desk", user)} campaign={await isFeatureOn("campaign", user)}
      initial={stored.profile} ready={stored.ready} slug={stored.slug} published={stored.published} origin={getSiteUrl()} now={new Date().toISOString()}
      day={<>{(await isFeatureOn("business-today", user)) && <BusinessToday />}<BusinessDay user={user} /></>}
      sites={(sites.data ?? []).map((s) => ({ id: String(s.id), name: String(s.name ?? "") })).filter((s) => s.name)} remembers={(memory.count ?? 0) > 2}
    />
  );
}
