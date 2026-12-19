import { isFeatureOn } from "@/lib/flags/flags";
import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { listSlackChannels } from "@/lib/integrations/read";
import { PageHeader } from "@/components/dashboard/page-header";
import { ErrorMessage } from "@/components/error-message";
import { UpgradeRequired } from "@/components/billing/upgrade-required";
import { upgradeWallProps } from "@/lib/billing/feature-catalog";
import { MODULE_ICONS } from "@/lib/module-icons";
import { isAdminEmail } from "@/lib/auth/admin-emails";
import { maxAgentsForPlan, DEFAULT_AGENT_LIMITS } from "@/lib/agents/agent-limits";
import { agentRunEstimatesByDepth } from "@/lib/agents/execute-agent";
import { resolveEffectivePlan, getPurchasedPackCreditPriceEur } from "@/lib/billing/credits";
import { resolvePricingConfig } from "@/lib/billing/pricing-config";
import { effectiveCreditPriceEurForAccount } from "@/lib/billing/credit-formula";
import {
  AGENT_DEPTH_SPECS,
  AGENT_DEPTH_SECONDS,
  agentMaxSteps,
  TEMPLATE_FILL_MODEL,
  AGENT_BUILDER_MODEL,
} from "@/lib/agents/agent-depth";
import { estimateForAction } from "@/lib/billing/estimate";
import { AgentsShell } from "@/components/agents/agents-shell";
import { RECORD_CAP, isCapped } from "@/lib/record-cap";
import { readExampleParam } from "@/lib/overview/first-screen-examples";
import type { AgentRun, UserAgent } from "@/lib/agents/agent-config";

export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("sidebar.items.agents");
}

// Autonomous Agents.
//
// This route used to render the `ai_agents` Build-module TRACKER — a row
// the user typed by hand, that never did anything. It now renders the real
// feature. `ai_agents` is left in the database untouched, exactly as
// `ai_documents` was when the Documents module replaced it at
// /dashboard/documents; nothing has been deleted, it is simply no longer
// the thing this route shows.
//
// How many runs to load for the history panel. Enough to answer "has this
// been working?" for every agent on the page without an N+1 per-agent
// query — one query, filtered client-side by agent.
const RUN_HISTORY_LIMIT = 60;

export default async function AgentsPage(
  props: {
    // `agent` is the Home screen's "repeat" example (see
    // lib/overview/first-screen-examples.ts). A runtime string on both
    // sides, compared by first-screen.test.mjs.
    searchParams: Promise<{ agent?: string }>;
  }
) {
  const searchParams = await props.searchParams;
  const supabase = await createClient();

  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const t = await getTranslations("dashboard.agents");
  const isAdmin = isAdminEmail(user.email);
  // ONE plan resolution, not two. resolveEffectivePlan calls
  // resolveEffectivePlanSlug internally, so asking for both is a second
  // beta-bypass round trip for a value already in hand — and it is what
  // pushed this page over the four-sequential-awaits budget that
  // scripts/tests/navigation-latency.prodtest.mjs enforces.
  const [plan, packCreditPriceEur] = await Promise.all([
    resolveEffectivePlan(user),
    getPurchasedPackCreditPriceEur(user.id),
  ]);
  const planSlug = plan.slug;
  const planCap = maxAgentsForPlan(planSlug);

  if (!isAdmin && planCap <= 0) {
    return (
      <div className="min-h-full">
        <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
          <PageHeader helpKey="help.agents" helpArticle="create-agent" icon={MODULE_ICONS.agents} title={t("title")} description={t("description")} />
          <UpgradeRequired {...upgradeWallProps("aiAgents", t("title"))!} />
        </div>
      </div>
    );
  }

  // RLS scopes both reads to this user's own rows; the explicit user_id
  // filter is belt-and-braces, and it is also what makes the composite
  // indexes on (user_id, ...) usable.
  const [{ data: agents, error: agentsError }, { data: runs, error: runsError }, canTeam] = await Promise.all([
    supabase
      .from("user_agents")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      // Far above any plan's agent cap, so nobody reaches it in practice
      // — but a list with no ceiling is a list that grows without one.
      .limit(RECORD_CAP),
    supabase
      .from("agent_runs")
      .select("*")
      .eq("user_id", user.id)
      .order("started_at", { ascending: false })
      .limit(RUN_HISTORY_LIMIT),
    // The team panel (components/agents/agent-team-panel.tsx), behind its switch.
    isFeatureOn("agent-teams", user),
  ]);

  // THE SLACK CHANNELS THE AGENT MAY BE POINTED AT, resolved server-side
  // from this user's own connected workspace. Fetched here rather than by
  // the picker so the browser is never the thing that decides which
  // channels exist — and best-effort, because a Slack outage must not
  // take the Agents page down with it.
  const slackChannels = await listSlackChannels(user.id)
    .then((result) => (result.ok ? result.channels : []))
    .catch(() => []);

  // An admin is not capped, but the workspace needs a number to display
  // and to disable "+ New" against. The highest published allowance is the
  // honest one to show.
  const cap = isAdmin ? Math.max(planCap, DEFAULT_AGENT_LIMITS.enterprise) : planCap;

  // WHAT EACH TIER COSTS THIS ACCOUNT, priced on the server by the same
  // function that sizes the hold. A figure computed in the browser would
  // be a second implementation of the pricing — and the one people read
  // before they commit.
  //
  // Priced against a REPRESENTATIVE task length rather than a specific
  // agent's, because this table is shown beside the create screen before
  // any task exists. The workspace labels it "about", and the preview
  // screen shows the exact figure for the draft it is about to create.
  const pricingConfig = resolvePricingConfig();
  const creditPriceEur = effectiveCreditPriceEurForAccount(plan, packCreditPriceEur, pricingConfig);
  const REPRESENTATIVE_TASK_CHARS = 600;
  // BOTH NUMBERS, BECAUSE THE SEARCH IS THE DIFFERENCE.
  //
  // This table used to show one figure per tier — the searching one — and
  // that hid what actually separates the options. Measured on 2026-09-06
  // from AGENT_DEPTH_SPECS: without search the three tiers are 2, 10 and
  // 20 credits; with search they are 6, 22 and 67. Most of the gap is the
  // search budget (1, 4 and 10 queries at $0.01 each) and the second
  // research pass deep runs.
  //
  // A reader shown only "6 · 22 · 67" cannot tell whether deep is
  // expensive because Opus is expensive or because it searches ten times.
  // It is mostly the second, and that is a thing they can decide about:
  // a task with nothing to look up costs a third of the advertised price.
  const depthPrices = agentRunEstimatesByDepth({
    promptChars: REPRESENTATIVE_TASK_CHARS,
    needsWebSearch: true,
    accountCreditPriceEur: creditPriceEur,
    planSlug,
  });
  const depthPricesNoSearch = agentRunEstimatesByDepth({
    promptChars: REPRESENTATIVE_TASK_CHARS,
    needsWebSearch: false,
    accountCreditPriceEur: creditPriceEur,
    planSlug,
  });
  // THE TWO NUMBERS THE "use this one / build a new one" CHOICE IS MADE
  // ON, both priced on the server by estimateForAction — the same
  // function that sizes the hold each path takes. A component that
  // computed either of them would be a second implementation of the
  // pricing, shown at the moment of the decision.
  const templateCredits = estimateForAction(
    "agentTemplateFill",
    { model: TEMPLATE_FILL_MODEL, inputChars: REPRESENTATIVE_TASK_CHARS, planSlug },
    pricingConfig,
    creditPriceEur
  ).estimatedCredits;
  const buildCredits = estimateForAction(
    "agentBuild",
    { model: AGENT_BUILDER_MODEL, inputChars: REPRESENTATIVE_TASK_CHARS, planSlug },
    pricingConfig,
    creditPriceEur
  ).estimatedCredits;

  // The rest of the table the picker shows — model, steps, sources, time.
  // Derived from the specs rather than retyped into the component, so a
  // tier whose search budget changes cannot keep advertising the old one.
  const depthFacts = Object.fromEntries(
    (Object.keys(AGENT_DEPTH_SPECS) as (keyof typeof AGENT_DEPTH_SPECS)[]).map((depth) => [
      depth,
      {
        model: AGENT_DEPTH_SPECS[depth].model,
        steps: agentMaxSteps(depth, true),
        sources: AGENT_DEPTH_SPECS[depth].maxSearches,
        seconds: AGENT_DEPTH_SECONDS[depth],
        credits: depthPrices[depth],
        creditsWithoutSearch: depthPricesNoSearch[depth],
      },
    ])
  );

  // THE SCREEN IS THE COMMON SHELL NOW (directive 25, Κομμάτι 1), so the
  // page is the wrapper and the data, and nothing else: a PageHeader, a
  // disclosure block and a capped notice stacked ABOVE a
  // `h-[calc(100dvh-8rem)]` child would push the field off the bottom of
  // a phone. The two that must stay visible travel into the shell as
  // props and are drawn under its one field — which is also where
  // scripts/tests/agents.test.mjs §13 and record-caps.test.mjs look for
  // them, and why both strings are still in this file.
  //
  // THE WALL IS THE ONE OTHER BODY THIS PAGE MAY RETURN, and it returns
  // INSTEAD of the shell (the "replacement" moment in
  // scripts/tests/one-primary-action.test.mjs), so its own header stays
  // with it above.
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      {agentsError && <ErrorMessage detail={`loading agents: ${agentsError.message}`} />}
      {runsError && <ErrorMessage detail={`loading agent runs: ${runsError.message}`} />}
      <AgentsShell
        agents={(agents as UserAgent[] | null) ?? []}
        runs={(runs as AgentRun[] | null) ?? []}
        agentCap={cap}
        accountEmail={user.email ?? ""}
        slackChannels={slackChannels}
        depthFacts={depthFacts}
        templateCredits={templateCredits}
        buildCredits={buildCredits}
        // EU AI Act Article 50 — the user has to know they are configuring
        // an AI system and that everything it sends them is AI-generated.
        // Stated once, on the surface where agents are created, in
        // addition to the notice carried by every delivered email.
        aiDisclosure={t("aiDisclosure")}
        capped={isCapped((agents as UserAgent[] | null) ?? [], RECORD_CAP)}
        cap={RECORD_CAP}
        // STARTED ON ARRIVAL. Clamped rather than trusted: this comes out
        // of a URL anyone can edit.
        initialAgent={readExampleParam(searchParams.agent)}
        canTeam={canTeam}
      />
    </div>
  );
}
