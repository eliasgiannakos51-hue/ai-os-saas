"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nextNudge, nudges, readNudgeLog, type Nudge, type NudgeLog } from "@/lib/assistant/nudges";
import type { AssistantState } from "@/lib/assistant/day";
import type { AssistantTask } from "@/lib/assistant/tasks";

/**
 * WHAT IT BRINGS UP BY ITSELF, on the page (lib/assistant/nudges.ts decides
 * what and how often). What was said or put away is remembered in this
 * browser for the day; a private window forgets it and may say it once more.
 */
const KEY = "ionexa.assistant.nudges";
const load = (now: Date): NudgeLog => { try { return readNudgeLog(JSON.parse(localStorage.getItem(KEY) ?? "null"), now); } catch { return readNudgeLog(null, now); } };
const keep = (log: NudgeLog) => { try { localStorage.setItem(KEY, JSON.stringify(log)); } catch { /* remembered until the page closes */ } };

export function useNudges({ state, tasks, now, wanted, free, onSay }: {
  state: AssistantState | null;
  tasks: readonly AssistantTask[];
  now: Date | null;
  /** The person lets it speak up. The card is shown either way. */
  wanted: boolean;
  /** Nobody is talking and nothing is being done. */
  free: () => boolean;
  onSay: (n: Nudge) => void;
}) {
  const [log, setLog] = useState<NudgeLog | null>(null);
  /** Put away by hand: off the card as well, not only not said again. */
  const [away, setAway] = useState<string[]>([]);
  const minute = now ? Math.floor(now.getTime() / 60_000) : null;
  useEffect(() => setLog(load(new Date())), []);
  // Once a minute is often enough: every one of them is about a day or an hour.
  const all = useMemo(() => (minute === null ? [] : nudges(state, tasks, new Date(minute * 60_000))), [state, tasks, minute]);
  const list = useMemo(() => all.filter((n) => !away.includes(n.key)), [all, away]);

  const calls = useRef({ free, onSay });
  calls.current = { free, onSay };
  useEffect(() => {
    if (!wanted || !log || minute === null) return;
    const at = new Date();
    const next = nextNudge(list, log, at);
    if (!next || !calls.current.free()) return;
    const after = { at: at.getTime(), seen: [...log.seen, next.key] };
    setLog(after);
    keep(after);
    calls.current.onSay(next);
  }, [list, log, minute, wanted]);

  const dismiss = useCallback((key: string) => {
    setAway((a) => [...a, key]);
    setLog((l) => { const after = { at: l?.at ?? 0, seen: [...(l?.seen ?? []), key] }; keep(after); return after; });
  }, []);
  return { list, dismiss };
}
