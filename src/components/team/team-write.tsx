"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { DocumentPage, type PageHands } from "@/components/documents/document-page";
import { TeamEdits } from "@/components/team/team-edits";
import { asStored, together } from "@/lib/team/merge";

/** How long until it asks again: with somebody else on the page, alone, and when nobody is looking at it. */
const WITH_OTHERS_MS = 1_500, ALONE_MS = 5_000, HIDDEN_MS = 20_000;
/** What is typed goes a moment after the last letter. */
const TYPED_MS = 500;
type Answer = { ok?: boolean; wrote?: boolean; rev?: number; html?: string; title?: string; here?: { name: string; place: number }[] };
type State = "saved" | "writing" | "away" | "closed" | "gone";

/** What was typed and has not been sent, kept in this browser until it has: a train goes into a tunnel, a tab is closed. */
const KEPT = (id: string) => `ionexa-write:${id}`;
const kept = (id: string): { base: string; mine: string } | null => { try { const k = JSON.parse(localStorage.getItem(KEPT(id)) ?? "null"); return typeof k?.base === "string" && typeof k.mine === "string" ? k : null; } catch { return null; } };
const keep = (id: string, k: { base: string; mine: string } | null) => { try { if (k) localStorage.setItem(KEPT(id), JSON.stringify(k)); else localStorage.removeItem(KEPT(id)); } catch { /* a browser that keeps nothing still sends it */ } };

/**
 * ONE DOCUMENT, WRITTEN BY SEVERAL PEOPLE AT ONCE (docs/QUEUE.md CO51.1; the switch "team-space"), on the same page that one
 * writes alone on (components/documents/document-page.tsx). Every moment it says what it has made and of which number,
 * and is told what the others have; what comes is put in around what is being typed (lib/team/merge.ts). With no
 * connection one goes on writing, and it is put together when it is back.
 */
export function TeamWrite({ id, first, by, own }: { id: string; first: { rev: number; html: string; title: string }; /** Whose it is; empty for one's own. */ by: string; own: boolean }) {
  const t = useTranslations("teamWrite");
  const hands = useRef<PageHands>(null), account = useRef({ rev: first.rev, html: first.html, title: first.title }), typedTitle = useRef<string | null>(null);
  const busy = useRef(false), ended = useRef(false), timer = useRef<ReturnType<typeof setTimeout> | null>(null), company = useRef(0), due = useRef(0);
  const [title, setTitle] = useState(first.title), [state, setState] = useState<State>("saved"), [here, setHere] = useState<{ name: string; place: number }[]>([]), [history, setHistory] = useState(false), [stamp, setStamp] = useState(0);

  const beatRef = useRef<() => Promise<void>>(async () => undefined);
  const soon = useCallback((ms: number) => {
    if (ended.current) return;
    const at = Date.now() + ms;
    if (timer.current && due.current <= at) return;
    if (timer.current) clearTimeout(timer.current);
    due.current = at;
    timer.current = setTimeout(() => { timer.current = null; void beatRef.current(); }, ms);
  }, []);
  const mineNow = () => asStored(hands.current?.read() ?? account.current.html);

  const beat = useCallback(async () => {
    if (busy.current) return soon(200);
    busy.current = true;
    const mine = mineNow(), name = typedTitle.current, writes = mine !== account.current.html || name !== null;
    if (writes) setState((s) => (s === "away" ? s : "writing"));
    let next = document.hidden ? HIDDEN_MS : company.current > 0 ? WITH_OTHERS_MS : ALONE_MS;
    try {
      const res = await fetch("/api/team/write", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: id, rev: account.current.rev, place: hands.current?.place() ?? -1, ...(writes ? { html: mine, ...(name === null ? {} : { title: name }) } : {}) }) }).catch(() => null);
      if (res?.status === 403 || res?.status === 404 || res?.status === 401) { ended.current = true; setState(res.status === 403 ? "closed" : "gone"); return; }
      const d = res?.ok ? ((await res.json().catch(() => null)) as Answer | null) : null;
      if (!d?.ok || typeof d.rev !== "number") {
        // Not sent. It stays on the page and in this browser, and is tried again.
        setState(writes ? "away" : navigator.onLine ? "saved" : "away");
        if (writes) keep(id, { base: account.current.html, mine });
        next = Math.min(next, ALONE_MS);
        return;
      }
      if (d.wrote && typedTitle.current === name) typedTitle.current = null;
      if (typeof d.html === "string") {
        // What has been typed while it was away is on the page and in neither of the two.
        const on = mineNow(), put = together(d.wrote ? mine : account.current.html, on, d.html);
        if (put === on || hands.current?.put(put)) account.current = { rev: d.rev, html: d.html, title: d.title ?? account.current.title };
      }
      if (typeof d.title === "string" && typedTitle.current === null) { account.current.title = d.title; setTitle(d.title); }
      company.current = d.here?.length ?? 0;
      setHere(d.here ?? []);
      if (d.wrote) setStamp((v) => v + 1);
      if (mineNow() !== account.current.html || typedTitle.current !== null) next = d.wrote ? TYPED_MS : 50;
      else { setState("saved"); keep(id, null); next = document.hidden ? HIDDEN_MS : company.current > 0 ? WITH_OTHERS_MS : ALONE_MS; }
    } finally {
      busy.current = false;
      soon(next);
    }
  }, [id, soon]);
  beatRef.current = beat;

  useEffect(() => {
    ended.current = false;
    // What could not be sent the last time, put in around what the others have written since.
    const k = kept(id);
    if (k) hands.current?.put(together(k.base, k.mine, account.current.html));
    soon(k ? 0 : 300);
    const back = () => soon(0);
    const leave = () => {
      const mine = mineNow();
      if (ended.current || (mine === account.current.html && typedTitle.current === null)) return;
      keep(id, { base: account.current.html, mine });
      const body = JSON.stringify({ item: id, rev: account.current.rev, place: -1, html: mine, ...(typedTitle.current === null ? {} : { title: typedTitle.current }) });
      if (body.length < 60_000) void fetch("/api/team/write", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
    };
    window.addEventListener("online", back);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("online", back);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("pagehide", leave);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      leave();
      ended.current = true;
    };
  }, [id, soon]);

  const line: Record<State, string> = { saved: t("saved"), writing: t("writing"), away: t("away"), closed: t("closed"), gone: t("gone") };
  const over = state === "closed" || state === "gone";
  return (
    <div data-testid="team-write" data-state={state} className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Link href={`/dashboard/team?item=${id}`} data-testid="team-write-back" className="inline-flex min-h-[44px] items-center text-sm text-muted underline underline-offset-4 hover:text-foreground">{t("back")}</Link>
        <button type="button" aria-expanded={history} data-testid="team-edits-open" onClick={() => setHistory((v) => !v)} className="btn-quiet">{t("who")}</button>
      </div>
      <div className="flex flex-col gap-1 text-sm">
        {by && <p className="text-muted">{t("of", { name: by })}</p>}
        <p data-testid="team-here" className="text-body">{here.length > 0 ? t("here", { names: here.map((h) => h.name).join(", ") }) : t("alone")}</p>
      </div>
      {history && <TeamEdits id={id} stamp={stamp} mayPutBack={!over} onPutBack={(d) => { if (hands.current?.put(String(d.html))) { soon(0); return true; } return false; }} />}
      <DocumentPage
        html={first.html}
        revision={0}
        title={title}
        onTitle={(next) => { typedTitle.current = next; setTitle(next); soon(TYPED_MS); }}
        onChange={() => { setState((s) => (s === "saved" ? "writing" : s)); soon(TYPED_MS); }}
        picked={null}
        onPick={() => undefined}
        addPicture={null}
        pictureAt={own ? undefined : (path) => `/api/team/picture?item=${id}&file=${encodeURIComponent(path)}`}
        others={here}
        hands={hands}
        disabled={over}
        extra={<p role="status" data-testid="team-write-state" className={`min-h-5 text-center text-[13px] ${state === "saved" || state === "writing" ? "text-muted" : "text-foreground"}`}>{line[state]}</p>}
      />
    </div>
  );
}
