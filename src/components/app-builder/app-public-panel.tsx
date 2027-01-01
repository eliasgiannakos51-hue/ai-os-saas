"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, Globe } from "lucide-react";
import { AppVisitors } from "@/components/app-builder/app-visitors";
import { useToast } from "@/components/toast/toast-context";
import type { AppDefinition } from "@/lib/apps/app-plan";
import { publicView } from "@/lib/apps/app-public";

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
  const { addToast } = useToast();
  const [slug, setSlug] = useState(initialSlug);
  const [busy, setBusy] = useState(false);
  // Closing is two presses: an address closed and opened again is a NEW one, and every link already shared stops working.
  const [closing, setClosing] = useState(false);
  const view = publicView(definition);
  const link = slug && typeof window !== "undefined" ? `${window.location.origin}/app/${slug}` : "";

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
          <AppVisitors appId={appId} />
        </>
      ) : (
        <p className="text-xs text-muted">{t("offNote")}</p>
      )}
    </section>
  );
}
