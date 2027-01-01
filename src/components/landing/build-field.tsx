"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowUp } from "lucide-react";
import { signupHref } from "@/lib/landing/first-ask";

/**
 * «Τι θέλεις να φτιάξεις;», the field of the front page (docs/QUEUE.md PS1). What is written goes
 * with its person to the sign-up, and waits for them in Chat. An example fills it and sends nothing.
 */
export function BuildField({ examples }: { examples: string[] }) {
  const t = useTranslations("landing.home"), router = useRouter(), [text, setText] = useState("");
  return (
    <form className="mx-auto w-full max-w-2xl" onSubmit={(e) => { e.preventDefault(); router.push(signupHref(text)); }}>
      <div className="flex items-end gap-2 rounded-card bg-panel p-2 ps-4 focus-within:outline focus-within:outline-2 focus-within:outline-foreground/40">
        <label htmlFor="build-ask" className="sr-only">{t("ask")}</label>
        <textarea
          id="build-ask" value={text} rows={2} maxLength={300} placeholder={t("placeholder")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
          className="min-h-[56px] min-w-0 flex-1 resize-none bg-transparent py-2 text-start text-base text-foreground placeholder:text-muted focus:outline-none"
        />
        <button type="submit" aria-label={t("go")} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-button text-button-ink transition-opacity hover:opacity-90">
          <ArrowUp className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <ul aria-label={t("examples")} className="mt-3 flex flex-wrap justify-center gap-2">
        {examples.map((x) => (
          <li key={x}><button type="button" data-testid="build-example" onClick={() => { setText(x); document.getElementById("build-ask")?.focus(); }} className="chip-link text-start">{x}</button></li>
        ))}
      </ul>
    </form>
  );
}
