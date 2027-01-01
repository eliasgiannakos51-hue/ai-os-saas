"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Copy, KeyRound } from "lucide-react";
import { useToast } from "@/components/toast/toast-context";
import { AppFace } from "@/components/app-builder/app-face";
import { RecordForm, RecordList, type RecordsApi } from "@/components/app-builder/app-runner";
import { routeData } from "@/lib/apps/app-data";
import { keyFromHash, visitorLink, type PublicView } from "@/lib/apps/app-public";

const STORE = (slug: string) => `ionexa-app-${slug}`;

function readStored(slug: string): string | null {
  try {
    return window.localStorage.getItem(STORE(slug));
  } catch {
    return null;
  }
}

function store(slug: string, key: string) {
  try {
    window.localStorage.setItem(STORE(slug), key);
  } catch {
    // A private window: the key still lives in this page and in the link shown below.
  }
}

/**
 * AN APP AS A STRANGER SEES IT, at /app/<slug> (numbers 169 and 172 of the
 * owner's list; 2026-12-20). Only the screens lib/apps/app-public.ts
 * gives a visitor; no sign-in, no Ionexa account.
 *
 * Who the visitor is: the key the server hands back with their first
 * entry. It is kept in this browser and shown once as a private link
 * (/app/<slug>#k=…) — the part after # never reaches a server — so the
 * same person on another device, or after clearing the browser, opens
 * their own entries with it. Lose both and the entries stay with the
 * app's owner; nobody else can open them.
 */
export function PublicApp({ slug, view, dressed = false }: { slug: string; view: PublicView; dressed?: boolean }) {
  const t = useTranslations("dashboard.appBuilder.public");
  const tRun = useTranslations("dashboard.appBuilder.run");
  const { addToast } = useToast();
  const [key, setKey] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);
  const [screenKey, setScreenKey] = useState(view.screens[0]?.key ?? "");
  const screen = view.screens.find((s) => s.key === screenKey) ?? null;
  const collection = screen ? view.collections.find((c) => c.key === screen.collection) ?? null : null;

  useEffect(() => {
    const fromLink = keyFromHash(window.location.hash);
    if (fromLink) {
      store(slug, fromLink);
      setKey(fromLink);
      // The key leaves the address bar once it is kept: a screenshot of the page is not a copy of it.
      window.history.replaceState(null, "", window.location.pathname);
    } else setKey(readStored(slug));
  }, [slug]);

  const api = useMemo<RecordsApi>(
    () => ({
      base: `/api/app/${slug}/records`,
      headers: (): Record<string, string> => (key ? { "x-visitor-key": key } : {}),
      csv: false,
      onKey: (k) => {
        store(slug, k);
        setKey(k);
        setFresh(true);
      },
    }),
    [slug, key]
  );

  // The same rows for the app in its own look. Read by reference, so a key that arrives mid-way does not start the screen over.
  const keyNow = useRef<string | null>(null);
  keyNow.current = key;
  const own = useMemo(() => routeData(`/api/app/${slug}/records`, (): Record<string, string> => (keyNow.current ? { "x-visitor-key": keyNow.current } : {}), (k) => { store(slug, k); setKey(k); setFresh(true); }), [slug]);

  const link = key && typeof window !== "undefined" ? visitorLink(window.location.origin, slug, key) : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      addToast(t("copied"));
    } catch {
      addToast(link);
    }
  }

  const keeping = key ? (
    <section className={`space-y-2 rounded-card p-3 ${fresh ? "bg-panel-hover" : ""}`} data-testid="public-app-key">
      <p className="flex items-center gap-2 text-xs font-medium text-foreground">
        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
        {t("yourLink")}
      </p>
      <p className="text-[11px] text-muted">{t("yourLinkNote")}</p>
      <button type="button" onClick={() => void copy()} className="chip-link min-h-[44px] gap-1.5 text-xs" data-testid="public-app-copy-key">
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        {t("copyYourLink")}
      </button>
    </section>
  ) : null;
  if (dressed) return (
    <div className="mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col">
      <h1 className="sr-only">{view.title}</h1>
      {/* `key`: a link that brings somebody's key shows their own entries from the start. */}
      <div className="app-public flex-1"><AppFace key={key && !fresh ? "known" : "new"} title={view.title} screens={view.screens} collections={view.collections} look={view.look} data={own} screenKey={screenKey} onScreen={setScreenKey} /></div>
      <div className="space-y-2 px-4 py-4">{keeping}<p className="text-center text-[11px] text-muted">{t("madeWith")}</p></div>
    </div>
  );
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-8">
      <h1 className="text-xl font-semibold text-foreground">{view.title}</h1>
      {view.screens.length > 1 ? (
        <nav className="flex flex-wrap gap-1" aria-label={tRun("screens")}>
          {view.screens.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setScreenKey(s.key)}
              aria-pressed={s.key === screenKey}
              data-testid="public-app-screen"
              className={`min-h-[44px] rounded-item px-3 text-sm ${s.key === screenKey ? "bg-panel-hover text-foreground" : "text-muted hover:bg-panel-hover"}`}
            >
              {s.label}
            </button>
          ))}
        </nav>
      ) : null}
      {screen && collection ? (
        screen.kind === "form" ? (
          <RecordForm key={screen.key} api={api} screen={screen} collection={collection} onSaved={() => addToast(tRun("saved"))} onError={(m) => addToast(m, "error")} />
        ) : (
          <RecordList key={`${screen.key}:${key ?? ""}`} api={api} collection={collection} onError={(m) => addToast(m, "error")} />
        )
      ) : null}
      {keeping}
      <p className="pt-4 text-center text-[11px] text-muted">{t("madeWith")}</p>
    </div>
  );
}
