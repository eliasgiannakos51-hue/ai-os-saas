"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { TeamEdits } from "@/components/team/team-edits";
import type { HereNow, ThingState } from "@/components/team/use-thing";

/** What is said where the saving is said. */
export function useStateLine(state: ThingState): string {
  const t = useTranslations("teamWrite"), line: Record<ThingState, string> = { saved: t("saved"), writing: t("writing"), away: t("away"), closed: t("closed"), gone: t("gone") };
  return line[state];
}

/** Who else is on this sheet or presentation now, and who changed what (docs/QUEUE.md CO51.1 and CO51.5). */
export function TeamHead({ id, api, by, here, stamp, over, state, onPutBack }: { id: string; api: string; by: string; here: readonly HereNow[]; stamp: number; over: boolean; state: ThingState; onPutBack: (answer: { body?: unknown; html?: unknown }) => boolean }) {
  const t = useTranslations("teamWrite"), line = useStateLine(state), [history, setHistory] = useState(false);
  return (
    <div data-testid="team-head" data-state={state} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-sm text-muted">
          {by && <span>{t("of", { name: by })} · </span>}
          <span data-testid="team-here" className="text-body">{here.length > 0 ? t("here", { names: here.map((h) => h.name).join(", ") }) : t("alone")}</span>
        </p>
        <button type="button" aria-expanded={history} data-testid="team-edits-open" onClick={() => setHistory((v) => !v)} className="btn-quiet">{t("who")}</button>
      </div>
      {(state === "away" || over) && <p role="alert" data-testid="team-write-state" className="rounded-item bg-panel-hover px-3 py-2 text-sm text-foreground">{line}</p>}
      {history && <TeamEdits id={id} api={api} stamp={stamp} mayPutBack={!over} onPutBack={onPutBack} />}
    </div>
  );
}
