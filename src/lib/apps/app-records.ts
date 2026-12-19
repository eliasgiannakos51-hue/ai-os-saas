import type { AppCollection, AppDefinition, AppField } from "@/lib/apps/app-plan";

/**
 * A ROW AN APP KEEPS — checked against the app's own definition before it
 * is written (the owner's list of 510: 163-165, 170, 171; 2026-12-19).
 *
 * The definition is the only authority on what a row may hold
 * (docs/APPS-ISOLATION.md §1): a key the collection does not declare is
 * dropped, a value of the wrong type is refused with the field it was in,
 * a required field left empty is refused. So a row in app_records is
 * always one the app's own screens could have produced, whoever sent it.
 *
 * Pure and client-safe: the running app (components/app-builder/app-runner.tsx)
 * checks with the same function before it sends, and the route
 * (api/apps/[id]/records) checks again before it writes.
 */

export const MAX_TEXT = 200;
export const MAX_LONG_TEXT = 4000;
/** Rows one app may keep, across its collections. */
export const MAX_RECORDS_PER_APP = 5000;
/** Rows one list screen reads at a time, newest first. */
export const RECORDS_PAGE = 200;

export type RecordValue = string | number | boolean;
export type RecordData = Record<string, RecordValue>;
export type RecordCheck = { ok: true; data: RecordData } | { ok: false; field: string; reason: "required" | "invalid" };

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9 ().-]{5,30}$/;

function validDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** One field's value, or undefined for "left empty", or null for "not this type". */
export function readFieldValue(field: AppField, raw: unknown): RecordValue | undefined | null {
  if (field.type === "checkbox") {
    if (raw === undefined || raw === null || raw === "") return undefined;
    return raw === true || raw === "true" ? true : raw === false || raw === "false" ? false : null;
  }
  if (raw === undefined || raw === null) return undefined;
  if (field.type === "number") {
    if (typeof raw === "string" && raw.trim() === "") return undefined;
    const n = typeof raw === "number" ? raw : Number(String(raw).trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (s === "") return undefined;
  switch (field.type) {
    case "text":
      return s.length <= MAX_TEXT ? s : null;
    case "longText":
      return s.length <= MAX_LONG_TEXT ? s : null;
    case "date":
      return validDate(s) ? s : null;
    case "time":
      return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null;
    case "choice":
      return field.options?.includes(s) ? s : null;
    case "email":
      return EMAIL.test(s) ? s.toLowerCase() : null;
    case "phone":
      return PHONE.test(s) ? s : null;
  }
  return null;
}

export function readRecord(collection: AppCollection, raw: unknown): RecordCheck {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const data: RecordData = {};
  for (const field of collection.fields) {
    const value = readFieldValue(field, source[field.key]);
    if (value === null) return { ok: false, field: field.key, reason: "invalid" };
    if (value === undefined || value === false && field.type === "checkbox" && field.required) {
      if (field.required) return { ok: false, field: field.key, reason: "required" };
      continue;
    }
    data[field.key] = value;
  }
  return { ok: true, data };
}

export function findCollection(definition: AppDefinition, key: unknown): AppCollection | null {
  return typeof key === "string" ? definition.collections.find((c) => c.key === key) ?? null : null;
}

/** A row as the CSV and the list show it: one cell per declared field, in the definition's order. */
export function recordCells(collection: AppCollection, data: unknown): string[] {
  const row = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  return collection.fields.map((f) => {
    const v = row[f.key];
    if (v === undefined || v === null) return "";
    if (f.type === "checkbox") return v === true ? "✓" : "";
    return String(v);
  });
}
