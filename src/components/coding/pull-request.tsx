"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, GitMerge, GitPullRequest, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { OPTION } from "@/components/shell/tool-shell-styles";
import type { GitHubPrResult } from "@/lib/github/types";

/**
 * TO GITHUB, ON A BRANCH OF ITS OWN (the owner's «13. CODING»: «νέο branch ανά
 * εργασία, pull request, ποτέ στο κύριο branch»). The route makes the branch
 * from the one that was open and refuses the same name (api/github/commit); the
 * main branch moves only when the person merges, by a second press that says what
 * it does.
 */
export type OpenPull = { repo: string; number: number; url: string };

export function PullRequestDialog({ repo, base, branch, title, body, files, onDone, onClose }: {
  repo: string;
  base: string;
  branch: string;
  title: string;
  body: string;
  files: readonly { path: string; content: string }[];
  onDone: (pull: OpenPull, branch: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("coding.stage.pull");
  const panel = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState({ branch, title, body });
  const [state, setState] = useState<"ready" | "busy" | "failed">("ready");
  useEffect(() => {
    panel.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  async function send() {
    if (state === "busy") return;
    setState("busy");
    const res = await fetch("/api/github/commit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repo, baseBranch: base, newBranch: form.branch.trim(), files, commitMessage: form.title.trim(), prTitle: form.title.trim(), prBody: form.body }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { ok?: boolean; pr?: GitHubPrResult } | null;
    if (data?.ok && data.pr) onDone({ repo, number: data.pr.number, url: data.pr.url }, form.branch.trim());
    else setState("failed");
  }
  const field = (key: "branch" | "title", label: string) => (
    <label className="block space-y-1 text-xs text-muted">
      {label}
      <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} data-testid={`coding-pull-${key}`} className="field-box min-h-[44px] w-full px-3" />
    </label>
  );
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-background/70 p-4 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="pull-title" data-testid="coding-pull" onSubmit={(e) => { e.preventDefault(); void send(); }} className="panel-frame flex max-h-[85dvh] w-full max-w-lg flex-col gap-4 overflow-y-auto p-5 outline-none">
        <h2 id="pull-title" className="flex items-center gap-2 text-base font-semibold text-foreground">
          <GitPullRequest className="h-4 w-4" aria-hidden="true" />
          {t("title")}
        </h2>
        <p className="text-sm text-body">{t("what", { count: files.length, repo, base })}</p>
        <ul className="max-h-32 overflow-y-auto font-mono text-xs text-muted" dir="ltr">
          {files.map((f) => <li key={f.path} className="break-all">{f.path}</li>)}
        </ul>
        {field("branch", t("branch"))}
        {field("title", t("name"))}
        <label className="block space-y-1 text-xs text-muted">
          {t("body")}
          <textarea rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className="field-box w-full px-3 py-2" />
        </label>
        {state === "failed" && <p role="alert" className="text-sm text-danger">{t("failed")}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={state === "busy" || !form.branch.trim() || !form.title.trim() || form.branch.trim() === base} data-testid="coding-pull-send" className="btn-outline font-semibold">
            {state === "busy" ? <ThinkingIndicator size="sm" /> : <GitPullRequest className="h-4 w-4" aria-hidden="true" />}
            {t("send")}
          </button>
          <button type="button" onClick={onClose} className="btn-quiet ms-auto">{t("cancel")}</button>
        </div>
      </form>
    </div>
  );
}

type Status = { state: string; checks: { name: string; status: string; conclusion: string | null }[] };

/** The pull request that is open: what GitHub's own checks say, the way to it, and the merge with its question. */
export function PullRequestCard({ pull, onMerged }: { pull: OpenPull; onMerged: () => void }) {
  const t = useTranslations("coding.stage.pull");
  const [status, setStatus] = useState<Status | null>(null);
  const [asking, setAsking] = useState<"no" | "yes" | "busy" | "failed">("no");
  useEffect(() => {
    let live = true;
    const look = () =>
      fetch(`/api/github/pr-status?repo=${encodeURIComponent(pull.repo)}&pr=${pull.number}`)
        .then((r) => r.json())
        .then((d: { ok?: boolean; state?: string; checks?: Status["checks"] }) => { if (live && d?.ok) setStatus({ state: d.state ?? "open", checks: d.checks ?? [] }); })
        .catch(() => {});
    void look();
    const every = setInterval(look, 15_000);
    return () => { live = false; clearInterval(every); };
  }, [pull.repo, pull.number]);
  async function merge() {
    setAsking("busy");
    const res = await fetch("/api/github/merge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repo: pull.repo, pr: pull.number }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!data?.ok) return setAsking("failed");
    setAsking("no");
    setStatus((s) => ({ state: "closed", checks: s?.checks ?? [] }));
    onMerged();
  }
  const checks = status?.checks ?? [];
  const failed = checks.some((c) => c.conclusion === "failure");
  const passed = checks.length > 0 && checks.every((c) => c.conclusion === "success" || c.conclusion === "skipped" || c.conclusion === "neutral");
  return (
    <section data-testid="coding-pull-card" className="code-panel flex flex-wrap items-center gap-3 p-4 text-sm">
      <GitPullRequest className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <span className="text-foreground">{t("opened", { number: pull.number })}</span>
      {status?.state === "closed" ? (
        <span className="text-muted">{t("closed")}</span>
      ) : checks.length > 0 ? (
        <span className={`inline-flex items-center gap-1 text-xs ${failed ? "text-danger" : passed ? "text-success" : "text-muted"}`}>
          {failed ? <X className="h-3.5 w-3.5" aria-hidden="true" /> : passed ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
          {failed ? t("checksFailed") : passed ? t("checksPassed") : t("checksRunning")}
        </span>
      ) : null}
      <a href={pull.url} target="_blank" rel="noopener noreferrer" className={OPTION}>
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        {t("view")}
      </a>
      {status?.state === "open" &&
        (asking === "no" || asking === "failed" ? (
          <button type="button" onClick={() => setAsking("yes")} className={OPTION} data-testid="coding-merge">
            <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
            {t("merge")}
          </button>
        ) : (
          <span className="flex flex-wrap items-center gap-2 text-xs text-warning" data-testid="coding-merge-sure">
            {t("mergeSure")}
            <button type="button" disabled={asking === "busy"} onClick={() => void merge()} className={OPTION} data-testid="coding-merge-yes">{t("mergeYes")}</button>
            <button type="button" disabled={asking === "busy"} onClick={() => setAsking("no")} className={OPTION}>{t("cancel")}</button>
          </span>
        ))}
      {asking === "failed" && <p role="alert" className="w-full text-xs text-danger">{t("mergeFailed")}</p>}
    </section>
  );
}
