"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatDate } from "@/lib/format-number";
import { FileText, Plus, Search, Trash2, Bot } from "lucide-react";
import { foldForMatch } from "@/lib/text/unicode-patterns";
import { titleFromBody, type Note } from "@/lib/notes/notes";
import { VoiceDictation } from "@/components/voice/voice-dictation";
import { joinHeard } from "@/lib/voice/dictation";
import { useVoiceAvailability } from "@/components/voice/voice-availability";

/**
 * NOTES — the person's own notes (owner, 2026-12-03).
 *
 * Run: node scripts/tests/user-notes.test.mjs
 * Drawn by: src/app/dashboard/notes/page.tsx (switch "user-notes")
 * Talks to: src/app/api/notes/route.ts, src/app/api/notes/[id]/route.ts
 *
 * A list on one side, the open note on the other. A note saves itself a
 * moment after the typing stops and when the field loses focus, so there
 * is no Save button to forget. Notes Pilot wrote carry a mark and the
 * address they came from.
 */
const SAVE_AFTER_MS = 800;

export function NotesShell({ voice = false }: { voice?: boolean }) {
  const t = useTranslations("dashboard.notes");
  const locale = useLocale();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const timer = useRef<number | null>(null);
  const pending = useRef<{ id: string; title: string; body: string } | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/notes");
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) { setFailed(true); return; }
        setNotes(data.notes as Note[]);
        if ((data.notes as Note[]).length > 0) setOpenId((data.notes as Note[])[0].id);
      } catch { setFailed(true); }
    })();
  }, []);

  const open = notes?.find((n) => n.id === openId) ?? null;
  // What is heard comes in piece by piece, each after the last, whichever note was open when it was said.
  const body = useRef(""), mic = useVoiceAvailability();
  body.current = open?.body ?? "";

  const shown = useMemo(() => {
    if (!notes) return [];
    const q = foldForMatch(query.trim());
    if (!q) return notes;
    return notes.filter((n) => foldForMatch(`${n.title}\n${n.body}`).includes(q));
  }, [notes, query]);

  const flush = useCallback(async () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setSaving("saving");
    try {
      const res = await fetch(`/api/notes/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: p.title, body: p.body }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) { setSaving("error"); return; }
      setNotes((all) => (all ?? []).map((n) => (n.id === p.id ? (data.note as Note) : n)));
      setSaving("saved");
    } catch { setSaving("error"); }
  }, []);

  const edit = (patch: Partial<Pick<Note, "title" | "body">>) => {
    if (!open) return;
    const next = { ...open, ...patch };
    setNotes((all) => (all ?? []).map((n) => (n.id === open.id ? next : n)));
    pending.current = { id: open.id, title: next.title, body: next.body };
    setSaving("saving");
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), SAVE_AFTER_MS);
  };

  const create = async () => {
    await flush();
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: t("untitled"), body: "" }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) { setSaving("error"); return; }
      setNotes((all) => [data.note as Note, ...(all ?? [])]);
      setOpenId((data.note as Note).id);
      setQuery("");
    } catch { setSaving("error"); }
  };

  const remove = async () => {
    if (!open) return;
    const id = open.id;
    pending.current = null;
    setConfirmDelete(false);
    try {
      const res = await fetch(`/api/notes/${id}`, { method: "DELETE" });
      if (!res.ok) { setSaving("error"); return; }
      setNotes((all) => {
        const rest = (all ?? []).filter((n) => n.id !== id);
        setOpenId(rest[0]?.id ?? null);
        return rest;
      });
    } catch { setSaving("error"); }
  };

  const select = async (id: string) => {
    await flush();
    setConfirmDelete(false);
    setOpenId(id);
  };

  if (failed) return <p className="p-6 text-sm text-muted">{t("loadFailed")}</p>;

  return (
    <div className="flex h-full min-h-[70vh] flex-col md:flex-row">
      {/* THE LIST */}
      <aside className="flex w-full flex-col border-b border-border md:w-72 md:border-b-0 md:border-e">
        <div className="flex items-center gap-2 p-3">
          <h1 className="text-sm font-semibold text-foreground">{t("title")}</h1>
          <button type="button" onClick={() => void create()}
            className="ms-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-3 text-xs text-foreground hover:bg-panel-hover">
            <Plus className="h-4 w-4" /> {t("new")}
          </button>
        </div>
        <label className="mx-3 mb-2 flex items-center gap-2 rounded-item border border-border px-2">
          <Search className="h-3.5 w-3.5 text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")}
            className="min-h-[44px] min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none" />
        </label>
        <ul className="max-h-[40vh] flex-1 overflow-y-auto md:max-h-none">
          {notes === null && <li className="px-3 py-2 text-xs text-muted">{t("loading")}</li>}
          {notes !== null && shown.length === 0 && (
            <li className="px-3 py-6 text-center text-xs text-muted">{notes.length === 0 ? t("empty") : t("noMatch")}</li>
          )}
          {shown.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => void select(n.id)}
                className={`flex w-full min-h-[44px] items-start gap-2 px-3 py-2 text-start hover:bg-panel-hover ${n.id === openId ? "bg-panel-hover" : ""}`}>
                {n.source === "pilot" ? <Bot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" /> : <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />}
                <span className="min-w-0">
                  <span className="block truncate text-sm text-foreground">{n.title || titleFromBody(n.body) || t("untitled")}</span>
                  <span className="block truncate text-[11px] text-muted">{formatDate(n.updatedAt, locale)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* THE OPEN NOTE */}
      <section className="flex min-w-0 flex-1 flex-col p-4">
        {!open ? (
          <div className="m-auto text-center">
            <FileText className="mx-auto h-10 w-10 text-muted" />
            <p className="mt-2 text-sm text-muted">{t("pick")}</p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <input value={open.title} onChange={(e) => edit({ title: e.target.value })} onBlur={() => void flush()}
                aria-label={t("titleLabel")} placeholder={t("untitled")} maxLength={300}
                className="min-w-0 flex-1 bg-transparent text-lg font-semibold text-foreground outline-none" />
              <span className="text-[11px] text-muted" aria-live="polite">
                {saving === "saving" ? t("saving") : saving === "saved" ? t("saved") : saving === "error" ? t("saveFailed") : ""}
              </span>
              {confirmDelete ? (
                <span className="flex items-center gap-1">
                  <button type="button" onClick={() => void remove()} className="min-h-[44px] rounded-item px-3 text-xs text-danger hover:bg-panel-hover">{t("deleteYes")}</button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="min-h-[44px] rounded-item px-3 text-xs text-muted hover:bg-panel-hover">{t("deleteNo")}</button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmDelete(true)} aria-label={t("delete")}
                  className="flex h-11 w-11 items-center justify-center rounded-item text-muted hover:bg-panel-hover">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            {open.source === "pilot" && (
              <p className="mt-1 text-[11px] text-muted">
                {t("byPilot")}
                {open.sourceUrl && (
                  <> · <a href={open.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">{t("sourceLink")}</a></>
                )}
              </p>
            )}
            {voice && mic.transcribeAvailable && mic.hasMinutes && (
              <div className="mt-2 flex items-center gap-2 text-[13px] text-muted" data-testid="note-voice">
                <VoiceDictation key={open.id} field={() => body.current} onText={(text) => { const next = joinHeard(body.current, text); body.current = next; edit({ body: next }); }} />
                <span>{t("speak")}</span>
              </div>
            )}
            <textarea value={open.body} onChange={(e) => edit({ body: e.target.value })} onBlur={() => void flush()}
              aria-label={t("bodyLabel")} placeholder={t("bodyPlaceholder")}
              className="mt-3 min-h-[50vh] w-full flex-1 resize-none bg-transparent text-sm leading-relaxed text-foreground outline-none" />
          </>
        )}
      </section>
    </div>
  );
}
