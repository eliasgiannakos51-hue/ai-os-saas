"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Rocket, SearchX, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { EmptyState } from "@/components/empty-state";
import { PaginationControls } from "@/components/pagination-controls";
import { SortToggle } from "@/components/sort-toggle";
import { ListLayout } from "@/components/ui/list-layout";
import { CardGrid } from "@/components/ui/entity-card";
import { MissionCard } from "@/components/mission/mission-card";
import { MissionDetail, type MissionDetailTab } from "@/components/mission/mission-detail";
import { MissionForm } from "@/components/mission/mission-form";
import { ResumedWorkNotice } from "@/components/jobs/resumed-work-notice";
import { useSortAndPaginate } from "@/lib/use-sort-and-paginate";
import { isActiveMission } from "@/lib/mission-progress";
import { OPEN_GOAL } from "@/lib/goals/today";
import type { Mission, MissionStatus } from "@/types/mission";
import { matchesSearch } from "@/lib/text/search-match";

const MISSION_STATUSES: MissionStatus[] = ["planning", "in_progress", "completed", "failed"];

const STATUS_LABEL_KEYS: Record<MissionStatus, string> = {
  planning: "statusPlanning",
  in_progress: "statusInProgress",
  completed: "statusCompleted",
  failed: "statusFailed",
};

export function MissionList({
  missions,
  scheduledStepIndicesByMission = {},
  favoritedIds = [],
  energyLevel = null,
  withDates = false,
  withMeasure = false,
}: {
  missions: Mission[];
  // Keyed by mission id — see dashboard/mission/page.tsx, passed straight
  // through to the detail panel so it can show "Scheduled" instead of the
  // schedule button for a step that already has one pending.
  scheduledStepIndicesByMission?: Record<string, number[]>;
  /** Mission ids the user has starred — one batched query on the page,
   *  not a fetch per card. */
  favoritedIds?: string[];
  /** Latest energy check-in (1-5), resolved server-side on the page. */
  energyLevel?: number | null;
  /** The switch "goal-dates". */
  withDates?: boolean;
  /** A number for each goal (the switch "goal-measure"). */
  withMeasure?: boolean;
}) {
  const t = useTranslations("dashboard.mission");
  const tModule = useTranslations("module");
  const tCommon = useTranslations("common");
  const [showForm, setShowForm] = useState(missions.length === 0);
  const [prefill, setPrefill] = useState<{ text: string; nonce: number } | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selected, setSelected] = useState<{ id: string; tab: MissionDetailTab } | null>(null);
  const panel = useRef<HTMLDivElement | null>(null);
  const favoritedSet = useMemo(() => new Set(favoritedIds), [favoritedIds]);

  // DEEP LINK FOR ?mission=<id> — V4.6 #11.2/#11.3.
  //
  // Which plan is open lived only in the state above, so a plan had no
  // address, and everything that wanted to send somebody to one sent them
  // here instead: lib/favoritable.ts returned the bare list URL for a
  // STARRED mission, and Create Studio's confirmation link said "made it
  // here -> Plans" and then showed every plan the account has.
  //
  // Read from window.location rather than useSearchParams, and only on
  // mount: same reason website-builder-workspace.tsx gives — this is a
  // client component inside a page that would otherwise need a Suspense
  // boundary, and the value is wanted once.
  //
  // Only if the id is on this page. A stale or foreign id opens nothing
  // rather than opening a panel with no plan in it.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("mission");
    if (requested && missions.some((m) => m.id === requested)) {
      setSelected({ id: requested, tab: "steps" });
      setShowForm(false);
      // With the calendar above it, the goal that was asked for would open under the fold.
      if (withDates) requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "start" }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A link to a goal on this same page (today's band, the calendar) changes the address and mounts nothing: it says so itself.
  useEffect(() => {
    const open = (e: Event) => {
      const id = String((e as CustomEvent).detail ?? "");
      if (!missions.some((m) => m.id === id)) return;
      setSelected({ id, tab: "steps" });
      setShowForm(false);
      requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    };
    window.addEventListener(OPEN_GOAL, open);
    return () => window.removeEventListener(OPEN_GOAL, open);
  }, [missions]);

  const filtered = useMemo(() => {
    const q = query.trim();
    return missions.filter((mission) => {
      if (statusFilter && mission.status !== statusFilter) return false;
      if (!q) return true;
      const steps = (mission.plan_steps?.steps ?? []).map((s) => s.text).join(" ");
      return matchesSearch(`${mission.goal} ${steps}`, q);
    });
  }, [missions, query, statusFilter]);

  // Active missions (planning/in_progress) surface first regardless of
  // age, so a user with many finished missions doesn't have to scroll
  // past all of them to find what's still in progress — stable within
  // each group (the shared hook keeps the sort order inside each half).
  const ordered = useMemo(() => {
    const active = filtered.filter(isActiveMission);
    const finished = filtered.filter((m) => !isActiveMission(m));
    return [...active, ...finished];
  }, [filtered]);

  const { sortOrder, setSortOrder, page, setPage, totalPages, paginated, alphabetical } =
    useSortAndPaginate(ordered, `${query}|${statusFilter}`, (m) => m.goal);

  const selectedMission = selected ? missions.find((m) => m.id === selected.id) ?? null : null;

  return (
    <div className="space-y-6">
      {selectedMission && (
        <div ref={panel} className="scroll-mt-20">
          <MissionDetail
            key={selectedMission.id}
            mission={selectedMission}
            scheduledStepIndices={scheduledStepIndicesByMission[selectedMission.id] ?? []}
            initialFavorited={favoritedSet.has(selectedMission.id)}
            initialTab={selected?.tab ?? "steps"}
            energyLevel={energyLevel}
            withDates={withDates}
            withMeasure={withMeasure}
            onClose={() => setSelected(null)}
          />
        </div>
      )}

      <ListLayout
        newAction={
          showForm ? (
            <div className="panel-pop-in relative">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                aria-label={tCommon("cancel")}
                title={tCommon("cancel")}
                className="absolute end-3 top-3 z-[2] flex h-11 w-11 items-center justify-center rounded-item text-muted transition-colors duration-150 hover:bg-panel-hover hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
              <MissionForm onCreated={() => setShowForm(false)} prefill={prefill} />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-card bg-button px-4 py-2 text-sm font-semibold text-button-ink transition-all duration-200 hover:opacity-90"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> {t("newMission")}
            </button>
          )
        }
        searchValue={query}
        onSearchChange={setQuery}
        searchPlaceholder={tModule("searchPlaceholder")}
        filters={
          <>
            <SortToggle sortOrder={sortOrder} onChange={setSortOrder} alphabetical={alphabetical} />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label={tModule("filterBy", { label: t("statusFilterLabel") })}
              className="min-h-[44px] rounded-full border border-border bg-input px-3 py-1.5 text-xs text-foreground outline-none transition-colors duration-150 focus:border-foreground/60"
            >
              <option value="">{tModule("filterAll", { label: t("statusFilterLabel") })}</option>
              {MISSION_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {t(STATUS_LABEL_KEYS[status])}
                </option>
              ))}
            </select>
          </>
        }
        meta={
          <span className="text-xs text-muted">
            {tModule("resultCount", { count: filtered.length, total: missions.length })}
          </span>
        }
      >
        {/* A PLAN THAT IS STILL BEING MADE. Outside the form on purpose:
            the form is behind a toggle, and the moment this matters is
            exactly the moment the user has come back to a closed form and
            is deciding whether to open it and ask again. A plan costs real
            credits; being told one is already on its way is what stops the
            second one. */}
        <ResumedWorkNotice kind="mission_plan" />

        {missions.length === 0 ? (
          // The form is already on this page — collapsed when there are
          // missions, open when there are none — so the press only has to
          // make sure it is open and hand it the goal.
          <EmptyState
            icon={Rocket}
            title={t("empty.title")}
            example={t("empty.example")}
            onExample={(text) => {
              setShowForm(true);
              setPrefill((current) => ({ text, nonce: (current?.nonce ?? 0) + 1 }));
            }}
          >
            {t("empty.why")}
          </EmptyState>
        ) : filtered.length === 0 ? (
          <EmptyState icon={SearchX}>{tModule("noMatches", { query })}</EmptyState>
        ) : (
          <>
            <CardGrid>
              {paginated.map((mission, i) => (
                <MissionCard
                  key={mission.id}
                  mission={mission}
                  index={i}
                  selected={selected?.id === mission.id}
                  initialFavorited={favoritedSet.has(mission.id)}
                  onOpen={(tab) => setSelected({ id: mission.id, tab: tab ?? "steps" })}
                />
              ))}
            </CardGrid>
            <PaginationControls page={page} totalPages={totalPages} onChange={setPage} />
          </>
        )}
      </ListLayout>
    </div>
  );
}
