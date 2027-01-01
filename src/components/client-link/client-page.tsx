"use client";

import { useEffect, useRef, useState } from "react";
import { Check, MessageSquarePlus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { SlideCanvas } from "@/components/presentations/slide-canvas";
import { loadPicture, pictureFont } from "@/lib/images/load-picture";
import { drawLayers } from "@/lib/images/layers";
import { MOST_COMMENT, MOST_NAME, commentsOf, type ClientKind, type Comment, type VIEW_ONLY } from "@/lib/client-link/rules";
import type { Approval, SharedItem, SharedPart } from "@/lib/client-link/store";

const NAME_KEPT = "ionexa-client-name";
const remembered = () => { try { return localStorage.getItem(NAME_KEPT) ?? ""; } catch { return ""; } };

/** A picture with the words and the logo its owner put on it, drawn as the tool draws them (lib/images/layers.ts). */
function Picture({ part, token, label }: { part: Extract<SharedPart, { is: "picture" }>; token: string; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (part.layers.length === 0) return;
    let live = true;
    void (async () => {
      const img = await loadPicture(part.src), logo = part.layers.some((l) => l.kind === "logo") ? await loadPicture(`/c/${token}/picture?part=logo`).catch(() => null) : null;
      await document.fonts?.ready;
      const c = canvas.current, ctx = c?.getContext("2d");
      if (!live || !c || !ctx) return;
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      drawLayers(ctx as never, part.layers, c, logo, pictureFont());
    })().catch(() => {});
    return () => { live = false; };
  }, [part, token]);
  return part.layers.length > 0 ? (
    <canvas ref={canvas} role="img" aria-label={label} className="mx-auto h-auto max-w-full rounded-card" />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element -- the page's own address of the picture, which next/image may not read
    <img src={part.src} alt={label} className="mx-auto h-auto max-w-full rounded-card" />
  );
}

/**
 * WHAT A CUSTOMER OPENS (docs/MASTER.md, Part 18 §5.9): the result, a place to write under each part of
 * it, and «I approve it». No account, no menu and nothing of Ionexa's between them and it. The
 * words of everybody who has the address are on it, as on a paper that goes round.
 */
export function ClientPageView({ token, item, kind, first, firstApproved, mark }: { token: string; item: SharedItem; kind: Exclude<ClientKind, (typeof VIEW_ONLY)[number]>; first: Comment[]; firstApproved: Approval; mark: string }) {
  const t = useTranslations("clientLink.page"), locale = useLocale();
  const [comments, setComments] = useState(first), [approved, setApproved] = useState(firstApproved), [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState(""), [words, setWords] = useState(""), [trap, setTrap] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  useEffect(() => setName(remembered()), []);
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const nameOf = (p: SharedPart, i: number) => p.name || (kind === "image" ? t("picture", { n: i + 1 }) : t("part", { n: i + 1 }));

  async function send(what: "comment" | "approve", part = "") {
    if (busy) return;
    if (!name.trim()) return setWrong(t("errors.name"));
    if (what === "comment" && !words.trim()) return setWrong(t("errors.words"));
    setBusy(true);
    setWrong("");
    try { localStorage.setItem(NAME_KEPT, name.trim()); } catch { /* it is asked again next time */ }
    const d = await fetch("/api/client-links/public", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, what, part, author: name, body: words, mark, website: trap }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok && d.comment) { setComments((v) => [...v, d.comment as Comment]); setWords(""); setOpen(null); return; }
    if (d?.ok && d.approved) { setApproved(d.approved as Approval); setOpen(null); return; }
    setWrong(d?.code === "rate_limited" || d?.code === "full" ? t("errors.many") : d?.code === "changed" ? t("errors.changed") : d?.code === "not_found" ? t("errors.gone") : t("errors.failed"));
  }

  const field = "w-full rounded-item bg-panel px-3 text-base text-foreground placeholder:text-muted";
  const form = (key: string, label: string, approve = false) => (
    <form data-testid="client-form" aria-label={label} onSubmit={(e) => { e.preventDefault(); void send(approve ? "approve" : "comment", key); }} className="mt-3 flex flex-col gap-3">
      <label className="text-sm text-muted">{t("name")}<input data-testid="client-name" value={name} maxLength={MOST_NAME} autoComplete="name" onChange={(e) => { setName(e.target.value); setWrong(""); }} className={`${field} mt-1 min-h-[44px]`} /></label>
      {!approve && <label className="text-sm text-muted">{t("words")}<textarea data-testid="client-words" autoFocus value={words} maxLength={MOST_COMMENT} rows={3} onChange={(e) => { setWords(e.target.value); setWrong(""); }} className={`${field} mt-1 py-2.5`} /></label>}
      <input tabIndex={-1} aria-hidden="true" autoComplete="off" name="website" value={trap} onChange={(e) => setTrap(e.target.value)} className="sr-only" />
      {wrong && <p role="alert" data-testid="client-wrong" className="text-sm font-semibold text-danger">{wrong}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" data-testid="client-send" disabled={busy} className="business-card-main inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60">{busy && <ThinkingIndicator size="sm" />}{approve ? t("approve") : t("send")}</button>
        <button type="button" onClick={() => { setOpen(null); setWrong(""); }} className="inline-flex min-h-[44px] items-center rounded-full px-4 text-sm font-semibold text-foreground">{t("close")}</button>
      </div>
    </form>
  );
  const said = (key: string) => commentsOf(comments, key).map((c) => (
    <li key={c.id} data-testid="client-comment" className="rounded-item bg-panel px-3 py-2.5">
      <p className="text-xs text-muted"><span className="font-semibold text-foreground">{c.author}</span>, {when(c.at)}{c.done && <span className="ms-2 inline-flex items-center gap-1"><Check className="h-3.5 w-3.5" aria-hidden="true" />{t("done")}</span>}</p>
      <p className="mt-1 whitespace-pre-line break-words text-base text-body">{c.body}</p>
    </li>
  ));
  const about = (key: string, label: string) => (
    <div className="mt-3">
      {commentsOf(comments, key).length > 0 && <ul className="mb-2 flex flex-col gap-2">{said(key)}</ul>}
      {open === key ? form(key, label) : (
        <button type="button" data-testid="client-write" aria-label={t("writeOn", { part: label })} onClick={() => { setWrong(""); setWords(""); setOpen(key); }} className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-panel px-4 text-sm font-semibold text-foreground"><MessageSquarePlus className="h-4 w-4" aria-hidden="true" />{t("write")}</button>
      )}
    </div>
  );

  // What was said about a part that is not there any more stays with the whole.
  const keys = new Set(item.parts.map((p) => p.key)), lost = comments.filter((c) => c.part !== "" && !keys.has(c.part));
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-5 py-8 sm:px-8">
      <p className="text-base leading-relaxed">{t("how")}</p>
      {item.parts.map((p, i) => (
        <section key={p.key} data-testid="client-part" aria-label={nameOf(p, i)}>
          {p.is === "words" && <div className="client-words" dangerouslySetInnerHTML={{ __html: p.html }} />}
          {p.is === "slide" && item.deck && <div className="overflow-hidden rounded-card bg-panel p-1.5"><SlideCanvas deck={item.deck} index={p.index} imageUrl={item.deck.slides[p.index]?.image?.kind === "own" ? (item.deck.slides[p.index].image as { path: string }).path : ((item.deck.slides[p.index]?.image as { url?: string } | null)?.url ?? null)} label={nameOf(p, i)} /></div>}
          {p.is === "picture" && <Picture part={p} token={token} label={nameOf(p, i)} />}
          {p.is === "post" && (
            <div className="rounded-card bg-panel p-4">
              <p className="text-sm font-semibold text-foreground">{p.name}{p.at && <span className="ms-2 font-normal text-muted">{when(p.at)}</span>}</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- the page's own address of the picture */}
              {p.picture && <img src={p.picture} alt={t("postPicture", { name: p.name })} className="mt-3 h-auto w-full rounded-item" />}
              <p className="mt-3 whitespace-pre-line break-words text-base">{p.text}</p>
            </div>
          )}
          {about(p.key, nameOf(p, i))}
        </section>
      ))}
      <section aria-labelledby="client-whole" data-testid="client-whole" className="pt-2">
        <h2 id="client-whole" className="text-lg font-semibold text-foreground">{t("whole")}</h2>
        {lost.length > 0 && <ul className="mt-3 flex flex-col gap-2">{lost.map((c) => <li key={c.id} className="rounded-item bg-panel px-3 py-2.5 text-base"><span className="font-semibold text-foreground">{c.author}:</span> {c.body}</li>)}</ul>}
        {about("", t("whole"))}
        <div className="mt-8">
          {approved ? (
            <p role="status" data-testid="client-approved" className="inline-flex items-center gap-2 text-base font-semibold text-foreground"><Check className="h-5 w-5" aria-hidden="true" />{t("approved", { who: approved.by, when: when(approved.at) })}</p>
          ) : open === "approve" ? (
            form("", t("approve"), true)
          ) : (
            <button type="button" data-testid="client-approve" onClick={() => { setWrong(""); setOpen("approve"); }} className="business-card-main inline-flex min-h-[48px] items-center gap-2 rounded-full px-6 text-base font-semibold"><Check className="h-5 w-5" aria-hidden="true" />{t("approve")}</button>
          )}
        </div>
      </section>
    </div>
  );
}
