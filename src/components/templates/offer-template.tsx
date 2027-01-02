"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Share2 } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";

type Kind = "automation" | "helper";
type Ask = { times: number; name: string; about: string; texts: string[] };
type Offer = { status: "waiting" | "approved" | "refused"; given: boolean };
type Found = { at: number; what: string[] };
const QUIET = "inline-flex min-h-[44px] items-center gap-2 rounded-item px-3 text-sm text-foreground hover:bg-panel-hover disabled:opacity-50", FIELD = "mt-1.5 w-full rounded-item bg-workspace px-3 py-2.5 text-base leading-relaxed text-foreground";
const KEY = "ionexa.offer.no";
const saidNo = (): string[] => { try { const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(all) ? all.map(String) : []; } catch { return []; } };

/**
 * «Δούλεψε 5 φορές. Να το έχουν και άλλοι;» under an automation or a helper (docs/BUILD-SPECS.md 2.14 Ζ.2). Asked once; a «no» is remembered on this device. What would go is on
 * the screen to be read and changed before it goes, and what was given can be taken back from the same place.
 */
export function OfferTemplate({ kind, id }: { kind: Kind; id: string }) {
  const t = useTranslations("offer");
  const [ask, setAsk] = useState<Ask | null>(null), [offer, setOffer] = useState<Offer | null>(null), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [found, setFound] = useState<Found[]>([]), [wrong, setWrong] = useState("");
  const at = `/api/templates/offer?kind=${kind}&id=${id}`;
  useEffect(() => {
    let here = true;
    setAsk(null); setOffer(null); setOpen(false); setFound([]); setWrong("");
    void fetch(at).then((r) => r.json()).then((d) => {
      if (!here || !d?.ok) return;
      if (d.offer) setOffer(d.offer);
      else if (d.ask && !saidNo().includes(id)) { setAsk({ times: d.times, name: d.name, about: d.about, texts: d.texts }); setFound(d.found ?? []); }
    }).catch(() => undefined);
    return () => { here = false; };
  }, [at, id]);

  async function send() {
    if (!ask || busy) return;
    setBusy(true); setWrong("");
    const d = await fetch(at, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: ask.name, about: ask.about, texts: ask.texts }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) { setOffer(d.offer); setAsk(null); setOpen(false); return; }
    setFound(Array.isArray(d?.found) ? d.found : []);
    setWrong(d?.code === "somebody" ? t("somebody") : d?.code === "invalid" ? t("empty") : t("failed"));
  }
  async function back() {
    setBusy(true); setWrong("");
    const d = await fetch(at, { method: "DELETE" }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) setOffer(null); else setWrong(t("failed"));
  }
  const never = () => { setAsk(null); try { localStorage.setItem(KEY, JSON.stringify([...saidNo(), id].slice(-50))); } catch { /* asked again another day */ } };

  if (offer) {
    const said = offer.status === "waiting" ? t("waiting") : offer.status === "approved" && offer.given ? t("approved") : t("refused");
    return (
      <div data-testid="offer-state" data-status={offer.status} className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
        <span>{said}</span>
        {offer.status !== "refused" ? <button type="button" data-testid="offer-back" disabled={busy} onClick={() => void back()} className={QUIET}>{t("back")}</button> : null}
        {wrong ? <span role="alert" className="text-danger">{wrong}</span> : null}
      </div>
    );
  }
  if (!ask) return null;
  if (!open) {
    return (
      <div data-testid="offer-ask" className="surface-tight flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-foreground">
        <Share2 className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        <span className="min-w-0 flex-1 basis-52">{t("ask", { count: ask.times })}</span>
        <button type="button" data-testid="offer-open" onClick={() => setOpen(true)} className={`${QUIET} font-semibold`}>{t("see")}</button>
        <button type="button" data-testid="offer-no" onClick={never} className={`${QUIET} text-muted`}>{t("no")}</button>
      </div>
    );
  }
  const has = (n: number) => found.some((f) => f.at === n), edge = (n: number) => (has(n) ? "outline outline-1 outline-danger" : "");
  return (
    <form data-testid="offer-form" onSubmit={(e) => { e.preventDefault(); void send(); }} className="surface flex flex-col gap-4">
      <div><p className="text-sm font-semibold text-foreground">{t("what")}</p><p className="mt-1 text-[13px] text-muted">{t("left")}</p></div>
      <label className="text-sm text-muted">{t("name")}<input value={ask.name} maxLength={60} aria-invalid={has(0)} onChange={(e) => setAsk({ ...ask, name: e.target.value })} data-testid="offer-name" className={`${FIELD} min-h-[44px] ${edge(0)}`} /></label>
      <label className="text-sm text-muted">{t("about")}<textarea value={ask.about} maxLength={300} rows={2} aria-invalid={has(1)} onChange={(e) => setAsk({ ...ask, about: e.target.value })} data-testid="offer-about" className={`${FIELD} ${edge(1)}`} /></label>
      {ask.texts.map((text, i) => (
        <label key={i} className="text-sm text-muted">{t("words", { n: i + 1 })}<textarea value={text} maxLength={3_000} rows={Math.min(8, 2 + Math.floor(text.length / 60))} aria-invalid={has(i + 2)} onChange={(e) => setAsk({ ...ask, texts: ask.texts.map((x, n) => (n === i ? e.target.value : x)) })} data-testid="offer-words" className={`${FIELD} ${edge(i + 2)}`} /></label>
      ))}
      {wrong || found.length > 0 ? <p role="alert" data-testid="offer-wrong" className="text-sm text-danger">{wrong || t("somebody")}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} data-testid="offer-send" className="btn-primary min-h-[44px]">{busy ? <ThinkingIndicator size="sm" /> : null}{t("send")}</button>
        <button type="button" onClick={() => setOpen(false)} className={QUIET}>{t("close")}</button>
      </div>
    </form>
  );
}
