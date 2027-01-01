"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ImagePlus, X } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { LEAST_WORDS, MOST_WORDS } from "@/lib/reports/rules";

/** A screenshot made small enough to send from a phone: at most 1600 on its long side, as a JPEG. */
async function small(file: File): Promise<string> {
  const picture = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(picture.width, picture.height)), canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * k);
  canvas.height = Math.round(picture.height * k);
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8);
}

/**
 * «ΠΡΟΒΛΗΜΑ;» (docs/QUEUE.md H41.3), from the account menu on every page: what happened, a screenshot if
 * there is one, and it says which page it goes with. What is sent is what is seen here: the words, the
 * picture, the page's address without what stood after it, and the browser.
 */
export function ReportProblem({ onClose }: { onClose: () => void }) {
  const t = useTranslations("reports.problem"), { addToast } = useToast(), page = usePathname(), panel = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState(""), [picture, setPicture] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.querySelector("textarea")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); before?.focus?.(); };
  }, [onClose]);

  async function send() {
    if (said.trim().length < LEAST_WORDS) return setWrong(t("errors.short"));
    setBusy(true);
    setWrong("");
    const d = await fetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "problem", body: said, page, ...(picture ? { picture } : {}) }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) { addToast(t("sent"), "success"); return onClose(); }
    setWrong(d?.code === "rate_limited" ? t("errors.many") : d?.code === "not_ready" ? t("errors.notReady") : d?.code === "bad_picture" || d?.code === "too_large" ? t("errors.picture") : t("errors.failed"));
  }
  async function add(f: File | undefined) {
    if (!f) return;
    setPicture(await small(f).catch(() => { setWrong(t("errors.picture")); return ""; }));
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-background/70 p-4 pb-24 sm:items-center md:pb-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="report-problem-title" data-testid="report-problem" className="panel-frame flex max-h-full w-full max-w-md flex-col gap-4 overflow-y-auto p-5">
        <h2 id="report-problem-title" className="text-base font-semibold text-foreground">{t("title")}</h2>
        <p className="text-sm leading-relaxed text-muted">{t("why")}</p>
        <textarea value={said} maxLength={MOST_WORDS} rows={4} aria-label={t("words")} placeholder={t("words")} data-testid="report-words" onChange={(e) => { setSaid(e.target.value); setWrong(""); }} className="w-full resize-y rounded-item bg-panel-hover px-3 py-2.5 text-base text-foreground placeholder:text-muted sm:text-sm" />
        {picture ? (
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a picture of the person's own, still in the page */}
            <img src={picture} alt={t("picture")} data-testid="report-picture" className="h-20 w-auto max-w-[60%] rounded-item object-contain" />
            <button type="button" onClick={() => setPicture("")} aria-label={t("pictureOff")} className="inline-flex h-11 w-11 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        ) : (
          <button type="button" onClick={() => file.current?.click()} className="btn-quiet self-start"><ImagePlus className="h-4 w-4" aria-hidden="true" />{t("pictureAdd")}</button>
        )}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" data-testid="report-file" className="sr-only" tabIndex={-1} aria-label={t("pictureAdd")} onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ""; }} />
        <p className="text-xs text-muted">{t("what", { page })}</p>
        {wrong && <p role="alert" data-testid="report-wrong" className="text-sm text-danger">{wrong}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" data-testid="report-send" disabled={busy} onClick={() => void send()} className="btn-outline font-semibold disabled:opacity-40">{busy && <ThinkingIndicator size="sm" />}{t("send")}</button>
          <button type="button" onClick={onClose} className="btn-quiet">{t("close")}</button>
        </div>
      </div>
    </div>
  );
}
