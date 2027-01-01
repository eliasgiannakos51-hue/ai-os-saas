"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ExternalLink, Link2, Trash2, UserRoundCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ACTION } from "@/components/shell/tool-shell-styles";
import { CopyButton } from "@/components/ui/copy-button";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { isViewOnly, openOnes, type ClientKind, type Comment } from "@/lib/client-link/rules";

type Link = { url: string; at?: string; approved: { by: string; at: string } | null; changedSince: boolean };

/**
 * «ΣΤΟΝ ΠΕΛΑΤΗ» (docs/MASTER.md, Part 18 §5.9), in the bar of Document, Slides, Posts and Image: the
 * address to send, what was written on it, and each comment made a change with one press. The
 * words of a comment are in front of its owner in full before they are ever sent to the model.
 *
 * In Chat, Dashboards and Sheets the same address is only to be seen (docs/QUEUE.md PAR-20 and DB49.5): no
 * comments, and what it shows is said before it is made.
 */
export function ClientLinkMenu({ kind, id, onUse, before, credits, canChange = true, disabled = false }: {
  kind: ClientKind;
  id: string;
  /** Makes the change, on the part the comment is about. True when it was made. */
  onUse?: (comment: Comment) => Promise<boolean>;
  /** What has to be saved first: the page shows the stored result. */
  before?: () => Promise<boolean>;
  /** What a change costs here, as the tool's own field says it. */
  credits?: number | null;
  /** False where the tool has nobody to ask for a change: the link and the comments are still there. */
  canChange?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations("clientLink.menu"), v = useTranslations("clientLink.view"), view = isViewOnly(kind), tEstimate = useTranslations("credits.estimate"), locale = useLocale(), box = useRef<HTMLDivElement>(null), missing = useRef(false);
  const [open, setOpen] = useState(false), [link, setLink] = useState<Link | null>(null), [comments, setComments] = useState<Comment[]>([]), [state, setState] = useState<"loading" | "ready" | "none" | "failed">("loading"), [busy, setBusy] = useState<string | null>(null), [sure, setSure] = useState(false);
  const query = `/api/client-links?kind=${kind}&id=${encodeURIComponent(id)}`;

  const read = useCallback(async () => {
    const d = await fetch(query).then((r) => r.json()).catch(() => null);
    if (!d?.ok) return setState("failed");
    setLink(d.link as Link | null);
    setComments(d.comments as Comment[]);
    setState(d.ready ? "ready" : "none");
  }, [query]);
  // Read once for what is open, so a comment that waits is seen without a press.
  useEffect(() => { setLink(null); setComments([]); setSure(false); setState("loading"); void read(); }, [read]);
  useEffect(() => {
    if (!open) return;
    void read();
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", key); };
  }, [open, read]);

  async function act(name: string, work: () => Promise<boolean>) {
    if (busy) return;
    setBusy(name);
    const ok = await work().catch(() => false);
    setBusy(null);
    if (!ok) return setState(missing.current ? "none" : "failed");
    await read();
  }
  const ask = (url: string, method: string, body?: object) => fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }).then((r) => r.json()).then((d) => { if (d?.code === "not_ready") missing.current = true; return Boolean(d?.ok); });
  const make = (untilNow = false) => act(untilNow ? "now" : "make", async () => (!before || (await before())) && ask("/api/client-links", "POST", { kind, id, ...(untilNow ? { until_now: true } : {}) }));
  const tick = (c: Comment, done: boolean) => act(c.id, () => ask("/api/client-links/comments", "PATCH", { id: c.id, done }));
  async function use(c: Comment) {
    setOpen(false);
    if (await onUse?.(c)) await ask("/api/client-links/comments", "PATCH", { id: c.id, done: true }).catch(() => false);
    await read();
  }

  const waiting = openOnes(comments), when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const small = "inline-flex min-h-[44px] items-center gap-2 rounded-item px-2.5 text-sm font-semibold text-foreground hover:bg-panel-hover disabled:opacity-40";
  return (
    <div ref={box} className="relative">
      <button type="button" disabled={disabled} onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={view ? v("title") : waiting > 0 ? t("titleWaiting", { count: waiting }) : t("title")} title={view ? v("title") : t("title")} data-testid="client-link" data-waiting={waiting} className={`${ACTION} disabled:opacity-40`}>
        {view ? <Link2 className="h-4 w-4" aria-hidden="true" /> : <UserRoundCheck className="h-4 w-4" aria-hidden="true" />}
        {waiting > 0 && <span aria-hidden="true" className="ms-1 text-xs font-semibold tabular-nums">{waiting}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label={view ? v("title") : t("title")} data-testid="client-link-panel" data-state={state} className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex max-h-[70vh] flex-col sm:absolute sm:inset-x-auto sm:bottom-auto sm:end-0 sm:top-full sm:mt-2 sm:w-80 gap-2 overflow-y-auto rounded-card border border-border bg-panel p-3 text-sm">
          {state === "loading" && <p className="text-muted" aria-live="polite">{t("loading")}</p>}
          {state === "failed" && <p role="alert" className="text-danger">{t("failed")}</p>}
          {state === "none" && <p className="text-muted">{t("notYet")}</p>}
          {state === "ready" && !link && (
            <>
              <p data-testid="client-link-why" className="leading-relaxed text-body">{kind === "chat" ? v("whyChat") : kind === "dashboard" ? v("whyDashboard") : kind === "sheet" ? v("whySheet") : t("why")}</p>
              <button type="button" data-testid="client-link-make" disabled={busy !== null} onClick={() => void make()} className="btn-outline self-start font-semibold disabled:opacity-40">{busy === "make" && <ThinkingIndicator size="sm" />}{t("make")}</button>
            </>
          )}
          {link && state !== "loading" && (
            <>
              <p dir="ltr" data-testid="client-link-url" className="break-all text-xs text-muted">{link.url}</p>
              <div className="flex flex-wrap gap-1">
                <CopyButton text={link.url} label={t("copy")} data-testid="client-link-copy" />
                <a href={link.url} target="_blank" rel="noopener noreferrer" className={small}><ExternalLink className="h-4 w-4" aria-hidden="true" />{view ? v("open") : t("open")}</a>
              </div>
              {link.approved && <p data-testid="client-link-approved" className="flex items-center gap-2 font-semibold text-foreground"><Check className="h-4 w-4 shrink-0" aria-hidden="true" />{t("approved", { who: link.approved.by, when: when(link.approved.at) })}</p>}
              {link.changedSince && <p data-testid="client-link-changed" className="text-muted">{t("changedSince")}</p>}
              {kind === "chat" && link.at && (
                <>
                  <p data-testid="client-link-until" className="text-muted">{v("until", { when: when(link.at) })}</p>
                  <button type="button" data-testid="client-link-now" disabled={busy !== null} onClick={() => void make(true)} className={`${small} self-start`}>{busy === "now" && <ThinkingIndicator size="sm" />}{v("now")}</button>
                </>
              )}
              {view ? null : comments.length === 0 ? <p className="text-muted">{t("empty")}</p> : (
                <ul className="flex flex-col gap-2">
                  {comments.map((c) => (
                    <li key={c.id} data-testid="client-link-comment" data-done={c.done} className="rounded-item bg-background/40 p-2.5">
                      <p className="text-xs text-muted"><span className="font-semibold text-foreground">{c.author}</span>, {when(c.at)}{c.partName && <span className="block break-words">{t("on", { part: c.partName })}</span>}</p>
                      <p className={`mt-1 whitespace-pre-line break-words ${c.done ? "text-muted" : "text-foreground"}`}>{c.body}</p>
                      <div className="flex flex-wrap items-center gap-1">
                        {!c.done && <button type="button" data-testid="client-link-use" disabled={busy !== null || disabled || !canChange} onClick={() => void use(c)} className={small}>{t("use")}{typeof credits === "number" && <span className="font-normal text-muted">{tEstimate("approx", { count: credits })}</span>}</button>}
                        <button type="button" data-testid="client-link-tick" disabled={busy !== null} onClick={() => void tick(c, !c.done)} className={small}>{c.done ? t("reopen") : t("done")}</button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" data-testid="client-link-remove" disabled={busy !== null} onClick={() => (sure ? void act("remove", async () => { setSure(false); return ask(query, "DELETE"); }) : setSure(true))} className={`${small} mt-1 self-start ${sure ? "text-danger" : ""}`}><Trash2 className="h-4 w-4" aria-hidden="true" />{sure ? (view ? v("removeSure") : t("removeSure")) : t("remove")}</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
