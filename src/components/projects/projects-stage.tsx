"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Check, CheckCheck, Link2Off, MessageCircle, Pencil, Plus, RotateCcw, Share2, Trash2, Wand2, X } from "lucide-react";
import { KIND_ICON } from "@/components/my-stuff/kind-icon";
import { StuffPreview } from "@/components/my-stuff/stuff-preview";
import { useMadeWith } from "@/components/my-stuff/made-with";
import { ProjectFlowField } from "@/components/projects/project-flow-field";
import type { ProjectDetailData, ProjectRow } from "@/components/projects/projects-shell";
import { MoreMenu } from "@/components/shell/more-menu";
import { useToast } from "@/components/toast/toast-context";
import { CopyButton } from "@/components/ui/copy-button";
import type { FlowAvailability, FlowRow } from "@/lib/flows/plan";
import type { FlowPrices } from "@/lib/flows/flow-pricing";
import type { Shown } from "@/lib/my-stuff/preview";
import { isMyStuffKind, sourceForKind, type MyStuffKind } from "@/lib/my-stuff/sources";
import { dayWord } from "@/lib/my-stuff/when";
import { MAX_GOAL_CHARS, MAX_NAME_CHARS, isHexColour, type ProjectMemberView } from "@/lib/projects/project";
import { cardsOf, factsOf, notesWith, type Card } from "@/lib/projects/stage";

const LATELY = 6;
/** Where a thing opens; a thing that is not in My Stuff opens in its own tool where that reads an address. */
function whereOf(m: ProjectMemberView): string | null {
  if (isMyStuffKind(m.kind)) return sourceForKind(m.kind)?.hrefFor(m.id) ?? null;
  return m.table === "automation_flows" ? `/dashboard/automation?flow=${encodeURIComponent(m.id)}` : m.table === "user_agents" ? `/dashboard/agents?agent=${encodeURIComponent(m.id)}` : null;
}

/**
 * PROJECTS ON THE SCREEN THE OWNER APPROVED (docs/design/approved/24-Projects.png), behind
 * the switch "projects-stage": the projects on the left, the open one beside them — its
 * goal, what is in it, what Ionexa knows about it, what was made lately — and under it the
 * field that makes things into it or asks about it. Every request is the one that was there
 * before (api/projects, api/flows); this is where they are pressed.
 */
export function ProjectsStage({ projects, selectedId, detail, initialGoal, flows, flowPrices, flowAvailable, defaultFlowColour }: {
  projects: (ProjectRow & { /** When something was last put in it. */ lastAt: string })[];
  selectedId: string | null;
  detail: ProjectDetailData | null;
  initialGoal?: string;
  flows: FlowRow[];
  flowPrices: FlowPrices | null;
  flowAvailable: FlowAvailability | null;
  defaultFlowColour: string | null;
}) {
  const t = useTranslations("projects"), ts = useTranslations("projects.stage");
  const locale = useLocale();
  const [making, setMaking] = useState(Boolean(initialGoal) || projects.length === 0);
  const openIsHere = Boolean(selectedId) || making;
  useEffect(() => { if (selectedId) setMaking(false); }, [selectedId]);
  return (
    <div className="flex h-full flex-col overflow-hidden" data-testid="projects-stage">
      <header className={`stuff-bar ${openIsHere ? "max-lg:hidden" : ""}`}>
        <h1 className="min-w-0 truncate text-[15px] font-semibold text-foreground">{t("title")}</h1>
        <button type="button" onClick={() => setMaking(true)} data-testid="project-new" className="btn-outline ms-auto"><Plus className="h-4 w-4" aria-hidden="true" />{ts("new")}</button>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label={t("list.title")} className={`w-full shrink-0 overflow-y-auto p-3 lg:block lg:w-[280px] ${openIsHere ? "hidden" : ""} project-list`} data-testid="project-list">
          {projects.length === 0 ? <p className="p-3 text-sm text-muted">{t("list.empty")}</p> : (
            <ul className="flex flex-col gap-1">
              {projects.map((p) => (
                <li key={p.id}>
                  <Link href={`/dashboard/projects?id=${encodeURIComponent(p.id)}`} aria-current={p.id === selectedId && !making ? "true" : undefined} data-testid="project-row" className="block rounded-card px-3 py-2.5 transition-colors duration-150 hover:bg-panel-hover aria-[current]:bg-panel">
                    <span dir="auto" className="block break-words text-[15px] font-medium text-foreground">{p.name}</span>
                    <span className="block text-[13px] text-muted" suppressHydrationWarning>{[t("list.members", { count: p.memberCount }), dayWord(p.lastAt, locale), p.status === "active" ? "" : t(`status.${p.status}`)].filter(Boolean).join(" · ")}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <section aria-label={detail?.header.name ?? t("title")} className={`min-w-0 flex-1 ${openIsHere ? "flex" : "hidden lg:flex"} flex-col overflow-hidden`}>
          {making ? <NewProject goal={initialGoal ?? ""} onClose={projects.length > 0 ? () => setMaking(false) : null} />
            : detail ? <OpenProject key={detail.header.id} detail={detail} flows={flows} prices={flowPrices} available={flowAvailable} colour={defaultFlowColour} />
              : <p className="m-auto px-6 text-center text-sm text-muted" data-testid="project-pick">{t("selectPrompt")}</p>}
        </section>
      </div>
    </div>
  );
}

function NewProject({ goal: given, onClose }: { goal: string; onClose: (() => void) | null }) {
  const t = useTranslations("projects"), ts = useTranslations("projects.stage");
  const router = useRouter(), { addToast } = useToast();
  const [name, setName] = useState(""), [goal, setGoal] = useState(given), [busy, setBusy] = useState(false);
  async function create() {
    if (!name.trim() || busy) return;
    setBusy(true);
    const data = (await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, goal }) }).then((r) => r.json()).catch(() => null)) as { ok?: boolean; error?: string; limit?: number; project?: { id?: string } } | null;
    setBusy(false);
    if (!data?.ok || !data.project?.id) { addToast(data?.error === "project_limit_reached" ? t("errors.limitReached", { limit: Number(data.limit ?? 0) }) : data?.error === "too_short" ? t("errors.tooShort") : t("errors.failed"), "error"); return; }
    router.push(`/dashboard/projects?id=${encodeURIComponent(data.project.id)}`);
    router.refresh();
  }
  return (
    <form className="m-auto flex w-full max-w-md flex-col gap-4 p-5" data-testid="project-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <h2 className="text-xl font-semibold text-foreground">{ts("new")}</h2>
      <label className="flex flex-col gap-1.5 text-[13px] text-muted">{t("form.name")}<input value={name} onChange={(e) => setName(e.target.value.slice(0, MAX_NAME_CHARS))} placeholder={t("form.namePlaceholder")} data-testid="project-form-name" autoFocus className="stuff-input" /></label>
      <label className="flex flex-col gap-1.5 text-[13px] text-muted">{t("form.goal")}<textarea rows={3} value={goal} onChange={(e) => setGoal(e.target.value.slice(0, MAX_GOAL_CHARS))} placeholder={t("form.goalPlaceholder")} data-testid="project-form-goal" className="stuff-input resize-y" /></label>
      <div className="flex justify-end gap-2">
        {onClose && <button type="button" onClick={onClose} data-testid="project-form-close" className="btn-outline">{ts("leave")}</button>}
        <button type="submit" disabled={!name.trim() || busy} data-testid="project-form-create" className="inline-flex min-h-[44px] items-center rounded-card bg-button px-4 text-sm font-semibold text-button-ink transition-opacity duration-150 hover:opacity-90 disabled:opacity-40">{t("form.create")}</button>
      </div>
    </form>
  );
}

function OpenProject({ detail, flows, prices, available, colour }: { detail: ProjectDetailData; flows: FlowRow[]; prices: FlowPrices | null; available: FlowAvailability | null; colour: string | null }) {
  const t = useTranslations("projects"), ts = useTranslations("projects.stage"), tStuff = useTranslations("dashboard.myStuff"), tNames = useTranslations("dashboard.tools.names"), tKey = useTranslations();
  const locale = useLocale(), router = useRouter(), { addToast } = useToast(), madeWith = useMadeWith();
  const { header, members } = detail;
  const [name, setName] = useState(header.name), [goal, setGoal] = useState(header.goal ?? ""), [notes, setNotes] = useState(header.notes ?? "");
  const [editing, setEditing] = useState<{ at: number; text: string } | null>(null), [fresh, setFresh] = useState("");
  const [share, setShare] = useState(header.shareUrl), [sharing, setSharing] = useState(false), [picked, setPicked] = useState<Card | null>(null), [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const facts = factsOf(notes), cards = cardsOf(members), failed = () => addToast(t("errors.failed"), "error");
  const shown = picked ? (cards.find((c) => c.card === picked)?.members ?? []) : members.slice(0, LATELY);

  const call = async (path: string, method: "PATCH" | "POST" | "DELETE", body?: unknown): Promise<Record<string, unknown> | null> => {
    const data = (await fetch(path, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as Record<string, unknown> | null;
    if (!data) failed();
    return data;
  };
  const at = `/api/projects/${encodeURIComponent(header.id)}`;
  async function keep(field: "name" | "goal", value: string, was: string, back: (v: string) => void) {
    if (value === was) return;
    if (!(await call(at, "PATCH", { [field]: value }))) back(was); else router.refresh();
  }
  async function keepFact(i: number, text: string) {
    const next = notesWith(facts, i, text);
    setEditing(null);
    if (next === null) { addToast(ts("tooMuch"), "error"); return; }
    if (next === facts.join("\n")) return;
    const was = notes;
    setNotes(next);
    if (!(await call(at, "PATCH", { notes: next }))) setNotes(was);
  }
  async function toggleShare(on: boolean) {
    setBusy(true);
    const data = await call(`${at}/share`, on ? "POST" : "DELETE");
    setBusy(false);
    if (data) setShare(on && typeof data.url === "string" ? data.url : null);
  }
  const nameOfCard = (c: Card) => (c === "site" || c === "posts" ? tNames(c) : c === "other" ? t("sections.other") : tStuff(`filters.${c}`));
  const nameOf = (m: ProjectMemberView) => (isMyStuffKind(m.kind) ? madeWith(m.kind) : tKey(m.titleKey));

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[920px] flex-col gap-6 px-4 py-4 sm:px-8 sm:py-6">
          <div className="flex items-start gap-2">
            <Link href="/dashboard/projects" aria-label={t("back")} data-testid="project-back" className="-ms-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:text-foreground lg:hidden"><ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" /></Link>
            <div className="min-w-0 flex-1">
              <input dir="auto" value={name} aria-label={t("form.name")} data-testid="project-name" onChange={(e) => setName(e.target.value.slice(0, MAX_NAME_CHARS))} onBlur={() => (name.trim() ? void keep("name", name.trim(), header.name, setName) : setName(header.name))} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} className="w-full min-w-0 truncate rounded-item bg-transparent text-2xl font-semibold text-foreground outline-none" />
              <p className="text-[13px] text-muted" data-testid="project-facts" suppressHydrationWarning>{[t("list.members", { count: members.length }), ts("updated", { day: dayWord(members[0]?.createdAt ?? header.createdAt, locale).toLocaleLowerCase(locale) }), header.status === "active" ? "" : t(`status.${header.status}`)].filter(Boolean).join(" · ")}</p>
            </div>
            <button type="button" aria-expanded={sharing} onClick={() => setSharing((v) => !v)} data-testid="project-share" className="btn-outline px-3 sm:px-4"><Share2 className="h-4 w-4 sm:hidden" aria-hidden="true" /><span className="max-sm:sr-only">{t("share.heading")}</span></button>
            <MoreMenu label={ts("more")} backLabel={ts("more")} testId="project-more" items={[
              { id: "automate", label: t("automateIt.button"), icon: <Wand2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => router.push(`/dashboard/automation?projectId=${encodeURIComponent(header.id)}${header.goal ? `&said=${encodeURIComponent(header.goal)}` : ""}`), testId: "project-automate" },
              { id: "done", label: header.status === "active" ? ts("finish") : ts("again"), icon: header.status === "active" ? <CheckCheck className="h-4 w-4" aria-hidden="true" /> : <RotateCcw className="h-4 w-4" aria-hidden="true" />, onSelect: () => void call(at, "PATCH", { status: header.status === "active" ? "done" : "active" }).then((ok) => { if (ok) router.refresh(); }), testId: "project-finish" },
              { id: "delete", label: t("delete"), icon: <Trash2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => setSure(true), testId: "project-delete" },
            ]} />
          </div>

          {sharing && (
            <div className="flex flex-col gap-3 rounded-card bg-panel p-4 text-[13px]" data-testid="project-share-panel">
              <p className="text-muted">{t("share.hint")}</p>
              {share ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input readOnly value={share} aria-label={t("share.heading")} data-testid="project-share-url" onFocus={(e) => e.currentTarget.select()} className="stuff-input min-w-0 flex-1" />
                  <CopyButton text={share} data-testid="project-share-copy" />
                  <button type="button" disabled={busy} onClick={() => void toggleShare(false)} data-testid="project-share-stop" className="btn-outline"><Link2Off className="h-4 w-4" aria-hidden="true" />{t("share.revoke")}</button>
                </div>
              ) : <button type="button" disabled={busy} onClick={() => void toggleShare(true)} data-testid="project-share-make" className="btn-outline w-fit">{t("share.create")}</button>}
            </div>
          )}
          {sure && (
            <div role="alertdialog" aria-label={t("delete")} className="flex flex-wrap items-center gap-3 rounded-card bg-panel p-4 text-sm" data-testid="project-sure">
              <p className="min-w-0 flex-1 text-foreground">{t("deleteConfirm")}</p>
              <button type="button" onClick={() => setSure(false)} className="btn-outline">{ts("leave")}</button>
              <button type="button" onClick={() => void call(`/api/projects?id=${encodeURIComponent(header.id)}`, "DELETE").then((ok) => { if (ok) { router.push("/dashboard/projects"); router.refresh(); } })} data-testid="project-delete-yes" className="btn-outline text-danger">{t("delete")}</button>
            </div>
          )}

          <label className="flex items-baseline gap-3 text-[14px]">
            <span className="shrink-0 text-muted">{t("sections.goal")}</span>
            <GrowingText value={goal} label={t("form.goal")} placeholder={t("noGoal")} testId="project-goal" onChange={(v) => setGoal(v.slice(0, MAX_GOAL_CHARS))} onDone={() => void keep("goal", goal.trim(), header.goal ?? "", setGoal)} />
          </label>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5" data-testid="project-cards">
            {cards.map(({ card, members: in_ }) => (
              <button key={card} type="button" aria-pressed={picked === card} disabled={in_.length === 0} onClick={() => setPicked((was) => (was === card ? null : card))} data-testid="project-card" data-card={card} className="project-card">
                <CardPicture member={in_.find((m) => isMyStuffKind(m.kind)) ?? null} />
                <span className="flex items-baseline justify-between gap-2 pt-2.5 text-[14px]"><span className="min-w-0 truncate text-foreground">{nameOfCard(card)}</span><span className="text-muted">{in_.length}</span></span>
              </button>
            ))}
          </div>

          <section aria-label={ts("knows")}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 pb-1.5"><h2 className="text-[14px] font-semibold text-foreground">{ts("knows")}</h2><p className="text-[13px] text-muted">{ts("usedHere")}</p></div>
            <ul data-testid="project-knows">
              {facts.map((fact, i) => (
                <li key={`${i}${fact}`} className="meeting-row gap-1 py-1.5" data-testid="project-fact">
                  {editing?.at === i ? (
                    <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); void keepFact(i, editing.text); }}>
                      <input autoFocus dir="auto" value={editing.text} aria-label={ts("edit")} data-testid="project-fact-field" onChange={(e) => setEditing({ at: i, text: e.target.value })} onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); }} className="stuff-input min-w-0 flex-1" />
                      <button type="submit" aria-label={ts("keep")} title={ts("keep")} data-testid="project-fact-keep" className="project-tool"><Check className="h-4 w-4" aria-hidden="true" /></button>
                    </form>
                  ) : <span dir="auto" className="min-w-0 flex-1 break-words text-[14px] text-body">{fact}</span>}
                  {editing?.at !== i && <button type="button" onClick={() => setEditing({ at: i, text: fact })} aria-label={`${ts("edit")}: ${fact}`} title={ts("edit")} data-testid="project-fact-edit" className="project-tool"><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                  <button type="button" onClick={() => void keepFact(i, "")} aria-label={`${ts("forget")}: ${fact}`} title={ts("forget")} data-testid="project-fact-forget" className="project-tool"><X className="h-4 w-4" aria-hidden="true" /></button>
                </li>
              ))}
              <li className="meeting-row py-1.5">
                <form className="flex min-w-0 flex-1 items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (!fresh.trim()) return; void keepFact(facts.length, fresh); setFresh(""); }}>
                  <input dir="auto" value={fresh} onChange={(e) => setFresh(e.target.value)} placeholder={ts("addFact")} aria-label={ts("addFact")} data-testid="project-fact-new" className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted" />
                  <button type="submit" disabled={!fresh.trim()} aria-label={ts("keep")} title={ts("keep")} data-testid="project-fact-add" className="project-tool disabled:opacity-0"><Plus className="h-4 w-4" aria-hidden="true" /></button>
                </form>
              </li>
            </ul>
          </section>

          <section aria-label={picked ? nameOfCard(picked) : ts("recent")}>
            <h2 className="pb-1.5 text-[14px] font-semibold text-foreground">{picked ? nameOfCard(picked) : ts("recent")}</h2>
            {shown.length === 0 ? <p className="text-[14px] text-muted" data-testid="project-nothing">{ts("nothing")}</p> : (
              <ul data-testid="project-recent">
                {shown.map((m) => {
                  const href = whereOf(m), line = <><span className="text-muted">{nameOf(m)} · </span><span dir="auto">{m.headline || t("untitled")}</span></>;
                  return (
                    <li key={`${m.table}${m.id}`} className="flex min-h-[44px] items-center gap-3 text-[14px] text-body" data-testid="project-thing" data-table={m.table}>
                      <span className="w-20 shrink-0 text-muted sm:w-28" suppressHydrationWarning>{dayWord(m.createdAt, locale)}</span>
                      {href ? <Link href={href} className="min-w-0 flex-1 truncate underline-offset-4 hover:text-foreground hover:underline">{line}</Link> : <span className="min-w-0 flex-1 truncate">{line}</span>}
                      {picked && <button type="button" disabled={busy} onClick={() => { setBusy(true); void call(`${at}/members?table=${encodeURIComponent(m.table)}&id=${encodeURIComponent(m.id)}`, "DELETE").then((ok) => { setBusy(false); if (ok) router.refresh(); }); }} aria-label={`${t("removeMember")}: ${m.headline}`} title={t("removeMember")} data-testid="project-take-out" className="project-tool"><X className="h-4 w-4" aria-hidden="true" /></button>}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
      <div className="mx-auto w-full max-w-[920px] shrink-0 px-4 pb-4 pt-2 sm:px-8 sm:pb-6">
        {prices && available && <ProjectFlowField projectId={header.id} projectName={header.name} goal={header.goal ?? ""} initialFlows={flows} prices={prices} available={available} defaultColour={colour} docked={{ colour: header.primaryColour, onColour: (hex) => { if (isHexColour(hex)) void call(at, "PATCH", { primaryColour: hex }).then((ok) => { if (ok) router.refresh(); }); }, chat: <Link href={`/dashboard/chat?project=${encodeURIComponent(header.id)}`} aria-label={t("startChat")} title={t("startChat")} data-testid="project-chat" className="project-tool"><MessageCircle className="h-4 w-4" aria-hidden="true" /></Link> }} />}
      </div>
    </>
  );
}

/** A goal is a line until it is two: the box is as tall as what is in it. */
function GrowingText({ value, label, placeholder, testId, onChange, onDone }: { value: string; label: string; placeholder: string; testId: string; onChange: (v: string) => void; onDone: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const el = box.current; if (el) { el.style.height = "0"; el.style.height = `${el.scrollHeight}px`; } }, [value]);
  return <textarea ref={box} rows={1} dir="auto" value={value} aria-label={label} placeholder={placeholder} data-testid={testId} onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))} onBlur={onDone} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} className="min-w-0 flex-1 resize-none overflow-hidden bg-transparent text-foreground outline-none placeholder:text-muted" />;
}

/** The newest of a card, drawn as My Stuff draws it; an empty card is an empty frame. */
function CardPicture({ member }: { member: ProjectMemberView | null }) {
  const [shown, setShown] = useState<Shown["preview"]>(null);
  const kind = member?.kind, id = member?.id;
  useEffect(() => {
    setShown(null);
    if (!kind || !id) return;
    const stop = new AbortController();
    fetch(`/api/my-stuff/preview?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`, { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).then((data: Shown | null) => { if (!stop.signal.aborted) setShown(data?.preview ?? null); }).catch(() => undefined);
    return () => stop.abort();
  }, [kind, id]);
  const Icon = kind ? KIND_ICON[kind as MyStuffKind] : null;
  return <span className="project-picture" data-testid="project-picture" data-as={shown?.as ?? "none"} aria-hidden="true">{shown ? <StuffPreview preview={shown} title="" small /> : Icon ? <Icon className="m-auto h-5 w-5 text-muted" /> : null}</span>;
}
