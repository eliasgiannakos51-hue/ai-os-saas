"use client";

import { useRef, type ReactNode } from "react";
import { CheckCircle2, Maximize2, Wrench, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { OPTION } from "@/components/shell/tool-shell-styles";
import type { PlayTest } from "@/components/games/use-play-test";
import { GAME_SANDBOX } from "@/lib/games/game-html";
import type { GameArt } from "@/lib/games/game-art";
import type { GameBoxKind, GamePlan } from "@/lib/games/game-plan";
import { PLAY_ROUNDS } from "@/lib/games/play-test";

/**
 * THE GAME AS THE APPROVED SCREEN SHOWS IT (docs/design/approved/10-Games.png),
 * behind the switch "games-stage": played at once, large, with its parts under
 * it. A part pressed is what the field changes next. Before it is written only
 * the parts are there.
 */
export function GameStage({
  sealed,
  runKey,
  plan,
  labels,
  picked,
  onPick,
  disabled,
  test,
  onRepair,
  repairPrice,
  art,
  onDropArt,
  children,
}: {
  /** The sealed file, or "" before it is written. */
  sealed: string;
  /** Another value starts the game from the beginning. */
  runKey: number;
  plan: GamePlan;
  labels: Record<GameBoxKind, string>;
  picked: GameBoxKind | null;
  onPick: (kind: GameBoxKind | null) => void;
  disabled: boolean;
  test: PlayTest;
  onRepair: () => void;
  repairPrice: ReactNode;
  art: readonly GameArt[];
  onDropArt: (name: string) => void;
  /** Under the parts: the earlier versions. */
  children?: ReactNode;
}) {
  const t = useTranslations("dashboard.games.stage");
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);


  return (
    <div data-testid="games-stage" className="mx-auto flex w-full max-w-[980px] flex-col gap-4 pb-4">
      {sealed && (
        <div ref={box} className="relative overflow-hidden rounded-card bg-panel">
          <iframe
            key={runKey}
            ref={frame}
            title={t("play")}
            data-testid="game-frame"
            data-run={runKey}
            srcDoc={sealed}
            sandbox={GAME_SANDBOX}
            // THE KEYS GO TO THE GAME: begun again, it has them without a click inside first.
            onLoad={() => { if (runKey > 0) frame.current?.focus(); }}
            className="block h-[66dvh] w-full lg:h-[min(56vh,560px)]"
          />
          <button type="button" onClick={() => void box.current?.requestFullscreen?.().catch(() => undefined)} aria-label={t("fullscreen")} title={t("fullscreen")} data-testid="game-fullscreen" className="absolute end-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-item bg-background/60 text-foreground hover:bg-background">
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {sealed && test.state === "playing" && (
        <p role="status" data-testid="game-test" data-state="playing" className="flex items-center gap-2 text-xs text-muted">
          <ThinkingIndicator size="sm" />
          {t("playing", { done: test.done, total: PLAY_ROUNDS })}
        </p>
      )}
      {sealed && test.state === "done" && test.verdict.ok && (
        <p role="status" data-testid="game-test" data-state="ok" className="flex items-start gap-2 text-xs text-muted">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-foreground" aria-hidden="true" />
          {t("played", { count: test.verdict.rounds })}
        </p>
      )}
      {sealed && test.state === "done" && !test.verdict.ok && (
        <div role="status" data-testid="game-test" data-state="bad" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-item bg-panel px-3 py-2 text-sm text-foreground">
          <span className="min-w-0 flex-1">
            {test.verdict.hung > 0 ? t("hung") : test.verdict.blank ? t("blank") : t("broke")}
            {test.verdict.errors.length > 0 && <code className="mt-1 block break-words text-xs text-muted">{test.verdict.errors[0]}</code>}
          </span>
          <button type="button" disabled={disabled} onClick={onRepair} data-testid="game-repair" className={OPTION}>
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            {t("repair")}
            {repairPrice}
          </button>
        </div>
      )}

      {!sealed && <p className="text-sm text-muted">{t("planHint")}</p>}
      <ul data-testid="game-plan" className={`grid gap-3 ${sealed ? "grid-cols-2 lg:grid-cols-5" : "lg:grid-cols-2"}`}>
        {plan.boxes.map((b) => {
          const on = picked === b.kind;
          return (
            <li key={b.kind} className={sealed ? "max-lg:last:col-span-2" : "last:lg:col-span-2"}>
              <button
                type="button"
                data-testid="game-box"
                data-kind={b.kind}
                disabled={disabled}
                aria-pressed={on}
                onClick={() => onPick(on ? null : b.kind)}
                className={`panel-frame flex h-full min-h-[44px] w-full flex-col justify-start px-4 py-3 text-start text-sm ${on ? "ring-2 ring-foreground" : "hover:bg-panel-hover"}`}
              >
                <span className="block font-semibold text-foreground">{labels[b.kind]}</span>
                <span title={sealed ? b.text : undefined} className={`mt-1 block whitespace-pre-wrap text-muted ${sealed ? "line-clamp-3" : ""}`}>{b.text}</span>
              </button>
            </li>
          );
        })}
      </ul>

      {art.length > 0 && (
        <ul aria-label={t("pictures")} data-testid="game-art" className="flex flex-wrap gap-2">
          {art.map((a, i) => (
            <li key={a.name} className="flex min-h-[44px] items-center gap-2 rounded-item bg-panel px-2 text-xs text-foreground">
              {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL of a few kilobytes; there is nothing to optimise */}
              <img src={a.data} alt="" className="h-8 w-8 object-contain" />
              <span className="max-w-[10rem] truncate">{a.label || t("picture", { n: i + 1 })}</span>
              <button type="button" disabled={disabled} onClick={() => onDropArt(a.name)} aria-label={t("removePicture", { name: a.label || t("picture", { n: i + 1 }) })} className="inline-flex h-11 w-8 items-center justify-center text-muted hover:text-foreground">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {children}
    </div>
  );
}
