"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { REFUSED_FOR, type RefusedFor } from "@/lib/safety/rules";
import { MOST_WORDS, type Report } from "@/lib/reports/rules";

type Often = { email: string; times: number; reasons: Partial<Record<RefusedFor, number>> };

/** WHAT PEOPLE REPORTED (api/admin/reports), what cannot wait first. An answer goes back to who wrote it; closing one takes their address away. */
export function AdminReportsTab() {
  const t = useTranslations("reports.admin"), tReason = useTranslations("reports.content.reasons"), locale = useLocale();
  const [often, setOften] = useState<Often[]>([]), [all, setAll] = useState<Report[] | null>(null), [state, setState] = useState<"ok" | "failed" | "notReady">("ok"), [open, setOpen] = useState<string | null>(null), [reply, setReply] = useState(""), [busy, setBusy] = useState(false), [went, setWent] = useState("");
  const read = useCallback(async () => {
    const d = await fetch("/api/admin/reports").then((r) => r.json()).catch(() => null);
    setState(!d?.ok ? "failed" : d.ready ? "ok" : "notReady");
    if (d?.ok) { setAll(d.reports as Report[]); setOften((d.often ?? []) as Often[]); }
  }, []);
  useEffect(() => { void read(); }, [read]);
  const kinds = { problem: t("kinds.problem"), answer: t("kinds.answer"), content: t("kinds.content") };
  const reasons: Record<string, string> = { child: tReason("child"), illegal: tReason("illegal"), person: tReason("person"), copied: tReason("copied"), deceives: tReason("deceives"), other: tReason("other") };
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  async function send(id: string, close: boolean) {
    setBusy(true);
    const d = await fetch("/api/admin/reports", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...(reply.trim() ? { reply } : {}), close }) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (!d?.ok) return setWent(t("failed"));
    setWent(!reply.trim() ? t("closed") : d.mail ? t("went") : d.bell ? t("wentBell") : t("wentNowhere"));
    setReply("");
    setOpen(null);
    await read();
  }
  const short: Record<RefusedFor, string> = { child: t("refused.child"), sexual: t("refused.sexual"), violence: t("refused.violence"), person: t("refused.person"), political: t("refused.political"), fake_event: t("refused.fakeEvent"), copied: t("refused.copied"), watermark: t("refused.watermark") };
  const waiting = (all ?? []).filter((r) => !r.closedAt).length;
  return (
    <div className="space-y-4" data-testid="admin-reports">
      {state === "failed" && <p role="alert" className="text-sm text-danger">{t("failed")}</p>}
      {state === "notReady" && <p className="text-sm text-muted">{t("notReady")}</p>}
      {all && state === "ok" && <p className="text-sm text-muted">{all.length === 0 ? t("none") : t("waiting", { count: waiting })}</p>}
      {went && <p role="status" data-testid="admin-report-went" className="text-sm text-foreground">{went}</p>}
      <ul className="space-y-2">
        {(all ?? []).map((r) => (
          <li key={r.id} data-testid="admin-report" data-kind={r.kind} data-closed={Boolean(r.closedAt)} className={`rounded-card bg-panel p-4 text-sm ${r.closedAt ? "text-muted" : "text-body"}`}>
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
              <span className={`font-semibold ${!r.closedAt && (r.reason === "child" || r.reason === "illegal") ? "text-danger" : "text-foreground"}`}>{kinds[r.kind]}{r.reason ? `: ${reasons[r.reason] ?? r.reason}` : ""}</span>
              <span className="break-all">{r.who}</span><span>{when(r.createdAt)}</span>{r.closedAt && <span>{t("closedAt", { when: when(r.closedAt) })}</span>}
            </p>
            {r.page && <p dir="ltr" className="mt-1 break-all text-xs text-muted">{r.page}</p>}
            <p className="mt-2 whitespace-pre-line break-words text-base">{r.body}</p>
            {r.quoted && <details className="mt-2"><summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-foreground">{t("quoted")}</summary><p className="whitespace-pre-line break-words rounded-item bg-background/40 p-3">{r.quoted}</p></details>}
            {r.picture && <a href={r.picture} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center font-semibold text-foreground underline">{t("picture")}</a>}
            {r.device && <p className="mt-1 break-words text-xs text-muted">{r.device}</p>}
            {r.reply && <p className="mt-2 whitespace-pre-line break-words rounded-item bg-background/40 p-3"><span className="block text-xs text-muted">{t("replied", { when: when(r.repliedAt ?? r.createdAt) })}</span>{r.reply}</p>}
            {!r.closedAt && (open === r.id ? (
              <div className="mt-3 flex flex-col gap-2">
                <textarea autoFocus value={reply} maxLength={MOST_WORDS} rows={3} aria-label={t("reply")} placeholder={t("reply")} data-testid="admin-report-reply" onChange={(e) => setReply(e.target.value)} className="w-full resize-y rounded-item bg-panel-hover px-3 py-2.5 text-foreground placeholder:text-muted" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" data-testid="admin-report-close" disabled={busy} onClick={() => void send(r.id, true)} className="btn-outline font-semibold disabled:opacity-40">{busy && <ThinkingIndicator size="sm" />}{reply.trim() ? t("sendClose") : t("close")}</button>
                  <button type="button" disabled={busy || !reply.trim()} onClick={() => void send(r.id, false)} className="btn-quiet disabled:opacity-40">{t("sendOpen")}</button>
                </div>
              </div>
            ) : <button type="button" data-testid="admin-report-open" onClick={() => { setReply(""); setWent(""); setOpen(r.id); }} className="btn-quiet mt-3">{t("answer")}</button>)}
          </li>
        ))}
      </ul>
      {often.length > 0 && (
        <section data-testid="admin-often">
          <h2 className="mb-2 mt-6 text-sm font-semibold text-foreground">{t("often")}</h2>
          <p className="mb-3 text-sm text-muted">{t("oftenWhy")}</p>
          <ul className="space-y-1.5">
            {often.map((o) => (
              <li key={o.email} className="flex flex-wrap gap-x-4 gap-y-1 rounded-item bg-panel px-4 py-3 text-sm">
                <span className="min-w-0 break-all text-foreground">{o.email}</span>
                <span className={`${o.reasons.child ? "text-danger" : "text-muted"}`}>{REFUSED_FOR.filter((k) => o.reasons[k]).map((k) => `${short[k]} ${o.reasons[k]}`).join(", ")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
