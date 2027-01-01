"use client";

import { useEffect, useState } from "react";
import { GAME_SANDBOX, sealGame } from "@/lib/games/game-html";
import { artScript, type GameArt } from "@/lib/games/game-art";
import { PLAY_ROUNDS, ROUND_LIMIT_MS, playScript, readRound, verdictOf, type PlayVerdict, type RoundReport } from "@/lib/games/play-test";

/** Rounds played at once: enough to be quick, few enough that the page beside them still answers. */
const AT_ONCE = 2;

export type PlayTest = { state: "idle" } | { state: "playing"; done: number } | { state: "done"; verdict: PlayVerdict };

function playRound(html: string, art: readonly GameArt[], round: number): Promise<RoundReport | null> {
  return new Promise((resolve) => {
    const token = crypto.randomUUID();
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", GAME_SANDBOX);
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // Its own size, out of sight: a game that measures its window must find one.
    frame.style.cssText = "position:fixed;left:-2000px;top:0;width:800px;height:500px;visibility:hidden;border:0;pointer-events:none";
    const finish = (report: RoundReport | null) => {
      window.removeEventListener("message", hear);
      window.clearTimeout(limit);
      frame.remove();
      resolve(report);
    };
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const report = readRound(e.data, token);
      if (report) finish(report);
    };
    const limit = window.setTimeout(() => finish(null), ROUND_LIMIT_MS);
    window.addEventListener("message", hear);
    frame.srcdoc = sealGame(html, `${artScript(art)}${playScript(token, round * 7919 + 17)}`);
    document.body.appendChild(frame);
  });
}

/**
 * Plays `html` by itself as soon as `run` names it (lib/games/play-test.ts):
 * once for every game written or changed here, never for one that was only
 * opened. Another game, or none, stops what was being played.
 */
export function usePlayTest(run: { key: string; html: string; art: readonly GameArt[] } | null): PlayTest {
  const [test, setTest] = useState<PlayTest>({ state: "idle" });
  const key = run?.key ?? null;
  useEffect(() => {
    if (!run) {
      setTest({ state: "idle" });
      return;
    }
    let live = true;
    setTest({ state: "playing", done: 0 });
    void (async () => {
      const reports: (RoundReport | null)[] = [];
      let next = 0;
      const lane = async () => {
        while (live && next < PLAY_ROUNDS) {
          const report = await playRound(run.html, run.art, next++);
          reports.push(report);
          // A game that hangs once hangs again: fifteen seconds are not spent nineteen more times on it.
          if (report === null) next = PLAY_ROUNDS;
          if (live) setTest({ state: "playing", done: reports.length });
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, lane));
      if (live) setTest({ state: "done", verdict: verdictOf(reports) });
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names this writing of the game; the rest travels with it
  }, [key]);
  return test;
}
