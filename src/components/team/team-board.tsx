"use client";

import { useRouter } from "next/navigation";
import { TeamHead, useStateLine } from "@/components/team/team-head";
import { useThing } from "@/components/team/use-thing";
import { WhiteboardShell } from "@/components/whiteboard/whiteboard-shell";
import { joinThing } from "@/lib/team/things";
import type { Board } from "@/lib/whiteboard/board";

const SAID = { tab: (n: number) => String(n) };

/** ONE WHITEBOARD, DRAWN ON BY SEVERAL PEOPLE AT ONCE (docs/QUEUE.md CO51.1; the switch "team-space"), on the same page that one draws alone on (components/whiteboard/whiteboard-shell.tsx). What a request in words costs is paid by whoever asks. */
export function TeamBoard({ id, first, by, out }: { id: string; first: { rev: number; title: string; body: Board }; /** Whose it is; empty for one's own. */ by: string; out: boolean }) {
  const router = useRouter(), thing = useThing({ id, kind: "whiteboard", first, said: SAID }), status = useStateLine(thing.state);
  const head = <TeamHead id={id} api="/api/team/thing" by={by} here={thing.here} stamp={thing.stamp} over={thing.over} onPutBack={(d) => thing.putBack(d.body)} state={thing.state} />;
  return (
    <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]">
      <WhiteboardShell
        out={out}
        team={{
          board: thing.body, now: thing.now, undo: () => thing.undo(), canUndo: thing.canUndo, status, head, here: thing.here, at: thing.at,
          change: (from, made) => thing.change((now) => joinThing("whiteboard", from, made, now, SAID)),
          back: () => router.push(`/dashboard/team?item=${id}`),
        }}
      />
    </div>
  );
}
