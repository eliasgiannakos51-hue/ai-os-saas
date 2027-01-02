"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CopyButton } from "@/components/ui/copy-button";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { formatDate } from "@/lib/format-number";

type Key = { id: string; name: string; starts: string; madeAt: string; usedAt: string | null };

/** THE IONEXA API, in Settings (docs/QUEUE.md PAR-28): a key for each program, seen once when it is made, and taken back with two presses. */
export function ApiKeys({ site }: { /** Where this IONEXA is, for the example. */ site: string }) {
  const t = useTranslations("apiKeys"), locale = useLocale(), { addToast } = useToast();
  const [keys, setKeys] = useState<Key[] | null>(null), [ready, setReady] = useState(true), [name, setName] = useState(""), [fresh, setFresh] = useState<{ id: string; key: string } | null>(null), [asking, setAsking] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const shown = useRef<HTMLDivElement>(null);
  useEffect(() => { void fetch("/api/keys").then((r) => r.json()).then((d) => { if (d?.ok) { setKeys(d.keys); setReady(d.ready); } }).catch(() => undefined); }, []);
  useEffect(() => { if (fresh) shown.current?.focus(); }, [fresh]);
  const say = (code: unknown) => addToast(code === "full" ? t("full") : code === "not_ready" ? t("notReady") : t("failed"), "error");
  async function make() {
    if (!name.trim() || busy) return;
    setBusy(true);
    const d = await fetch("/api/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!d?.ok) return say(d?.code);
    setKeys((k) => [d.line as Key, ...(k ?? [])]); setFresh({ id: d.line.id, key: d.key }); setName("");
  }
  async function stop(id: string) {
    setBusy(true);
    const d = await fetch(`/api/keys?id=${id}`, { method: "DELETE" }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!d?.ok && d?.code !== "not_found") return say(d?.code);
    setKeys((k) => (k ?? []).filter((x) => x.id !== id)); setAsking(null);
    if (fresh?.id === id) setFresh(null);
  }
  if (!keys) return null;
  const example = `curl ${site}/api/v1/ask \\\n  -H "Authorization: Bearer ion_..." \\\n  -H "Content-Type: application/json" \\\n  -d '{"question": "${t("exampleAsk")}", "business": true}'`;
  return (
    <section id="api" aria-labelledby="api-title" data-testid="api-keys" className="mb-6 surface">
      <h2 id="api-title" className="text-base font-semibold text-foreground">{t("title")}</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted">{t("why")}</p>
      {!ready && <p className="mt-3 text-sm text-muted">{t("notReady")}</p>}
      {fresh ? (
        <div ref={shown} tabIndex={-1} data-testid="api-fresh" className="mt-4 rounded-card bg-background p-4 outline-none">
          <p className="text-sm text-foreground">{t("once")}</p>
          <code dir="ltr" data-testid="api-key" className="mt-3 block select-all break-all font-mono text-[13px] text-foreground">{fresh.key}</code>
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyButton text={fresh.key} label={t("copy")} className="btn-outline" data-testid="api-copy" />
            <button type="button" data-testid="api-kept" onClick={() => setFresh(null)} className="btn-quiet">{t("kept")}</button>
          </div>
        </div>
      ) : ready && (
        <form onSubmit={(e) => { e.preventDefault(); void make(); }} className="mt-4 flex flex-wrap gap-2">
          <input value={name} maxLength={60} data-testid="api-name" aria-label={t("name")} placeholder={t("name")} onChange={(e) => setName(e.target.value)} className="input min-w-[200px] flex-1" />
          <button type="submit" data-testid="api-make" disabled={busy || !name.trim()} className="btn-outline disabled:opacity-40">{busy && <ThinkingIndicator size="sm" />}{t("make")}</button>
        </form>
      )}
      {keys.length > 0 && (
        <ul data-testid="api-list" className="mt-4 flex flex-col">
          {keys.map((k) => (
            <li key={k.id} data-testid="api-line" className="flex flex-wrap items-center justify-between gap-x-3 border-b border-divider py-2 last:border-0">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-foreground">{k.name}</span>
                <span className="block text-xs text-muted"><code dir="ltr" className="font-mono">{k.starts}…</code>{" · "}{k.usedAt ? t("used", { date: formatDate(k.usedAt, locale) }) : t("unused")}</span>
              </span>
              {asking === k.id ? (
                <span role="group" aria-label={t("stopAsk")} className="flex flex-wrap items-center gap-1">
                  <span className="text-[13px] text-body">{t("stopAsk")}</span>
                  <button type="button" autoFocus data-testid="api-stop-yes" disabled={busy} onClick={() => void stop(k.id)} className="btn-quiet text-danger">{t("stop")}</button>
                  <button type="button" onClick={() => setAsking(null)} className="btn-quiet">{t("keep")}</button>
                </span>
              ) : <button type="button" data-testid="api-stop" aria-label={t("stopOne", { name: k.name })} onClick={() => setAsking(k.id)} className="btn-quiet">{t("stop")}</button>}
            </li>
          ))}
        </ul>
      )}
      <details data-testid="api-how" className="mt-3">
        <summary className="flex min-h-[44px] cursor-pointer items-center text-sm text-body hover:text-foreground">{t("how")}</summary>
        <pre dir="ltr" tabIndex={0} aria-label={t("how")} className="overflow-x-auto rounded-item bg-background p-3 font-mono text-[12px] leading-relaxed text-body">{example}</pre>
        <div className="mt-2"><CopyButton text={example} label={t("copyExample")} className="btn-quiet" /></div>
        <ul className="mt-2 flex list-disc flex-col gap-1 ps-5 text-[13px] leading-relaxed text-muted">
          <li>{t("howBusiness")}</li>
          <li>{t("howMore")}</li>
          <li>{t("howLimits")}</li>
          <li>{t("howSafe")}</li>
        </ul>
      </details>
    </section>
  );
}
