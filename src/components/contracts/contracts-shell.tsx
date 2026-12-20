"use client";

import { useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, CalendarDays, FileSearch, GitCompare, HelpCircle, ListChecks, Quote, X } from "lucide-react";
import { ToolShell, OPTION, type ShellTurn } from "@/components/shell/tool-shell";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { WorkController, stopWork } from "@/lib/work/client";
import { estimateForAction } from "@/lib/billing/estimate";
import { DEFAULTS } from "@/lib/billing/pricing-config";
import { CONTRACT_MODEL, datesToIcs, isoDay, reviewMessage, reviewSystemPrompt, type ContractMode, type Finding, type Review } from "@/lib/contracts/review";

type Doc = { name: string; text: string; truncated: boolean };

/** Pasted text this long, with no file open, is the contract itself rather than a request about one. */
const PASTED_CONTRACT = 600;

/**
 * CONTRACTS (2026-12-20, the owner's list of 510: 301-310 — a tile of
 * their own because they sat half in Document and half in Chat). Open one
 * contract (or paste it) to review it or check it against a list, two to
 * compare them. The file is read to text by api/contracts/read, free; the
 * review is one paid call (api/contracts/review). Every quoted clause was
 * checked against the text on the server, and one that is not there word
 * for word says so here (lib/contracts/review.ts checkQuotes).
 */
export function ContractsShell() {
  const t = useTranslations("dashboard.contracts");
  const tNames = useTranslations("dashboard.tools.names");
  const locale = useLocale();
  const { accountCreditPriceEur, planSlug, refresh: refreshCredits } = useCredits();
  const [mode, setMode] = useState<ContractMode>("review");
  const [docs, setDocs] = useState<Doc[]>([]);
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [running, setRunning] = useState(false);
  const [length, setLength] = useState(0);
  const [review, setReview] = useState<Review | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Every key written out, so the message slicer can see which ones this screen needs.
  const modeName: Record<ContractMode, string> = { review: t("mode.review"), compare: t("mode.compare"), checklist: t("mode.checklist") };
  const placeholder: Record<ContractMode, string> = { review: t("placeholder.review"), compare: t("placeholder.compare"), checklist: t("placeholder.checklist") };
  const icons: Record<ContractMode, React.ReactNode> = {
    review: <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />,
    compare: <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />,
    checklist: <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />,
  };
  const readError: Record<string, string> = {
    unsupported: t("read.unsupported"),
    scanned: t("read.scanned"),
    too_large: t("read.tooLarge"),
    no_text: t("read.noText"),
  };

  const say = (role: "user" | "tool", text: string) => setTurns((list) => [...list, { id: `${role}${list.length}`, role, text }]);

  async function readFiles(files: File[]) {
    for (const file of files.slice(0, 2)) {
      say("user", file.name);
      // Said here, before the upload: the host would refuse it with no words of ours.
      if (file.size > 4 * 1024 * 1024) {
        say("tool", t("read.tooLarge"));
        continue;
      }
      try {
        const form = new FormData();
        form.append("file", file);
        const response = await fetch("/api/contracts/read", { method: "POST", body: form });
        const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; name?: string; text?: string; truncated?: boolean } | null;
        if (!data?.ok || !data.text) {
          say("tool", readError[data?.code ?? ""] ?? t("read.failed"));
          continue;
        }
        const doc = { name: data.name ?? file.name, text: data.text, truncated: Boolean(data.truncated) };
        setDocs((list) => [...list, doc].slice(-2));
        say("tool", data.truncated ? t("read.truncated", { name: doc.name }) : t("read.done", { name: doc.name, words: doc.text.split(/\s+/).length }));
      } catch {
        say("tool", t("read.failed"));
      }
    }
  }

  async function send(text: string) {
    const said = text.trim();
    if (running) return;
    let texts = docs.map((d) => d.text);
    let ask = said;
    if (texts.length === 0 && said.length >= PASTED_CONTRACT) {
      // The pasted text is the contract; keep it as one so the next request reads the same words.
      setDocs([{ name: t("pasted"), text: said, truncated: false }]);
      say("user", t("pastedSaid", { chars: said.length }));
      texts = [said];
      ask = "";
    } else if (said) say("user", said);
    if (texts.length === 0) return say("tool", t("needDocument"));
    if (mode === "compare" && texts.length < 2) return say("tool", t("needTwo"));
    const use = mode === "compare" ? texts.slice(-2) : texts.slice(-1);
    setRunning(true);
    const controller = new WorkController();
    abortRef.current = controller;
    try {
      const response = await fetch("/api/contracts/review", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ said: ask, texts: use, mode, locale }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; code?: string; review?: Review } | null;
      if (!response.ok || !data?.ok || !data.review) {
        const code = data?.code ?? "";
        say("tool", code === "insufficient_credits" ? t("errors.credits") : code === "stopped" ? t("errors.stopped") : response.status === 429 ? t("errors.busy") : t("errors.failed"));
        return;
      }
      setReview(data.review);
      const high = data.review.risks.filter((r) => r.severity === "high").length;
      say("tool", t("done", { risks: data.review.risks.length, high, unclear: data.review.unclear.length }));
    } catch {
      say("tool", controller.signal.aborted ? t("errors.stopped") : t("errors.failed"));
    } finally {
      setRunning(false);
      abortRef.current = null;
      void refreshCredits();
    }
  }

  const docChars = docs.reduce((n, d) => n + d.text.length, 0);
  const estimate = useMemo(
    () => estimateForAction("contractReview", { model: CONTRACT_MODEL, inputChars: reviewSystemPrompt("en", mode).length + reviewMessage("x".repeat(length), []).length + (docChars || length), planSlug }, DEFAULTS, accountCreditPriceEur ?? undefined),
    [length, mode, docChars, planSlug, accountCreditPriceEur]
  );

  const realDates = review ? review.dates.filter((d) => isoDay(d.date)).length : 0;
  const work =
    review || docs.length
      ? {
          title: review?.title ?? docs.map((d) => d.name).join(" · "),
          actions:
            review && realDates > 0 ? (
              <button type="button" onClick={() => download(`${review.title}.ics`, datesToIcs(review))} className={OPTION} data-testid="contracts-calendar">
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
                {t("calendar", { count: realDates })}
              </button>
            ) : null,
          body: (
            <div className="space-y-5" data-testid="contracts-work">
              <ul className="flex flex-wrap gap-1.5" data-testid="contracts-docs">
                {docs.map((d, i) => (
                  <li key={i} className="flex items-center gap-1 rounded-full bg-panel px-3 py-1 text-xs text-foreground">
                    {d.name}
                    <button type="button" onClick={() => setDocs((list) => list.filter((_, j) => j !== i))} aria-label={t("removeDoc", { name: d.name })} className="ms-1 grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-panel-hover">
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              {review ? <ReviewView review={review} /> : <p className="text-sm text-muted">{t("readyHint", { mode: modeName[mode] })}</p>}
            </div>
          ),
        }
      : null;

  return (
    <ToolShell
      name={tNames("contracts")}
      turns={turns}
      placeholder={placeholder[mode]}
      sending={running}
      onSend={(text) => void send(text)}
      onStop={() => stopWork(abortRef.current)}
      onLengthChange={setLength}
      options={(["review", "compare", "checklist"] as const).map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} data-testid="contracts-mode" data-mode={m} className={`${OPTION} ${mode === m ? "ring-1 ring-foreground" : ""}`}>
          {icons[m]}
          {modeName[m]}
        </button>
      ))}
      attach={{ accept: ".pdf,.docx,.txt,.md,application/pdf", label: t("attach"), onFiles: (files) => void readFiles(Array.from(files)) }}
      empty={{
        heading: t("empty.heading"),
        why: t("empty.why"),
        examples: [
          { key: "rent", label: t("empty.examples.rent") },
          { key: "job", label: t("empty.examples.job") },
          { key: "gdpr", label: t("empty.examples.gdpr") },
        ],
      }}
      footer={
        <>
          {!running && (docs.length > 0 || length > 0) ? <CostEstimateHint credits={estimate.estimatedCredits} /> : null}
          <p className="mt-1.5 text-[11px] text-muted">{t("notAdvice")}</p>
        </>
      }
      work={work}
      onCloseWork={() => {
        setReview(null);
        setDocs([]);
      }}
    />
  );
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "contract.ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ReviewView({ review }: { review: Review }) {
  const t = useTranslations("dashboard.contracts");
  const locale = useLocale();
  const severity: Record<string, string> = { high: t("severity.high"), medium: t("severity.medium"), low: t("severity.low") };
  const status: Record<string, string> = { yes: t("status.yes"), no: t("status.no"), unclear: t("status.unclear") };
  const Section = ({ title, children, testid }: { title: string; children: React.ReactNode; testid: string }) => (
    <section className="space-y-2" data-testid={testid}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">{title}</h3>
      {children}
    </section>
  );
  const findings = (list: Finding[], kind: "risk" | "unclear") =>
    list.map((f, i) => (
      <li key={i} className="space-y-1.5 rounded-card bg-panel p-3" data-testid={`contracts-${kind}`} data-found={f.found ? "yes" : "no"}>
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
          {kind === "risk" ? (
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${f.severity === "high" ? "bg-warning/20 text-warning" : "bg-panel-hover text-muted"}`}>{severity[f.severity]}</span>
          ) : null}
          {f.title}
        </p>
        {f.quote ? (
          <blockquote className="flex gap-2 border-s-2 border-border/60 ps-2 text-xs italic text-foreground/80">
            <Quote className="mt-0.5 h-3 w-3 shrink-0 text-muted" aria-hidden="true" />
            <span>
              {f.quote}
              {!f.found ? <span className="ms-1 not-italic text-warning">({t("notFound")})</span> : null}
            </span>
          </blockquote>
        ) : null}
        <p className="text-sm text-foreground/90">{f.why}</p>
        {f.suggest ? <p className="text-xs text-muted">{t("suggest", { text: f.suggest })}</p> : null}
      </li>
    ));

  return (
    <div className="space-y-6" data-testid="contracts-review" data-mode={review.mode} dir="auto">
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{review.summary}</p>
      {review.parties.length ? (
        <Section title={t("parties")} testid="contracts-parties">
          <ul className="space-y-1 text-sm">
            {review.parties.map((p, i) => (
              <li key={i}>
                <span className="text-foreground">{p.name}</span> {p.role ? <span className="text-muted">— {p.role}</span> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {review.money.length || review.dates.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {review.money.length ? (
            <Section title={t("money")} testid="contracts-money">
              <ul className="space-y-1 text-sm">
                {review.money.map((m, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="text-muted">{m.what}</span>
                    <span className="shrink-0 font-medium text-foreground">{m.amount}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          {review.dates.length ? (
            <Section title={t("dates")} testid="contracts-dates">
              <ul className="space-y-1 text-sm">
                {review.dates.map((d, i) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="text-muted">{d.what}</span>
                    <span className="shrink-0 font-medium text-foreground" dir="auto">{isoDay(d.date) ? new Date(`${d.date}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : d.date}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      ) : null}
      {review.risks.length ? (
        <Section title={t("risks", { count: review.risks.length })} testid="contracts-risks">
          <ul className="space-y-2">{findings(review.risks, "risk")}</ul>
        </Section>
      ) : null}
      {review.unclear.length ? (
        <Section title={t("unclear", { count: review.unclear.length })} testid="contracts-unclear">
          <ul className="space-y-2">{findings(review.unclear, "unclear")}</ul>
        </Section>
      ) : null}
      {review.differences.length ? (
        <Section title={t("differences", { count: review.differences.length })} testid="contracts-differences">
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="text-muted">
                  <th className="px-2 py-1 text-start font-medium">{t("topic")}</th>
                  <th className="px-2 py-1 text-start font-medium">{t("first")}</th>
                  <th className="px-2 py-1 text-start font-medium">{t("second")}</th>
                  <th className="px-2 py-1 text-start font-medium">{t("matters")}</th>
                </tr>
              </thead>
              <tbody>
                {review.differences.map((d, i) => (
                  <tr key={i} className="odd:bg-panel align-top">
                    <td className="px-2 py-1.5 font-medium text-foreground">{d.topic}</td>
                    <td className="px-2 py-1.5 text-foreground/90">{d.first}</td>
                    <td className="px-2 py-1.5 text-foreground/90">{d.second}</td>
                    <td className="px-2 py-1.5 text-muted">{d.matters}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}
      {review.checklist.length ? (
        <Section title={t("checklist")} testid="contracts-checklist">
          <ul className="space-y-1.5">
            {review.checklist.map((c, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <span className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] ${c.status === "yes" ? "bg-success/15 text-success" : c.status === "no" ? "bg-warning/20 text-warning" : "bg-panel-hover text-muted"}`}>{status[c.status]}</span>
                <span className="text-foreground">
                  {c.item} {c.where ? <span className="text-xs text-muted">({c.where})</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {review.obligations.length ? (
        <Section title={t("obligations")} testid="contracts-obligations">
          {review.obligations.map((o, i) => (
            <div key={i}>
              <p className="text-sm font-medium text-foreground">{o.party}</p>
              <ul className="ms-4 list-disc space-y-0.5 text-sm text-foreground/90">
                {o.items.map((x, j) => (
                  <li key={j}>{x}</li>
                ))}
              </ul>
            </div>
          ))}
        </Section>
      ) : null}
      {review.missing.length ? (
        <Section title={t("missing")} testid="contracts-missing">
          <ul className="space-y-1 text-sm">
            {review.missing.map((m, i) => (
              <li key={i} className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden="true" />
                {m}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {review.questions.length ? (
        <Section title={t("questions")} testid="contracts-questions">
          <ul className="space-y-1 text-sm">
            {review.questions.map((q, i) => (
              <li key={i} className="flex gap-2">
                <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                {q}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
    </div>
  );
}
