"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, Check, CheckCircle2, Download, Globe, History, Plus, Undo2 } from "lucide-react";
import { AppFace, shown } from "@/components/app-builder/app-face";
import { AppTrial } from "@/components/app-builder/app-trial";
import { AppVisitors } from "@/components/app-builder/app-visitors";
import type { AppRow } from "@/components/app-builder/app-builder-shell";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { useCostEstimate } from "@/components/credits/cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { FieldCost } from "@/components/shell/editor-shell-context";
import { MoreMenu } from "@/components/shell/more-menu";
import { PublicAddress } from "@/components/shell/public-address";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ChosenBox, ToolShell, type ShellTurn } from "@/components/shell/tool-shell";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { memoryData, routeData, type AppData, type AppRow as Entry } from "@/lib/apps/app-data";
import { APP_LOOKS, APP_LOOK_IDS, type AppLook } from "@/lib/apps/app-look";
import { APP_BOX_KINDS, boxInputChars, planInputChars, readDefinition, readSteps, type AppBoxKind, type AppCollection, type AppDefinition, type AppFieldType } from "@/lib/apps/app-plan";
import { publicView } from "@/lib/apps/app-public";
import { recordCells } from "@/lib/apps/app-records";
import type { AppVerdict } from "@/lib/apps/try-app";
import { useOpenRecord } from "@/lib/use-open-record";
import { WorkController, stopWork } from "@/lib/work/client";

type View = "preview" | "data" | "plan";
type Doing = "plan" | "change" | "box" | "approve" | "look" | "restore" | "publish";
/** What the next words are about: one screen, one to add, a box of the plan, or the whole app. */
type About = { what: "screen"; key: string } | { what: "new" } | { what: "box"; kind: AppBoxKind } | null;

/**
 * APPS ON THE SCREEN THE OWNER APPROVED (docs/design/approved/09-Apps.png), behind the
 * switch "apps-stage": the app itself in a phone, pressed and filled in its own colours; its
 * screens on its left, what it keeps and who sees it on its right. It is tried by itself after
 * each writing (lib/apps/try-app.ts). What is written in it stays in the page until the person
 * says «keep», and from then on it is the app's own rows (api/apps/[id]/records).
 */
export function AppStage({ initialApps, initialSlugs, publicOn, systemChars, initialText, initialOpenId }: { initialApps: AppRow[]; initialSlugs: Record<string, string>; publicOn: boolean; systemChars: number; initialText?: string; initialOpenId?: string | null }) {
  const t = useTranslations("dashboard.appBuilder"), ts = useTranslations("dashboard.appBuilder.stage"), tPublic = useTranslations("dashboard.appBuilder.public"), tShell = useTranslations("dashboard.toolShell"), tNames = useTranslations("dashboard.tools.names"), tCredits = useTranslations("credits"), tSteps = useTranslations("aiSteps");
  const locale = useLocale(), { refresh } = useCredits();
  const composer = useRef<ChatComposerHandle>(null), abort = useRef<AbortController | null>(null);
  const [apps, setApps] = useState(initialApps);
  const [slugs, setSlugs] = useState(initialSlugs);
  const [openId, setOpenId] = useState<string | null>(null);
  const [view, setView] = useState<View>("preview");
  const [screenKey, setScreenKey] = useState<string | null>(null);
  const [about, setAbout] = useState<About>(null);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [turns, setTurns] = useState<ShellTurn[]>([]);
  const [length, setLength] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [verdict, setVerdict] = useState<{ key: string; of: AppVerdict } | null>(null);
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const [changes, setChanges] = useState(0);

  const say = (role: "user" | "tool", text: string) => setTurns((all) => [...all, { id: `${role}${all.length}`, role, text }]);
  const open = apps.find((a) => a.id === openId) ?? null, approved = open?.status === "approved", writing = open ? `${open.id}:${open.updated_at}` : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- read again only when the app is written again
  const definition = useMemo(() => (open ? readDefinition(open.definition) : null), [writing]);
  const screens = definition?.screens ?? [], screen = screens.find((s) => s.key === screenKey) ?? screens[0] ?? null;
  const steps = useMemo(() => readSteps(open?.versions), [open?.versions]);
  const visitorsView = definition ? publicView(definition) : null, canPublish = publicOn && Boolean(visitorsView?.screens.length);
  const slug = open ? (slugs[open.id] ?? null) : null, link = slug && typeof window !== "undefined" ? `${window.location.origin}/app/${slug}` : null;
  const tried = verdict && verdict.key === writing ? verdict.of : null;

  // Its rows: this page's memory until the person says «keep», the database from then on.
  const data = useMemo<AppData>(() => (openId && approved ? routeData(`/api/apps/${openId}/records`) : memoryData()), [openId, approved]);
  useEffect(() => {
    if (!definition) return;
    let off = false;
    void (async () => {
      if (approved) {
        const answer = await fetch(`/api/apps/${openId}/records?counts=1`).then((r) => r.json()).catch(() => null);
        if (!off && answer?.ok) setCounts(answer.counts as Record<string, number | null>);
      } else {
        const all = await Promise.all(definition.collections.map(async (c) => [c.key, (await data.list(c))?.length ?? 0] as const));
        if (!off) setCounts(Object.fromEntries(all));
      }
    })();
    return () => { off = true; };
  }, [openId, approved, definition, data, changes]);
  const onVerdict = useCallback((of: AppVerdict) => setVerdict({ key: writing, of }), [writing]);

  // -- what each press costs, from what it will send --
  const first = useCostEstimate("appPlan", { inputChars: planInputChars(systemChars, length) });
  const whole = useCostEstimate("appPlan", { inputChars: definition ? boxInputChars(systemChars, definition, length) : 0 });
  const boxed = useCostEstimate("appBoxEdit", { inputChars: definition ? boxInputChars(systemChars, definition, length) : 0 });
  const price = !definition ? first.credits : about?.what === "box" ? boxed.credits : whole.credits;
  const costs = tCredits("estimate.approx", { count: price });

  const boxNames: Record<AppBoxKind, string> = { data: t("box.data"), screens: t("box.screens"), access: t("box.access"), notifications: t("box.notifications") };
  const typeNames: Record<AppFieldType, string> = { text: t("type.text"), longText: t("type.longText"), number: t("type.number"), date: t("type.date"), time: t("type.time"), choice: t("type.choice"), email: t("type.email"), phone: t("type.phone"), checkbox: t("type.checkbox") };
  const lookNames: Record<AppLook, string> = { warm: ts("look.warm"), sea: ts("look.sea"), forest: ts("look.forest"), rose: ts("look.rose"), night: ts("look.night"), plain: ts("look.plain") };
  const DOING: Record<Doing, string> = { plan: ts("doing.plan"), change: ts("doing.change"), box: ts("doing.change"), approve: ts("doing.moment"), look: ts("doing.moment"), restore: ts("doing.moment"), publish: ts("doing.moment") };

  function refusal(answer: { code?: unknown; limit?: unknown } | null): string {
    switch (String(answer?.code ?? "")) {
      case "empty": return t("errors.empty");
      case "too_long": return t("errors.tooLong", { limit: Number(answer?.limit ?? 0) });
      case "insufficient_credits": return t("errors.insufficient");
      case "rate_limited": return t("errors.rateLimited");
      case "not_included": return t("errors.notIncluded");
      case "not_enabled": case "not_configured": case "ai_unavailable": return t("errors.unavailable");
      case "unusable": return t("errors.unusable");
      case "not_saved": return t("errors.notSaved");
      case "stopped": return tSteps("stopped");
      default: return ts("failed");
    }
  }
  async function act(url: string, method: "POST" | "PATCH", body: Record<string, unknown>, what: Doing): Promise<{ app: AppRow | null; dropped: string[]; slug: string | null } | null> {
    if (doing) return null;
    const controller = new WorkController();
    abort.current = controller;
    setDoing(what);
    try {
      const res = await fetch(url, { method, headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify(body) });
      const answer = await res.json().catch(() => null);
      if (what === "plan" || what === "change" || what === "box") void refresh();
      if (!res.ok || !answer?.ok) { say("tool", refusal(answer)); return null; }
      const app = (answer.app ?? null) as AppRow | null;
      if (app) setApps((all) => [app, ...all.filter((a) => a.id !== app.id)]);
      return { app, dropped: Array.isArray(answer.dropped) ? (answer.dropped as string[]) : [], slug: typeof answer.slug === "string" ? answer.slug : null };
    } catch {
      say("tool", controller.signal.aborted ? tSteps("stopped") : ts("failed"));
      return null;
    } finally {
      abort.current = null;
      setDoing(null);
    }
  }

  const show = (app: AppRow) => {
    const key = readDefinition(app.definition)?.screens[0]?.key ?? null;
    setOpenId(app.id);
    setView("preview");
    setScreenKey(key);
    setAbout(key ? { what: "screen", key } : null);
    setCounts({});
  };
  useOpenRecord(initialOpenId, (id) => { const app = apps.find((a) => a.id === id); if (app) show(app); });
  const goTo = (key: string) => { setScreenKey(key); setAbout({ what: "screen", key }); };
  const aim = (next: About) => { setAbout(next); composer.current?.focus(); };
  const clear = () => { setOpenId(null); setAbout(null); setTurns([]); setPublishing(false); };

  async function send(text: string) {
    const words = text.trim();
    if (!words) return;
    say("user", words);
    if (!open || !definition) {
      const made = await act("/api/apps", "POST", { description: words, locale }, "plan");
      if (made?.app) { show(made.app); say("tool", ts("madeIt")); }
      return;
    }
    if (about?.what === "box") {
      const done = await act(`/api/apps/${open.id}`, "PATCH", { action: "box", box: about.kind, instruction: words }, "box");
      if (!done) return;
      say("tool", done.dropped.length > 0 ? t("boxChangedAndDropped", { box: boxNames[about.kind], what: done.dropped.join(", ") }) : t("boxChanged", { box: boxNames[about.kind] }));
      setAbout(null);
      return;
    }
    const adding = about?.what === "new", before = new Set(screens.map((s) => s.key));
    const done = await act(`/api/apps/${open.id}`, "PATCH", { action: "change", instruction: words, ...(adding ? { add: true } : about?.what === "screen" ? { screen: about.key } : {}) }, "change");
    if (!done?.app) return;
    const now = readDefinition(done.app.definition)?.screens ?? [], fresh = now.find((s) => !before.has(s.key)) ?? now.find((s) => s.key === screen?.key) ?? now[0];
    if (fresh) goTo(fresh.key);
    setView("preview");
    say("tool", done.dropped.length > 0 ? ts("changedAndGone", { what: done.dropped.join(", ") }) : ts("changed"));
  }
  async function keep(): Promise<boolean> {
    if (!open) return false;
    if (approved) return true;
    const done = await act(`/api/apps/${open.id}`, "PATCH", { action: "approve" }, "approve");
    if (done) say("tool", ts("keeps"));
    return Boolean(done);
  }
  async function turn(on: boolean) {
    if (!open || (on && !(await keep()))) return;
    const done = await act(`/api/apps/${open.id}/publish`, "POST", { on }, "publish");
    if (!done) { setPublishing(false); return; }
    setSlugs((all) => { const next = { ...all }; if (done.slug) next[open.id] = done.slug; else delete next[open.id]; return next; });
    say("tool", on ? tPublic("opened") : tPublic("closed"));
  }
  const wear = (look: AppLook) => void (open && act(`/api/apps/${open.id}`, "PATCH", { action: "look", look }, "look"));
  async function back(step: number) {
    if (open && (await act(`/api/apps/${open.id}`, "PATCH", { action: "restore", step }, "restore"))) say("tool", ts("back"));
  }
  async function remove(id: string) {
    const res = await fetch(`/api/apps/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) { say("tool", ts("failed")); return; }
    setApps((all) => all.filter((a) => a.id !== id));
    if (openId === id) clear();
  }

  const busy = doing !== null, bump = () => setChanges((n) => n + 1);
  const working = doing ? <p role="status" data-testid="app-working" className="flex items-center justify-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{DOING[doing]}</p> : null;
  const noteOf = (note: string) => (note === "look" ? ts("steps.look") : note === "restore" ? ts("steps.restore") : note);

  const preview = definition && screen && (
    <div className="app-stage" data-testid="app-preview">
      <section aria-label={boxNames.screens} className="app-stage-side">
        <h2 className="app-stage-head">{boxNames.screens}</h2>
        <ol className="app-stage-screens">
          {screens.map((s, i) => (
            <li key={s.key}>
              <button type="button" aria-pressed={s.key === screen.key} onClick={() => goTo(s.key)} data-testid="app-screen" className="app-screen">
                <span className="app-screen-n">{i + 1}</span>
                <span dir="auto" className="min-w-0 truncate">{s.role === "owner" && screens.some((x) => x.role === "customer") ? ts("forYou", { name: s.label }) : s.label}</span>
              </button>
            </li>
          ))}
          <li><button type="button" disabled={busy} onClick={() => aim({ what: "new" })} data-testid="app-add-screen" className="app-screen-add"><Plus className="h-4 w-4 shrink-0" aria-hidden="true" />{ts("addScreen")}</button></li>
        </ol>
      </section>
      <div className="flex min-w-0 flex-col items-center gap-3">
        <div className={`app-phone transition-opacity duration-150 ${busy ? "opacity-60" : ""}`} data-testid="app-phone">
          <AppFace key={`${open!.id}:${approved}`} title={definition.title} screens={screens} collections={definition.collections} look={definition.look} data={data} screenKey={screen.key} onScreen={goTo} onSaved={bump} />
        </div>
        {tried && !tried.ok && <p role="status" data-testid="app-trouble" className="max-w-[330px] text-center text-[13px] text-warning">{ts("trouble", { screen: tried.trouble ?? definition.title })}</p>}
      </div>
      <div className="app-stage-side" data-testid="app-facts">
        <section aria-label={boxNames.data}>
          <h2 className="app-stage-head">{boxNames.data}</h2>
          <dl className="app-facts">{definition.collections.map((c) => <div key={c.key} className="contents"><dt dir="auto">{c.label}</dt><dd className="tabular-nums" data-testid="app-count">{counts[c.key] ?? "–"}</dd></div>)}</dl>
        </section>
        <section aria-label={boxNames.access}>
          <h2 className="app-stage-head">{boxNames.access}</h2>
          <dl className="app-facts">
            <dt>{ts("customer")}</dt><dd>{customerSees(definition)}</dd>
            <dt>{ts("you")}</dt><dd>{approved ? <>{ts("youSee")} <a href={`/api/apps/${open!.id}/records?format=xlsx`} download data-testid="app-excel" className="underline underline-offset-4 hover:text-foreground">{ts("excel")}</a></> : ts("youWill")}</dd>
          </dl>
        </section>
        <section aria-label={ts("look.title")}>
          <h2 className="app-stage-head">{ts("look.title")}</h2>
          <div role="group" aria-label={ts("look.title")} className="-mx-2 flex flex-wrap items-center" data-testid="app-looks">
            {APP_LOOK_IDS.map((id) => <button key={id} type="button" disabled={busy} aria-pressed={(definition.look ?? "plain") === id} aria-label={lookNames[id]} title={lookNames[id]} onClick={() => wear(id)} data-testid="app-look" className="app-look"><span style={{ background: APP_LOOKS[id].paper, borderColor: APP_LOOKS[id].line }}><span style={{ background: APP_LOOKS[id].accent }} /></span></button>)}
          </div>
        </section>
        <p className="text-[13px] leading-relaxed text-muted" data-testid="app-mode">
          {approved ? ts("real") : ts("trial")}
          {!approved && <> <button type="button" disabled={busy} onClick={() => void keep()} data-testid="app-keep" className="text-start text-foreground underline underline-offset-4">{ts("startKeeping")}</button></>}
        </p>
      </div>
    </div>
  );
  /** Said from the plan itself: their own lines, what they only fill in, or nothing. */
  function customerSees(d: AppDefinition): string {
    const seen = publicView(d), own = seen.collections.filter((c) => c.visibility === "own" && seen.screens.some((s) => s.kind === "list" && s.collection === c.key)), fills = seen.collections.filter((c) => !own.includes(c));
    const list = (all: AppCollection[]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(all.map((c) => c.label));
    if (own.length + fills.length === 0) return ts("seesNothing");
    return [...(own.length ? [ts("seesOwn", { what: list(own) })] : []), ...(fills.length ? [ts("fills", { what: list(fills) })] : [])].join(" ");
  }

  const boxBody = (kind: AppBoxKind, d: AppDefinition): string[] =>
    kind === "data" ? d.collections.map((c) => `${c.label}: ${c.fields.map((f) => `${f.label} (${typeNames[f.type]})`).join(", ")}`)
    : kind === "screens" ? d.screens.map((s) => `${s.label}: ${s.kind === "form" ? t("kindForm") : t("kindList")}`)
    : kind === "access" ? d.collections.map((c) => `${c.label}: ${c.visibility === "own" ? t("seesOwn") : t("seesOwner")}`)
    : d.notifications.length === 0 ? [t("noNotifications")] : d.notifications.map((n) => `${n.label}: ${n.to === "customer" ? t("toCustomer") : t("toOwner")}`);
  const plan = definition && (
    <div className="mx-auto w-full max-w-[900px]">
      <h2 className="app-stage-head">{t("boxHint")}</h2>
      <ol className="grid gap-3 sm:grid-cols-2" data-testid="app-plan">
        {APP_BOX_KINDS.map((kind) => (
          <li key={kind}>
            <button type="button" disabled={busy} aria-pressed={about?.what === "box" && about.kind === kind} onClick={() => aim(about?.what === "box" && about.kind === kind ? null : { what: "box", kind })} data-testid="app-box" className="rebuild-card h-full w-full flex-col gap-1.5 text-start aria-pressed:border-foreground">
              <span className="text-[15px] font-medium text-foreground">{boxNames[kind]}</span>
              {boxBody(kind, definition).map((line, i) => <span key={i} dir="auto" className="text-[13px] leading-relaxed text-muted">{line}</span>)}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );

  const views: { id: View; label: string }[] = [{ id: "preview", label: t("tabs.preview") }, { id: "data", label: t("tabs.data") }, { id: "plan", label: t("tabs.plan") }];
  const work = open && definition ? {
    title: definition.title,
    controls: (
      <span className="editor-seg" role="group" aria-label={ts("views")}>
        {views.map((v) => <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => { setView(v.id); if (v.id !== "plan" && about?.what === "box") setAbout(screen ? { what: "screen", key: screen.key } : null); }} data-testid={`app-view-${v.id}`} className="editor-seg-option text-sm">{v.label}</button>)}
      </span>
    ),
    status: !tried ? ts("trying") : tried.ok ? ts("tested", { buttons: tried.buttons, forms: tried.forms }) : null,
    actions: (
      <MoreMenu label={tShell("editor.more")} backLabel={tShell("editor.more")} testId="app-more" items={[
        ...(steps.length > 0 ? [{ id: "undo", label: ts("undo"), icon: <Undo2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => void back(0), disabled: busy, testId: "app-undo" }] : []),
        ...(steps.length > 1 ? [{ id: "steps", label: ts("steps.title"), icon: <History className="h-4 w-4" aria-hidden="true" />, testId: "app-steps", panel: (
          <ul className="max-h-[50vh] overflow-y-auto">{steps.map((s, i) => <li key={`${s.at}${i}`}><button type="button" role="menuitem" disabled={busy} onClick={() => void back(i)} data-testid="app-step" className="flex min-h-[44px] w-full flex-col items-start justify-center rounded-item px-3 py-1.5 text-start text-[13px] text-body hover:bg-panel-hover disabled:opacity-50"><span dir="auto" className="w-full truncate">{ts("steps.before", { what: noteOf(s.note) })}</span><span className="text-xs text-muted">{new Date(s.at).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span></button></li>)}</ul>
        ) }] : []),
        ...(approved && canPublish ? [{ id: "open", label: t("run.open"), icon: <ArrowUpRight className="h-4 w-4" aria-hidden="true" />, href: `/dashboard/app-builder/${open.id}`, testId: "app-open" }] : []),
        ...(approved ? [{ id: "excel", label: ts("excelAll"), icon: <Download className="h-4 w-4" aria-hidden="true" />, onSelect: () => window.location.assign(`/api/apps/${open.id}/records?format=xlsx`), testId: "app-excel-all" }] : []),
      ]} />
    ),
    primary: canPublish
      ? { label: slug ? tPublic("title") : ts("publish"), icon: <Globe className="h-4 w-4" aria-hidden="true" />, onClick: () => setPublishing(true), disabled: busy }
      : approved
        ? { label: t("run.open"), icon: <ArrowUpRight className="h-4 w-4" aria-hidden="true" />, onClick: () => window.location.assign(`/dashboard/app-builder/${open.id}`), disabled: busy }
        : { label: ts("startKeeping"), icon: <Check className="h-4 w-4" aria-hidden="true" />, onClick: () => void keep(), disabled: busy, busy: doing === "approve" },
    body: (
      <div className="flex w-full flex-1 flex-col gap-5" data-testid="app-stage">
        {working}
        {view === "preview" ? preview : view === "data" ? <AppTables definition={definition} data={data} appId={approved ? open.id : null} typeNames={typeNames} onChanged={bump} /> : plan}
        {tried?.ok && <p className="flex items-center justify-center gap-2 text-[13px] text-muted lg:hidden"><CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />{ts("tested", { buttons: tried.buttons, forms: tried.forms })}</p>}
      </div>
    ),
  } : null;

  const chip = about?.what === "screen" ? ts("screenN", { n: screens.findIndex((s) => s.key === about.key) + 1 }) : about?.what === "new" ? ts("newScreen") : about ? boxNames[about.kind] : null;
  return (
    <>
      <ToolShell
        ref={composer}
        name={tNames("apps")}
        turns={turns}
        working={!work ? working : null}
        placeholder={!open ? t("placeholder") : about?.what === "box" ? t("placeholderBox") : about?.what === "new" ? ts("fieldNew") : tShell("editor.changeThis")}
        sending={busy}
        onSend={(text) => void send(text)}
        onStop={() => stopWork(abort.current)}
        initialText={initialText}
        onLengthChange={setLength}
        empty={{ heading: t("empty.heading"), examples: [{ key: "a", label: t("empty.examples.a") }, { key: "b", label: t("empty.examples.b") }, { key: "c", label: t("empty.examples.c") }] }}
        footer={
          <>
            {open && chip && <ChosenBox label={chip} onClear={() => setAbout(null)} />}
            {length > 0 && !busy ? <FieldCost text={costs}><span className="text-xs text-muted">{costs}</span></FieldCost> : null}
          </>
        }
        history={{
          open: historyOpen,
          onToggle: () => setHistoryOpen((v) => !v),
          onNew: clear,
          newLabel: ts("new"),
          column: <ShellHistoryColumn rows={apps.map((a) => ({ id: a.id, title: a.title }))} activeId={openId} onOpen={(id) => { const app = apps.find((a) => a.id === id); if (app) { setTurns([]); show(app); } if (window.innerWidth < 768) setHistoryOpen(false); }} onDelete={remove} onNavigate={() => { if (window.innerWidth < 768) setHistoryOpen(false); }} />,
        }}
        work={work}
        onCloseWork={clear}
      />
      {definition && !tried && <AppTrial key={writing} definition={definition} onVerdict={onVerdict} />}
      {publishing && open && visitorsView && (
        <PublicAddress title={tPublic("title")} what={link ? tPublic("shows", { screens: visitorsView.screens.map((s) => s.label).join(", ") }) : `${tPublic("offNote")}${approved ? "" : ` ${ts("publishKeeps")}`}`} url={link} busy={busy} extra={link ? <AppVisitors appId={open.id} /> : null} onTurn={(on) => void turn(on)} onClose={() => setPublishing(false)} />
      )}
    </>
  );
}

/** What the app has written down, a table for each thing it keeps. */
function AppTables({ definition, data, appId, typeNames, onChanged }: { definition: AppDefinition; data: AppData; appId: string | null; typeNames: Record<AppFieldType, string>; onChanged: () => void }) {
  const tRun = useTranslations("dashboard.appBuilder.run"), ts = useTranslations("dashboard.appBuilder.stage"), locale = useLocale();
  const [rows, setRows] = useState<Record<string, Entry[] | null>>({});
  const [asked, setAsked] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    void Promise.all(definition.collections.map(async (c) => [c.key, await data.list(c)] as const)).then((all) => { if (!off) setRows(Object.fromEntries(all)); });
    return () => { off = true; };
  }, [definition, data]);
  async function remove(c: AppCollection, id: string) {
    if (asked !== id) { setAsked(id); return; }
    setAsked(null);
    if (await data.remove(c, id)) { setRows((all) => ({ ...all, [c.key]: (all[c.key] ?? []).filter((r) => r.id !== id) })); onChanged(); }
  }
  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-8" data-testid="app-data">
      {!appId && <p className="text-[13px] text-muted">{ts("trial")}</p>}
      {definition.collections.map((c) => {
        const list = rows[c.key];
        return (
          <section key={c.key} aria-label={c.label} data-testid="app-collection">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pb-2">
              <h2 dir="auto" className="text-[15px] font-semibold text-foreground">{c.label}</h2>
              <span className="text-[13px] text-muted">{tRun("count", { count: list?.length ?? 0 })}</span>
              {appId && <a href={`/api/apps/${appId}/records?collection=${encodeURIComponent(c.key)}&format=csv`} download className="ms-auto text-[13px] text-body underline underline-offset-4 hover:text-foreground">CSV</a>}
            </div>
            <div className="app-table" tabIndex={0} role="region" aria-label={c.label}>
              <table className="w-full text-[13px]">
                <thead><tr>{c.fields.map((f) => <th key={f.key} scope="col" className="whitespace-nowrap px-3 py-2 text-start font-medium text-foreground"><span dir="auto">{f.label}</span> <span className="font-normal text-muted">{typeNames[f.type]}</span></th>)}<td className="w-12" /></tr></thead>
                <tbody>
                  {(list ?? []).map((r) => (
                    <tr key={r.id} data-testid="app-entry">
                      {recordCells(c, r.data).map((cell, i) => <td key={c.fields[i].key} dir="auto" className="max-w-[260px] truncate whitespace-nowrap px-3 py-2 text-start text-body" title={cell}>{shown(c.fields[i], cell, locale)}</td>)}
                      <td className="px-1 text-end"><button type="button" onClick={() => void remove(c, r.id)} className="min-h-[44px] lg:min-h-[36px] whitespace-nowrap px-2 text-[13px] text-muted hover:text-foreground" data-testid="app-entry-remove">{asked === r.id ? tRun("confirmDelete") : tRun("delete")}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {list === null ? <p className="px-3 py-3 text-[13px] text-warning">{tRun("notLoaded")}</p> : list?.length === 0 ? <p className="px-3 py-3 text-[13px] text-muted">{tRun("empty")}</p> : null}
            </div>
          </section>
        );
      })}
    </div>
  );
}
