"use client";

import { useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { SheetsPage, type SheetTeam } from "@/components/sheets/sheets-stage";
import type { Workbook } from "@/components/sheets/use-workbook";
import { TeamHead, useStateLine } from "@/components/team/team-head";
import { useThing } from "@/components/team/use-thing";
import type { Books } from "@/lib/sheets/saved";

/** ONE SHEET, WRITTEN BY SEVERAL PEOPLE AT ONCE (docs/QUEUE.md CO51.1; the switch "team-space"), on the same page that one writes alone on (components/sheets/sheets-stage.tsx). What a request in words costs is paid by whoever asks. */
export function TeamSheet({ id, first, by }: { id: string; first: { rev: number; title: string; body: Books }; /** Whose it is; empty for one's own. */ by: string }) {
  const t = useTranslations("dashboard.sheets"), router = useRouter(), moved = useRef<((was: Books, now: Books) => void) | null>(null);
  const thing = useThing({ id, kind: "sheet", first, said: { tab: (n) => t("sheet.tab", { n }) }, moved: (was, now) => moved.current?.(was, now) }), status = useStateLine(thing.state);
  const book: Workbook = {
    books: thing.body, id: null, state: "saved", saved: [], canUndo: thing.canUndo, canRedo: thing.canRedo, change: thing.change, undo: thing.undo,
    // What belongs to the tool's own page: this one holds one sheet, and it is always sent.
    load: () => undefined, open: async () => null, fresh: async () => undefined, save: async () => true, remove: async () => false,
  };
  const head = <TeamHead id={id} api="/api/team/thing" by={by} here={thing.here} stamp={thing.stamp} over={thing.over} onPutBack={(d) => thing.putBack(d.body)} state={thing.state} />;
  const team = useMemo<Omit<SheetTeam, "status" | "head">>(() => ({ here: thing.here, at: thing.at, moved, back: () => router.push(`/dashboard/team?item=${id}`) }), [thing.here, thing.at, router, id]);
  return <div className="h-[calc(100dvh-8rem)] md:h-[calc(100vh-4rem)]"><SheetsPage book={book} openId={null} team={{ ...team, status, head }} /></div>;
}
