"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { MessageCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { OfferTemplate } from "@/components/templates/offer-template";
import { MAX_HELPER_ASK, MAX_HELPER_ASKS, MAX_HELPER_DOCS, MAX_HELPER_DOES, MAX_HELPER_NAME, type Helper, type HelperBody } from "@/lib/helpers/helper";

const QUIET = "inline-flex min-h-[44px] items-center gap-2 rounded-item px-3 text-sm text-foreground hover:bg-panel-hover disabled:opacity-50", FIELD = "w-full rounded-item bg-panel px-3 text-base text-foreground placeholder:text-muted";
const EMPTY: HelperBody = { name: "", does: "", asks: [], knows: [] };

/**
 * THE PERSON'S OWN HELPERS (lib/helpers/helper.ts): who they are, and the sheet on which one is written.
 * Nothing is asked of a model here. What is written is stored as it is on the screen, but for a line
 * with a password or a key, which is not stored and is said.
 */
export function HelpersDesk({ ready, initial, documents, shared = null }: { /** Helpers that worked for others, to begin from; null while the switch is closed, and then nothing of one's own is asked for either. */ shared?: { id: string; name: string; about: string; does: string; asks: string[] }[] | null; ready: boolean; initial: Helper[]; documents: { id: string; title: string }[] }) {
  const t = useTranslations("helpers"), { addToast } = useToast(), name = useRef<HTMLInputElement>(null);
  const [helpers, setHelpers] = useState(initial), [open, setOpen] = useState<(HelperBody & { id: string | null }) | null>(null), [busy, setBusy] = useState(false), [wrong, setWrong] = useState(""), [sure, setSure] = useState<string | null>(null);
  const begin = (from: HelperBody, id: string | null = null) => { setWrong(""); setSure(null); setOpen({ ...from, id }); window.setTimeout(() => name.current?.focus(), 0); };
  const ideas: HelperBody[] = [
    { name: t("ideas.accounts.name"), does: t("ideas.accounts.does"), asks: [t("ideas.accounts.a"), t("ideas.accounts.b")], knows: [] },
    { name: t("ideas.bookings.name"), does: t("ideas.bookings.does"), asks: [t("ideas.bookings.a"), t("ideas.bookings.b")], knows: [] },
    { name: t("ideas.words.name"), does: t("ideas.words.does"), asks: [t("ideas.words.a"), t("ideas.words.b")], knows: [] },
  ];

  async function save() {
    if (!open || busy) return;
    if (!open.name.trim()) return setWrong(t("errors.name"));
    if (!open.does.trim()) return setWrong(t("errors.does"));
    setBusy(true);
    setWrong("");
    const d = await fetch("/api/helpers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...open, id: open.id ?? undefined }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!d?.ok) return setWrong(d?.code === "too_many" ? t("errors.many", { count: d.limit }) : d?.code === "invalid" ? t("errors.secret") : d?.code === "not_ready" ? t("notYet") : t("errors.failed"));
    setHelpers((all) => [d.helper as Helper, ...all.filter((h) => h.id !== d.helper.id)]);
    setOpen(null);
    if (d.removed > 0) addToast(t("removed", { count: d.removed }), "error");
  }
  async function remove(id: string) {
    if (sure !== id) return setSure(id);
    setBusy(true);
    const d = await fetch(`/api/helpers?id=${id}`, { method: "DELETE" }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    setSure(null);
    if (d?.ok) setHelpers((all) => all.filter((h) => h.id !== id));
    else addToast(t("errors.failed"), "error");
  }

  if (!ready) return <p className="mt-6 text-sm text-muted" data-testid="helpers-not-yet">{t("notYet")}</p>;
  if (open) {
    const set = (part: Partial<HelperBody>) => { setOpen({ ...open, ...part }); setWrong(""); };
    return (
      <form data-testid="helper-form" onSubmit={(e) => { e.preventDefault(); void save(); }} className="mt-6 flex flex-col gap-5">
        <label className="text-sm text-muted">{t("name")}<input ref={name} data-testid="helper-name" value={open.name} maxLength={MAX_HELPER_NAME} onChange={(e) => set({ name: e.target.value })} placeholder={t("nameHint")} className={`${FIELD} mt-1.5 min-h-[44px]`} /></label>
        <label className="text-sm text-muted">{t("does")}<textarea data-testid="helper-does" value={open.does} maxLength={MAX_HELPER_DOES} rows={7} onChange={(e) => set({ does: e.target.value })} placeholder={t("doesHint")} className={`${FIELD} mt-1.5 py-2.5 leading-relaxed`} /></label>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm text-muted">{t("asks")}</legend>
          {Array.from({ length: Math.min(MAX_HELPER_ASKS, open.asks.length + 1) }, (_, i) => (
            <input key={i} data-testid="helper-ask" aria-label={t("ask", { n: i + 1 })} value={open.asks[i] ?? ""} maxLength={MAX_HELPER_ASK} onChange={(e) => { const asks = [...open.asks]; asks[i] = e.target.value; set({ asks: asks.filter((a, n) => a || n < asks.length - 1) }); }} placeholder={i === 0 ? t("askHint") : ""} className={`${FIELD} min-h-[44px]`} />
          ))}
        </fieldset>
        <fieldset className="flex flex-col">
          <legend className="text-sm text-muted">{t("knows")}</legend>
          <p className="mt-1 text-xs text-muted">{documents.length === 0 ? t("noDocuments") : t("knowsWhy", { count: MAX_HELPER_DOCS })}</p>
          <div className="mt-1 max-h-60 overflow-y-auto">
            {documents.map((d) => {
              const on = open.knows.includes(d.id);
              return (
                <label key={d.id} className="flex min-h-[44px] items-center gap-3 rounded-item px-2 text-sm text-foreground hover:bg-panel-hover">
                  <input type="checkbox" data-testid="helper-knows" checked={on} disabled={!on && open.knows.length >= MAX_HELPER_DOCS} onChange={() => set({ knows: on ? open.knows.filter((k) => k !== d.id) : [...open.knows, d.id] })} className="h-4 w-4 shrink-0 accent-current" />
                  <span className="min-w-0 break-words">{d.title || t("untitled")}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        {wrong && <p role="alert" data-testid="helper-wrong" className="text-sm text-danger">{wrong}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" data-testid="helper-save" disabled={busy} className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-button px-5 text-sm font-semibold text-button-ink hover:opacity-90 disabled:opacity-60">{busy && <ThinkingIndicator size="sm" />}{t("save")}</button>
          <button type="button" onClick={() => setOpen(null)} className={QUIET}>{t("cancel")}</button>
        </div>
      </form>
    );
  }
  return (
    <div className="mt-6 flex flex-col gap-3">
      {helpers.map((h) => (
        <section key={h.id} data-testid="helper" aria-label={h.name} className="rounded-card bg-panel p-4">
          <h2 className="break-words text-base font-semibold text-foreground">{h.name}</h2>
          <p className="mt-1 line-clamp-2 whitespace-pre-line break-words text-sm text-muted">{h.does}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            <Link href={`/dashboard/chat?helper=${h.id}`} data-testid="helper-talk" className={`${QUIET} font-semibold`}><MessageCircle className="h-4 w-4" aria-hidden="true" />{t("talk")}</Link>
            <button type="button" data-testid="helper-edit" onClick={() => begin(h, h.id)} className={QUIET}><Pencil className="h-4 w-4" aria-hidden="true" />{t("edit")}</button>
            <button type="button" data-testid="helper-remove" disabled={busy} onClick={() => void remove(h.id)} className={`${QUIET} ${sure === h.id ? "text-danger" : "text-muted"}`}><Trash2 className="h-4 w-4" aria-hidden="true" />{sure === h.id ? t("removeSure") : t("remove")}</button>
          </div>
          {shared ? <OfferTemplate kind="helper" id={h.id} /> : null}
        </section>
      ))}
      <button type="button" data-testid="helper-new" onClick={() => begin(EMPTY)} className={`${QUIET} self-start font-semibold`}><Plus className="h-4 w-4" aria-hidden="true" />{t("make")}</button>
      <div className="mt-2">
        <p className="text-sm text-muted">{t("ideasWhy")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {ideas.map((i) => <button key={i.name} type="button" data-testid="helper-idea" onClick={() => begin(i)} className="min-h-[44px] rounded-item bg-panel px-3.5 py-2 text-start text-sm text-foreground hover:bg-panel-hover">{i.name}</button>)}
        </div>
        {shared && shared.length > 0 ? (
          <div className="mt-4" data-testid="shared-helpers">
            <p className="text-sm text-muted">{t("shared")}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {shared.map((s) => <button key={s.id} type="button" data-testid="shared-helper" title={s.about} onClick={() => begin({ name: s.name, does: s.does, asks: s.asks, knows: [] })} className="min-h-[44px] rounded-item bg-panel px-3.5 py-2 text-start text-sm text-foreground hover:bg-panel-hover">{s.name}</button>)}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
