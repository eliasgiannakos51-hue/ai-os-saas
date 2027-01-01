import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { diagLog } from "@/lib/diag";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Users } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/dashboard/page-header";
import { InviteForm } from "@/components/team/invite-form";
import { TeamMembersList, type TeamMember } from "@/components/team/team-members-list";
import { getPlan, TEAM_SEAT_PRICE, CURRENCY_SYMBOL } from "@/lib/billing/plans";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { teamRedirectTarget } from "@/lib/nav/early-redirects";
import { createAdminClient } from "@/lib/supabase/admin";
import { JOIN_TOKEN, linkOpen, may } from "@/lib/team/space";
import { drawn, hasTeamPlan, itemIn, linkOf, nameFor, teamOf } from "@/lib/team/space-store";
import { commentsOn, peopleOf } from "@/lib/team/comments-store";
import { proposalsOn } from "@/lib/team/propose";
import { TeamItemView } from "@/components/team/team-item-view";
import { TeamJoin } from "@/components/team/team-join";
import { TeamSpace } from "@/components/team/team-space";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("sidebar.items.team");
}

export default async function TeamPage(
  props: {
    searchParams: Promise<{ setup?: string; join?: string; item?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const t = await getTranslations("dashboard.team");
  const supabase = await createClient();

  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  // Admin-listed accounts (see lib/auth/admin-emails.ts) get full Enterprise-tier
  // access, including team management, without a real Stripe subscription.
  const isAdmin = isAdminEmail(user.email);
  const tier = isAdmin ? "enterprise" : (user.user_metadata?.subscription_tier as string | undefined);
  const ownsSubscription = isAdmin || Boolean(user.user_metadata?.stripe_subscription_id);

  // Arriving here straight from a successful "Set Up Team" checkout
  // (pricing page's Business card) — the Stripe webhook that writes
  // subscription_tier/stripe_subscription_id onto user_metadata may not
  // have landed yet by the time Stripe redirects the browser back, so the
  // strict gate below is bypassed for this one visit. /api/team/invite
  // enforces the real access check server-side regardless, so a user whose
  // webhook is unusually slow just sees "try again in a moment" there
  // instead of being bounced to Settings right after paying.
  const justSetUp = searchParams?.setup === "success";

  // TEMPORARY diagnostic logging for the "Business signup flow doesn't
  // work end-to-end" investigation — this sandbox can't reach live
  // Stripe/Supabase to reproduce the real redirect, so this traces exactly
  // what state this page sees on each load once deployed. Safe to remove
  // once confirmed.
  diagLog(`[team-page-diag] userId=${user.id} setupParam=${searchParams?.setup ?? "none"} justSetUp=${justSetUp} tier=${tier ?? "none"} ownsSubscription=${ownsSubscription} teamCollaboration=${tier ? Boolean(getPlan(tier)?.capabilities.teamCollaboration) : "n/a"}`);

  // Team collaboration is a Professional+ capability (see
  // lib/billing/plans.ts's PlanCapabilities.teamCollaboration) and for plan
  // owners only — a team member who joined via invite has subscription_tier
  // set too, but no stripe_subscription_id of their own, so this correctly
  // excludes them.
  //
  // proxy.ts decides this first, with the same function
  // (lib/nav/early-redirects.ts): a redirect from here arrives after the
  // page began streaming, as the client-side navigation behind issue #61.
  // This is the fallback.
  const joining = typeof searchParams?.join === "string" && JOIN_TOKEN.test(searchParams.join) ? searchParams.join : null, mine = hasTeamPlan(user);
  // THE TEAM'S SPACE (docs/QUEUE.md TM46; lib/team/space.ts), for its owner and for whoever is in it at this moment.
  const admin = createAdminClient(), team = await teamOf(admin, user, mine);
  const asked = typeof searchParams?.item === "string" && /^[0-9a-f-]{36}$/i.test(searchParams.item) ? searchParams.item : null;
  if (asked && team && may(team.standing, "see")) {
    const named = await itemIn(admin, team.ownerId, asked), [first, people, proposed] = named ? await Promise.all([commentsOn(admin, team.ownerId, asked, user.id), peopleOf(admin, team.ownerId), proposalsOn(admin, named)]) : [[], [], { by: {}, chars: 0 }];
    const sharer = named && named.shared_by !== user.id ? await nameFor(admin, named.shared_by) : "";
    return <TeamItemView id={asked} kind={named?.kind ?? "document"} title={named?.title ?? ""} by={sharer} item={named && (await drawn(admin, named))} mayCopy={may(team.standing, "copy")} talk={{ first, people: people.filter((p) => p.id !== user.id).map((p) => p.name), me: people.find((p) => p.id === user.id)?.name ?? "", mayWrite: may(team.standing, "comment"), mayTakeAny: may(team.standing, "take_back_any"), proposals: named?.kind === "document" ? { ...proposed, has: named.shared_by === user.id, owner: sharer } : null }} />;
  }
  if (!mine && (joining || team || typeof user.user_metadata?.team_owner_id === "string")) {
    const link = joining ? await linkOf(admin, joining) : null, s = await getTranslations("teamSpace");
    return (
      <div className="mx-auto min-h-full max-w-2xl px-4 py-8 sm:px-6">
        <PageHeader helpKey="help.team" helpArticle="team-members" icon={Users} title={t("title")} description={team ? s("ofOwner", { name: await nameFor(admin, team.ownerId) }) : undefined} />
        {joining && !team && (link && linkOpen(link, Date.now()) ? <TeamJoin token={joining} name={await nameFor(admin, link.owner_id)} /> : <p data-testid="team-link-gone" className="mb-6 text-sm text-body">{s("linkGone")}</p>)}
        {team ? <TeamSpace /> : !joining && <p data-testid="team-none" className="text-sm text-body">{s("none")}</p>}
      </div>
    );
  }
  if (teamRedirectTarget({ isAdmin, userMetadata: user.user_metadata, setupParam: searchParams?.setup, joinParam: joining })) {
    diagLog(`[team-page-diag] userId=${user.id} REDIRECTING to /dashboard/settings (gate failed)`);
    redirect("/dashboard/settings");
  }

  const { data: members } = await supabase
    .from("team_members")
    .select("id, member_email, status, role, invited_at, joined_at")
    .eq("owner_id", user.id)
    .order("invited_at", { ascending: false });

  const plan = tier ? getPlan(tier) : undefined;
  // Real seat usage vs. purchased count (see api/team/invite's new
  // seat-limit enforcement) — shown so a Professional-tier owner can see
  // how many seats they've used BEFORE hitting the limit, not just after
  // a rejected invite. Only meaningful for pay-per-seat plans; Ultimate/
  // Enterprise's "included, unlimited" copy already covers that case.
  const seatCount = typeof user.user_metadata?.seat_count === "number" ? user.user_metadata.seat_count : 0;
  const activeMemberCount = members?.length ?? 0;

  return (
    <div className="min-h-full">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <PageHeader helpKey="help.team" helpArticle="team-members"
          icon={Users}
          title={t("title")}
          description={
            plan?.teamSeatsIncluded
              ? t("descriptionIncluded", { plan: plan?.name ?? tier ?? "" })
              : t("description", {
                  plan: plan?.name ?? tier ?? "",
                  price: `${CURRENCY_SYMBOL}${TEAM_SEAT_PRICE}`,
                })
          }
        />

        {!isAdmin && !plan?.teamSeatsIncluded && (
          <p className="mb-6 text-xs text-muted">
            {t("seatsUsed", { used: activeMemberCount, total: seatCount })}
          </p>
        )}

        {justSetUp && (
          <div className="mb-6 rounded-card border border-success/40 bg-success/10 px-4 py-3 text-sm text-success">
            <p className="font-semibold">{t("setupSuccessTitle")}</p>
            <p className="mt-1 text-xs text-success/80">{t("setupSuccessBody")}</p>
          </div>
        )}

        {team && <TeamSpace />}
        <div className="mb-6">
          <InviteForm />
        </div>

        {!team && <TeamMembersList members={(members as TeamMember[] | null) ?? []} />}
      </div>
    </div>
  );
}
