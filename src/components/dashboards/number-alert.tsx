"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { resolveBrowserTimeZone } from "@/lib/agents/cron-expression";
import { parseNumber } from "@/lib/dashboards/spec";

export type NumberAlert = { id: string; tile_id: string; above: boolean; limit_value: number | string; passed: boolean };

/** «Πες μου όταν περάσει το …», under one big number of a dashboard that is read again (docs/QUEUE.md DB49.4; the switch "dashboard-live"). Who looks every quarter of an hour: api/cron/dashboard-alerts. */
export function NumberAlertForm({ canvas, tile, title, alert, before, onChange, onClose }: { canvas: string; tile: string; title: string; alert: NumberAlert | null; /** What is on the screen has to be stored first: the server works the number out from that. */ before: () => Promise<boolean>; onChange: (next: NumberAlert | null) => void; onClose: () => void }) {
  const t = useTranslations("dashboardLive"), locale = useLocale(), field = useId(), number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const [above, setAbove] = useState(alert?.above ?? true), [limit, setLimit] = useState(""), [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null);

  async function send(method: "POST" | "DELETE", body: Record<string, unknown>) {
    setBusy(true); setSaid(null);
    const d = method === "POST" && !(await before()) ? null : await fetch("/api/dashboards/alerts", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) return onChange((d.alert as NumberAlert | undefined) ?? null);
    setSaid(d?.code === "not_ready" ? t("notReady") : d?.code === "too_many" ? t("tooMany") : t("notSet"));
  }
  function set() {
    // «1.000» is a thousand where a dot stands between thousands.
    const n = parseNumber(limit, new Intl.NumberFormat(locale).formatToParts(1_234_567).some((x) => x.type === "group" && x.value === "."));
    if (n === null) return setSaid(t("wrongLimit"));
    void send("POST", { canvas, tile, above, limit: n, zone: resolveBrowserTimeZone() });
  }
  return (
    <div role="group" aria-label={t("watch", { what: title })} data-testid="number-alert" className="mt-4">
      {alert ? (
        <div className="flex flex-col gap-2">
          <p data-testid="number-alert-on" className="text-sm text-foreground">{t(alert.above ? "onAbove" : "onBelow", { limit: number.format(Number(alert.limit_value)) })}</p>
          {alert.passed && <p className="text-sm text-body">{t("already")}</p>}
          <p className="text-[13px] text-muted">{t("how")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void send("DELETE", { id: alert.id })} data-testid="number-alert-stop" className="btn-quiet">{t("stop")}</button>
            <button type="button" onClick={onClose} className="btn-quiet">{t("close")}</button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); set(); }} className="flex flex-col gap-2.5">
          <p className="text-sm text-foreground">{t("tellMe")}</p>
          <div className="flex flex-wrap gap-2">
            {([true, false] as const).map((a) => <button key={String(a)} type="button" aria-pressed={above === a} onClick={() => setAbove(a)} data-testid={a ? "number-alert-above" : "number-alert-below"} className={`btn-quiet ${above === a ? "ring-1 ring-foreground" : ""}`}>{a ? t("goesAbove") : t("goesBelow")}</button>)}
          </div>
          <label htmlFor={field} className="sr-only">{t("limit")}</label>
          <input id={field} value={limit} inputMode="decimal" autoComplete="off" placeholder="1000" onChange={(e) => { setLimit(e.target.value); setSaid(null); }} data-testid="number-alert-limit" className="input" />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} data-testid="number-alert-set" className="btn-outline">{busy && <ThinkingIndicator size="sm" />}{t("set")}</button>
            <button type="button" onClick={onClose} className="btn-quiet">{t("close")}</button>
          </div>
          <p className="text-[13px] text-muted">{t("how")}</p>
        </form>
      )}
      {said && <p role="alert" data-testid="number-alert-said" className="mt-2 text-sm text-body">{said}</p>}
    </div>
  );
}
