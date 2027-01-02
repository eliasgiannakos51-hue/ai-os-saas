"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";

type Shown = { on: boolean; left: number; ready: boolean };
type Step = { kind: "new"; factorId: string; picture: string; secret: string } | { kind: "ask"; what: "codes" | "off" } | { kind: "codes"; codes: string[] };
const QUIET = "btn-quiet min-h-[44px]";

/**
 * A SECOND CODE AT THE SIGN-IN, TURNED ON AND OFF BY ITS PERSON (docs/QUEUE.md SA3; api/account/second-step). The picture for the app, its first six digits, and ten codes for a
 * lost phone that are shown here once. Turning it off, or new codes, ask for the digits again.
 */
export function SecondStep() {
  const t = useTranslations("secondStep.settings"), te = useTranslations("secondStep");
  const [now, setNow] = useState<Shown | null>(null), [step, setStep] = useState<Step | null>(null), [code, setCode] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [copied, setCopied] = useState(false);
  const load = () => fetch("/api/account/second-step").then((r) => r.json()).then((d) => { if (d?.ok) setNow({ on: d.on, left: d.left, ready: d.ready }); }).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  async function ask(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    setBusy(true); setWrong("");
    const d = (await fetch("/api/account/second-step", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null)) as Record<string, unknown> | null;
    setBusy(false);
    if (d?.ok) return d;
    setWrong(d?.code === "wrong" ? te("wrong") : d?.code === "rate_limited" ? te("tooMany") : d?.code === "not_ready" ? t("notYet") : te("failed"));
    return null;
  }
  async function begin() {
    const d = await ask({ do: "begin" });
    if (d) { setCode(""); setStep({ kind: "new", factorId: String(d.factorId), picture: String(d.picture), secret: String(d.secret) }); }
  }
  async function send() {
    if (!step || step.kind === "codes" || !code.trim()) return;
    const d = await ask(step.kind === "new" ? { do: "confirm", factorId: step.factorId, code } : { do: step.what, code });
    if (!d) return;
    setCode("");
    setStep(Array.isArray(d.codes) ? { kind: "codes", codes: d.codes.map(String) } : null);
    void load();
  }
  const close = () => { setStep(null); setCode(""); setWrong(""); setCopied(false); };
  if (!now) return null;
  const digits = (
    <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 basis-40 text-xs text-muted"><span className="mb-1 block">{t("digits")}</span><input data-testid="second-step-digits" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputMode="numeric" maxLength={9} dir="ltr" className="input min-h-[44px]" /></label>
      <button type="submit" disabled={busy} data-testid="second-step-confirm" className="btn-outline min-h-[44px]">{busy ? <ThinkingIndicator size="sm" /> : null}{step?.kind === "ask" && step.what === "off" ? t("turnOff") : t("go")}</button>
      <button type="button" onClick={close} className={QUIET}>{t("cancel")}</button>
    </form>
  );
  return (
    <section className="surface mt-6 space-y-3" data-testid="second-step-settings" data-on={now.on} aria-labelledby="second-step-title">
      <h2 id="second-step-title" className="text-sm font-semibold text-foreground">{t("title")}</h2>
      <p className="text-sm text-muted">{now.on ? t("isOn", { count: now.left }) : t("isOff")}</p>
      {step?.kind === "new" ? (
        <div className="space-y-3">
          <p className="text-sm text-foreground">{t("scan")}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture made for this moment, inside the answer itself */}
          <img src={step.picture} alt={t("pictureAlt")} width={176} height={176} className="h-44 w-44 rounded-item bg-paper p-2" />
          <p className="text-xs text-muted">{t("byHand")} <code dir="ltr" data-testid="second-step-secret" className="break-all text-foreground">{step.secret}</code></p>
          {digits}
        </div>
      ) : step?.kind === "ask" ? <div className="space-y-2"><p className="text-sm text-foreground">{step.what === "off" ? t("offWhy") : t("codesWhy")}</p>{digits}</div> : step?.kind === "codes" ? (
        <div className="space-y-3">
          <p className="text-sm text-foreground">{t("keep")}</p>
          <ul dir="ltr" data-testid="second-step-codes" className="grid grid-cols-1 gap-1 rounded-item bg-workspace p-3 font-mono text-sm text-foreground sm:grid-cols-2">{step.codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void navigator.clipboard?.writeText(step.codes.join("\n")).then(() => setCopied(true)).catch(() => undefined)} className="btn-outline min-h-[44px]">{copied ? t("copied") : t("copy")}</button>
            <button type="button" onClick={close} data-testid="second-step-kept" className={QUIET}>{t("kept")}</button>
          </div>
        </div>
      ) : now.on ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { close(); setStep({ kind: "ask", what: "codes" }); }} data-testid="second-step-new-codes" className={QUIET}>{t("newCodes")}</button>
          <button type="button" onClick={() => { close(); setStep({ kind: "ask", what: "off" }); }} data-testid="second-step-off" className={QUIET}>{t("turnOff")}</button>
        </div>
      ) : <button type="button" disabled={busy} onClick={() => void begin()} data-testid="second-step-begin" className="btn-outline min-h-[44px]">{busy ? <ThinkingIndicator size="sm" /> : null}{t("turnOn")}</button>}
      {wrong ? <p role="alert" data-testid="second-step-settings-wrong" className="text-sm text-danger">{wrong}</p> : null}
    </section>
  );
}
