"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { RETURN_REASONS, type Charge, type ReturnReason } from "@/lib/billing/returns";

/**
 * «ΔΕΝ ΜΟΥ ΚΑΝΕΙ» (docs/MASTER.md, Part 18 §2.1): what was wrong with it, in one press, and the
 * credits go back. The reason is asked because it is what makes the next one better; a word of
 * theirs is welcome and never needed.
 */
export function NotRight({ charge, onClose, onBack }: { charge: Charge; onClose: () => void; onBack: () => void }) {
  const t = useTranslations("credits.notRight"), { addToast } = useToast();
  const panel = useRef<HTMLDivElement>(null), [reason, setReason] = useState<ReturnReason | null>(null), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const named: Record<ReturnReason, string> = { wrong: t("reasons.wrong"), ignored: t("reasons.ignored"), ugly: t("reasons.ugly"), other: t("reasons.other") };
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); before?.focus?.(); };
  }, [onClose]);

  async function send() {
    if (!reason) return;
    setBusy(true);
    const d = await fetch("/api/credits/returns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: charge.id, reason, note }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    const code = d?.code as string | undefined;
    if (d?.ok) { addToast(d.credits < charge.credits ? t("part", { credits: d.credits, of: charge.credits }) : t("done", { credits: d.credits, left: d.left })); onBack(); onClose(); return; }
    addToast(code === "late" ? t("late") : code === "limit" ? t("limit") : code === "already" ? t("already") : code === "often" ? t("often") : code === "not_ready" ? t("notReady") : t("failed"), "error");
    if (code && code !== "failed") onClose();
  }
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-background/70 p-4 pb-24 sm:items-center md:pb-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="not-right-title" data-testid="credit-return" className="panel-frame flex max-h-full w-full max-w-md flex-col gap-4 overflow-y-auto p-5 outline-none">
        <h2 id="not-right-title" className="text-base font-semibold text-foreground">{t("title")}</h2>
        <p className="text-sm leading-relaxed text-muted">{t("why", { credits: charge.credits })}</p>
        <div role="radiogroup" aria-labelledby="not-right-title" className="grid gap-1">
          {RETURN_REASONS.map((r) => (
            <label key={r} data-testid={`credit-return-${r}`} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-item px-2 text-sm text-foreground hover:bg-panel-hover">
              <input type="radio" name="not-right" value={r} checked={reason === r} onChange={() => setReason(r)} className="h-4 w-4 accent-foreground" />
              {named[r]}
            </label>
          ))}
        </div>
        <textarea value={note} maxLength={300} rows={2} aria-label={t("note")} placeholder={t("note")} onChange={(e) => setNote(e.target.value)} className="w-full resize-none rounded-item bg-panel-hover px-3 py-2.5 text-sm text-foreground placeholder:text-muted" />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-testid="credit-return-send" disabled={!reason || busy} onClick={() => void send()} className="btn-outline font-semibold disabled:opacity-40">{busy && <ThinkingIndicator size="sm" />}{t("send", { credits: charge.credits })}</button>
          <button type="button" onClick={onClose} className="btn-quiet">{t("close")}</button>
        </div>
      </div>
    </div>
  );
}
