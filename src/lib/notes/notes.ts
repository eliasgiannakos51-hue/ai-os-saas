/**
 * NOTES — what a note is, read and checked. Client-safe and pure.
 *
 * Run: node scripts/tests/user-notes.test.mjs
 * Table: supabase/migrations/20261203000000_user_notes.sql
 * Read by: src/app/api/notes/route.ts, src/app/api/notes/[id]/route.ts,
 *          src/components/notes/notes-shell.tsx, src/components/pilot/pilot-shell.tsx
 *
 * The limits here are the table's own check constraints, so a note the
 * route accepts is a note the database accepts.
 */

export const NOTE_LIMITS = { title: 300, body: 200_000, url: 2000, list: 200 } as const;
export const NOTE_SOURCES = ["manual", "pilot"] as const;
export type NoteSource = (typeof NOTE_SOURCES)[number];

export type Note = {
  id: string;
  title: string;
  body: string;
  source: NoteSource;
  sourceUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export const NOTE_COLUMNS = "id, title, body, source, source_url, created_at, updated_at";

export function readNote(row: Record<string, unknown>): Note {
  return {
    id: String(row.id ?? ""),
    title: String(row.title ?? ""),
    body: String(row.body ?? ""),
    source: row.source === "pilot" ? "pilot" : "manual",
    sourceUrl: typeof row.source_url === "string" ? row.source_url : null,
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? row.created_at ?? ""),
  };
}

export type NoteInput = { title?: string; body?: string; source?: NoteSource; sourceUrl?: string | null };

/**
 * A body sent to the routes, checked. `partial` for an edit: a field left
 * out stays as it is. Returns the fields to write, or the reason it was refused.
 */
export function checkNoteInput(raw: unknown, partial: boolean):
  | { ok: true; fields: { title?: string; body?: string; source?: NoteSource; source_url?: string | null } }
  | { ok: false; reason: "not_an_object" | "too_long" | "empty" | "bad_source" | "bad_url" } {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "not_an_object" };
  const o = raw as Record<string, unknown>;
  const fields: { title?: string; body?: string; source?: NoteSource; source_url?: string | null } = {};
  if (o.title !== undefined) {
    if (typeof o.title !== "string" || o.title.length > NOTE_LIMITS.title) return { ok: false, reason: "too_long" };
    fields.title = o.title.trim();
  }
  if (o.body !== undefined) {
    if (typeof o.body !== "string" || o.body.length > NOTE_LIMITS.body) return { ok: false, reason: "too_long" };
    fields.body = o.body;
  }
  if (o.source !== undefined) {
    if (!(NOTE_SOURCES as readonly unknown[]).includes(o.source)) return { ok: false, reason: "bad_source" };
    fields.source = o.source as NoteSource;
  }
  if (o.sourceUrl !== undefined && o.sourceUrl !== null) {
    if (typeof o.sourceUrl !== "string" || o.sourceUrl.length > NOTE_LIMITS.url || !/^https:\/\//i.test(o.sourceUrl)) return { ok: false, reason: "bad_url" };
    fields.source_url = o.sourceUrl;
  }
  if (!partial && !fields.title && !fields.body?.trim()) return { ok: false, reason: "empty" };
  return { ok: true, fields };
}

/** The first line of a body, for a note saved without a title. */
export function titleFromBody(body: string): string {
  const first = body.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return first.replace(/^#+\s*/, "").slice(0, 80);
}
