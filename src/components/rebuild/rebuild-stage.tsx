"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Check, CheckCircle2, Download, Globe, Hammer, History, LayoutList, Pencil, Plus, ShieldCheck, Undo2, Wrench } from "lucide-react";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { useCostEstimate } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { FieldCost } from "@/components/shell/editor-shell-context";
import { MoreMenu } from "@/components/shell/more-menu";
import { PublicAddress } from "@/components/shell/public-address";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ChosenBox, ToolShell, type ShellTurn } from "@/components/shell/tool-shell";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useTryOut } from "@/components/rebuild/use-try-out";
import { readDefinition } from "@/lib/apps/app-plan";
import { publishedAppUrl, suggestSubdomain, validateSubdomain } from "@/lib/publishing/subdomain";
import { addWords, inPhases, pending, type RebuildFunction } from "@/lib/rebuild/functions";
import { MAX_FEATURE_CHARS, featuresMessage } from "@/lib/rebuild/rebuild-features";
import { APP_SANDBOX, sealApp } from "@/lib/rebuild/rebuild-html";
import { REBUILD_BOX_KINDS, boxMessage, buildMessage, changeMessage, planMessage, planText, readPlan, type RebuildBoxKind } from "@/lib/rebuild/rebuild-plan";
import type { RebuildRow } from "@/lib/rebuild/rows";
import { fixWords } from "@/lib/rebuild/try-out";
import { WorkController, stopWork } from "@/lib/work/client";

type Draft = { description: string; host: string | null; list: { label: string; note: string; on: boolean }[] };
type Doing = "features" | "plan" | "appLogic" | "box" | "build" | "add" | "change" | "restore" | "publish";
type Chosen = { what: "function"; i: number } | { what: "box"; kind: RebuildBoxKind } | { what: "address" } | null;
/** What a whole app of this size is about, before there is one to measure: only for the price of the second phase. */
const USUAL_PLAN = 2_200, USUAL_APP = 24_000;

/**
 * REBUILD ON THE SCREEN THE OWNER APPROVED (docs/design/approved/07-Rebuild.png), behind the
 * switch "rebuild-stage": what such apps do as cards that are ticked, in phases with their
 * price; one «Approve plan», and the first phase is planned, made and tried by itself
 * (lib/rebuild/try-out.ts) before it is shown; the second adds to it, and what was left for
 * later is one press away. The requests are the ones of before (api/rebuild).
 */
export function RebuildStage({ initialProjects, initialOpenId = null, systemChars, appSystemChars, publishedAppBase = null }: { initialProjects: RebuildRow[]; initialOpenId?: string | null; systemChars: number; appSystemChars: number; publishedAppBase?: string | null }) {
  const t = useTranslations("dashboard.rebuild"), ts = useTranslations("dashboard.rebuild.stage"), tNames = useTranslations("dashboard.tools.names"), tCredits = useTranslations("credits"), tShell = useTranslations("dashboard.toolShell");
  const locale = useLocale(), { refresh } = useCredits();
  const composer = useRef<ChatComposerHandle>(null), abort = useRef<AbortController | null>(null);
  const [projects, setProjects] = useState(initialProjects);
  const [openId, setOpenId] = useState<string | null>(initialProjects.some((p) => p.id === initialOpenId) ? initialOpenId : null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [chosen, setChosen] = useState<Chosen>(null);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [length, setLength] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [view, setView] = useState<"app" | "plan">("app");
  const [publishing, setPublishing] = useState(false);

  const boxNames: Record<RebuildBoxKind, string> = { screens: t("boxes.screens"), data: t("boxes.data"), actions: t("boxes.actions"), look: t("boxes.look") };
  const say = (role: "user" | "tool", text: string) => setTurns((all) => [...all, { id: `${role}${all.length}`, role, text }]);
  const open = projects.find((p) => p.id === openId) ?? null, plan = open ? readPlan(open.plan) : null, built = Boolean(open?.html);
  const fns: RebuildFunction[] = plan?.functions ?? (draft ? inPhases(draft.list) : []);
  const definition = open?.has_app_phase ? readDefinition(open.app_definition) : null;
  const versions = (Array.isArray(open?.versions) ? open.versions : []) as { at: string; note: string }[];
  const tried = useTryOut(open?.html ? { key: `${open.id}:${open.updated_at}:${open.html.length}`, html: open.html } : null);
  const base = publishedAppBase ?? (typeof window !== "undefined" ? window.location.origin : "");
  const [address, setAddress] = useState<string | null>(null);
  const wanted = open ? (address ?? open.subdomain ?? suggestSubdomain(open.title)) : "";

  // -- what each press costs, from what it will send --
  const words = "x".repeat(length);
  const first = useCostEstimate("rebuildFeatures", { inputChars: systemChars + featuresMessage(words, locale).length });
  const planned = useCostEstimate("rebuildPlan", { inputChars: systemChars + planMessage(draft?.description ?? "", locale, undefined, fns.map((f) => f.label)).length });
  const logic = useCostEstimate("rebuildAppLogic", { inputChars: appSystemChars + (plan ? planText(plan).length : USUAL_PLAN) });
  const made = useCostEstimate("rebuildBuild", { inputChars: systemChars + (plan ? buildMessage(plan, locale, open?.reference?.rendered, definition).length : USUAL_PLAN * 3) });
  const added = useCostEstimate("rebuildChange", { inputChars: systemChars + changeMessage(open?.html ?? "x".repeat(USUAL_APP), addWords(fns, pending(fns, 2)), locale).length });
  const changed = useCostEstimate("rebuildChange", { inputChars: systemChars + changeMessage(open?.html ?? "", words, locale).length });
  const boxed = useCostEstimate("rebuildBoxEdit", { inputChars: plan && chosen?.what === "box" ? systemChars + boxMessage(plan, chosen.kind, words, locale).length : 0 });
  const firstPhase = (draft ? planned.credits : 0) + (definition || !(draft || open?.has_app_phase) ? 0 : logic.credits) + made.credits;
  const about = (n: number) => tCredits("estimate.approx", { count: n });

  function refusal(data: { code?: unknown; reason?: unknown; limit?: unknown } | null): string {
    switch (String(data?.code ?? "")) {
      case "reference_failed":
        switch (String(data?.reason ?? "")) {
          case "not_https": return t("errors.reference.notHttps");
          case "blocked_host": return t("errors.reference.blocked");
          case "unreachable": case "timeout": case "too_many_redirects": case "http_error": return t("errors.reference.unreachable");
          case "not_html": return t("errors.reference.notHtml");
          case "too_large": return t("errors.reference.tooLarge");
          default: return t("errors.reference.invalid");
        }
      case "insufficient_credits": return t("errors.insufficient");
      case "ai_unavailable": case "not_configured": return t("errors.unavailable");
      case "unusable": return t("errors.unusable");
      case "rate_limited": return t("errors.rateLimited");
      case "limit_reached": return t("errors.limit", { limit: Number(data?.limit ?? 1) });
      case "too_long": return t("errors.tooLong");
      case "stopped": return t("errors.stopped");
      case "taken": return t("publish.taken");
      case "invalid_subdomain": return t("publish.invalid");
      case "not_built": return t("publish.notBuilt");
      default: return t("errors.failed");
    }
  }
  async function post(url: string, body: Record<string, unknown>, what: Doing): Promise<Record<string, unknown> | null> {
    const controller = new WorkController();
    abort.current = controller;
    setDoing(what);
    try {
      const res = await fetch(url, { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), body: JSON.stringify({ ...body, locale }), signal: controller.signal });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      void refresh();
      if (!res.ok || !data?.ok) { say("tool", refusal(data)); return null; }
      return data;
    } catch {
      say("tool", controller.signal.aborted ? t("errors.stopped") : t("errors.failed"));
      return null;
    } finally {
      abort.current = null;
      setDoing(null);
    }
  }
  async function act(id: string, body: Record<string, unknown>, what: Doing): Promise<RebuildRow | null> {
    const data = await post(`/api/rebuild/${id}`, body, what), project = (data?.project ?? null) as RebuildRow | null;
    if (project) setProjects((all) => [project, ...all.filter((p) => p.id !== project.id)]);
    return project;
  }

  async function describe(text: string) {
    const data = await post("/api/rebuild/features", { description: text }, "features");
    if (!data) return;
    const labels = (data.features ?? []) as string[], notes = (data.notes ?? []) as string[], host = (data.reference as { host?: string } | null)?.host ?? null;
    setDraft({ description: text, host, list: labels.map((label, i) => ({ label, note: notes[i] ?? "", on: true })) });
    say("tool", `${ts("found", { count: labels.length })}${host ? ` ${t("referenceRead", { host })}` : ""}`);
  }
  /** Approved: the first phase goes to its end, each step charged as it is made, and stops where one fails. */
  async function approve(planOnly = false) {
    if (!draft) return;
    const data = await post("/api/rebuild", { description: draft.description, functions: inPhases(draft.list) }, "plan"), project = (data?.project ?? null) as RebuildRow | null;
    if (!project) return;
    setProjects((all) => [project, ...all.filter((p) => p.id !== project.id)]);
    setOpenId(project.id);
    setDraft(null);
    setChosen(null);
    if (planOnly) { setView("plan"); say("tool", t("planned", { title: project.title })); return; }
    await makeFirst(project);
  }
  async function makeFirst(project: RebuildRow) {
    let at: RebuildRow | null = project;
    if (at.has_app_phase && !readDefinition(at.app_definition)) at = await act(at.id, { action: "appLogic" }, "appLogic");
    if (at) at = await act(at.id, { action: "build" }, "build");
    if (!at) return;
    setChosen(null);
    setView("app");
    say("tool", t("built"));
  }
  async function add(which: number[]) {
    if (!open || which.length === 0) return;
    if (await act(open.id, { action: "change", functions: which }, "add")) { setView("app"); say("tool", ts("added", { names: which.map((i) => fns[i].label).join(", ") })); }
  }
  async function change(text: string) {
    if (open && (await act(open.id, { action: "change", instruction: text }, "change"))) say("tool", t("changed"));
  }
  async function back(version: number) {
    if (open && (await act(open.id, { action: "restore", version }, "restore"))) say("tool", version === 1 ? t("undone") : t("restored", { n: versions.length - version }));
  }
  async function turnAddress(on: boolean) {
    if (!open) return;
    const check = validateSubdomain(wanted);
    if (on && !check.ok) { setPublishing(false); say("tool", t("publish.invalid")); return; }
    const project = await act(open.id, on && check.ok ? { action: "publish", subdomain: check.subdomain } : { action: "unpublish" }, "publish");
    if (!project) { setPublishing(false); return; }
    setAddress(null);
    say("tool", project.is_active && project.subdomain ? t("publish.done", { url: publishedAppUrl(project.subdomain, base) }) : t("publish.offline"));
  }

  async function send(text: string) {
    say("user", text);
    if (chosen?.what === "address") { setAddress(text.trim().toLowerCase()); setChosen(null); setPublishing(true); return; }
    if (draft) {
      const label = text.replace(/\s+/g, " ").trim().slice(0, MAX_FEATURE_CHARS), i = chosen?.what === "function" ? chosen.i : -1;
      setDraft({ ...draft, list: i >= 0 ? draft.list.map((f, n) => (n === i ? { ...f, label, note: "", on: true } : f)) : [...draft.list, { label, note: "", on: true }] });
      setChosen(null);
      say("tool", i >= 0 ? t("features.changed") : ts("addedToPlan"));
      return;
    }
    if (!open) return describe(text);
    if (built) return change(text);
    if (chosen?.what !== "box") { say("tool", ts("pickBox")); return; }
    if (await act(open.id, { action: "box", kind: chosen.kind, instruction: text }, "box")) { say("tool", t("boxChanged", { box: boxNames[chosen.kind] })); setChosen(null); }
  }
  async function remove(id: string) {
    const res = await fetch(`/api/rebuild/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return;
    setProjects((all) => all.filter((p) => p.id !== id));
    if (openId === id) setOpenId(null);
  }
  const clear = () => { setOpenId(null); setDraft(null); setChosen(null); setAddress(null); setTurns([]); setView("app"); };
  const pick = (next: Chosen) => { setChosen(next); composer.current?.focus(); };

  const busy = doing !== null;
  const DOING: Record<Doing, string> = { features: ts("doing.features"), plan: ts("doing.plan"), appLogic: ts("doing.appLogic"), box: ts("doing.change"), build: ts("doing.build"), add: ts("doing.add"), change: ts("doing.change"), restore: ts("doing.change"), publish: ts("doing.publish") };
  const working = doing ? <p role="status" data-testid="rebuild-working" className="flex items-center justify-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{DOING[doing]}</p> : null;

  const original = <p className="rebuild-note" data-testid="rebuild-original"><ShieldCheck className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />{ts("original")}</p>;
  const names = (phase: 0 | 1 | 2) => fns.filter((f) => f.phase === phase && !(phase === 2 && f.done && built)).map((f) => f.label).join(", ");
  const phases = (
    <section aria-label={t("phases.heading")}>
      <h2 className="pb-3 text-[13px] text-muted">{t("phases.heading")}</h2>
      <ol className="grid gap-3 sm:grid-cols-3" data-testid="rebuild-phases">
        {([1, 2, 0] as const).filter((n) => names(n)).map((n, i) => {
          const waits = n === 2 ? pending(fns, 2) : [];
          return (
            <li key={n} className={`rebuild-card flex-col gap-1 ${n === 0 ? "rebuild-later" : ""}`} data-testid="rebuild-phase" data-phase={n}>
              <span className="text-[13px] text-muted">{ts("phase", { n: i + 1 })}</span>
              <span dir="auto" className="text-[15px] font-medium leading-snug text-foreground">{names(n)}</span>
              <span className="text-[13px] text-muted">{n === 0 ? ts("later") : n === 1 && built ? ts("made") : about(n === 1 ? firstPhase : added.credits)}</span>
              {built && waits.length > 0 && <button type="button" disabled={busy} onClick={() => void add(waits)} data-testid="rebuild-add-phase" className="btn-outline mt-2 w-fit"><Plus className="h-4 w-4" aria-hidden="true" />{ts("addThem")}</button>}
            </li>
          );
        })}
      </ol>
      <p className="pt-3 text-[13px] text-muted">{ts("tries")}</p>
    </section>
  );

  const functionsOfDraft = draft && (
    <section aria-label={ts("functions")}>
      <h2 className="pb-3 text-[13px] text-muted">{ts("functions")}</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="rebuild-features">
        {draft.list.map((f, i) => (
          <li key={`${i}${f.label}`} className={`rebuild-card ${f.on ? "" : "rebuild-later"} ${chosen?.what === "function" && chosen.i === i ? "rebuild-picked" : ""}`} data-testid="rebuild-feature" data-on={f.on}>
            <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
              <input type="checkbox" checked={f.on} disabled={busy} onChange={(e) => setDraft({ ...draft, list: draft.list.map((x, n) => (n === i ? { ...x, on: e.target.checked } : x)) })} className="rebuild-tick" />
              <span className="min-w-0"><span dir="auto" className="block text-[15px] font-medium leading-snug text-foreground">{f.label}</span><span dir="auto" className="block pt-0.5 text-[13px] text-muted">{f.on ? f.note : ts("later")}</span></span>
            </label>
            <button type="button" disabled={busy} onClick={() => pick({ what: "function", i })} aria-label={`${t("features.edit")}: ${f.label}`} title={t("features.edit")} data-testid="rebuild-feature-edit" className="project-tool -me-2 -mt-2"><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
    </section>
  );
  const boxes = plan && (
    <section aria-label={ts("details")}>
      <h2 className="pb-3 text-[13px] text-muted">{built ? ts("details") : t("boxHint")}</h2>
      <ol className="grid gap-3 sm:grid-cols-2" data-testid="rebuild-plan">
        {REBUILD_BOX_KINDS.map((kind) => (
          <li key={kind}>
            <button type="button" disabled={busy || built} aria-pressed={chosen?.what === "box" && chosen.kind === kind} onClick={() => pick(chosen?.what === "box" && chosen.kind === kind ? null : { what: "box", kind })} data-testid="rebuild-box" className="rebuild-card h-full w-full flex-col gap-1 text-start aria-pressed:border-foreground">
              <span className="text-[15px] font-medium text-foreground">{boxNames[kind]}</span>
              <span dir="auto" className="whitespace-pre-wrap text-[13px] leading-relaxed text-muted">{plan.boxes.find((b) => b.kind === kind)?.text}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );

  const verdict = tried.state === "done" ? tried.verdict : null;
  const status = draft ? ts("planTag", { on: draft.list.filter((f) => f.on).length, total: draft.list.length }) : !open ? null : !built ? ts("onlyPlan") : tried.state === "trying" ? ts("trying") : verdict?.ok ? ts("tested", { buttons: verdict.buttons, forms: verdict.forms }) : null;
  const download = () => { if (open) window.location.assign(`/api/rebuild/${open.id}/download`); };
  const work = draft || (open && plan) ? {
    title: draft ? ts("heading") : open!.title,
    status,
    actions: draft ? (
      <button type="button" disabled={busy || fns.every((f) => f.phase !== 1)} onClick={() => void approve(true)} data-testid="rebuild-plan-only" className="btn-outline"><LayoutList className="h-4 w-4" aria-hidden="true" /><span className="max-sm:sr-only">{ts("planOnly")}</span></button>
    ) : built ? (
      <MoreMenu label={tShell("editor.more")} backLabel={tShell("editor.more")} testId="rebuild-more" items={[
        ...(versions.length > 1 ? [{ id: "undo", label: t("undo"), icon: <Undo2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => void back(1), disabled: busy, testId: "rebuild-undo" }] : []),
        ...(versions.length > 1 ? [{ id: "versions", label: t("versions", { count: versions.length }), icon: <History className="h-4 w-4" aria-hidden="true" />, testId: "rebuild-versions", panel: (
          <ul className="max-h-[50vh] min-w-[260px] overflow-y-auto">
            {versions.map((v, i) => <li key={`${v.at}${i}`}><button type="button" role="menuitem" disabled={busy || i === 0} onClick={() => void back(i)} data-testid="rebuild-restore" className="flex min-h-[44px] w-full items-center gap-2 rounded-item px-3 text-start text-[13px] text-body hover:bg-panel-hover disabled:opacity-50"><span dir="auto" className="min-w-0 flex-1 truncate">{t("version", { n: versions.length - i })} · {v.note === "build" ? t("first") : v.note === "restore" ? t("restoreNote") : v.note}</span>{i === 0 && <Check className="h-3.5 w-3.5" aria-hidden="true" />}</button></li>)}
          </ul>
        ) }] : []),
        { id: "view", label: view === "app" ? ts("details") : t("preview"), icon: <LayoutList className="h-4 w-4" aria-hidden="true" />, onSelect: () => setView((v) => (v === "app" ? "plan" : "app")), testId: "rebuild-view" },
        { id: "download", label: t("download"), icon: <Download className="h-4 w-4" aria-hidden="true" />, onSelect: download, testId: "rebuild-download" },
      ]} />
    ) : undefined,
    primary: draft
      ? { label: busy && doing ? DOING[doing] : t("phases.approve"), icon: <ArrowRight className="h-4 w-4" aria-hidden="true" />, onClick: () => void approve(), disabled: busy || fns.every((f) => f.phase !== 1), busy }
      : built
        ? { label: open!.is_active ? ts("address") : t("publish.button"), icon: <Globe className="h-4 w-4" aria-hidden="true" />, onClick: () => setPublishing(true), disabled: busy }
        : { label: busy && doing ? DOING[doing] : t("build"), icon: <Hammer className="h-4 w-4" aria-hidden="true" />, onClick: () => { if (open) void makeFirst(open); }, disabled: busy, busy },
    body: (
      <div className="mx-auto flex w-full max-w-[1000px] flex-1 flex-col gap-7" data-testid="rebuild-stage">
        {working}
        {draft ? <>{original}{functionsOfDraft}{phases}</> : built && view === "app" ? (
          <>
            <iframe title={t("preview")} data-testid="rebuild-frame" srcDoc={sealApp(open!.html!)} sandbox={APP_SANDBOX} className={`min-h-[62vh] w-full flex-1 rounded-card bg-paper transition-opacity duration-150 ${busy ? "opacity-50" : ""}`} />
            {verdict && !verdict.ok && (
              <div role="status" data-testid="rebuild-trouble" className="flex flex-wrap items-center gap-3 rounded-card bg-panel p-4 text-sm text-foreground">
                <span className="min-w-0 flex-1">{verdict.hung ? ts("hung") : verdict.blank ? ts("blank") : ts("broke")}{verdict.errors[0] && <code dir="ltr" className="mt-1 block break-words text-xs text-muted">{verdict.errors[0]}</code>}</span>
                <button type="button" disabled={busy} onClick={() => void change(fixWords(verdict))} data-testid="rebuild-fix" className="btn-outline"><Wrench className="h-4 w-4" aria-hidden="true" />{ts("fix")} · {about(changed.credits)}</button>
              </div>
            )}
            {verdict?.ok && <p className="flex items-center gap-2 text-[13px] text-muted lg:hidden" data-testid="rebuild-tested"><CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />{ts("tested", { buttons: verdict.buttons, forms: verdict.forms })}</p>}
            {fns.length > 0 && phases}
            {fns.some((f) => f.phase === 0) && (
              <ul className="flex flex-wrap gap-2" data-testid="rebuild-laters">{fns.map((f, i) => f.phase === 0 && <li key={f.label}><button type="button" disabled={busy} onClick={() => void add([i])} data-testid="rebuild-add-one" className="editor-pill gap-1.5"><Plus className="h-3.5 w-3.5" aria-hidden="true" />{f.label}</button></li>)}</ul>
            )}
            <p className="text-[13px] text-muted">{t("sealed")}</p>
          </>
        ) : <>{original}{boxes}{fns.length > 0 && phases}</>}
      </div>
    ),
  } : null;

  const url = open?.is_active && open.subdomain ? publishedAppUrl(open.subdomain, base) : null;
  const price = draft ? null : !open ? first.credits : built ? changed.credits : chosen?.what === "box" ? boxed.credits : null;
  return (
    <>
      <ToolShell
        ref={composer}
        name={tNames("rebuild")}
        turns={turns}
        working={!work ? working : null}
        placeholder={chosen?.what === "address" ? t("publish.editPlaceholder") : draft ? (chosen?.what === "function" ? t("features.editPlaceholder") : ts("field")) : !open ? t("placeholder") : built ? t("placeholderChange") : t("placeholderBox")}
        sending={busy}
        onSend={(text) => void send(text)}
        onStop={() => stopWork(abort.current)}
        onLengthChange={setLength}
        empty={{ heading: t("empty.heading"), examples: [{ key: "booking", label: t("empty.examples.booking") }, { key: "habits", label: t("empty.examples.habits") }, { key: "invoices", label: t("empty.examples.invoices") }] }}
        footer={
          <>
            {chosen && <ChosenBox label={chosen.what === "function" ? (draft?.list[chosen.i]?.label ?? "") : chosen.what === "box" ? boxNames[chosen.kind] : publishedAppUrl(wanted, base)} onClear={() => setChosen(null)} />}
            {draft && !busy ? <FieldCost text={ts("free")}><span className="text-xs text-muted">{ts("free")}</span></FieldCost> : price !== null && length > 0 && !busy && chosen?.what !== "address" ? <FieldCost text={about(price)}><span className="text-xs text-muted">{about(price)}</span></FieldCost> : null}
          </>
        }
        history={{
          open: historyOpen,
          onToggle: () => setHistoryOpen((v) => !v),
          onNew: clear,
          newLabel: t("new"),
          column: <ShellHistoryColumn rows={projects.map((p) => ({ id: p.id, title: p.title }))} activeId={openId} onOpen={(id) => { clear(); setOpenId(id); if (window.innerWidth < 768) setHistoryOpen(false); }} onDelete={remove} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
        }}
        work={work}
        onCloseWork={clear}
      />
      {publishing && open && (
        <PublicAddress title={t("publish.summary")} what={url ? ts("isLive") : ts("willBe", { url: publishedAppUrl(wanted, base) })} url={url} busy={doing === "publish"} onTurn={(on) => void turnAddress(on)} onClose={() => setPublishing(false)} extra={url ? null : <button type="button" onClick={() => { setPublishing(false); pick({ what: "address" }); }} data-testid="rebuild-address" className="w-fit text-[13px] text-body underline underline-offset-4 hover:text-foreground">{t("publish.edit")}</button>} />
      )}
    </>
  );
}
