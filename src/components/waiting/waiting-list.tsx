"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { whenText } from "@/lib/business/desk";
import { WAITING_CHANGED, answerTo, canRefuse, type WaitingItem } from "@/lib/waiting/list";

const QUIET = "inline-flex min-h-[44px] items-center rounded-item px-3 text-sm text-muted hover:bg-panel-hover hover:text-foreground";

/** WHAT WAITS FOR A YES, one under the other, the one that ends first on top. What is shown is exactly what will go out; the answer goes to the tool it came from. */
export function WaitingList({ initial }: { initial: WaitingItem[] }) {
  const t = useTranslations("waiting"), tActions = useTranslations("dashboard.automations.actions"), tCount = useTranslations("cardDesk"), locale = useLocale(), { addToast } = useToast();
  const [items, setItems] = useState(initial), [busy, setBusy] = useState<string | null>(null);
  const when = (iso: string) => new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  async function answer(item: WaitingItem, yes: boolean) {
    const ask = answerTo(item, yes);
    if (!ask || busy) return;
    setBusy(item.id);
    const d = await fetch(ask.url, { method: ask.method, ...(ask.body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(ask.body) } : {}) }).then((r) => r.json()).catch(() => null);
    const again = await fetch("/api/waiting").then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (again?.ok) setItems(again.items);
    else if (d?.ok) setItems((all) => all.filter((x) => x.id !== item.id));
    window.dispatchEvent(new Event(WAITING_CHANGED));
    const left = again?.ok && !again.items.some((x: WaitingItem) => x.id === item.id);
    // It may have ended, or been answered in another window: then it is gone, and nothing failed.
    // An automation goes on while it is waited for, and may stop later on its way.
    if (d?.ok && yes && item.kind === "run" && d.status === "failed") addToast(t("said.runFailed"), "error");
    else addToast(d?.ok ? t(yes || !canRefuse(item.kind) ? `said.${item.kind}` : `declined.${item.kind}`) : left ? t("gone") : t("failed"), d?.ok || left ? "success" : "error");
  }
  if (!items.length) return <p data-testid="waiting-none" className="surface text-sm text-body">{t("none")}</p>;
  return (
    <ul data-testid="waiting" aria-label={t("title")} className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id} data-testid="waiting-item" data-kind={item.kind} className="surface">
          <p className="text-xs text-muted">{t(`kind.${item.kind}`)}{item.kind === "post" && item.at ? ` · ${when(item.at)}` : item.kind === "booking" && item.day ? ` · ${[whenText({ day: item.day, hour: item.hour ?? "" }, locale), ...(item.people ? [tCount("own.count", { count: item.people })] : [])].join(" · ")}` : ""}</p>
          <h2 className="mt-1 break-words text-base font-semibold text-foreground">{item.title}</h2>
          {item.words && <p data-testid="waiting-words" className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-body">{item.words}</p>}
          {item.then.length > 0 && <p data-testid="waiting-then" className="mt-3 text-sm text-foreground">{t("then", { what: item.then.map((k) => (tActions.has(k) ? tActions(k) : k)).join(", ") })}</p>}
          {item.kind === "run" && item.at && <p className="mt-1 text-xs text-muted">{t("until", { when: when(item.at) })}</p>}
          {item.kind === "post" && <p className="mt-3 text-xs text-muted">{t("rings")}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" data-testid="waiting-yes" disabled={busy !== null} onClick={() => void answer(item, true)} className="btn-quiet disabled:opacity-40">{busy === item.id && <ThinkingIndicator size="sm" />}{t(`yes.${item.kind}`)}</button>
            {canRefuse(item.kind) && <button type="button" data-testid="waiting-no" disabled={busy !== null} onClick={() => void answer(item, false)} className={`${QUIET} disabled:opacity-40`}>{t(`no.${item.kind}`)}</button>}
            <Link href={item.href} data-testid="waiting-open" className={QUIET}>{t("open")}</Link>
          </div>
        </li>
      ))}
    </ul>
  );
}
