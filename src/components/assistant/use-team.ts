"use client";

import { useCallback, useRef, useState } from "react";
import { readNdjsonStream } from "@/lib/ndjson-stream";
import { WorkController } from "@/lib/work/client";
import type { Assignment, TeamEvent } from "@/lib/assistant/team";

/** One agent on the screen while it works (lib/assistant/team.ts). */
export type Member = Assignment & { status: "waiting" | "working" | "done" | "failed"; headline?: string; work?: string; searches?: number; seconds?: number };
export type TeamRun = {
  goal: string;
  title: string;
  main: "planning" | "delegating" | "checking" | "done" | "failed";
  members: Member[];
  answer: string | null;
  startedAt: number;
  seconds: number | null;
  credits: number | null;
  log: { at: number; who: "main" | Assignment["role"]; what: "planned" | "started" | "finished" | "failed" | "checking" | "answered"; text?: string }[];
};
export type TeamEnd = { ok: true; answer: string } | { ok: false; status: number; data: Record<string, unknown> | null; code: string };

/** Sends a goal to the team (api/assistant/team) and follows it line by line. */
export function useTeam() {
  const [run, setRun] = useState<TeamRun | null>(null);
  const stopRef = useRef<WorkController | null>(null);
  const [busy, setBusy] = useState(false);

  const start = useCallback(async (goal: string, big = false): Promise<TeamEnd> => {
    stopRef.current?.stop(); // a new goal takes the place of the old one, on the server too
    const abort = new WorkController();
    stopRef.current = abort;
    setBusy(true);
    let now: TeamRun = { goal, title: goal.slice(0, 90), main: "planning", members: [], answer: null, startedAt: Date.now(), seconds: null, credits: null, log: [] };
    const set = (patch: Partial<TeamRun>) => { now = { ...now, ...patch }; setRun(now); };
    const note = (who: TeamRun["log"][number]["who"], what: TeamRun["log"][number]["what"], text?: string) => set({ log: [{ at: Date.now(), who, what, text }, ...now.log].slice(0, 40) });
    set({});
    let code = "no_answer";
    try {
      const res = await fetch("/api/assistant/team", { method: "POST", headers: abort.headers({ "Content-Type": "application/json" }), body: JSON.stringify({ goal, big }), signal: abort.signal });
      if (!(res.headers.get("content-type") ?? "").includes("application/x-ndjson") || !res.body) {
        const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        set({ main: "failed", seconds: 0 });
        return { ok: false, status: res.status, data, code: typeof data?.code === "string" ? data.code : "failed" };
      }
      const { interrupted } = await readNdjsonStream(res.body, (raw) => {
        const e = raw as unknown as TeamEvent;
        if (e.type === "main" && e.status === "checking") { set({ main: "checking" }); note("main", "checking"); }
        else if (e.type === "plan") { set({ title: e.title, main: "delegating", members: e.agents.map((a) => ({ ...a, status: "waiting" })) }); note("main", "planned"); }
        else if (e.type === "agent") {
          const role = now.members[e.index]?.role;
          set({ members: now.members.map((m, i) => (i === e.index ? { ...m, status: e.status, headline: e.headline ?? m.headline, work: e.work ?? m.work, searches: e.searches ?? m.searches, seconds: e.seconds ?? m.seconds } : m)) });
          if (role) note(role, e.status === "working" ? "started" : e.status === "done" ? "finished" : "failed", e.headline);
        } else if (e.type === "answer") { set({ answer: e.text, main: "done" }); note("main", "answered"); }
        else if (e.type === "done") set({ seconds: e.seconds, credits: e.credits });
        else if (e.type === "error") code = e.code;
      });
      // The reader swallows a cut connection: without this a lost network was
      // told as «the team did not finish, nothing was charged», while the
      // server went on, finished, charged and kept it (lib/work/stop.ts).
      if (interrupted) code = abort.signal.aborted ? "stopped" : "cut";
    } catch { code = abort.signal.aborted ? "stopped" : "offline"; }
    finally { if (stopRef.current === abort) { stopRef.current = null; setBusy(false); } }
    if (now.answer) return { ok: true, answer: now.answer };
    set({ main: "failed", seconds: Math.round((Date.now() - now.startedAt) / 1000) });
    return { ok: false, status: 502, data: null, code };
  }, []);

  /** The Stop button: said to the server too, or it would work on as after a refresh. */
  const stop = useCallback(() => stopRef.current?.stop(), []);
  return { run, busy, start, stop };
}
