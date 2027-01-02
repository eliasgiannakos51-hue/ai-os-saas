"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useToast } from "@/components/toast/toast-context";
import { formatDate } from "@/lib/format-number";
import type { PastLine } from "@/lib/memory/load-care";
import { createClient } from "@/lib/supabase/client";

/** WHAT IT USED TO KNOW (docs/QUEUE.md 1.2): the lines that something newer replaced. No tool is told them; their person reads them, says that one holds after all, or deletes it. */
export function PastMemories({ rows: start }: { rows: PastLine[] }) {
  const t = useTranslations("aiMemory"), locale = useLocale(), { addToast } = useToast();
  const [rows, setRows] = useState(start), [busy, setBusy] = useState<string | null>(null);
  async function back(row: PastLine) {
    setBusy(row.id);
    const { data, error } = await createClient().rpc("memory_bring_back", { p_id: row.id });
    setBusy(null);
    if (error || !data) { addToast(t("couldNotSave"), "error"); return; }
    // What had taken its place stepped aside for it, so both lists are others now: the page is read again.
    window.location.reload();
  }
  async function forget(id: string) {
    setBusy(id);
    const { error } = await createClient().from("chat_memory_past").delete().eq("id", id);
    setBusy(null);
    if (error) { addToast(t("couldNotDelete"), "error"); return; }
    setRows((now) => now.filter((r) => r.id !== id));
  }
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="memory-past" data-testid="memory-past" className="mt-8">
      <h2 id="memory-past" className="text-base font-semibold text-foreground">{t("care.past")}</h2>
      <p className="mt-1 text-sm text-muted">{t("care.pastWhy")}</p>
      <ul className="mt-3 flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.id} data-testid="memory-past-line" className="flex flex-wrap items-center justify-between gap-x-3 rounded-item bg-panel px-3 py-2">
            <span className="min-w-0 flex-1 basis-64">
              <span dir="auto" className="block break-words text-sm text-body">{row.text}</span>
              <span className="block text-xs text-muted">{row.by ? t("care.replacedBy", { line: row.by, date: formatDate(row.asideAt, locale) }) : t("care.replaced", { date: formatDate(row.asideAt, locale) })}</span>
            </span>
            <span className="flex flex-wrap items-center gap-1">
              <button type="button" disabled={busy === row.id} onClick={() => void back(row)} data-testid="memory-back" className="btn-quiet">{t("care.bringBack")}</button>
              <button type="button" disabled={busy === row.id} onClick={() => void forget(row.id)} data-testid="memory-past-forget" aria-label={`${t("deleteLabel")}: ${row.text}`} className="btn-quiet">{t("deleteLabel")}</button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
