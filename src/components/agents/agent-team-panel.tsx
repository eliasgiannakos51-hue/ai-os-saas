"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Trash2, Users } from "lucide-react";
import {
  MAX_ROLE_BRIEF,
  MAX_ROLE_NAME,
  MAX_TEAM_ROLES,
  TEAM_PRESETS,
  TEAM_PRESET_IDS,
  normaliseTeam,
  teamWriteCalls,
  type AgentTeam,
  type TeamRole,
} from "@/lib/agents/agent-team";

/**
 * THE TEAM, in the agent's settings panel (switch "agent-teams";
 * lib/agents/agent-team.ts says what a team does at run time). Start
 * from a ready team or write the members yourself; each member gets a
 * name, a part and a quick or a careful model; a reviewer is one tick.
 * Saved on its own button through PATCH /api/agents/[id] { team }.
 */
export function AgentTeamPanel({
  initial,
  busy,
  onSave,
}: {
  initial: AgentTeam | null;
  busy: boolean;
  onSave: (team: AgentTeam | null) => void;
}) {
  const t = useTranslations("dashboard.agents.team");
  const [roles, setRoles] = useState<TeamRole[]>(initial?.roles ?? []);
  const [review, setReview] = useState(initial?.review ?? true);
  const team = normaliseTeam({ roles, review });
  // Each key written out, so the message slicer can see which ones this screen needs.
  const presetLabel: Record<string, string> = {
    research: t("presets.research"),
    marketing: t("presets.marketing"),
    analysis: t("presets.analysis"),
  };
  const field = "min-h-[44px] w-full rounded-item bg-panel-hover px-2 text-xs text-foreground";

  const setRole = (i: number, patch: Partial<TeamRole>) => setRoles(roles.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <div data-testid="agents-panel-team">
      <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
        <Users className="h-3.5 w-3.5" aria-hidden="true" />
        {t("title")}
      </p>
      <p className="mb-2 text-[11px] leading-relaxed text-muted">{t("hint")}</p>
      <div className="mb-2 flex flex-wrap gap-1">
        {TEAM_PRESET_IDS.map((id) => (
          <button
            key={id}
            type="button"
            data-testid="agents-team-preset"
            className="chip-link min-h-[44px] gap-1.5 text-xs"
            onClick={() => {
              setRoles(TEAM_PRESETS[id].roles.map((r) => ({ ...r })));
              setReview(TEAM_PRESETS[id].review);
            }}
          >
            {presetLabel[id] ?? id}
          </button>
        ))}
      </div>
      <ol className="space-y-2">
        {roles.map((role, i) => (
          <li key={i} className="space-y-1 rounded-item bg-panel p-2" data-testid="agents-team-role">
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-muted">{i + 1}.</span>
              <input value={role.name} maxLength={MAX_ROLE_NAME} onChange={(e) => setRole(i, { name: e.target.value })} placeholder={t("namePlaceholder")} aria-label={t("namePlaceholder")} className={field} />
              <button type="button" onClick={() => setRoles(roles.filter((_, j) => j !== i))} aria-label={t("remove")} title={t("remove")} className="chip-link min-h-[44px]">
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <textarea value={role.brief} maxLength={MAX_ROLE_BRIEF} rows={2} onChange={(e) => setRole(i, { brief: e.target.value })} placeholder={t("briefPlaceholder")} aria-label={t("briefPlaceholder")} className={`${field} py-1.5`} />
            <select value={role.model} onChange={(e) => setRole(i, { model: e.target.value === "fast" ? "fast" : "strong" })} aria-label={t("modelLabel")} className={field}>
              <option value="strong">{t("model.strong")}</option>
              <option value="fast">{t("model.fast")}</option>
            </select>
          </li>
        ))}
      </ol>
      {roles.length < MAX_TEAM_ROLES ? (
        <button type="button" data-testid="agents-team-add" onClick={() => setRoles([...roles, { name: "", brief: "", model: "strong" }])} className="chip-link mt-2 min-h-[44px] gap-1.5 text-xs">
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {t("add")}
        </button>
      ) : null}
      <label className="mt-2 flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} data-testid="agents-team-review" className="accent-foreground" />
        {t("review")}
      </label>
      <p className="mt-1 text-[11px] text-muted" data-testid="agents-team-calls">
        {team ? t("calls", { count: teamWriteCalls(team) }) : t("single")}
      </p>
      <div className="mt-2 flex flex-wrap gap-1">
        <button type="button" disabled={busy || !team} onClick={() => team && onSave(team)} data-testid="agents-team-save" className="chip-link min-h-[44px] gap-1.5 text-xs">
          {t("save")}
        </button>
        {initial ? (
          <button type="button" disabled={busy} onClick={() => { setRoles([]); onSave(null); }} data-testid="agents-team-clear" className="chip-link min-h-[44px] gap-1.5 text-xs">
            {t("clear")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
