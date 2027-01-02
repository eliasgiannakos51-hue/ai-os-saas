"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { createClient } from "@/lib/supabase/client";
import { discardChatImages } from "@/lib/chat/attach-client";
import { ROADS } from "@/lib/my-stuff/remove";
import type { MyStuffItem } from "@/lib/my-stuff/load";

/** Deletes one thing of one's own, asked once more where it stands (lib/my-stuff/remove.ts). Nothing leaves the list before it is really gone. */
export function StuffDelete({ item, title, onDeleted }: { item: MyStuffItem; title: string; onDeleted: () => void }) {
  const t = useTranslations("dashboard.myStuff.remove"), [asking, setAsking] = useState(false), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  async function remove() {
    setBusy(true); setFailed(false);
    const road = ROADS[item.kind];
    const gone = "route" in road
      ? await fetch(road.route(item.id), { method: "DELETE" }).then(async (r) => {
          const said = (await r.json().catch(() => null)) as { ok?: boolean; imagePaths?: string[] } | null;
          // A conversation's pictures go too: its own route says which they were (app/api/conversations/[id]/route.ts).
          if (r.ok && said?.imagePaths?.length) void discardChatImages(said.imagePaths);
          return r.ok && said?.ok !== false;
        }).catch(() => false)
      : await createClient().from(road.table).delete().eq("id", item.id).select("id").then(({ data, error }) => !error && (data?.length ?? 0) > 0, () => false);
    setBusy(false);
    if (gone) { setAsking(false); onDeleted(); } else setFailed(true);
  }
  if (!asking) return <button type="button" data-testid="stuff-delete" onClick={() => { setAsking(true); setFailed(false); }} className="btn-quiet"><Trash2 className="h-4 w-4" aria-hidden="true" />{t("delete")}</button>;
  return (
    <div role="group" aria-label={t("delete")} data-testid="stuff-delete-sure" className="basis-full rounded-item bg-panel-hover p-3 text-sm">
      <p dir="auto" className="break-words text-foreground">{t("sure", { title })}</p>
      <p className="mt-0.5 text-body">{item.kind === "site" ? t("site") : t("forGood")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" autoFocus disabled={busy} data-testid="stuff-delete-yes" onClick={() => void remove()} className="btn-outline">{busy && <ThinkingIndicator size="sm" />}{t("yes")}</button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)} className="btn-quiet">{t("leave")}</button>
      </div>
      {failed && <p role="alert" data-testid="stuff-delete-failed" className="mt-2 text-foreground">{t("failed")}</p>}
    </div>
  );
}
