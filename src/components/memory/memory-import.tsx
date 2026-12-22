"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Check, Download } from "lucide-react";
import { useCredits } from "@/components/credits/credits-context";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { IMPORT_MODEL, MAX_IMPORT_CHARS, importSystemPrompt, type ImportedFact } from "@/lib/memory/import";

/**
 * BRING A MEMORY FROM ANOTHER ASSISTANT (2026-12-22, behind
 * "memory-import"; lib/memory/import.ts). Paste, read (charged, shown
 * before), tick the lines to keep, save (free). Nothing is saved until the
 * last press, and the lines saved are re-checked by the route.
 */
export function MemoryImport({ active }: { active: boolean }) {
  const t = useTranslations("aiMemory.import");
  const locale = useLocale();
  const router = useRouter();
  const { accountCreditPriceEur, planSlug, refresh } = useCredits();
  const [text, setText] = useState("");
  const [facts, setFacts] = useState<ImportedFact[] | null>(null);
  const [keep, setKeep] = useState<boolean[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const estimate = estimateForAction("memoryImport", { model: IMPORT_MODEL, inputChars: importSystemPrompt("en").length + text.length + 24, planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined);

  async function call(body: object): Promise<Record<string, unknown> | null> {
    const response = await fetch("/api/memory/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!out?.ok) {
      const code = String(out?.code ?? "failed");
      setNote(code === "memory_off" ? t("memoryOff") : code === "insufficient_credits" ? t("credits") : code === "too_long" ? t("tooLong", { max: MAX_IMPORT_CHARS }) : t("failed"));
      return null;
    }
    return out;
  }

  async function read() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setNote("");
    try {
      const out = await call({ mode: "read", text, locale });
      if (out) {
        const list = (out.facts as ImportedFact[]) ?? [];
        setFacts(list);
        setKeep(list.map(() => true));
        setNote(list.length ? t("found", { count: list.length }) : t("nothing"));
        void refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!facts || busy) return;
    const chosen = facts.filter((_, i) => keep[i]);
    if (chosen.length === 0) return;
    setBusy(true);
    try {
      const out = await call({ mode: "save", facts: chosen });
      if (out) {
        setNote(t("saved", { count: Number(out.saved ?? 0) }));
        setFacts(null);
        setText("");
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-8 space-y-3 rounded-card bg-panel p-4" data-testid="memory-import">
      <div>
        <h2 className="text-base font-medium text-foreground">{t("title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("why")}</p>
      </div>
      {!active ? <p className="text-sm text-foreground">{t("memoryOff")}</p> : null}
      {facts === null ? (
        <>
          <details className="text-xs text-muted">
            <summary className="min-h-[44px] cursor-pointer py-3 text-foreground">{t("howTitle")}</summary>
            <p className="pb-2">{t("howChatgpt")}</p>
            <p className="pb-2">{t("howGemini")}</p>
          </details>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX_IMPORT_CHARS))}
            rows={6}
            placeholder={t("placeholder")}
            className="w-full rounded-field border border-border bg-background p-3 text-sm text-foreground"
            data-testid="memory-import-text"
            disabled={!active}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!active || busy || !text.trim()} onClick={() => void read()} className="inline-flex min-h-[44px] items-center gap-2 rounded-item bg-foreground px-4 text-sm font-medium text-background disabled:opacity-50" data-testid="memory-import-read">
              <Download className="h-4 w-4" aria-hidden="true" />
              {busy ? t("reading") : t("read")}
            </button>
            {text.trim() ? <CostEstimateHint credits={estimate.estimatedCredits} /> : null}
          </div>
        </>
      ) : (
        <>
          <ul className="space-y-1" data-testid="memory-import-facts">
            {facts.map((f, i) => (
              <li key={i}>
                <label className="flex min-h-[44px] items-start gap-3 rounded-item px-2 py-2 hover:bg-panel-hover">
                  <input type="checkbox" checked={keep[i] ?? false} onChange={(e) => setKeep((k) => k.map((v, j) => (j === i ? e.target.checked : v)))} className="mt-1 accent-foreground" />
                  <span className="text-sm text-foreground" dir="auto">
                    {f.text}
                    <span className="ms-2 text-[11px] text-muted">{f.kind === "preference" ? t("kindPreference") : t("kindFact")}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !keep.some(Boolean)} onClick={() => void save()} className="inline-flex min-h-[44px] items-center gap-2 rounded-item bg-foreground px-4 text-sm font-medium text-background disabled:opacity-50" data-testid="memory-import-save">
              <Check className="h-4 w-4" aria-hidden="true" />
              {t("save", { count: keep.filter(Boolean).length })}
            </button>
            <button type="button" disabled={busy} onClick={() => setFacts(null)} className="inline-flex min-h-[44px] items-center rounded-item px-4 text-sm text-muted hover:text-foreground">
              {t("back")}
            </button>
          </div>
        </>
      )}
      {note ? <p className="text-sm text-foreground" role="status">{note}</p> : null}
      <p className="text-[11px] text-muted">{t("privacy")}</p>
    </section>
  );
}
