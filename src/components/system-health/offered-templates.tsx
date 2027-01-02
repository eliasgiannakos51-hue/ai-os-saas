"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { FlowSteps } from "@/components/automations/flow-boxes";
import type { Waiting } from "@/lib/templates/store";
import { wordsOf, type FlowBody, type HelperTemplate } from "@/lib/templates/strip";

/** What others would have, as they would see it: an automation by its steps with its instructions whole, a helper by its words. */
function Body({ row }: { row: Waiting }) {
  if (!row.body) return null;
  const box = "space-y-2 rounded-item bg-workspace p-3";
  if (row.kind === "automation") {
    const flow = row.body as FlowBody;
    return <div className={box}><FlowSteps boxes={flow.boxes} connected={{}} preview />{wordsOf(flow).map((w) => <p key={w.box} dir="auto" className="whitespace-pre-line break-words text-[13px] text-body">{w.text}</p>)}</div>;
  }
  const helper = row.body as HelperTemplate;
  return <div className={box}><p dir="auto" className="whitespace-pre-line break-words text-[13px] text-body">{helper.does}</p>{helper.asks.map((a) => <p key={a} dir="auto" className="break-words text-[13px] text-muted">«{a}»</p>)}</div>;
}

/** What people offered to others, for the owner's yes or no (docs/BUILD-SPECS.md 2.14 Ζ.2). All of it is on the screen, as others would have it; who offered it is not. */
export function OfferedTemplates({ rows }: { rows: Waiting[] }) {
  const t = useTranslations("dashboard.systemHealth.offered"), router = useRouter();
  const [busy, setBusy] = useState<string | null>(null), [wrong, setWrong] = useState(false), [gone, setGone] = useState<string[]>([]);
  async function decide(id: string, yes: boolean) {
    setBusy(id); setWrong(false);
    const d = await fetch("/api/system-health/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, yes }) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.ok) { setGone((g) => [...g, id]); router.refresh(); } else setWrong(true);
  }
  const left = rows.filter((r) => !gone.includes(r.id));
  return (
    <section className="mt-8" data-testid="offered-templates" aria-labelledby="offered-templates-title">
      <h2 id="offered-templates-title" className="text-sm font-medium text-foreground">{t("title")}</h2>
      <p className="mt-1 text-xs text-muted">{left.length > 0 ? t("hint") : t("none")}</p>
      <ul className="mt-3 space-y-3">
        {left.map((r) => (
          <li key={r.id} className="surface-tight space-y-2 text-sm" data-testid="offered-template">
            <p className="break-words font-semibold text-foreground">{r.name} <span className="font-normal text-muted">({r.kind === "helper" ? t("helper") : t("automation")}, {r.locale})</span></p>
            <p className="break-words text-foreground">{r.about}</p>
            <Body row={r} />
            {r.looked ? null : <p className="text-warning">{t("notLooked")}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy !== null || !r.body} onClick={() => void decide(r.id, true)} data-testid="offered-yes" className="btn-outline min-h-[44px]">{t("yes")}</button>
              <button type="button" disabled={busy !== null} onClick={() => void decide(r.id, false)} data-testid="offered-no" className="btn-quiet min-h-[44px]">{t("no")}</button>
            </div>
          </li>
        ))}
      </ul>
      {wrong ? <p role="alert" className="mt-2 text-xs text-danger">{t("failed")}</p> : null}
    </section>
  );
}
