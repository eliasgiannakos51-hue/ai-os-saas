import { readRecord, type RecordData } from "@/lib/apps/app-records";
import type { AppCollection } from "@/lib/apps/app-plan";

/** Where an app's rows are, as the app itself asks for them: the database, or this page's own memory while it is only being tried. */
export type AppRow = { id: string; data: RecordData };
export type AppSaved = { ok: true } | { ok: false; field?: string; reason: "required" | "invalid" | "full" | "failed"; limit?: number };
export type AppData = {
  list: (collection: AppCollection) => Promise<AppRow[] | null>;
  add: (collection: AppCollection, values: Record<string, unknown>, trap?: string) => Promise<AppSaved>;
  remove: (collection: AppCollection, id: string) => Promise<boolean>;
};

/** Nothing leaves the page: what is written while trying the app is gone with it. The checks are the real ones (app-records.ts). */
export function memoryData(): AppData {
  const rows = new Map<string, AppRow[]>();
  let n = 0;
  return {
    list: async (c) => [...(rows.get(c.key) ?? [])],
    add: async (c, values) => {
      const checked = readRecord(c, values);
      if (!checked.ok) return { ok: false, field: checked.field, reason: checked.reason };
      rows.set(c.key, [{ id: `try-${++n}`, data: checked.data }, ...(rows.get(c.key) ?? [])]);
      return { ok: true };
    },
    remove: async (c, id) => { rows.set(c.key, (rows.get(c.key) ?? []).filter((r) => r.id !== id)); return true; },
  };
}

/** The same over a route: api/apps/<id>/records for its owner, api/app/<slug>/records for a visitor with a key. */
export function routeData(base: string, headers: () => Record<string, string> = () => ({}), onKey?: (key: string) => void): AppData {
  return {
    list: async (c) => {
      const data = await fetch(`${base}?collection=${encodeURIComponent(c.key)}`, { headers: headers() }).then((r) => r.json()).catch(() => null);
      return data?.ok ? (data.records as AppRow[]) : null;
    },
    add: async (c, values, trap = "") => {
      const checked = readRecord(c, values);
      if (!checked.ok) return { ok: false, field: checked.field, reason: checked.reason };
      const data = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json", ...headers() }, body: JSON.stringify({ collection: c.key, data: checked.data, _hp: trap }) }).then((r) => r.json()).catch(() => null);
      if (!data?.ok) return { ok: false, ...(data?.field ? { field: String(data.field) } : {}), reason: data?.code === "required" || data?.code === "invalid" || data?.code === "full" ? data.code : "failed", ...(typeof data?.limit === "number" ? { limit: data.limit } : {}) };
      if (typeof data.visitorKey === "string") onKey?.(data.visitorKey);
      return { ok: true };
    },
    remove: async (_c, id) => Boolean((await fetch(`${base}?record=${encodeURIComponent(id)}`, { method: "DELETE", headers: headers() }).then((r) => r.json()).catch(() => null))?.ok),
  };
}

/** Something that fits a field, for the hand that tries the app before anybody does (components/app-builder/app-trial.tsx). */
export function fitting(field: AppCollection["fields"][number], day: string): string | boolean {
  switch (field.type) {
    case "number": return "2";
    case "date": return day;
    case "time": return "10:30";
    case "choice": return field.options?.[0] ?? "";
    case "email": return "maria@example.com";
    case "phone": return "2101234567";
    case "checkbox": return true;
    default: return "Ionexa";
  }
}
