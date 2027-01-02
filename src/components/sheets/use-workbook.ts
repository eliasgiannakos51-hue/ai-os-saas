"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { keepForTeam } from "@/components/team/use-thing";
import type { Books } from "@/lib/sheets/saved";

/**
 * THE WORKBOOK THAT IS OPEN: every change one step that can be taken back, and kept a second
 * after the last one (api/sheets, api/sheets/[id]). One write at a time: what changes while a
 * write is on its way is written right after it, so an older one can never land on a newer.
 */
export type SavedSheet = { id: string; title: string; updated_at: string };
export type SaveState = "idle" | "saving" | "saved" | "failed";
const STEPS = 200, WAIT = 1_000;
const EMPTY: Books = { 1: {} };
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export type Workbook = ReturnType<typeof useWorkbook>;
/** `together`: a team writes this one (docs/QUEUE.md CO51.1), so it is written where it is put together with what the others make, and what was made here goes there. */
export function useWorkbook(titleFor: (books: Books) => string, together?: (item: string) => void) {
  const [books, setBooks] = useState<Books>(EMPTY), [id, setId] = useState<string | null>(null), [state, setState] = useState<SaveState>("idle"), [saved, setSaved] = useState<SavedSheet[]>([]);
  const [steps, setSteps] = useState({ back: 0, forward: 0 });
  const now = useRef<Books>(EMPTY), past = useRef<Books[]>([]), future = useRef<Books[]>([]);
  // `opened` counts the workbooks that were opened here: an answer that comes for an older one is not this one's.
  const row = useRef<string | null>(null), opened = useRef(0), busy = useRef<Promise<void> | null>(null), dirty = useRef(false), note = useRef(""), timer = useRef<ReturnType<typeof setTimeout> | null>(null), title = useRef(titleFor);
  title.current = titleFor;
  const kept = useRef<Books>(EMPTY), shared = useRef(together);
  shared.current = together;

  const list = useCallback(() => void fetch("/api/sheets").then((r) => r.json()).then((d: { ok?: boolean; sheets?: SavedSheet[] }) => { if (d.ok && d.sheets) setSaved(d.sheets); }).catch(() => undefined), []);
  useEffect(() => { list(); }, [list]);

  const save = useCallback(async (): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    while (busy.current) await busy.current;
    if (!dirty.current) return true;
    let ok = false;
    const mine = opened.current, work = (async () => {
      dirty.current = false;
      const sent = now.current, body = { title: title.current(sent), books: sent, note: note.current };
      note.current = "";
      setState("saving");
      const d = await fetch(row.current ? `/api/sheets/${row.current}` : "/api/sheets", json(row.current ? "PUT" : "POST", body)).then((r) => r.json()).catch(() => null) as { ok?: boolean; sheet?: SavedSheet; code?: string; item?: string } | null;
      if (d?.code === "together" && d.item) {
        keepForTeam(d.item, { base: kept.current, mine: now.current });
        if (mine === opened.current) shared.current?.(d.item);
      } else if (d?.ok && d.sheet) {
        const s = d.sheet;
        ok = true;
        setSaved((all) => [s, ...all.filter((x) => x.id !== s.id)]);
        if (mine === opened.current) { kept.current = sent; row.current = s.id; setId(s.id); setState(dirty.current ? "saving" : "saved"); }
      } else if (mine === opened.current) { dirty.current = true; setState("failed"); }
    })();
    busy.current = work;
    await work;
    busy.current = null;
    return ok && dirty.current ? save() : ok;
  }, []);
  const later = useCallback(() => {
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), WAIT);
  }, [save]);
  // A page that is left before the second is over still keeps what was written.
  useEffect(() => {
    const leave = () => { if (document.visibilityState === "hidden" && dirty.current) void save(); };
    document.addEventListener("visibilitychange", leave);
    return () => { document.removeEventListener("visibilitychange", leave); if (dirty.current) void save(); };
  }, [save]);

  const show = useCallback((next: Books) => { now.current = next; setBooks(next); setSteps({ back: past.current.length, forward: future.current.length }); }, []);
  /** `said`: the words that asked for it, kept beside the version from before it. */
  const change = useCallback((make: (books: Books) => Books, said = "") => {
    const before = now.current, next = make(before);
    if (next === before || JSON.stringify(next) === JSON.stringify(before)) return;
    past.current = [...past.current.slice(-STEPS + 1), before];
    future.current = [];
    if (said) note.current = said;
    show(next);
    later();
  }, [show, later]);
  const undo = useCallback((redo = false) => {
    const from = redo ? future : past, to = redo ? past : future, next = from.current.at(-1);
    if (!next) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, now.current];
    show(next);
    later();
  }, [show, later]);
  const load = useCallback((next: Books, from: { id: string | null; keep: boolean }) => {
    opened.current++;
    past.current = []; future.current = []; note.current = "";
    row.current = from.id;
    kept.current = next;
    setId(from.id);
    dirty.current = false;
    setState(from.id ? "saved" : "idle");
    show(next);
    if (from.keep) later();
  }, [show, later]);
  const open = useCallback(async (rowId: string): Promise<Books | null> => {
    await save();
    const d = (await fetch(`/api/sheets/${rowId}`).then((r) => r.json()).catch(() => null)) as { ok?: boolean; sheet?: { id: string; books: Books }; item?: string } | null;
    if (!d?.ok || !d.sheet) return null;
    if (d.item) shared.current?.(d.item);
    load(d.sheet.books, { id: d.sheet.id, keep: false });
    return d.sheet.books;
  }, [save, load]);
  const fresh = useCallback(async () => { await save(); load(EMPTY, { id: null, keep: false }); }, [save, load]);
  const remove = useCallback(async (rowId: string): Promise<boolean> => {
    const d = (await fetch(`/api/sheets/${rowId}`, { method: "DELETE" }).then((r) => r.json()).catch(() => null)) as { ok?: boolean } | null;
    if (d?.ok) setSaved((all) => all.filter((x) => x.id !== rowId));
    return Boolean(d?.ok);
  }, []);
  return { books, id, state, saved, canUndo: steps.back > 0, canRedo: steps.forward > 0, change, undo, load, open, fresh, save, remove };
}
