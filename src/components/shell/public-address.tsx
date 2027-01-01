"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, Globe } from "lucide-react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";

/**
 * A PIECE OF WORK AT ITS OWN ADDRESS: on, off and the link to copy. For a game
 * (src/app/api/games/[id]/publish/route.ts). Closing takes two presses: an
 * address opened again is a new one, and every link already shared stops working.
 */
export function PublicAddress({ title, what, url, busy, onTurn, onClose }: {
  title: string;
  /** What a stranger with the link gets. */
  what: string;
  url: string | null;
  busy: boolean;
  onTurn: (on: boolean) => void;
  onClose: () => void;
}) {
  const t = useTranslations("dashboard.toolShell.address");
  const panel = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    panel.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  useEffect(() => { setCopied(false); setClosing(false); }, [url]);

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      /* refused: the address stands there to be marked and copied by hand */
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-background/70 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="address-title" data-testid="public-address" className="panel-frame flex w-full max-w-lg flex-col gap-4 p-5 outline-none">
        <h2 id="address-title" className="flex items-center gap-2 text-base font-semibold text-foreground">
          <Globe className="h-4 w-4" aria-hidden="true" />
          {title}
        </h2>
        <p className="text-sm leading-relaxed text-muted">{what}</p>
        {url && (
          <p data-testid="public-address-link" className="select-all break-all rounded-item bg-panel-hover px-3 py-2 text-sm text-foreground">
            {url}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {url ? (
            <>
              <button type="button" onClick={() => void copy()} data-testid="public-address-copy" className="btn-outline font-semibold">
                <Copy className="h-4 w-4" aria-hidden="true" />
                {copied ? t("copied") : t("copy")}
              </button>
              <a href={url} target="_blank" rel="noopener noreferrer" className="btn-quiet">
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                {t("open")}
              </a>
              <button type="button" disabled={busy} onClick={() => (closing ? onTurn(false) : setClosing(true))} data-testid="public-address-off" className="btn-quiet">
                {closing ? t("sureOff") : t("off")}
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => onTurn(true)} data-testid="public-address-on" className="btn-outline font-semibold">
              {busy ? <ThinkingIndicator size="sm" /> : <Globe className="h-4 w-4" aria-hidden="true" />}
              {t("on")}
            </button>
          )}
          <button type="button" onClick={onClose} className="btn-quiet ms-auto">{t("close")}</button>
        </div>
      </div>
    </div>
  );
}
