"use client";

import { Check, Film } from "lucide-react";
import type { Scene, SceneState } from "@/lib/footage/plan";
import type { Footage } from "@/components/video/use-footage";

/** The scenes under the player (docs/design/approved/15-Video.png): what each opens on, its name, and when it is, or what is being done to it. */
export function SceneStrip({ scenes, states, chosen, onChoose, when, noteFor, t, disabled }: { scenes: readonly Scene[]; states: (s: Scene) => SceneState; chosen: string | null; onChoose: (id: string) => void; when: (s: Scene) => string; noteFor: (s: Scene) => string | null; t: Footage["t"]; disabled?: boolean }) {
  return (
    <ol className="footage-strip" data-testid="footage-strip">
      {scenes.map((s, i) => {
        const now = states(s);
        const note = noteFor(s);
        return (
          <li key={s.id} className="min-w-0 shrink-0">
            <button type="button" aria-pressed={chosen === s.id} disabled={disabled} onClick={() => onChoose(s.id)} data-testid="footage-scene" data-value={s.id} data-clip={now.clip !== null} className={`footage-card ${s.off ? "opacity-50" : ""}`}>
              <span className="relative block h-16 w-10 shrink-0 overflow-hidden rounded-item bg-panel-hover">
                {now.picture?.url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a short signed address to a private bucket
                  <img src={now.picture.url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <Film className="absolute inset-0 m-auto h-4 w-4 text-muted" aria-hidden="true" />
                )}
              </span>
              <span className="min-w-0 text-start">
                <span className="line-clamp-2 text-[13px] font-medium leading-snug text-foreground">{s.title || t("scene", { n: i + 1 })}</span>
                <span className="mt-1 flex items-center gap-1 text-xs text-muted">
                  {now.clip && !note && <Check className="h-3.5 w-3.5 text-success" aria-label={t("state.final")} />}
                  {note ?? <span dir="ltr" className="tabular-nums">{when(s)}</span>}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
