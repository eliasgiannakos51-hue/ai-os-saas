"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { stillAsks, valuesOf, type AppAsk } from "@/lib/mcp/chat-app";

/** WHAT WOULD BE DONE IN A CONNECTED APP (docs/QUEUE.md PAR-5; lib/mcp/chat-app.ts): which app, what, and every value that would be sent, before the press; and after it, what the app answered. Done once. */
export function AppAskCard({ messageId, ask: first }: { messageId: string; ask: AppAsk }) {
  const t = useTranslations("chatApps"), [ask, setAsk] = useState(first), [busy, setBusy] = useState(false), [left, setLeft] = useState(false), [said, setSaid] = useState<string | null>(null);
  const values = valuesOf(ask), open = stillAsks(ask, Date.now()) && !left && said === null;
  async function press() {
    setBusy(true);
    const d = await fetch("/api/chat/app", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: messageId }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ask) setAsk(d.ask as AppAsk);
    if (!d?.ok) setSaid(d?.code === "done" ? t("already") : d?.code === "old" ? t("old") : d?.code === "gone" ? t("gone") : d?.code === "rate_limited" ? t("tooMany") : t("failed"));
  }
  return (
    <section data-testid="app-ask" data-state={ask.done ? (ask.done.ok ? "done" : ask.done.ok === false ? "error" : "unknown") : open ? "open" : "closed"} aria-label={t("title", { app: ask.app })} className="mt-3 rounded-card bg-panel p-4">
      <h3 dir="auto" className="text-sm font-semibold text-foreground">{t("title", { app: ask.app })}</h3>
      {ask.say && <p dir="auto" className="mt-1 break-words text-sm text-body">{ask.say}</p>}
      <dl className="mt-3 grid grid-cols-[minmax(5rem,auto)_1fr] gap-x-3 gap-y-1.5 text-[13px]">
        <dt className="text-muted">{t("does")}</dt><dd dir="ltr" className="break-all text-start text-foreground">{ask.tool}</dd>
        {values.map((v) => [<dt key={`${v.name}-n`} dir="auto" className="break-words text-muted">{v.name}</dt>, <dd key={`${v.name}-v`} dir="auto" data-testid="app-value" className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-foreground">{v.value}</dd>])}
      </dl>
      {ask.done ? (
        <div data-testid="app-done" className="mt-3">
          <p className="text-sm font-semibold text-foreground">{ask.done.ok ? t("done") : ask.done.ok === false ? t("error") : t("unknown", { app: ask.app })}</p>
          {ask.done.text && <details className="mt-1"><summary className="flex min-h-[44px] cursor-pointer items-center text-[13px] text-muted">{t("answer")}</summary><p dir="auto" className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-item bg-panel-hover p-3 text-[13px] text-body">{ask.done.text}</p></details>}
        </div>
      ) : open ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} data-testid="app-yes" onClick={() => void press()} className="btn-outline">{busy && <ThinkingIndicator size="sm" />}{t("yes")}</button>
          <button type="button" disabled={busy} data-testid="app-no" onClick={() => setLeft(true)} className="btn-quiet">{t("no")}</button>
          <p className="basis-full text-[13px] text-muted">{t("notYet")}</p>
        </div>
      ) : <p data-testid="app-closed" className="mt-3 text-[13px] text-muted">{said ?? (left ? t("left") : t("old"))}</p>}
    </section>
  );
}
