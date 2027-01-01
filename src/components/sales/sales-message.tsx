"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { CopyButton } from "@/components/ui/copy-button";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { VoiceInput } from "@/components/voice/voice-input";
import { useToast } from "@/components/toast/toast-context";
import { WorkController } from "@/lib/work/client";
import { MAX_ASK, MAX_BODY, MAX_SUBJECT, PURPOSES, PURPOSE_OF, SHAPES, keptText, mailTo, type Draft, type Purpose, type Shape } from "@/lib/sales/message";
import type { LeadStage } from "@/lib/sales/stages";

/** A MESSAGE FOR ONE CONTACT (docs/QUEUE.md FS47.4; lib/sales/message.ts): written, read and changed here, and sent by the person from their own mail or phone. Nothing leaves from this screen. */
export function SalesMessage({ id, name, stage }: { id: string; name: string; stage: LeadStage }) {
  const t = useTranslations("salesMessage"), locale = useLocale(), router = useRouter(), { addToast } = useToast(), abortRef = useRef<WorkController | null>(null);
  const [open, setOpen] = useState(false), [purpose, setPurpose] = useState<Purpose>(PURPOSE_OF[stage]), [shape, setShape] = useState<Shape>("email"), [ask, setAsk] = useState(""), [busy, setBusy] = useState<"write" | "keep" | null>(null), [draft, setDraft] = useState<Draft | null>(null), [unsure, setUnsure] = useState<string[]>([]), [kept, setKept] = useState(false);
  const price = useCostEstimate("salesMessage", { inputChars: 4_500 + ask.length, model: "claude-sonnet-4-6" }).credits, url = `/api/sales/${id}/message`;
  const purposes: Record<Purpose, string> = { first: t("purpose.first"), remind: t("purpose.remind"), after_meeting: t("purpose.after_meeting"), offer: t("purpose.offer"), thanks: t("purpose.thanks"), again: t("purpose.again") }, shapes: Record<Shape, string> = { email: t("shape.email"), short: t("shape.short") };
  const said = (code: unknown) => addToast(code === "insufficient_credits" ? t("noCredits") : code === "rate_limited" ? t("tooMany") : t("failed"), "error");

  async function write() {
    const controller = new WorkController();
    abortRef.current = controller;
    setBusy("write"); setKept(false);
    const d = await fetch(url, { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ purpose, shape, ask, locale }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.ok) { setDraft(d.draft as Draft); setUnsure(d.notGiven as string[]); } else if (!controller.signal.aborted) said(d?.code);
  }
  async function keep() {
    if (!draft) return;
    setBusy("keep");
    const d = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ purpose, shape, ...draft }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.ok) { setKept(true); router.refresh(); } else said(d?.code);
  }
  const change = (d: Draft) => { setDraft(d); setKept(false); };
  if (!open) return <button type="button" onClick={() => setOpen(true)} data-testid="sales-write" aria-label={`${t("write")}: ${name}`} className="btn-quiet">{t("write")}</button>;
  return (
    <section data-testid="sales-message" aria-label={`${t("write")}: ${name}`} className="rounded-item bg-panel-hover p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-[13px] text-muted">{t("about")}<select value={purpose} data-testid="sales-purpose" disabled={busy !== null} onChange={(e) => setPurpose(e.target.value as Purpose)} className="input mt-1 w-full sm:w-56">{PURPOSES.map((p) => <option key={p} value={p}>{purposes[p]}</option>)}</select></label>
        <label className="flex flex-col text-[13px] text-muted">{t("as")}<select value={shape} data-testid="sales-shape" disabled={busy !== null} onChange={(e) => setShape(e.target.value as Shape)} className="input mt-1 w-full sm:w-44">{SHAPES.map((s) => <option key={s} value={s}>{shapes[s]}</option>)}</select></label>
      </div>
      <label htmlFor={`sales-ask-${id}`} className="mt-3 block text-[13px] text-muted">{t("ask")}</label>
      <div className="mt-1 flex items-start gap-2">
        <input id={`sales-ask-${id}`} dir="auto" value={ask} maxLength={MAX_ASK} disabled={busy !== null} placeholder={t("askLike")} data-testid="sales-ask" onChange={(e) => setAsk(e.target.value)} className="input min-h-[44px] min-w-0 flex-1" />
        <VoiceInput compact disabled={busy !== null} onTranscript={(text) => setAsk((w) => `${w} ${text}`.trim().slice(0, MAX_ASK))} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy !== null} data-testid="sales-write-it" onClick={() => void write()} className="btn-outline">{busy === "write" && <ThinkingIndicator size="sm" />}{draft ? t("another") : t("writeIt")}</button>
        {busy === "write" ? <button type="button" data-testid="sales-stop" onClick={() => abortRef.current?.stop()} className="btn-quiet">{t("stop")}</button> : <button type="button" onClick={() => setOpen(false)} className="btn-quiet">{t("close")}</button>}
      </div>
      <CostEstimateHint credits={price} />
      {draft && (
        <div data-testid="sales-draft" className="mt-4">
          {shape === "email" && <input dir="auto" value={draft.subject} maxLength={MAX_SUBJECT} aria-label={t("subject")} data-testid="sales-subject" onChange={(e) => change({ ...draft, subject: e.target.value })} className="input mb-2 min-h-[44px] w-full" />}
          <textarea dir="auto" value={draft.body} maxLength={MAX_BODY} rows={Math.min(16, 3 + draft.body.split("\n").length + Math.ceil(draft.body.length / 60))} aria-label={t("message")} data-testid="sales-body" onChange={(e) => change({ ...draft, body: e.target.value })} className="input w-full resize-y" />
          {unsure.length > 0 && <p role="alert" data-testid="sales-unsure" className="mt-2 text-sm text-warning">{t("unsure", { what: unsure.join(", ") })}</p>}
          <p data-testid="sales-nothing-sent" className="mt-2 text-[13px] text-muted">{t("notSent")}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <CopyButton text={keptText(draft)} />
            {shape === "email" && <a href={mailTo(draft)} data-testid="sales-mail" className="btn-outline">{t("openMail")}</a>}
            <button type="button" disabled={busy !== null || kept} data-testid="sales-keep" onClick={() => void keep()} className="btn-quiet">{kept ? t("kept") : t("keep")}</button>
          </div>
        </div>
      )}
    </section>
  );
}
