"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Earth } from "@/components/brand/earth";
import { signOutAndForget } from "@/lib/auth/sign-out";
import { createClient } from "@/lib/supabase/client";

const FIELD = "input min-h-[44px] text-center text-lg", QUIET = "inline-flex min-h-[44px] items-center justify-center px-3 text-sm text-muted underline-offset-4 hover:text-foreground hover:underline";

/** One field: the app's six digits, or a recovery code when the phone is lost. A whole load after it, so that nothing that was asked for before the code is shown from memory. */
export function SecondStepForm({ next }: { next: string }) {
  const t = useTranslations("secondStep");
  const [lost, setLost] = useState(false), [code, setCode] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  async function send(e: FormEvent) {
    e.preventDefault();
    if (busy || !code.trim()) return;
    setBusy(true); setWrong("");
    const d = await fetch("/api/account/second-step", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ do: lost ? "recover" : "enter", code }) }).then((r) => r.json()).catch(() => null);
    if (d?.ok || d?.code === "off") { window.location.assign(next); return; }
    setBusy(false);
    setWrong(d?.code === "rate_limited" ? t("tooMany") : d?.code === "wrong" ? (lost ? t("wrongRecovery") : t("wrong")) : t("failed"));
  }
  const turn = () => { setLost((l) => !l); setCode(""); setWrong(""); };
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md text-center">
        <div className="mb-4 flex justify-center"><Earth variant="large" px={120} label="Ionexa" /></div>
        <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
        <form onSubmit={(e) => void send(e)} className="surface mt-6 space-y-4">
          <label className="block text-sm text-muted">
            <span className="mb-2 block">{lost ? t("recoveryHint") : t("hint")}</span>
            <input key={lost ? "r" : "c"} data-testid="second-step-code" autoFocus required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputMode={lost ? "text" : "numeric"} autoCapitalize={lost ? "characters" : "off"} spellCheck={false} maxLength={lost ? 24 : 9} dir="ltr" className={FIELD} />
          </label>
          {wrong ? <p role="alert" data-testid="second-step-wrong" className="text-sm text-danger">{wrong}</p> : null}
          <button type="submit" disabled={busy} data-testid="second-step-send" className="btn-primary min-h-[44px] w-full justify-center">{busy ? t("checking") : t("enter")}</button>
        </form>
        <div className="mt-2 flex flex-wrap justify-center">
          <button type="button" data-testid="second-step-lost" onClick={turn} className={QUIET}>{lost ? t("haveApp") : t("lost")}</button>
          <button type="button" onClick={() => void signOutAndForget(createClient()).then(() => window.location.assign("/login"))} className={QUIET}>{t("leave")}</button>
        </div>
      </div>
    </main>
  );
}
