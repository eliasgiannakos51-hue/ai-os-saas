"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CONTENT_REASONS, LEAST_WORDS, MOST_WORDS, type ContentReason } from "@/lib/reports/rules";

/** A REPORT OF A PUBLISHED PAGE (src/app/report/page.tsx), by anybody. Each refusal is said beside the form and nothing that was written is lost. */
export function ReportContentForm({ about, email: known }: { about: string; email: string }) {
  const t = useTranslations("reports.content");
  const [address, setAddress] = useState(about), [reason, setReason] = useState<ContentReason | null>(null), [said, setSaid] = useState(""), [email, setEmail] = useState(known), [goodFaith, setGoodFaith] = useState(false), [trap, setTrap] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [sent, setSent] = useState(false);
  const named: Record<ContentReason, string> = { child: t("reasons.child"), illegal: t("reasons.illegal"), person: t("reasons.person"), copied: t("reasons.copied"), deceives: t("reasons.deceives"), other: t("reasons.other") };
  const errors: Record<string, string> = { not_ours: t("errors.notOurs"), no_reason: t("errors.reason"), too_short: t("errors.short", { count: LEAST_WORDS }), bad_email: t("errors.email"), good_faith: t("errors.goodFaith"), rate_limited: t("errors.many"), not_ready: t("errors.notReady") };

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setWrong("");
    const d = await fetch("/api/reports/content", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address, reason, body: said, email, goodFaith, website: trap }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) return setSent(true);
    setWrong(errors[String(d?.code ?? "")] ?? t("errors.failed"));
  }
  if (sent) return <p role="status" data-testid="report-sent" className="mt-8 text-base leading-relaxed text-foreground">{email ? t("sentEmail", { email }) : t("sent")}</p>;
  const field = "mt-1.5 w-full rounded-item bg-panel px-3 py-2.5 text-base text-foreground placeholder:text-muted";
  return (
    <form onSubmit={(e) => void send(e)} noValidate data-testid="report-form" className="mt-8 flex flex-col gap-6">
      <label className="text-sm font-semibold text-foreground">{t("address")}<input value={address} maxLength={300} inputMode="url" dir="ltr" data-testid="report-address" onChange={(e) => setAddress(e.target.value)} className={field} /></label>
      <fieldset>
        <legend className="text-sm font-semibold text-foreground">{t("reason")}</legend>
        <div className="mt-1.5 grid gap-1">
          {CONTENT_REASONS.map((r) => (
            <label key={r} data-testid={`report-reason-${r}`} className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-item px-2 text-base text-foreground hover:bg-panel-hover">
              <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="h-5 w-5 shrink-0 accent-foreground" />{named[r]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="text-sm font-semibold text-foreground">{t("words")}<textarea value={said} maxLength={MOST_WORDS} rows={5} data-testid="report-words" onChange={(e) => setSaid(e.target.value)} className={field} /></label>
      <label className="text-sm font-semibold text-foreground">{t("email")}<input type="email" autoComplete="email" value={email} maxLength={200} dir="ltr" data-testid="report-email" onChange={(e) => setEmail(e.target.value)} className={field} /><span className="mt-1.5 block font-normal text-muted">{reason === "child" ? t("emailChild") : t("emailWhy")}</span></label>
      <input tabIndex={-1} aria-hidden="true" autoComplete="off" name="website" value={trap} onChange={(e) => setTrap(e.target.value)} className="sr-only" />
      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-base text-body"><input type="checkbox" checked={goodFaith} data-testid="report-good-faith" onChange={(e) => setGoodFaith(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-foreground" />{t("goodFaith")}</label>
      {wrong && <p role="alert" data-testid="report-wrong" className="text-sm font-semibold text-danger">{wrong}</p>}
      <button type="submit" disabled={busy} data-testid="report-send" className="inline-flex min-h-[44px] items-center justify-center self-start rounded-item bg-button px-5 text-sm font-semibold text-button-ink disabled:opacity-40">{t("send")}</button>
    </form>
  );
}
