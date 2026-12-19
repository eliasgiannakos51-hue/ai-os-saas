"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Copy, Globe, Trash2, Users } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";
import type { AppDefinition } from "@/lib/apps/app-plan";
import { publicView } from "@/lib/apps/app-public";

type Visitor = { id: string; created_at: string; last_seen: string; rows: number };

/**
 * THE OWNER'S SIDE OF A PUBLIC APP (numbers 169 and 172 of the owner's
 * list; 2026-12-20): the address on or off, the link to copy, and the
 * people who used it. Drawn by app/dashboard/app-builder/[id]/page.tsx
 * only while "apps-public" is open to the reader.
 *
 * An app with no customer screen has nothing a stranger could do, so the
 * button says that instead of handing out an address to an empty page
 * (lib/apps/app-public.ts decides what a visitor sees).
 */
export function AppPublicPanel({ appId, definition, initialSlug }: { appId: string; definition: AppDefinition; initialSlug: string | null }) {
  const t = useTranslations("dashboard.appBuilder.public");
  const locale = useLocale();
  const { addToast } = useToast();
  const [slug, setSlug] = useState(initialSlug);
  const [busy, setBusy] = useState(false);
  const [visitors, setVisitors] = useState<Visitor[] | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  // Closing is two presses: an address closed and opened again is a NEW one, and every link already shared stops working.
  const [closing, setClosing] = useState(false);
  const view = publicView(definition);
  const link = slug && typeof window !== "undefined" ? `${window.location.origin}/app/${slug}` : "";

  const loadVisitors = useCallback(async () => {
    try {
      const response = await fetch(`/api/apps/${appId}/visitors`);
      const data = await response.json();
      setVisitors(data.ok ? (data.visitors as Visitor[]) : []);
    } catch {
      setVisitors([]);
    }
  }, [appId]);

  useEffect(() => {
    if (slug) void loadVisitors();
  }, [slug, loadVisitors]);

  async function turn(on: boolean) {
    setBusy(true);
    try {
      const response = await fetch(`/api/apps/${appId}/publish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on }) });
      const data = await response.json();
      if (!data.ok) throw new Error(String(data.code));
      setSlug(data.slug ?? null);
      addToast(on ? t("opened") : t("closed"));
    } catch {
      addToast(t("failed"), "error");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      addToast(t("copied"));
    } catch {
      addToast(link);
    }
  }

  async function remove(id: string) {
    if (armed !== id) {
      setArmed(id);
      return;
    }
    setArmed(null);
    const response = await fetch(`/api/apps/${appId}/visitors?visitor=${id}`, { method: "DELETE" });
    const data = await response.json().catch(() => ({ ok: false }));
    if (!data.ok) addToast(t("failed"), "error");
    else setVisitors((v) => (v ?? []).filter((x) => x.id !== id));
  }

  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" });

  return (
    <section className="panel-frame space-y-3 p-4" data-testid="app-public-panel" aria-label={t("title")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Globe className="h-4 w-4" aria-hidden="true" />
          {t("title")}
        </p>
        {view.screens.length === 0 ? null : slug ? (
          <button type="button" disabled={busy} onClick={() => (closing ? (setClosing(false), void turn(false)) : setClosing(true))} className="chip-link min-h-[44px] text-xs" data-testid="app-public-off">
            {closing ? t("confirmTurnOff") : t("turnOff")}
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => void turn(true)} className="btn-outline min-h-[44px] text-xs font-semibold" data-testid="app-public-on">
            {t("turnOn")}
          </button>
        )}
      </div>
      {view.screens.length === 0 ? (
        <p className="text-xs text-muted">{t("noCustomerScreens")}</p>
      ) : slug ? (
        <>
          <div className="flex min-w-0 items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-item bg-panel-hover px-2 py-2 text-xs text-foreground" data-testid="app-public-link">
              {link}
            </code>
            <button type="button" onClick={() => void copy()} className="chip-link min-h-[44px] gap-1.5 text-xs" data-testid="app-public-copy">
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {t("copy")}
            </button>
          </div>
          <p className="text-xs text-muted">{t("shows", { screens: view.screens.map((s) => s.label).join(", ") })}</p>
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
        </>
      ) : (
        <p className="text-xs text-muted">{t("offNote")}</p>
      )}
    </section>
  );
}
