"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { pieces, type Change } from "@/lib/team/merge";

type Sitting = { id: string; who: string; mine: boolean; since: string; at: string; changes: Change[] };
const SHOWN = 6;

/** WHO CHANGED WHAT (docs/QUEUE.md CO51.5; lib/team/together-store.ts): each person's sitting, its paragraphs with what went struck through and what came underlined, and the whole as it was before it, one press away. */
export function TeamEdits({ id, api = "/api/team/write", stamp, mayPutBack, onPutBack }: { id: string; /** A document's, or a sheet's and a presentation's (src/app/api/team/thing/route.ts). */ api?: string; /** Changes when something was written here, and it is read again. */ stamp: number; mayPutBack: boolean; onPutBack: (answer: { html?: unknown; body?: unknown }) => boolean }) {
  const t = useTranslations("teamWrite"), locale = useLocale(), { addToast } = useToast(), [all, setAll] = useState<Sitting[] | null>(null), [failed, setFailed] = useState(false), [sure, setSure] = useState<string | null>(null), [busy, setBusy] = useState(false), [whole, setWhole] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    void fetch(`${api}?item=${id}`).then((r) => r.json()).catch(() => null).then((d) => { if (on) { if (d?.ok) { setAll(d.sittings as Sitting[]); setFailed(false); } else setFailed(true); } });
    return () => { on = false; };
  }, [id, api, stamp]);
  const when = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  async function putBack(s: Sitting) {
    setBusy(true);
    const d = await fetch(`${api}?item=${id}&before=${s.id}`).then((r) => r.json()).catch(() => null);
    setBusy(false);
    setSure(null);
    addToast(d?.ok && onPutBack(d) ? t("putBackDone") : t("putBackFailed"), d?.ok ? "success" : "error");
  }
  return (
    <section aria-labelledby="team-edits" data-testid="team-edits" className="surface">
      <h2 id="team-edits" className="text-base font-semibold text-foreground">{t("who")}</h2>
      {failed ? <p role="alert" className="mt-2 text-sm text-body">{t("whoFailed")}</p> : !all ? <ThinkingIndicator size="sm" /> : all.length === 0 ? <p data-testid="team-edits-none" className="mt-2 text-sm text-body">{t("whoNone")}</p> : (
        <ol className="mt-3 flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
          {all.map((s) => (
            <li key={s.id} data-testid="team-sitting" className="text-sm">
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <p className="text-muted"><span dir="auto" className="font-semibold text-foreground">{s.mine ? t("you") : s.who || t("somebody")}</span> · {when.format(new Date(s.at))}</p>
                {mayPutBack && <button type="button" data-testid="team-put-back" aria-expanded={sure === s.id} disabled={busy} onClick={() => setSure(sure === s.id ? null : s.id)} className="btn-quiet">{t("putBack")}</button>}
              </div>
              {sure === s.id && (
                <div role="group" aria-label={t("putBack")} className="mb-2 rounded-item bg-panel-hover p-3">
                  <p className="text-body">{t("putBackWhy")}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} data-testid="team-put-back-yes" onClick={() => void putBack(s)} className="btn-outline">{busy && <ThinkingIndicator size="sm" />}{t("putBackYes")}</button>
                    <button type="button" onClick={() => setSure(null)} className="btn-quiet">{t("leave")}</button>
                  </div>
                </div>
              )}
              <ul className="mt-1 flex flex-col gap-1.5">
                {(whole === s.id ? s.changes : s.changes.slice(0, SHOWN)).map((c, i) => (
                  <li key={i} dir="auto" data-testid="team-change" className="break-words rounded-item bg-panel-hover px-3 py-2 text-body">
                    {pieces(c).map((p, n) => (p.is === "same" ? <span key={n}>{p.text}</span> : p.is === "gone" ? <del key={n} className="text-muted">{p.text}</del> : <ins key={n} className="font-medium text-foreground underline decoration-2 underline-offset-4">{p.text}</ins>))}
                  </li>
                ))}
              </ul>
              {s.changes.length > SHOWN && whole !== s.id && <button type="button" onClick={() => setWhole(s.id)} className="btn-quiet mt-1">{t("more", { count: s.changes.length - SHOWN })}</button>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
