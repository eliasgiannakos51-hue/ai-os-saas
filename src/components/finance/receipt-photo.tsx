"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Camera } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useChatAttachments } from "@/components/chat/chat-attachments";
import { useCredits } from "@/components/credits/credits-context";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { MOST_RECEIPT, isGreekTaxNumber, nameOf, readTaxNumber, type Receipt, type WrongField } from "@/lib/finance/receipt";
import { priceText } from "@/lib/business/profile";

const FIELD = "min-h-[44px] w-full rounded-field bg-background px-3 text-base text-foreground sm:text-sm";
/** `vat` and `taxNumber` are not there before the books can keep them. */
type Form = { description: string; amount: string; day: string; type: "income" | "expense"; vat?: string; taxNumber?: string };

/** A RECEIPT BY PHOTOGRAPH (lib/finance/receipt.ts), above the finance records: taken or chosen, read, put right by the person, and written only when they press «save». */
export function ReceiptPhoto() {
  const t = useTranslations("receipt"), locale = useLocale(), router = useRouter(), { reportUsage } = useCredits();
  const file = useRef<HTMLInputElement>(null), reading = useRef(""), [busy, setBusy] = useState<"read" | "save" | null>(null), [form, setForm] = useState<Form | null>(null), [other, setOther] = useState("");
  const [said, setSaid] = useState<{ kind: "done" | "problem" | "same"; text: string; href?: string } | null>(null);
  const attach = useChatAttachments((lines) => setSaid({ kind: "problem", text: lines.join(" ") }));
  const price = useCostEstimate("receiptRead", { inputChars: 900 + 6_400, model: "claude-sonnet-4-6" }).credits;
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone, today = () => new Intl.DateTimeFormat("en-CA").format(new Date());

  // It is read as soon as it is here: there is nothing to add to a photograph of a receipt.
  const one = attach.items[0], ready = one && !attach.hold;
  useEffect(() => {
    if (!ready || reading.current === one.key) return;
    reading.current = one.key;
    void (async () => {
      setBusy("read"); setForm(null); setSaid(null);
      try {
        const files = await attach.prepare();
        if (!files.ok) return setSaid({ kind: "problem", text: files.error });
        const d = await fetch("/api/finance/receipt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attachments: files.attachments, timezone: zone(), locale }) }).then((r) => r.json()).catch(() => null);
        if (d?.creditsCharged !== undefined) void reportUsage(d);
        if (!d?.ok) return setSaid({ kind: "problem", text: d?.code === "insufficient_credits" ? t("noCredits") : d?.code === "unusable" || d?.code === "file_unread" ? t("unread") : t("failed") });
        const r = d.receipt as Receipt, foreign = r.total !== null && r.currency !== "EUR";
        // The finances are in euro: another currency is shown, and the amount is left to be written.
        setOther(foreign ? priceText(r.total!, r.currency, locale) : "");
        const written = (n: number | null) => (n === null || foreign ? "" : new Intl.NumberFormat(locale, { minimumFractionDigits: 2, useGrouping: false, numberingSystem: "latn" }).format(n));
        setForm({ description: nameOf(r), amount: written(r.total), day: r.day ?? "", type: r.income ? "income" : "expense", ...(d.tax === true ? { vat: written(r.vat), taxNumber: r.taxNumber } : {}) });
      } finally { attach.clear(); setBusy(null); }
    })();
  }, [ready, one, attach, locale, reportUsage, t]);

  const wrong: Record<WrongField, string> = { description: t("wrongWhat"), amount: t("wrongAmount"), day: t("wrongDay"), vat: t("wrongVat"), taxNumber: t("wrongTaxNumber") };
  async function save(again = false) {
    if (!form || busy) return;
    setBusy("save"); setSaid(null);
    const d = await fetch("/api/finance/receipt", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entry: form, timezone: zone(), again }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.ok) {
      setSaid({ kind: "done", text: t(form.type === "income" ? "savedIncome" : "savedExpense", { amount: priceText(Number(d.entry.amount), "EUR", locale), what: String(d.entry.description) }), href: `/dashboard/finance?record=${d.entry.id}` });
      setForm(null);
      return router.refresh();
    }
    setSaid(d?.code === "same" ? { kind: "same", text: t("same"), href: `/dashboard/finance?record=${d.id}` } : { kind: "problem", text: d?.code === "wrong" ? wrong[d.field as WrongField] : t("notSaved") });
  }
  const put = (change: Partial<Form>) => { setForm((f) => f && { ...f, ...change }); setSaid(null); };
  return (
    <section aria-labelledby="receipt-title" data-testid="receipt" className="surface mb-6">
      <h2 id="receipt-title" className="text-sm font-semibold text-foreground">{t("title")}</h2>
      <p className="mt-1 text-sm text-muted">{t("why", { credits: price })}</p>
      <input ref={file} type="file" accept="image/*" data-testid="receipt-file" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { attach.clear(); void attach.add([f]); } }} />
      <button type="button" data-testid="receipt-take" disabled={busy !== null} onClick={() => file.current?.click()} className="btn-outline mt-3 disabled:opacity-40">{busy === "read" ? <ThinkingIndicator size="sm" /> : <Camera className="h-4 w-4" aria-hidden="true" />}{busy === "read" ? t("reading") : t("take")}</button>
      {form && (
        <form data-testid="receipt-form" onSubmit={(e) => { e.preventDefault(); void save(); }} className="mt-4 grid gap-3 sm:grid-cols-2">
          <p className="text-sm text-body sm:col-span-2">{t("look")}</p>
          <label className="grid gap-1.5 text-[13px] text-muted sm:col-span-2">{t("what")}<input value={form.description} maxLength={MOST_RECEIPT.description} onChange={(e) => put({ description: e.target.value })} data-testid="receipt-what" className={FIELD} /></label>
          <label className="grid gap-1.5 text-[13px] text-muted">{t("amount")}<input value={form.amount} inputMode="decimal" onChange={(e) => put({ amount: e.target.value })} data-testid="receipt-amount" className={`${FIELD} tabular-nums`} />{other && <span data-testid="receipt-other">{t("other", { amount: other })}</span>}</label>
          <label className="grid content-start gap-1.5 text-[13px] text-muted">{t("day")}<input type="date" value={form.day} max={today()} onChange={(e) => put({ day: e.target.value })} data-testid="receipt-day" className={FIELD} /></label>
          {form.vat !== undefined && <label className="grid content-start gap-1.5 text-[13px] text-muted">{t("vat")}<input value={form.vat} inputMode="decimal" onChange={(e) => put({ vat: e.target.value })} data-testid="receipt-vat" className={`${FIELD} tabular-nums`} /></label>}
          {form.taxNumber !== undefined && (
            <label className="grid content-start gap-1.5 text-[13px] text-muted">{t("taxNumber")}<input value={form.taxNumber} maxLength={24} autoCapitalize="characters" spellCheck={false} onChange={(e) => put({ taxNumber: e.target.value })} data-testid="receipt-tax-number" className={`${FIELD} tabular-nums`} />
              {/* The last digit of a Greek one is worked out from the rest, so a digit that was read wrong shows before it reaches the accountant. */}
              {locale === "el" && /^\d{9}$/.test(readTaxNumber(form.taxNumber)) && !isGreekTaxNumber(readTaxNumber(form.taxNumber)) && <span data-testid="receipt-tax-odd">{t("taxNumberOdd")}</span>}
            </label>
          )}
          <fieldset className="flex flex-wrap gap-x-5 sm:col-span-2">
            <legend className="sr-only">{t("kind")}</legend>
            {(["expense", "income"] as const).map((k) => <label key={k} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-foreground"><input type="radio" name="receipt-kind" checked={form.type === k} onChange={() => put({ type: k })} data-testid={`receipt-${k}`} className="h-5 w-5 accent-foreground" />{k === "expense" ? t("expense") : t("income")}</label>)}
          </fieldset>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" data-testid="receipt-save" disabled={busy !== null} className="btn-outline disabled:opacity-40">{busy === "save" && <ThinkingIndicator size="sm" />}{t("save")}</button>
            <button type="button" data-testid="receipt-leave" onClick={() => { setForm(null); setSaid(null); }} className="btn-quiet">{t("leave")}</button>
          </div>
        </form>
      )}
      {said && (
        <div role={said.kind === "problem" ? "alert" : "status"} data-testid="receipt-said" data-kind={said.kind} className="mt-3 flex flex-wrap items-center gap-x-3 text-sm text-body">
          <p>{said.text}</p>
          {said.href && <Link href={said.href} className="inline-flex min-h-[44px] items-center text-foreground underline underline-offset-4">{t("open")}</Link>}
          {said.kind === "same" && <button type="button" data-testid="receipt-again" onClick={() => void save(true)} className="btn-quiet">{t("again")}</button>}
        </div>
      )}
    </section>
  );
}
