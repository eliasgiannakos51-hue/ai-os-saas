import { recordCells } from "@/lib/apps/app-records";
import type { AppDefinition } from "@/lib/apps/app-plan";
import { refOf } from "@/lib/sheets/refs";
import type { SheetForFile } from "@/lib/sheets/xlsx";

/**
 * An app's rows as an Excel file, a sheet for each of its collections
 * (api/apps/[id]/records?format=xlsx). Only what the plan calls a number is a number:
 * everything else was typed by somebody, a stranger even, and stays words.
 */
export function appSheets(definition: AppDefinition, rows: Readonly<Record<string, { data: unknown; created_at: string }[]>>, when: string): SheetForFile[] {
  return definition.collections.map((c) => {
    const data: Record<string, string> = {}, text = new Set<string>();
    const put = (row: number, col: number, value: string, words: boolean) => { if (value !== "") { const ref = refOf(row, col); data[ref] = value; if (words) text.add(ref); } };
    [...c.fields.map((f) => f.label), when].forEach((label, i) => put(1, i + 1, label, true));
    (rows[c.key] ?? []).forEach((r, n) => {
      recordCells(c, r.data).forEach((cell, i) => put(n + 2, i + 1, cell, c.fields[i].type !== "number"));
      put(n + 2, c.fields.length + 1, String(r.created_at).slice(0, 16).replace("T", " "), true);
    });
    return { name: c.label, data, text };
  });
}
