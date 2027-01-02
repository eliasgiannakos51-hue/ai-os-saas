"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readThing, joinThing, sameThing, type Bodies, type Said, type ThingKind } from "@/lib/team/things";

/** As a document is asked about (components/team/team-write.tsx). */
const WITH_OTHERS_MS = 1_500, ALONE_MS = 5_000, HIDDEN_MS = 20_000, MADE_MS = 500, MOST_STEPS = 200;
export type ThingState = "saved" | "writing" | "away" | "closed" | "gone";
export type HereNow = { name: string; place: number };
type Answer = { ok?: boolean; wrote?: boolean; rev?: number; body?: unknown; title?: string; here?: HereNow[] };

/** What was made and has not been sent, kept in this browser until it has. */
const KEPT = (id: string) => `ionexa-write:${id}`;
/** For the tool's own page as well: what somebody made there of a thing that the team writes goes on here (components/sheets/use-workbook.ts). */
export function keepForTeam(id: string, k: { base: unknown; mine: unknown } | null): void { try { if (k) localStorage.setItem(KEPT(id), JSON.stringify(k)); else localStorage.removeItem(KEPT(id)); } catch { /* a browser that keeps nothing still sends it */ } }

/**
 * ONE SHEET OR PRESENTATION, WRITTEN BY SEVERAL PEOPLE AT ONCE (docs/QUEUE.md CO51.1; the switch "team-space"): what is on the page, every moment
 * sent and put together with what the others made (lib/team/things.ts). «Undo» takes back what this person did and leaves
 * what the others have done since. With no connection one goes on, and it is put together when it is back.
 */
export function useThing<K extends ThingKind>(o: { id: string; kind: K; first: { rev: number; title: string; body: Bodies[K] }; said: Said; /** What the others did has come onto the page: where things stand may have changed. */ moved?: (was: Bodies[K], now: Bodies[K]) => void }) {
  const { id, kind } = o, said = useRef(o.said);
  said.current = o.said;
  const moved = useRef(o.moved);
  moved.current = o.moved;
  const account = useRef({ rev: o.first.rev, body: o.first.body }), on = useRef(o.first.body), place = useRef(-1);
  const past = useRef<{ was: Bodies[K]; made: Bodies[K] }[]>([]), future = useRef<{ was: Bodies[K]; made: Bodies[K] }[]>([]);
  const busy = useRef(false), ended = useRef(false), timer = useRef<ReturnType<typeof setTimeout> | null>(null), due = useRef(0), company = useRef(0);
  const [body, setBody] = useState(o.first.body), [title, setTitle] = useState(o.first.title), [state, setState] = useState<ThingState>("saved"), [here, setHere] = useState<HereNow[]>([]), [stamp, setStamp] = useState(0), [steps, setSteps] = useState({ back: 0, forward: 0 });

  const beatRef = useRef<() => Promise<void>>(async () => undefined);
  const soon = useCallback((ms: number) => {
    if (ended.current) return;
    const at = Date.now() + ms;
    if (timer.current && due.current <= at) return;
    if (timer.current) clearTimeout(timer.current);
    due.current = at;
    timer.current = setTimeout(() => { timer.current = null; void beatRef.current(); }, ms);
  }, []);
  const show = useCallback((next: Bodies[K]) => { on.current = next; setBody(next); setSteps({ back: past.current.length, forward: future.current.length }); }, []);
  const join = useCallback((base: Bodies[K], mine: Bodies[K], theirs: Bodies[K]) => joinThing(kind, base, mine, theirs, said.current), [kind]);

  const beat = useCallback(async () => {
    if (busy.current) return soon(200);
    busy.current = true;
    const mine = on.current, writes = mine !== account.current.body && !sameThing(mine, account.current.body);
    if (writes) setState((s) => (s === "away" ? s : "writing"));
    let next = document.hidden ? HIDDEN_MS : company.current > 0 ? WITH_OTHERS_MS : ALONE_MS;
    try {
      const res = await fetch("/api/team/thing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: id, rev: account.current.rev, place: place.current, ...(writes ? { body: mine } : {}) }) }).catch(() => null);
      if (res?.status === 403 || res?.status === 404 || res?.status === 401) { ended.current = true; setState(res.status === 403 ? "closed" : "gone"); return; }
      const d = res?.ok ? ((await res.json().catch(() => null)) as Answer | null) : null;
      if (!d?.ok || typeof d.rev !== "number") {
        setState(writes ? "away" : navigator.onLine ? "saved" : "away");
        if (writes) keepForTeam(id, { base: account.current.body, mine });
        next = Math.min(next, ALONE_MS);
        return;
      }
      const theirs = d.body === undefined ? null : readThing(kind, d.body);
      if (theirs) {
        // What has been done while it was away is on the page and in neither of the two.
        const put = join(d.wrote ? mine : account.current.body, on.current, theirs);
        account.current = { rev: d.rev, body: theirs };
        if (!sameThing(put, on.current)) { const was = on.current; show(put); moved.current?.(was, put); }
      }
      if (typeof d.title === "string") setTitle(d.title);
      company.current = d.here?.length ?? 0;
      setHere(d.here ?? []);
      if (d.wrote) setStamp((v) => v + 1);
      if (!sameThing(on.current, account.current.body)) next = d.wrote ? MADE_MS : 50;
      else { setState("saved"); keepForTeam(id, null); next = document.hidden ? HIDDEN_MS : company.current > 0 ? WITH_OTHERS_MS : ALONE_MS; }
    } finally {
      busy.current = false;
      soon(next);
    }
  }, [id, kind, soon, join, show]);
  beatRef.current = beat;

  const made = useCallback((next: Bodies[K]) => { show(next); setState((s) => (s === "saved" ? "writing" : s)); soon(MADE_MS); }, [show, soon]);
  const change = useCallback((make: (now: Bodies[K]) => Bodies[K]) => {
    const was = on.current, next = make(was);
    if (ended.current || next === was || sameThing(next, was)) return;
    past.current = [...past.current.slice(-MOST_STEPS + 1), { was, made: next }];
    future.current = [];
    made(next);
  }, [made]);
  const undo = useCallback((redo = false) => {
    const from = redo ? future : past, to = redo ? past : future, step = from.current.at(-1);
    if (!step || ended.current) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, step];
    const was = on.current, next = redo ? join(step.was, step.made, was) : join(step.made, step.was, was);
    made(next);
  }, [join, made]);
  const now = useCallback(() => on.current, []);
  /** Where this person is, for the others. */
  const at = useCallback((where: number) => { if (place.current !== where) { place.current = where; if (company.current > 0) soon(MADE_MS); } }, [soon]);

  useEffect(() => {
    ended.current = false;
    // What could not be sent the last time, put together with what the others have made since.
    try {
      const k = JSON.parse(localStorage.getItem(KEPT(id)) ?? "null") as { base?: unknown; mine?: unknown } | null, base = k ? readThing(kind, k.base) : null, mine = k ? readThing(kind, k.mine) : null;
      if (base && mine) show(join(base, mine, account.current.body));
    } catch { /* nothing was kept */ }
    soon(300);
    const back = () => soon(0);
    const leave = () => {
      if (ended.current || sameThing(on.current, account.current.body)) return;
      keepForTeam(id, { base: account.current.body, mine: on.current });
      const text = JSON.stringify({ item: id, rev: account.current.rev, place: -1, body: on.current });
      if (text.length < 60_000) void fetch("/api/team/thing", { method: "POST", headers: { "Content-Type": "application/json" }, body: text, keepalive: true }).catch(() => undefined);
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
  }, [id, kind, soon, join, show]);

  /** The whole as it was before one sitting: a change like any other, so it is taken back like any other. */
  const putBack = useCallback((raw: unknown): boolean => { const next = readThing(kind, raw); if (!next || ended.current) return false; change(() => next); return true; }, [kind, change]);
  return { body, title, state, here, stamp, over: state === "closed" || state === "gone", canUndo: steps.back > 0, canRedo: steps.forward > 0, change, undo, at, putBack, now };
}
