import "server-only";
import { MADE_FROM } from "@/lib/origin/origin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLASSIFIER_MODULES } from "@/lib/classifier-modules";
import {
  IN_PROJECT,
  isUuid,
  projectEdgeFilter,
  projectMembers,
  projectContextModules,
  rowsPerModuleInProject,
  MAX_MEMBERS,
} from "@/lib/projects/project";
import { computeHealthScore, CONSISTENCY_WINDOW_DAYS, type HealthScoreResult } from "@/lib/health-score";
import { loadLatestEnergyCheckIn, type EnergyCheckIn } from "@/lib/energy-checkins";
import { logApiError } from "@/lib/log-error";
import type { Mission } from "@/types/mission";
import { enModuleTitle } from "@/lib/module-labels";
import { truncate } from "@/lib/text/truncate";
import { DAY_MS } from "@/lib/time-constants";

const PER_MODULE_LIMIT = 5;
const MAX_HEADLINE_LENGTH = 60;

const MISSION_RECENT_DAYS = 14;

export type UserFullContext = {
  /** `slug` is carried alongside the display title so a caller can
   *  decide which modules to send (lib/ai/module-relevance.ts) without
   *  matching on a translated string. */
  moduleSummaries: {
    slug: string;
    title: string;
    headlines: string[];
    /** THE ROWS THE HEADLINES CAME FROM — id and timestamp, so an answer
     *  built on them can say which entries it read and link to them
     *  (lib/chat/provenance.ts). Same rows, same order; nothing extra is
     *  queried for this, because `select("*")` already returns both. */
    rows: { id: string | null; headline: string; atMs: number | null }[];
    /** When this module was last written in. Carried so a caller
     *  narrowing the context can keep the modules the user is actually
     *  working in, rather than the ones that happen to come first in a
     *  config array. Null when nothing is dated. */
    lastActivityMs: number | null;
  }[];
  /** Every module the scan LOOKED AT and found empty. An empty module is
   *  information — it is what turns "I have no data" into "you have
   *  nothing in Finance yet" — and a caller that only sees the non-empty
   *  summaries cannot recover it. */
  emptyModules: { slug: string; title: string }[];
  /** The per-module row cap the scan ran under, so a reader of this
   *  object cannot mistake `rows.length` for a total. */
  perModuleCap: number;
  activeMissions: { goal: string; stepsCompleted: number; stepsTotal: number }[];
  latestEnergyCheckIn: EnergyCheckIn | null;
  healthScore: HealthScoreResult;
  knowledgeGraphLinkCount: number;
  knowledgeGraphLinksThisWeek: number;
  /** «What Ionexa knows» (Κομμάτι 4) — the project's own hand-written
   *  notes, verbatim. Null unscoped, or scoped to a project with nothing
   *  written yet. Rendered into the prompt by both
   *  buildUserContextPromptAddition* functions below, below the module
   *  summaries, so it reads as the owner's own word on the project
   *  rather than one more scanned row. */
  projectNotes: string | null;
};

type ModuleScan = {
  slug: string;
  title: string;
  headlines: string[];
  rows: { id: string | null; headline: string; atMs: number | null }[];
  hasRows: boolean;
  lastActivityMs: number | null;
  activeDays: Set<string>;
};

// "AI Life Context" — the single place every AI-calling endpoint (see
// api/chat/route.ts, api/create/route.ts) pulls a consolidated picture of
// the user from: recent entries across every module, active missions, the
// latest energy check-in, the Business Health Score (lib/health-score.ts),
// and Knowledge Graph connection counts. Bounded, best-effort scans
// throughout (same "small, per-module cap" trade-off as
// lib/chat/mentor-context.ts) — this runs on every single AI request per
// the brief, so keeping each query cheap matters more than usual.
//
// EVERY QUERY IN HERE FILTERS ON user_id EXPLICITLY, and that is not
// belt-and-braces. It used to rely entirely on RLS, which is only true
// for a client carrying the user's session — and TWO CALLERS pass the
// SERVICE-ROLE client, for which RLS does not apply at all:
// lib/jobs/handlers/create.ts and lib/jobs/handlers/mission-plan.ts both
// run in the background worker, which has no session to hold. Under that
// client the unfiltered `.from(table).select("*").limit(n)` returned the
// newest rows in the TABLE rather than the newest rows of THIS USER — so
// on any database with more than one account, one customer's ideas,
// leads, finance entries and missions were folded into another
// customer's prompt, and the model answered out of them.
//
// api/agents/build/route.ts had spotted the hazard and worked around it
// by calling this from the route instead of the worker. A workaround at
// one call site is not a fix: the guarantee belongs HERE, where it holds
// whatever client is handed in.
export async function getUserFullContext(
  supabase: SupabaseClient,
  userId: string,
  projectId?: string | null
): Promise<UserFullContext> {
  const now = Date.now();
  const weekAgoIso = new Date(now - CONSISTENCY_WINDOW_DAYS * DAY_MS).toISOString();

  // THE SAME BUDGET, SPENT ON FEWER MODULES — lib/projects/project.ts.
  //
  // The thirteen-module pass below still runs and is still what the
  // Business Health Score, the active-days count and the empty-module
  // list are computed from: those are statements about the BUSINESS, and
  // a project must not quietly change what they mean. What a project
  // changes is the part that costs money — the headlines that go into the
  // prompt. Inside one, they are replaced by a deeper read of the
  // project's own rows, and `perModuleCap` (which the provenance line
  // under every answer prints) becomes the deeper number, so the screen
  // says how far the answer actually looked.
  const scope = await loadProjectScope(supabase, userId, projectId);

  const [perModule, missionsResult, latestEnergyCheckIn, totalLinksResult, recentLinksResult] =
    await Promise.all([
      Promise.all(CLASSIFIER_MODULES.map((config) => scanModule(supabase, config, now, userId))),
      supabase.from("ai_missions").select("*").eq("user_id", userId),
      loadLatestEnergyCheckIn(supabase, userId),
      supabase.from("entity_links").select("id", { count: "exact", head: true }).eq("user_id", userId).neq("relationship_type", MADE_FROM),
      supabase
        .from("entity_links")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .neq("relationship_type", MADE_FROM)
        .gte("created_at", weekAgoIso),
    ]);

  if (missionsResult.error) {
    logApiError("user-context:getUserFullContext", missionsResult.error, { stage: "missions" });
  }
  const missions = (missionsResult.data as Mission[] | null) ?? [];

  const activeMissions = missions
    .filter((m) => m.status === "planning" || m.status === "in_progress")
    .map((m) => {
      const steps = m.plan_steps?.steps ?? [];
      return {
        goal: m.goal,
        stepsCompleted: steps.filter((s) => s.status === "completed").length,
        stepsTotal: steps.length,
      };
    });

  // Same "missions touched recently" approximation used by the Business
  // Health Score widget (overview/page.tsx) — ai_missions has no per-step
  // completed_at, but its updated_at trigger fires exactly when a step is
  // completed (see mission-card.tsx's buildStep), so this is the closest
  // real signal available without a schema change.
  const missionStepsCompletedRecent = missions
    .filter((m) => now - new Date(m.updated_at).getTime() < MISSION_RECENT_DAYS * DAY_MS)
    .reduce(
      (sum, m) => sum + (m.plan_steps?.steps ?? []).filter((s) => s.status === "completed").length,
      0
    );

  const lastActivityMs = perModule.reduce<number | null>((latest, m) => {
    if (m.lastActivityMs === null) return latest;
    return latest === null || m.lastActivityMs > latest ? m.lastActivityMs : latest;
  }, null);

  const activeDays = new Set<string>();
  for (const m of perModule) {
    for (const day of m.activeDays) activeDays.add(day);
  }

  const healthScore = computeHealthScore({
    lastActivityMs,
    modulesWithActivity: perModule.filter((m) => m.hasRows).length,
    totalModules: CLASSIFIER_MODULES.length,
    missionStepsCompletedRecent,
    activeDaysThisWeek: activeDays.size,
  });

  const unscopedSummaries = perModule
    .filter((m) => m.headlines.length > 0)
    .map((m) => ({
      slug: m.slug,
      title: m.title,
      headlines: m.headlines,
      rows: m.rows,
      lastActivityMs: m.lastActivityMs,
    }));

  // Inside a project, the prompt's headlines are the project's own rows,
  // read deeper. A scope that came back with nothing readable (every
  // member is a file, or the deeper read failed) leaves the unscoped
  // summaries in place: no worse than no project, which is the promise
  // rowsPerModuleInProject makes at the other end.
  const scopedSummaries = scope ? await scanProjectModules(supabase, userId, scope, now) : [];
  const moduleSummaries = scopedSummaries.length > 0 ? scopedSummaries : unscopedSummaries;

  // THE EMPTY ONES, KEPT. The filter above is right for the prompt — a
  // module with nothing in it contributes no headlines — but it is what
  // makes "I have no data" the only possible refusal. Knowing WHICH
  // modules are empty is what turns that into "you have nothing in
  // Finance yet; add an entry and I can answer".
  const emptyModules = perModule
    .filter((m) => m.headlines.length === 0)
    .map((m) => ({ slug: m.slug, title: m.title }));

  return {
    moduleSummaries,
    emptyModules,
    perModuleCap: scopedSummaries.length > 0 ? scope!.rowsPerModule : PER_MODULE_LIMIT,
    activeMissions,
    latestEnergyCheckIn,
    healthScore,
    knowledgeGraphLinkCount: totalLinksResult.count ?? 0,
    knowledgeGraphLinksThisWeek: recentLinksResult.count ?? 0,
    projectNotes: scope?.notes ?? null,
  };
}

type ProjectScope = {
  /** How many rows per module the project's budget buys — project.ts. */
  rowsPerModule: number;
  /** Member ids, per classifier table. Only the tables the scan walks. */
  idsByTable: Map<string, string[]>;
  /** «What Ionexa knows» — the project's own `notes` column, verbatim.
   *  Null means nothing written, same meaning as the column itself. */
  notes: string | null;
};

/**
 * The project's own rows, or null.
 *
 * NULL FOR EVERY REASON, DELIBERATELY: no project asked for, an id that
 * is not one, a read that failed, a project of nothing but files. The
 * caller treats all of them the same way — it keeps the unscoped context
 * — because a chat that silently loses its context is a worse failure
 * than one that is merely not narrowed.
 */
async function loadProjectScope(
  supabase: SupabaseClient,
  userId: string,
  projectId: string | null | undefined
): Promise<ProjectScope | null> {
  if (!isUuid(projectId)) return null;
  try {
    const [edgesResult, projectResult] = await Promise.all([
      supabase
        .from("entity_links")
        .select("source_table, source_id, target_table, target_id, relationship_type")
        // EXPLICIT, not left to RLS — the same reason as scanModule below:
        // two job handlers call this with the service-role client.
        .eq("user_id", userId)
        .eq("relationship_type", IN_PROJECT)
        .or(projectEdgeFilter(projectId))
        .limit(MAX_MEMBERS * 2),
      // «What Ionexa knows» (Κομμάτι 4) — scoped by user_id EXPLICITLY,
      // same reason: the service-role client has no RLS to fall back on.
      supabase.from("projects").select("notes").eq("id", projectId).eq("user_id", userId).maybeSingle(),
    ]);
    const { data, error } = edgesResult;
    if (error || !data) {
      if (error) logApiError("user-context:loadProjectScope", error, { projectId });
      return null;
    }
    if (projectResult.error) {
      logApiError("user-context:loadProjectScope", projectResult.error, { projectId, stage: "notes" });
    }
    const notes = (projectResult.data?.notes as string | null) ?? null;
    const members = projectMembers(data, projectId);
    const readable = new Set(projectContextModules(members));
    const idsByTable = new Map<string, string[]>();
    for (const member of members) {
      if (!readable.has(member.table)) continue;
      idsByTable.set(member.table, [...(idsByTable.get(member.table) ?? []), member.id]);
    }
    // NOTES KEEP THE SCOPE ALIVE EVEN WITH NOTHING ELSE IN THE PROJECT —
    // a brand-new project with a paragraph of hand-written notes and
    // nothing added to it yet is still worth scoping to; the old
    // idsByTable.size === 0 check alone would have dropped the notes
    // along with the (correctly) empty module read.
    if (idsByTable.size === 0 && !notes) return null;
    return { rowsPerModule: rowsPerModuleInProject(idsByTable.size), idsByTable, notes };
  } catch (err) {
    logApiError("user-context:loadProjectScope", err, { projectId });
    return null;
  }
}

/** The same scan as below, restricted to a project's members and given its deeper limit. */
async function scanProjectModules(
  supabase: SupabaseClient,
  userId: string,
  scope: ProjectScope,
  now: number
): Promise<UserFullContext["moduleSummaries"]> {
  const configs = CLASSIFIER_MODULES.filter((c) => scope.idsByTable.has(c.table));
  const scans = await Promise.all(
    configs.map((config) =>
      scanModule(supabase, config, now, userId, {
        ids: scope.idsByTable.get(config.table) ?? [],
        limit: scope.rowsPerModule,
      })
    )
  );
  return scans
    .filter((m) => m.headlines.length > 0)
    .map((m) => ({
      slug: m.slug,
      title: m.title,
      headlines: m.headlines,
      rows: m.rows,
      lastActivityMs: m.lastActivityMs,
    }));
}

async function scanModule(
  supabase: SupabaseClient,
  config: (typeof CLASSIFIER_MODULES)[number],
  now: number,
  userId: string,
  scope?: { ids: string[]; limit: number }
): Promise<ModuleScan> {
  const empty: ModuleScan = {
    slug: config.slug,
    title: enModuleTitle(config),
    headlines: [],
    rows: [],
    hasRows: false,
    lastActivityMs: null,
    activeDays: new Set(),
  };

  try {
    const base = supabase
      .from(config.table)
      .select("*")
      // EXPLICIT, not left to RLS. See the note on getUserFullContext:
      // this same query runs under the service-role client in two job
      // handlers, where RLS does not apply at all.
      .eq("user_id", userId);
    // Inside a project the rows are named, not merely filtered: `.in`
    // over the member ids, so a row that was never added to the project
    // cannot arrive in its context by being recent.
    const { data, error } = await (scope ? base.in("id", scope.ids) : base)
      .order("created_at", { ascending: false })
      .limit(scope ? scope.limit : PER_MODULE_LIMIT);

    if (error || !data) {
      if (error) logApiError("user-context:scanModule", error, { table: config.table });
      return empty;
    }

    const rows = data as Record<string, unknown>[];
    // ONE LIST, TWO VIEWS. The headlines are what goes into the prompt
    // and `carried` is what the provenance line names; deriving them
    // separately lets a blank headline drop from one and not the other,
    // and then the source list credits an entry the model never saw.
    const carried = rows
      .map((row) => {
        const raw = String(row[config.headlineKey] ?? "").trim();
        const at = new Date(String(row.created_at)).getTime();
        return {
          id: typeof row.id === "string" ? row.id : null,
          headline: truncate(raw, MAX_HEADLINE_LENGTH),
          atMs: Number.isFinite(at) ? at : null,
          raw,
        };
      })
      .filter((r) => r.raw.length > 0)
      .map(({ raw: _raw, ...rest }) => rest);
    const headlines = carried.map((r) => r.headline);

    const lastActivityMs = rows[0] ? new Date(String(rows[0].created_at)).getTime() : null;

    const activeDays = new Set<string>();
    for (const row of rows) {
      const ms = new Date(String(row.created_at)).getTime();
      if (now - ms < CONSISTENCY_WINDOW_DAYS * DAY_MS) {
        activeDays.add(new Date(ms).toISOString().slice(0, 10));
      }
    }

    return {
      slug: config.slug,
      title: enModuleTitle(config),
      headlines,
      rows: carried,
      hasRows: rows.length > 0,
      lastActivityMs,
      activeDays,
    };
  } catch (err) {
    logApiError("user-context:scanModule", err, { table: config.table });
    return empty;
  }
}

function formatModuleLines(summaries: UserFullContext["moduleSummaries"]): string {
  return summaries.map((m) => `- ${m.title}: ${m.headlines.join(", ")}`).join("\n");
}

// Greek variant — appended in api/chat/route.ts, matching that file's own
// system-prompt language.
export function buildUserContextPromptAdditionGreek(context: UserFullContext): string {
  const parts: string[] = [`Business Health Score: ${context.healthScore.score}/100.`];

  if (context.moduleSummaries.length > 0) {
    parts.push(`Πρόσφατες εγγραφές ανά ενότητα:\n${formatModuleLines(context.moduleSummaries)}`);
  }
  if (context.projectNotes) {
    parts.push(`Σημειώσεις που έγραψε ο χρήστης για αυτό το Project:\n${context.projectNotes}`);
  }
  if (context.activeMissions.length > 0) {
    const missionLines = context.activeMissions
      .map((m) => `- "${m.goal}" (${m.stepsCompleted}/${m.stepsTotal} βήματα ολοκληρωμένα)`)
      .join("\n");
    parts.push(`Ενεργές αποστολές:\n${missionLines}`);
  }
  if (context.latestEnergyCheckIn) {
    const noteText = context.latestEnergyCheckIn.note ? ` ("${context.latestEnergyCheckIn.note}")` : "";
    parts.push(`Πιο πρόσφατο energy check-in: επίπεδο ${context.latestEnergyCheckIn.energyLevel}/5${noteText}.`);
  }
  parts.push(
    `Knowledge Graph: ${context.knowledgeGraphLinkCount} συνδέσεις συνολικά (${context.knowledgeGraphLinksThisWeek} αυτή την εβδομάδα).`
  );

  return `\n\nΠλήρες πλαίσιο χρήστη (χρησιμοποίησέ το ΜΟΝΟ όταν είναι σχετικό με το ερώτημα, μην το απαριθμείς άσχετα):\n${parts.join("\n\n")}`;
}

// English variant — appended in api/create/route.ts, matching that file's
// own (English) system-prompt language.
export function buildUserContextPromptAdditionEnglish(context: UserFullContext): string {
  const parts: string[] = [`Business Health Score: ${context.healthScore.score}/100.`];

  if (context.moduleSummaries.length > 0) {
    parts.push(`Recent entries per module:\n${formatModuleLines(context.moduleSummaries)}`);
  }
  if (context.projectNotes) {
    parts.push(`Notes the user wrote for this project:\n${context.projectNotes}`);
  }
  if (context.activeMissions.length > 0) {
    const missionLines = context.activeMissions
      .map((m) => `- "${m.goal}" (${m.stepsCompleted}/${m.stepsTotal} steps completed)`)
      .join("\n");
    parts.push(`Active missions:\n${missionLines}`);
  }
  if (context.latestEnergyCheckIn) {
    const noteText = context.latestEnergyCheckIn.note ? ` ("${context.latestEnergyCheckIn.note}")` : "";
    parts.push(`Most recent energy check-in: level ${context.latestEnergyCheckIn.energyLevel}/5${noteText}.`);
  }
  parts.push(
    `Knowledge Graph: ${context.knowledgeGraphLinkCount} total connections (${context.knowledgeGraphLinksThisWeek} this week).`
  );

  return `\n\nFull user context (use it ONLY when relevant to the request, don't recite it unprompted):\n${parts.join("\n\n")}`;
}
