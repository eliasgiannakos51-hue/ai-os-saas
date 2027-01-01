"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Trash2, Users } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";

type Visitor = { id: string; created_at: string; last_seen: string; rows: number };

/** Who has written in an app at its public address, as numbers, and the way to stop one's link (api/apps/[id]/visitors). In the old panel (app-public-panel.tsx) and in the approved screen's own (app-stage.tsx). */
export function AppVisitors({ appId }: { appId: string }) {
  const t = useTranslations("dashboard.appBuilder.public"), locale = useLocale();
  const { addToast } = useToast();
  const [visitors, setVisitors] = useState<Visitor[] | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    void fetch(`/api/apps/${appId}/visitors`).then((r) => r.json()).catch(() => null).then((data) => { if (!off) setVisitors(data?.ok ? (data.visitors as Visitor[]) : []); });
    return () => { off = true; };
  }, [appId]);

  async function remove(id: string) {
    if (armed !== id) {
      setArmed(id);
      return;
    }
    setArmed(null);
    const response = await fetch(`/api/apps/${appId}/visitors?visitor=${id}`, { method: "DELETE" }).catch(() => null);
    const data = await response?.json().catch(() => ({ ok: false }));
    if (!data?.ok) addToast(t("failed"), "error");
    else setVisitors((v) => (v ?? []).filter((x) => x.id !== id));
  }
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" });
  return (
    <div className="space-y-1.5" data-testid="app-public-visitors">
      <p className="flex items-center gap-2 text-xs font-medium text-muted">
        <Users className="h-3.5 w-3.5" aria-hidden="true" />
        {t("visitors", { count: visitors?.length ?? 0 })}
      </p>
      {visitors && visitors.length > 0 ? (
        <ul className="space-y-0.5">
          {visitors.map((v, i) => (
            <li key={v.id} className="flex items-center justify-between gap-2 py-1 text-xs" data-testid="app-public-visitor">
              <span className="text-foreground">{t("visitor", { n: visitors.length - i })}</span>
              <span className="flex-1 text-muted">{t("visitorFacts", { rows: v.rows, first: day(v.created_at), last: day(v.last_seen) })}</span>
              <button type="button" onClick={() => void remove(v.id)} aria-label={t("remove")} title={t("remove")} className="chip-link min-h-[44px] gap-1.5">
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {armed === v.id ? t("confirmRemove") : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-[11px] text-muted">{t("removeNote")}</p>
    </div>
  );
}
