"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { MOST_WORDS } from "@/lib/reports/rules";

/**
 * WHAT WAS WRONG WITH AN ANSWER (docs/QUEUE.md H41.4), under it, after the thumb down. The thumb is
 * already kept: these words are welcome and never needed. The answer itself is read by nobody unless
 * its box is ticked, and it starts unticked.
 */
export function ReportAnswer({ messageId, onDone }: { messageId: string; onDone: () => void }) {
  const t = useTranslations("reports.answer"), { addToast } = useToast();
  const [said, setSaid] = useState(""), [mayRead, setMayRead] = useState(false), [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    const d = await fetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "answer", body: said, messageId, mayRead, page: "/dashboard/chat" }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    addToast(d?.ok ? t("sent") : t("failed"), d?.ok ? "success" : "error");
    if (d?.ok) onDone();
  }
  return (
    <div data-testid="report-answer" className="mt-2 flex max-w-lg flex-col gap-2 rounded-card bg-panel p-3">
      <textarea autoFocus value={said} maxLength={MOST_WORDS} rows={2} aria-label={t("words")} placeholder={t("words")} data-testid="report-answer-words" onChange={(e) => setSaid(e.target.value)} className="w-full resize-y rounded-item bg-panel-hover px-3 py-2 text-base text-foreground placeholder:text-muted sm:text-sm" />
      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm text-body"><input type="checkbox" checked={mayRead} data-testid="report-answer-read" onChange={(e) => setMayRead(e.target.checked)} className="h-5 w-5 shrink-0 accent-foreground" />{t("mayRead")}</label>
      <div className="flex flex-wrap gap-2">
        <button type="button" data-testid="report-answer-send" disabled={busy || !said.trim()} onClick={() => void send()} className="btn-outline font-semibold disabled:opacity-40">{busy && <ThinkingIndicator size="sm" />}{t("send")}</button>
        <button type="button" onClick={onDone} className="btn-quiet">{t("skip")}</button>
      </div>
    </div>
  );
}
