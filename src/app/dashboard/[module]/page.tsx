import { pageTitle } from "@/lib/page-title";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/dashboard/page-header";
import { ErrorMessage } from "@/components/error-message";
import { GenericList } from "@/components/modules/generic-list";
import { FinanceQuickEntry } from "@/components/finance/finance-quick-entry";
import { ReceiptPhoto } from "@/components/finance/receipt-photo";
import { FinanceMonth } from "@/components/finance/finance-month";
import { SalesStages, type StagedLead } from "@/components/sales/sales-stages";
import { SalesBoard } from "@/components/sales/sales-board";
import { ImportFile } from "@/components/import/import-file";
import { isFileTarget } from "@/lib/import/file-read";
import { NextMonths } from "@/components/finance/next-months";
import { readChances, type BoardLead } from "@/lib/sales/pipeline";
import { isLeadStage } from "@/lib/sales/stages";
import { profileFor } from "@/lib/business/store";
import { getModule } from "@/lib/modules";
import { RECORD_CAP } from "@/lib/record-cap";
import { MODULE_ICONS } from "@/lib/module-icons";
import type { ModuleRecord } from "@/types/module-record";
import { loadLinkedEntities } from "@/lib/entity-links";
import { loadFavoriteIds } from "@/lib/favorites";
import { AutomationRealizeList } from "@/components/automation/automation-realize-list";
import { AutomationActiveList } from "@/components/automation/automation-active-list";
import type { UserAutomation } from "@/types/user-automation";
import { isFeatureOn } from "@/lib/flags/flags";
import { AutomationShell } from "@/components/automations/automation-shell";
import { sharedFor } from "@/lib/templates/store";
import type { FlowBody } from "@/lib/templates/strip";
import { loadAutomationPage } from "@/lib/automations/page-data";
import { readExampleParam } from "@/lib/overview/first-screen-examples";

// The 12 business modules share this one route, so they shared one
// COUNT: 12 /^ {4}slug: "/ in src/lib/modules.ts
// English title too: `moduleConfig.title` is the author's string, not the
// reader's. `titleKey` is the config's own `sidebar.items.*` key — the
// same one the sidebar link and the favorites grouping read — so
// /dashboard/finance puts the same word in the tab as in the nav that got
// you there, and a renamed module cannot leave the tab behind.
export async function generateMetadata(
  props: {
    params: Promise<{ module: string }>;
  }
): Promise<Metadata> {
  const params = await props.params;
  const moduleConfig = getModule(params.module);
  if (!moduleConfig) return pageTitle("pageTitle.notFound");
  return pageTitle(moduleConfig.titleKey);
}

export default async function ModulePage(
  props: {
    params: Promise<{ module: string }>;
    searchParams: Promise<{ run?: string; flow?: string; projectId?: string; said?: string }>;
  }
) {
  const params = await props.params;
  const moduleConfig = getModule(params.module);

  if (!moduleConfig) {
    notFound();
  }

  const t = await getTranslations();
  const supabase = await createClient();

  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  // AUTOMATIONS AS BOXES (MASTER 16, package 30), for everybody since
  // 2026-10-23: the tool in the shell, INSTEAD of the list below. The
  // one-sentence automations keep running — the shell shows them too.
  const isAutomationModule = moduleConfig.slug === "automation";
  if (isAutomationModule) {
    const searchParams = await props.searchParams;
    // The two switches of 2026-11-05 (the owner, after the automation
    // videos), read before the page's data: closed, the minutes are not
    // even read, and the gallery is not drawn.
    const [simplePro, templatesOn, timeSavedOn, , canvasCardsOn, groupsSubflowsOn] = await Promise.all([
      // «Simple | Pro» (directive 55 Κομμάτι 1). Off reads as the screen
      // before it: the boxes, no switch. It fails towards 'staff'
      // (lib/flags/flags.ts), so a customer never meets a half-built
      // level and the configurator they already had never disappears.
      isFeatureOn("agents-automations-pro", user),
      isFeatureOn("automation-templates", user),
      isFeatureOn("automation-time-saved", user),
      isFeatureOn("automation-advanced-nodes", user),
      // The n8n canvas of 2026-11-26. Closed for customers (staff only until
      // the owner opens them on /dashboard/system-health). The other two,
      // "automation-real-logic" and "automation-run-outputs", are read in
      // lib/automations/runner.ts, where the run happens.
      isFeatureOn("automation-canvas-cards", user),
      isFeatureOn("automation-groups-subflows", user),
    ]);
    const sharedOn = await isFeatureOn("shared-templates", user);
    const shared = sharedOn ? (await sharedFor("automation", await getLocale())).map((s) => ({ id: s.id, name: s.name, about: s.about, body: s.body as FlowBody })) : null;
    const data = await loadAutomationPage(user, searchParams.run, searchParams.flow, searchParams.projectId, timeSavedOn, simplePro, canvasCardsOn);
    return (
      <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
        <AutomationShell
          initialFlows={data.flows}
          initialRuns={data.runs}
          initialOpenId={data.openId}
          initialRunId={data.runId}
          prices={data.prices}
          configured={Boolean(process.env.ANTHROPIC_API_KEY)}
          connected={data.connected}
          older={data.older}
          initialProjectId={data.projectId}
          initialSaid={readExampleParam(searchParams.said)}
          simplePro={simplePro}
          templates={templatesOn}
          shared={shared}
          canvasCards={canvasCardsOn}
          groupsSubflows={groupsSubflowsOn}
          initialMinutesSaved={data.minutesSaved}
          initialDoneRuns={data.doneRuns}
          initialModes={data.modes}
          initialPendingApprovals={data.pendingApprovals}
        />
      </div>
    );
  }

  // CAPPED, AND THE PAGE SAYS SO. This read every row the account had
  // ever created, with every column, on every visit — and then paginated
  // in the browser, so the controls at the bottom never saved a byte.
  // See lib/record-cap.ts for why the number is high rather than small.
  const { data: records, error } = await supabase
    .from(moduleConfig.table)
    .select("*")
    .order("created_at", { ascending: false })
    .limit(RECORD_CAP);

  const recordIds = (records as ModuleRecord[] | null)?.map((r) => r.id) ?? [];
  const [linkedEntities, favoritedIds] = await Promise.all([
    loadLinkedEntities(supabase, user.id, moduleConfig.table, recordIds),
    loadFavoriteIds(supabase, user.id, moduleConfig.table, recordIds),
  ]);

  // Real Automations — only the "automation" module gets these two extra
  // sections (Active Automations + "Make this real"), built on top of the
  // shared GenericList rather than inside it, so the other 12 modules are
  // untouched.
  let userAutomations: UserAutomation[] = [];
  if (isAutomationModule) {
    const { data: automationRows } = await supabase
      .from("user_automations")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(RECORD_CAP);
    userAutomations = (automationRows as UserAutomation[] | null) ?? [];
  }

  // FINANCES AND SALES (MASTER 16, package 18), behind the switch
  // "finance-sales": a sentence that becomes an entry above the finance
  // list, and every contact's stage with its reminder above the leads.
  const financeSales =
    (moduleConfig.slug === "finance" || moduleConfig.slug === "sales") && (await isFeatureOn("finance-sales", user));

  // SALES AS A BOARD (lib/sales/pipeline.ts), behind "sales-board", once 20270130000000_lead_board.sql has run:
  // a row that has no `touched_at` comes from a table without it, and then Sales is the list it always was.
  const rows = (records as Record<string, unknown>[] | null) ?? [];
  const board = financeSales && moduleConfig.slug === "sales" && rows.length > 0 && "touched_at" in rows[0]! && (await isFeatureOn("sales-board", user));

  return (
    <div className="min-h-full">
      <div className={`mx-auto px-4 py-8 sm:px-6 ${board ? "max-w-[112rem]" : "max-w-3xl"}`}>
        <PageHeader
          icon={MODULE_ICONS[moduleConfig.slug]}
          title={t(moduleConfig.titleKey)}
          helpKey="help.businessModule"
        />


        {error && (
          <ErrorMessage detail={`loading ${moduleConfig.table}: ${error.message}`} />
        )}

        {isFileTarget(moduleConfig.slug) && (await isFeatureOn("import-file", user)) ? <ImportFile into={moduleConfig.slug} /> : null}
        {isAutomationModule && <AutomationActiveList automations={userAutomations} />}
        {isAutomationModule && <AutomationRealizeList records={(records as ModuleRecord[]) ?? []} />}
        {financeSales && moduleConfig.slug === "finance" ? <FinanceQuickEntry /> : null}
        {moduleConfig.slug === "finance" && (await isFeatureOn("receipt-photo", user)) ? <ReceiptPhoto /> : null}
        {moduleConfig.slug === "finance" && (await isFeatureOn("finance-month", user)) ? <FinanceMonth stamp={((records as ModuleRecord[] | null) ?? []).slice(0, 50).map((r) => `${r.id}${r.updated_at ?? ""}`).join()} /> : null}
        {moduleConfig.slug === "finance" && (await isFeatureOn("next-months", user)) ? <NextMonths currency="EUR" stamp={((records as ModuleRecord[] | null) ?? []).slice(0, 50).map((r) => `${r.id}${r.updated_at ?? ""}`).join()} /> : null}
        {board ? (
          <SalesBoard
            drafts={await isFeatureOn("sales-drafts", user)}
            chances={readChances(user.user_metadata?.sales_chances)}
            currency={(await profileFor(supabase, user.id))?.currency ?? "EUR"}
            leads={rows.map((r): BoardLead => ({
              id: String(r.id),
              lead_name: String(r.lead_name ?? ""),
              stage: isLeadStage(r.stage) ? r.stage : "new",
              value: r.value === null || r.value === undefined ? null : Number(r.value),
              remind_at: (r.remind_at as string | null) ?? null,
              touched_at: (r.touched_at as string | null) ?? null,
              next_steps: (r.next_steps as string | null) ?? null,
              income_id: (r.income_id as string | null) ?? null,
            }))}
          />
        ) : financeSales && moduleConfig.slug === "sales" ? (
          <SalesStages
            drafts={await isFeatureOn("sales-drafts", user)}
            leads={((records as ModuleRecord[] | null) ?? []).map((r) => ({
              id: String(r.id),
              lead_name: String((r as Record<string, unknown>).lead_name ?? ""),
              stage: ((r as Record<string, unknown>).stage as string | null) ?? null,
              remind_at: ((r as Record<string, unknown>).remind_at as string | null) ?? null,
            })) satisfies StagedLead[]}
          />
        ) : null}

        <GenericList
          module={moduleConfig}
          cap={RECORD_CAP}
          records={(records as ModuleRecord[]) ?? []}
          linkedEntities={linkedEntities}
          favoritedIds={favoritedIds}
        />
      </div>
    </div>
  );
}
