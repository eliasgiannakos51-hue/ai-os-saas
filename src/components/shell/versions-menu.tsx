"use client";

import { useEffect, useRef, useState } from "react";
import { FileClock } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ACTION } from "@/components/shell/tool-shell-styles";

type Row = { id: string; title: string; note: string; createdAt: string };

/**
 * THE EARLIER VERSIONS OF WHAT IS OPEN, and back to one of them with a press
 * (/api/versions, src/lib/work/versions.ts). Going back keeps what was there,
 * so no question is asked first: the newest line of the list is the way back.
 */
export function VersionsMenu({ tool, id, before, onRestored, disabled = false }: {
  tool: "document" | "slides" | "posts" | "research" | "sheets";
  id: string;
  /** What has to be saved before a version is put over it; false means it was not. */
  before?: () => Promise<boolean>;
  onRestored: (content: unknown, title: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("dashboard.toolShell.versions");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "none" | "failed">("loading");
  const [rows, setRows] = useState<Row[]>([]);
  const [going, setGoing] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setState("loading");
    void (async () => {
      try {
        if (before && !(await before())) throw new Error("not saved");
        const res = await fetch(`/api/versions?tool=${tool}&id=${encodeURIComponent(id)}`);
        const body = await res.json();
        if (!live) return;
        if (!res.ok || !body?.ok) throw new Error(String(res.status));
        setRows(body.versions as Row[]);
        setState(body.ready ? "ready" : "none");
      } catch {
        if (live) setState("failed");
      }
    })();
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      live = false;
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read afresh each time it opens
  }, [open, tool, id]);

  async function back(row: Row) {
    if (going) return;
    setGoing(row.id);
    try {
      const res = await fetch("/api/versions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.id }) });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) throw new Error(String(res.status));
      setOpen(false);
      onRestored(body.content, row.title);
    } catch {
      setState("failed");
    } finally {
      setGoing(null);
    }
  }

  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <div ref={box} className="relative">
      <button type="button" disabled={disabled} onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={t("title")} title={t("title")} data-testid="versions" className={`${ACTION} disabled:opacity-40`}>
        <FileClock className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div role="dialog" aria-label={t("title")} data-testid="versions-list" data-state={state} className="absolute end-0 top-full z-40 mt-2 flex max-h-[60vh] w-72 max-w-[85vw] flex-col overflow-y-auto rounded-card border border-border bg-panel p-1.5 text-sm">
          <p className="px-2.5 py-2 text-xs text-muted" aria-live="polite">
            {state === "loading" ? t("loading") : state === "failed" ? t("failed") : state === "none" ? t("notYet") : rows.length === 0 ? t("empty") : t("hint")}
          </p>
          {state === "ready" &&
            rows.map((row) => (
              <button key={row.id} type="button" onClick={() => void back(row)} disabled={going !== null} data-testid="version" className="flex min-h-[44px] flex-col items-start justify-center rounded-item px-2.5 py-1.5 text-start text-foreground hover:bg-panel-hover disabled:opacity-40">
                <span className="tabular-nums">{when(row.createdAt)}</span>
                {row.note && <span className="line-clamp-2 text-xs text-muted">{t("beforeChange", { note: row.note })}</span>}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
