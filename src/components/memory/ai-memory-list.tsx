"use client";

// EVERY LINE THE CHAT KEPT, WITH A ✕ BESIDE IT.
//
// Three things were missing and they are one screen: seeing a remembered
// fact, removing ONE of them, and correcting one. The third has no UPDATE
// behind it and should not: chat_memory has a select, an insert and a
// delete policy and no update policy at all, so nothing a browser session
// does can rewrite a stored fact into something else. Correcting is
// therefore delete-then-insert — which is the honest shape anyway, since
// the corrected line is a new claim with a new date — and it is offered as
// ONE button so the person does not have to know that.
import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { Check, MessageSquare, Pencil, Trash2, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/toast/toast-context";
import { formatDate } from "@/lib/format-number";
import { memoryFold } from "@/lib/chat/memory-fold";
import type { MemoryKind, MemorySurface } from "@/lib/memory/surfaces";
import { mayHaveChanged } from "@/lib/memory/care";
import type { Care } from "@/lib/memory/load-care";

export type RememberedRow = {
  id: string;
  text: string;
  timesSeen: number;
  createdAt: string;
  lastSeenAt: string;
  confirmed: boolean;
  /** When its person last said that it still holds. */
  confirmedAt: string | null;
  conversationId: string | null;
  /** Where this was FIRST learned — provenance, not scope. */
  surface: MemorySurface;
  kind: MemoryKind;
};

export function AiMemoryList({
  rows: initialRows,
  surfaces,
  disabledSurfaces: initialDisabled,
  prunableIds,
  windowSize,
  care = null,
}: {
  rows: RememberedRow[];
  surfaces: readonly MemorySurface[];
  disabledSurfaces: readonly MemorySurface[];
  prunableIds: string[];
  windowSize: number;
  /** The switch "memory-care" (lib/memory/load-care.ts). Null: the page as it was. */
  care?: Care | null;
}) {
  const t = useTranslations("aiMemory");
  const locale = useLocale();
  const supabase = createClient();
  const { addToast } = useToast();
  const [rows, setRows] = useState(initialRows);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [clearing, setClearing] = useState(false);
  const [onlyOld, setOnlyOld] = useState(false);
  const tNames = useTranslations("dashboard.tools.names");
  const old = care?.ready ? rows.filter((r) => mayHaveChanged(r)) : [];
  // The last of them was answered: the whole list again, and not an empty one.
  const shown = onlyOld && old.length > 0 ? old : rows;
  const TOLD = { chat: t("surfaces.chat"), website: tNames("site"), presentation: tNames("slides"), posts: tNames("posts"), coding: tNames("coding"), agent: t("surfaces.agent"), document: tNames("document") };
  /**
   * THE PER-FEATURE SWITCHES — V6 #2.
   *
   * Held as the set that is OFF, matching what the server stores, so the
   * two cannot drift into disagreeing about what "no entry" means.
   */
  const [disabled, setDisabled] = useState<Set<MemorySurface>>(new Set(initialDisabled));
  const [savingSurface, setSavingSurface] = useState<MemorySurface | null>(null);

  async function toggleSurface(surface: MemorySurface) {
    const next = new Set(disabled);
    if (next.has(surface)) next.delete(surface);
    else next.add(surface);
    setSavingSurface(surface);
    // OPTIMISTIC, THEN CORRECTED BY WHAT THE SERVER STORED. The route
    // answers with the value it wrote rather than echoing the request, so
    // a failed write cannot read as a working switch.
    setDisabled(next);
    try {
      const res = await fetch("/api/memory/surfaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ disabled: [...next] }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setDisabled(new Set(disabled));
        addToast(t("surfaceSaveFailed"), "error");
        return;
      }
      setDisabled(new Set(data.disabled as MemorySurface[]));
    } catch {
      setDisabled(new Set(disabled));
      addToast(t("surfaceSaveFailed"), "error");
    } finally {
      setSavingSurface(null);
    }
  }

  const prunable = useMemo(() => new Set(prunableIds), [prunableIds]);
  const stillPrunable = rows.filter((r) => prunable.has(r.id)).length;

  async function deleteOne(id: string) {
    setBusyId(id);
    // ONE ROW, BY ID. The `.eq("user_id", …)` another account's id could
    // carry is not what protects this — the delete policy is
    // `auth.uid() = user_id`, so a row belonging to somebody else is not
    // deleted, it is simply not found.
    const { error } = await supabase.from("chat_memory").delete().eq("id", id);
    setBusyId(null);
    if (error) {
      addToast(t("couldNotDelete"), "error");
      return;
    }
    setRows((current) => current.filter((r) => r.id !== id));
    addToast(t("deleted"));
  }

  async function stillHolds(id: string) {
    setBusyId(id);
    const { data, error } = await supabase.rpc("memory_confirm", { p_id: id });
    setBusyId(null);
    if (error || !data) { addToast(t("couldNotSave"), "error"); return; }
    setRows((current) => current.map((r) => (r.id === id ? { ...r, confirmed: true, confirmedAt: String(data) } : r)));
  }

  async function saveCorrection(row: RememberedRow) {
    const text = draft.trim();
    if (!text || text === row.text) {
      setEditingId(null);
      return;
    }
    setBusyId(row.id);
    // DELETE FIRST, and if the insert then fails the person has lost a
    // line — so the order is chosen the other way: write the new one, and
    // only remove the old one once the new one is really there.
    const { data: kept, error: insertError } = await supabase.rpc("chat_memory_record", {
      p_memory_text: text,
      p_memory_fold: memoryFold(text),
      p_conversation_id: row.conversationId,
    });
    if (insertError) {
      setBusyId(null);
      addToast(t("couldNotSave"), "error");
      return;
    }
    // Its person wrote it: it holds from today.
    if (care?.ready && typeof kept === "string") await supabase.rpc("memory_confirm", { p_id: kept });
    const { error: deleteError } = await supabase.from("chat_memory").delete().eq("id", row.id);
    setBusyId(null);
    setEditingId(null);
    if (deleteError) {
      addToast(t("couldNotDelete"), "error");
      return;
    }
    setRows((current) =>
      current.map((r) =>
        r.id === row.id ? { ...r, id: typeof kept === "string" ? kept : r.id, text, timesSeen: 1, confirmed: true, confirmedAt: new Date().toISOString(), lastSeenAt: new Date().toISOString() } : r
      )
    );
    addToast(t("saved"));
  }

  async function pruneOld() {
    if (!window.confirm(t("pruneConfirm", { count: stillPrunable }))) return;
    setClearing(true);
    const { data, error } = await supabase.rpc("prune_chat_memory");
    setClearing(false);
    if (error) {
      addToast(t("couldNotDelete"), "error");
      return;
    }
    setRows((current) => current.filter((r) => !prunable.has(r.id)));
    addToast(t("pruned", { count: Number(data ?? 0) }));
  }

  async function clearAll() {
    if (!window.confirm(t("clearAllConfirm"))) return;
    setClearing(true);
    const ids = rows.map((r) => r.id);
    const { error } = await supabase.from("chat_memory").delete().in("id", ids);
    setClearing(false);
    if (error) {
      addToast(t("couldNotDelete"), "error");
      return;
    }
    setRows([]);
    addToast(t("clearedAll"));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <p>
          {t("summary", { total: rows.length, window: Math.min(windowSize, rows.length) })}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {old.length > 0 && (
            <button type="button" aria-pressed={onlyOld} onClick={() => setOnlyOld((was) => !was)} data-testid="memory-old" className="btn-secondary h-11 shrink-0 whitespace-nowrap px-4 text-xs">{onlyOld ? t("care.all") : t("care.old", { count: old.length })}</button>
          )}
          {stillPrunable > 0 ? (
            <button
              type="button"
              onClick={pruneOld}
              disabled={clearing}
              className="btn-secondary h-11 shrink-0 whitespace-nowrap px-4 text-xs"
            >
              {t("pruneButton", { count: stillPrunable })}
            </button>
          ) : null}
          <button
            type="button"
            onClick={clearAll}
            disabled={clearing || rows.length === 0}
            className="btn-secondary h-11 shrink-0 whitespace-nowrap px-4 text-xs"
          >
            <Trash2 className="me-1.5 h-4 w-4" aria-hidden="true" />
            {t("clearAll")}
          </button>
        </div>
      </div>

      {/* ONE FRAME, DIVIDED — not a border per row. design-density's
          border ceiling is a ratchet at the measured count with no slack,
          and a list of forty rows each carrying its own outline is exactly
          the creep it exists to stop. `divide-y` is the repo's own pattern
          for this and reads lighter at length. */}
      <ul className="surface divide-y divide-border p-0">
        {shown.map((row) => {
          const inWindow = rows.indexOf(row) < windowSize, changed = Boolean(care?.ready) && mayHaveChanged(row), told = care?.told[row.id] ?? [];
          return (
            <li
              key={row.id}
              className="group/row p-4 transition-colors hover:bg-panel-hover"
            >
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  {editingId === row.id ? (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        className="input flex-1"
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        aria-label={t("editLabel")}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          className="btn-primary h-11 px-4 text-xs"
                          disabled={busyId === row.id}
                          onClick={() => saveCorrection(row)}
                        >
                          <Check className="me-1.5 h-4 w-4" aria-hidden="true" />
                          {t("save")}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary h-11 shrink-0 whitespace-nowrap px-4 text-xs"
                          onClick={() => setEditingId(null)}
                        >
                          {t("cancel")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-foreground">{row.text}</p>
                  )}

                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    {/* "PREFERS X" AND "DID X ONCE" ARE DIFFERENT CLAIMS,
                        and this is the same distinction the prompt now
                        makes — shown here so the person can see why one
                        line carries more weight than another. */}
                    <span className="rounded-item bg-panel-hover px-1.5 py-0.5">
                      {t(`surfaces.${row.surface}`)}
                    </span>
                    <span className={row.timesSeen > 1 ? "text-foreground" : undefined}>
                      {row.timesSeen > 1 ? t("repeated", { count: row.timesSeen }) : t("once")}
                    </span>
                    <span>{t("learned", { date: formatDate(row.createdAt, locale) })}</span>
                    {row.lastSeenAt !== row.createdAt ? (
                      <span>{t("lastSeen", { date: formatDate(row.lastSeenAt, locale) })}</span>
                    ) : null}
                    {care?.ready && row.confirmedAt && !changed ? <span>{t("care.confirmed", { date: formatDate(row.confirmedAt, locale) })}</span> : null}
                    {told.length > 0 ? <span data-testid="memory-told">{t("care.told", { tools: new Intl.ListFormat(locale, { type: "conjunction" }).format(told.map((s) => TOLD[s])) })}</span> : null}
                    {!inWindow ? <span title={t("outsideWindowHelp")}>{t("outsideWindow")}</span> : null}
                    {row.conversationId ? (
                      <Link
                        href={`/dashboard/chat?c=${row.conversationId}`}
                        className="inline-flex items-center gap-1 text-foreground hover:underline"
                      >
                        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("openConversation")}
                      </Link>
                    ) : (
                      <span>{t("conversationGone")}</span>
                    )}
                  </div>
                  {changed && editingId !== row.id ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px]" data-testid="memory-may-have-changed">
                      <span className="text-body">{t("care.mayHaveChanged")}</span>
                      <button type="button" disabled={busyId === row.id} onClick={() => void stillHolds(row.id)} data-testid="memory-holds" className="btn-quiet">{t("care.holds")}</button>
                    </div>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={t("editLabel")}
                    title={t("editLabel")}
                    disabled={busyId === row.id}
                    onClick={() => {
                      setEditingId(row.id);
                      setDraft(row.text);
                    }}
                    className="flex h-11 w-11 items-center justify-center rounded-card text-muted hover:bg-panel-hover hover:text-foreground"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={t("deleteLabel")}
                    title={t("deleteLabel")}
                    disabled={busyId === row.id}
                    onClick={() => deleteOne(row.id)}
                    className="flex h-11 w-11 items-center justify-center rounded-card text-muted hover:bg-panel-hover hover:text-foreground"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* THE SWITCH PER FEATURE, under the list rather than above it: the
          thing a person came here to do is read what is remembered, and a
          row of controls between them and it makes the page about the
          settings. */}
      <div className="mt-6 space-y-2 border-t border-border pt-4">
        <h3 className="text-sm font-semibold text-foreground">{t("surfacesTitle")}</h3>
        <p className="text-xs leading-relaxed text-muted">{t("surfacesHelp")}</p>
        <ul className="row-list mt-2">
          {surfaces.map((surface) => {
            const off = disabled.has(surface);
            return (
              <li key={surface} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-sm text-foreground">{t(`surfaces.${surface}`)}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!off}
                  aria-label={t(`surfaces.${surface}`)}
                  disabled={savingSurface === surface}
                  onClick={() => toggleSurface(surface)}
                  className={`min-h-[44px] rounded-card px-3 text-xs font-medium transition-colors ${
                    off ? "text-muted hover:text-foreground" : "text-foreground"
                  }`}
                >
                  {off ? t("surfaceOff") : t("surfaceOn")}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
