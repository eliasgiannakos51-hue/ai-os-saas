"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, AudioLines, ChevronDown, Clock, FileText, Film, FolderPlus, Globe, Headphones, Languages, Link2, Megaphone, Presentation, Search, Share2, Sparkles, X } from "lucide-react";
import { MoreMenu, type MoreItem } from "@/components/shell/more-menu";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { VoiceInput } from "@/components/voice/voice-input";
import { formatBytes } from "@/lib/files/file-types";
import { useSortAndPaginate, type SortOrder } from "@/lib/use-sort-and-paginate";
import type { LinkedEntity } from "@/lib/entity-links";
import { KIND_ICON } from "@/components/my-stuff/kind-icon";
import { MADE_WITH, useMadeWith } from "@/components/my-stuff/made-with";
import { MyStuffUpload } from "@/components/my-stuff/my-stuff-upload";
import { StuffDelete } from "@/components/my-stuff/stuff-delete";
import { StuffPreview } from "@/components/my-stuff/stuff-preview";
import { useStuff, type StuffStart } from "@/components/my-stuff/use-stuff";
import { MORE_BUCKETS, TOP_BUCKETS, type MyStuffBucket } from "@/lib/my-stuff/buckets";
import type { MyStuffItem } from "@/lib/my-stuff/load";
import type { Fact, Shown } from "@/lib/my-stuff/preview";
import { SEND_TARGETS, WORDED, putSent, type SendTarget } from "@/lib/my-stuff/send";
import { sourceForKind, type MyStuffKind } from "@/lib/my-stuff/sources";
import { dayWord, hourWord } from "@/lib/my-stuff/when";
import { carry } from "@/lib/origin/carry";
import type { OriginLine } from "@/lib/origin/store";

const AddToProjectModal = dynamic(() => import("@/components/entity-links/add-to-project-modal").then((m) => m.AddToProjectModal), { ssr: false });
const LinkToModal = dynamic(() => import("@/components/entity-links/link-to-modal").then((m) => m.LinkToModal), { ssr: false });

const SEND_ICON = { document: FileText, slides: Presentation, posts: Megaphone, translate: Languages, audio: AudioLines, site: Globe } as const;
const SORTS: readonly SortOrder[] = ["newest", "oldest", "az", "za"];
type Known = Shown & { usedIn: LinkedEntity[]; /** What it was made from, and what was made from it (lib/origin/store.ts). */ from: OriginLine[]; into: OriginLine[] };

/**
 * MY STUFF ON THE SCREEN THE OWNER APPROVED (docs/design/approved/01-MyStuff.png,
 * M01-MyStuff.png), behind the switch "stuff-stage": everything the person made or brought,
 * in one list with the tool, the project and the day of each, and beside it the one that is
 * pressed: how it looks, what it was made from, where it is used, who sees it.
 *
 * One field for both things, as before: typing narrows the list and costs nothing; asking is
 * a press with its price on it. Nothing here writes to a tool: what is done to a thing is
 * done in its own tool, one press away.
 */
export function StuffStage({ start, projects, askPrice, sendable, toVideo, listen = false }: {
  start: StuffStart;
  projects: readonly { id: string; name: string }[];
  /** About what a question costs; null when it costs this person nothing. */
  askPrice: number | null;
  /** Which tools «Send to…» may offer: the ones that are open to this person. */
  sendable: readonly SendTarget["id"][];
  toVideo: boolean;
  /** «Άκου μια σύνοψη» (the switch "listen-doc", with the voices there). */
  listen?: boolean;
}) {
  const t = useTranslations("dashboard.stuff"), tOld = useTranslations("dashboard.myStuff"), tCredits = useTranslations("credits"), tShell = useTranslations("dashboard.toolShell");
  const locale = useLocale(), madeWith = useMadeWith(), { addToast } = useToast();
  const s = useStuff(start);
  const [chosen, setChosen] = useState<string | null>(null);
  const [wide, setWide] = useState(false);
  const [more, setMore] = useState(false);
  const [history, setHistory] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const is = window.matchMedia("(min-width: 1024px)"), look = () => setWide(is.matches);
    look();
    is.addEventListener("change", look);
    return () => is.removeEventListener("change", look);
  }, []);

  const named = useMemo(() => s.items.map((i) => ({ ...i, created_at: i.createdAt })), [s.items]);
  const { sorted, sortOrder, setSortOrder } = useSortAndPaginate(named, s.query + (s.bucket ?? "") + (s.project ?? ""), (i) => i.title);
  // Beside the list there is always something to see; over it, on a phone, only what was pressed.
  const open = sorted.find((i) => i.key === chosen) ?? (wide ? sorted[0] : undefined) ?? null;
  const moreOpen = more || (s.bucket !== null && MORE_BUCKETS.includes(s.bucket));
  const untitled = tOld("browse.untitled");

  const chip = (bucket: MyStuffBucket | null, label: string) => (
    <button key={bucket ?? "all"} type="button" aria-pressed={s.bucket === bucket} onClick={() => s.setBucket(bucket)} data-testid="stuff-filter" data-bucket={bucket ?? "all"} className="stuff-chip">{label}</button>
  );

  const about = s.query.trim();
  return (
    <div className="relative flex h-full flex-col overflow-hidden" data-testid="stuff-stage">
      <header className={`stuff-bar ${!wide && open ? "hidden" : ""}`}>
        <h1 className="min-w-0 truncate text-[15px] font-semibold text-foreground">{tOld("name")}</h1>
        <div className="ms-auto flex items-center gap-1.5">
          {s.sessions.length > 0 && <button type="button" onClick={() => setHistory((v) => !v)} aria-expanded={history} aria-label={tOld("history.show")} title={tOld("history.show")} data-testid="stuff-history-open" className="inline-flex h-11 w-11 items-center justify-center rounded-item text-muted transition-colors duration-150 hover:bg-panel-hover hover:text-foreground"><Clock className="h-4 w-4" aria-hidden="true" /></button>}
          <MyStuffUpload bar onUploaded={s.refresh} />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <section aria-label={tOld("name")} className={`min-w-0 flex-1 overflow-y-auto px-3 py-4 sm:px-7 sm:py-5 ${!wide && open ? "hidden" : ""}`}>
          <form className="stuff-ask" onSubmit={(e) => { e.preventDefault(); void s.ask(s.query); }}>
            <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            <input ref={field} type="search" value={s.query} onChange={(e) => s.setQuery(e.target.value)} maxLength={2000} placeholder={t("field")} aria-label={t("field")} data-testid="stuff-search" className="min-w-0 flex-1 bg-transparent py-3 text-[15px] text-foreground outline-none placeholder:text-muted" />
            <VoiceInput compact onTranscript={(text) => { s.setQuery(text.trim()); field.current?.focus(); }} />
          </form>
          {about && !s.asking && (
            <button type="button" onClick={() => void s.ask(about)} data-testid="stuff-ask" className="mt-2 flex min-h-[44px] w-full items-center gap-2.5 rounded-item px-3 text-start text-sm text-body transition-colors duration-150 hover:bg-panel-hover hover:text-foreground">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{t("ask", { words: about })}</span>
              {askPrice !== null && <span className="shrink-0 text-xs text-muted">{tCredits("estimate.approx", { count: askPrice })}</span>}
            </button>
          )}
          {(s.asking || s.problem || s.answer) && (
            <div className="mt-3 rounded-card bg-panel p-4" aria-live="polite" data-testid="stuff-answer">
              {s.asking ? <span className="inline-flex items-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{tOld("working")}</span> : (
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    {s.problem ? <p role="alert" className="text-sm text-warning">{s.problem}</p> : s.answer && (
                      <>
                        <p dir="auto" className="pb-1.5 text-[13px] text-muted">{s.answer.question}</p>
                        <p dir="auto" className="whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">{s.answer.text}</p>
                        {s.answer.citations.length > 0 && <div className="flex flex-wrap gap-1.5 pt-3">{s.answer.citations.map((c, i) => <Link key={`${c.id}${i}`} href={c.href} data-testid="stuff-source" className="stuff-tag">{c.title || untitled}</Link>)}</div>}
                      </>
                    )}
                  </div>
                  <button type="button" onClick={s.dismiss} aria-label={tOld("ask.dismiss")} title={tOld("ask.dismiss")} data-testid="stuff-answer-away" className="-me-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-3">
            <nav aria-label={tOld("filters.label")} className="-mx-3 flex max-w-[calc(100%+1.5rem)] gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:max-w-none sm:flex-wrap sm:overflow-visible sm:px-0">
              {chip(null, tOld("filters.all"))}
              {TOP_BUCKETS.map((b) => chip(b, tOld(`filters.${b}`)))}
              {moreOpen ? MORE_BUCKETS.map((b) => chip(b, tOld(`filters.${b}`))) : <button type="button" onClick={() => setMore(true)} aria-expanded={false} data-testid="stuff-filter-more" className="stuff-chip gap-1.5">{tOld("filters.more")}<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /></button>}
            </nav>
            <div className="ms-auto hidden items-center gap-5 text-[13px] text-muted sm:flex">
              {projects.length > 0 && <Pick label={tOld("filters.project")} value={s.project ?? ""} onChange={(v) => s.setProject(v || null)} testId="stuff-project" options={[["", t("any")], ...projects.map((p): [string, string] => [p.id, p.name])]} />}
              <Pick label={t("sort")} value={sortOrder} onChange={(v) => setSortOrder(v as SortOrder)} testId="stuff-sort" options={SORTS.map((o): [string, string] => [o, t(`sorts.${o}`)])} />
            </div>
          </div>

          {s.failed.length > 0 && <p role="status" className="pt-3 text-[13px] text-warning" data-testid="stuff-failed">{tOld("browse.failed", { kinds: s.failed.map(madeWith).join(", ") })}</p>}
          <div className="stuff-row stuff-head" aria-hidden="true"><span>{t("name")}</span><span>{t("madeWith")}</span><span>{tOld("filters.project")}</span><span>{t("date")}</span></div>
          {sorted.length === 0 && !s.loading ? <p className="px-2 py-10 text-center text-sm text-muted" data-testid="stuff-none">{about || s.bucket || s.project ? tOld("browse.empty") : t("nothing")}</p> : (
            <ul className={s.loading ? "opacity-60 transition-opacity duration-150" : ""} data-testid="stuff-list">
              {sorted.map((i) => <Row key={i.key} item={i} on={i.key === open?.key} made={madeWith(i.kind)} project={s.inProjects[i.key]?.name} day={dayWord(i.createdAt, locale)} untitled={untitled} onPress={() => setChosen(i.key)} />)}
            </ul>
          )}
        </section>

        {open && (
          <aside aria-label={open.title || untitled} className="stuff-panel" data-testid="stuff-panel" data-key={open.key}>
            <Panel key={open.key} item={open} project={s.inProjects[open.key]} made={madeWith(open.kind)} sendable={sendable} toVideo={toVideo} listen={listen} onBack={wide ? null : () => setChosen(null)} onChanged={s.refresh} onDeleted={() => { setChosen(null); s.gone(open.key); }} toast={(text) => addToast(text, "error")} moreLabel={tShell("editor.more")} />
          </aside>
        )}
        {history && (
          <div className="absolute inset-y-0 end-0 z-30 flex w-[85%] max-w-[360px] flex-col bg-panel" data-testid="stuff-history">
            <div className="flex items-center justify-between px-4 py-2">
              <h2 className="text-sm font-medium text-foreground">{tOld("history.title")}</h2>
              <button type="button" onClick={() => setHistory(false)} aria-label={tOld("history.hide")} className="inline-flex h-11 w-11 items-center justify-center rounded-item text-muted hover:text-foreground"><X className="h-4 w-4" aria-hidden="true" /></button>
            </div>
            <ShellHistoryColumn rows={s.sessions.map((x) => ({ id: x.id, title: x.title }))} activeId={null} onOpen={(id) => { s.reopen(id); setHistory(false); }} />
          </div>
        )}
      </div>
    </div>
  );
}

function Pick({ label, value, options, onChange, testId }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (value: string) => void; testId: string }) {
  return (
    <label className="relative inline-flex min-h-[44px] items-center gap-1.5">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} className="pick-select">{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
      <ChevronDown className="pointer-events-none absolute end-0 h-3.5 w-3.5" aria-hidden="true" />
    </label>
  );
}

function Row({ item, on, made, project, day, untitled, onPress }: { item: MyStuffItem; on: boolean; made: string; project: string | undefined; day: string; untitled: string; onPress: () => void }) {
  const Icon = KIND_ICON[item.kind];
  return (
    <li>
      <button type="button" onClick={onPress} aria-current={on ? "true" : undefined} data-testid="stuff-item" data-kind={item.kind} className="stuff-row stuff-item">
        <span className="flex min-w-0 items-center gap-3">
          <span className="stuff-icon"><Icon className="h-4 w-4" aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block truncate text-[15px] text-foreground">{item.title || untitled}</span>
            {item.snippet && <span dir="auto" className="block truncate text-xs text-muted">{item.snippet}</span>}
            <span className="block truncate text-xs text-muted sm:hidden" suppressHydrationWarning>{[made, project, day].filter(Boolean).join(" · ")}</span>
          </span>
        </span>
        <span className="hidden truncate sm:block">{made}</span>
        <span className="hidden truncate sm:block">{project ?? "—"}</span>
        <span className="hidden truncate sm:block" suppressHydrationWarning>{day}</span>
      </button>
    </li>
  );
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

function Panel({ item, project, made, sendable, toVideo, listen, onBack, onChanged, onDeleted, toast, moreLabel }: { onDeleted: () => void; item: MyStuffItem; project: { id: string; name: string } | undefined; made: string; sendable: readonly SendTarget["id"][]; toVideo: boolean; listen: boolean; onBack: (() => void) | null; onChanged: () => void; toast: (text: string) => void; moreLabel: string }) {
  const t = useTranslations("dashboard.stuff"), tOld = useTranslations("dashboard.myStuff"), tNames = useTranslations("dashboard.tools.names"), tListen = useTranslations("dashboard.speech");
  const locale = useLocale();
  const [known, setKnown] = useState<Known | null>(null);
  const [looking, setLooking] = useState(true);
  const [dialog, setDialog] = useState<"project" | "link" | null>(null);
  const title = item.title || tOld("browse.untitled"), table = sourceForKind(item.kind)?.table ?? "";

  useEffect(() => {
    const stop = new AbortController(), at = `kind=${encodeURIComponent(item.kind)}&id=${encodeURIComponent(item.id)}`;
    const read = <T,>(url: string): Promise<T | null> => fetch(url, { signal: stop.signal }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    void Promise.all([read<Shown>(`/api/my-stuff/preview?${at}`), read<{ usedIn?: LinkedEntity[]; from?: OriginLine[]; into?: OriginLine[] }>(`/api/my-stuff/details?${at}`)]).then(([shown, links]) => {
      if (stop.signal.aborted) return;
      setKnown({ preview: shown?.preview ?? null, facts: shown?.facts ?? [], usedIn: links?.usedIn ?? [], from: links?.from ?? [], into: links?.into ?? [] });
      setLooking(false);
    });
    return () => stop.abort();
  }, [item.kind, item.id]);

  const fact = (f: Fact) => (f.what === "bytes" ? formatBytes(f.n) : f.what === "seconds" ? clock(f.n) : t(`facts.${f.what}`, { count: f.n }));
  async function send(target: SendTarget, of: { kind: MyStuffKind; id: string } = item) {
    const data = (await fetch(`/api/my-stuff/preview?words=1&kind=${of.kind}&id=${encodeURIComponent(of.id)}`).then((r) => r.json()).catch(() => null)) as { ok?: boolean; words?: string } | null;
    if (!data?.ok || !data.words) { toast(t("noWords")); return; }
    if (!putSent(target, data.words)) { toast(t("notSent")); return; }
    carry(target.page, of, data.words);
    window.location.assign(target.page);
  }
  // What it was made from was changed after that: its words go again to the tool that made this one (docs/QUEUE.md Β.1).
  const stale = known?.from.find((o) => o.changed) ?? null, maker = item.kind === "chat" || item.kind === "file" ? null : MADE_WITH[item.kind], again = stale && WORDED.includes(stale.kind) ? SEND_TARGETS.find((x) => x.id === maker && sendable.includes(x.id)) ?? null : null;
  const url = known?.preview?.as === "picture" ? known.preview.url : null;
  const heard = table === "user_files" ? "file" : table === "user_documents" ? "document" : null;
  const sends: MoreItem[] = [
    ...(listen && heard ? [{ id: "listen", label: tListen("listen"), icon: <Headphones className="h-4 w-4" aria-hidden="true" />, onSelect: () => window.location.assign(`/dashboard/audio?from=${heard}:${encodeURIComponent(item.id)}`), testId: "stuff-send-listen" }] : []),
    ...(toVideo && url && item.kind === "images" ? [{ id: "video", label: t("toVideo"), icon: <Film className="h-4 w-4" aria-hidden="true" />, onSelect: () => { carry("/dashboard/video-studio", item); window.location.assign(`/dashboard/video-studio?photo=${encodeURIComponent(url)}`); }, testId: "stuff-send-video" }] : []),
    ...(WORDED.includes(item.kind) ? SEND_TARGETS.filter((x) => sendable.includes(x.id) && x.id !== (item.kind === "chat" || item.kind === "file" ? null : MADE_WITH[item.kind])).map((x) => { const Icon = SEND_ICON[x.id]; return { id: x.id, label: tNames(x.id), icon: <Icon className="h-4 w-4" aria-hidden="true" />, onSelect: () => void send(x), testId: `stuff-send-${x.id}` }; }) : []),
  ];

  return (
    <>
      {onBack && <div className="stuff-bar"><button type="button" onClick={onBack} aria-label={tOld("details.back")} data-testid="stuff-back" className="-ms-2 inline-flex h-11 w-11 items-center justify-center rounded-item text-muted hover:text-foreground"><ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" /></button><span className="min-w-0 truncate text-[15px] font-semibold text-foreground">{title}</span></div>}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="stuff-frame" data-testid="stuff-preview" data-as={known?.preview?.as ?? (looking ? "wait" : "none")}>
          {known?.preview ? <StuffPreview preview={known.preview} title={title} /> : looking ? <ThinkingIndicator size="sm" /> : <NoPicture kind={item.kind} text={t("noPreview")} />}
        </div>
        <h2 dir="auto" className="break-words pt-5 text-lg font-semibold text-foreground">{title}</h2>
        <p className="pt-0.5 text-[13px] text-muted" data-testid="stuff-facts" suppressHydrationWarning>{[made, ...(known?.facts ?? []).map(fact), `${dayWord(item.createdAt, locale)} ${hourWord(item.createdAt, locale)}`.trim()].join(" · ")}</p>
        {item.snippet && <p dir="auto" className="pt-3 text-sm text-body">{item.snippet}</p>}
        <dl className="grid grid-cols-[6.5rem_1fr] items-baseline gap-x-3 gap-y-3 pt-5 text-[13px]">
          {known && known.from.length > 0 && <><dt className="text-muted">{tOld("details.madeFrom")}</dt><dd className="flex flex-wrap items-center gap-1.5">{known.from.map((o) => <Link key={o.href} href={o.href} className="stuff-tag" data-testid="stuff-made-from">{o.title || tOld("browse.untitled")}</Link>)}
            {stale && <span className="w-full" data-testid="stuff-origin-changed">{t("originChanged")} {again && <button type="button" onClick={() => void send(again, stale)} data-testid="stuff-make-again" className="inline-flex min-h-[44px] items-center text-foreground underline underline-offset-4 hover:no-underline">{t("makeAgain")}</button>}</span>}</dd></>}
          {known && known.into.length > 0 && <><dt className="text-muted">{t("usedFor")}</dt><dd className="flex flex-wrap gap-1.5" data-testid="stuff-used-for">{known.into.map((o) => <Link key={o.href} href={o.href} className="stuff-tag">{o.title || tOld("browse.untitled")}</Link>)}</dd></>}
          {(project || (known && known.usedIn.length > 0)) && <><dt className="text-muted">{t("usedIn")}</dt><dd className="flex flex-wrap gap-1.5" data-testid="stuff-used-in">{project && <Link href={`/dashboard/projects?id=${encodeURIComponent(project.id)}`} className="stuff-tag">{t("inProject", { name: project.name })}</Link>}{known?.usedIn.map((e) => <Link key={`${e.table}${e.id}`} href={e.href} className="stuff-tag">{e.headline || tOld("browse.untitled")}</Link>)}</dd></>}
          <dt className="text-muted">{t("shared")}</dt><dd className="text-foreground" data-testid="stuff-shared">{t("onlyYou")}</dd>
        </dl>
      </div>
      <div className="flex flex-wrap items-center gap-2 p-4 pt-2 sm:px-6 sm:pb-6">
        <Link href={item.href} data-testid="stuff-open" className="inline-flex min-h-[44px] items-center rounded-card bg-button px-4 text-sm font-semibold text-button-ink transition-opacity duration-150 hover:opacity-90">{tOld("details.open")}</Link>
        {table && <button type="button" onClick={() => setDialog("project")} data-testid="stuff-to-project" className="btn-outline"><FolderPlus className="h-4 w-4" aria-hidden="true" />{t("toProject")}</button>}
        {sends.length > 0 && <MoreMenu label={t("sendTo")} backLabel={moreLabel} testId="stuff-send" icon={<Share2 className="h-4 w-4" aria-hidden="true" />} items={sends} />}
        {table && <MoreMenu label={moreLabel} backLabel={moreLabel} testId="stuff-more" items={[{ id: "link", label: t("linkTo"), icon: <Link2 className="h-4 w-4" aria-hidden="true" />, onSelect: () => setDialog("link"), testId: "stuff-link" }]} />}
        <StuffDelete item={item} title={title} onDeleted={onDeleted} />
      </div>
      {dialog === "project" && <AddToProjectModal open onClose={() => { setDialog(null); onChanged(); }} sourceTable={table} sourceId={item.id} sourceHeadline={title} />}
      {dialog === "link" && <LinkToModal open onClose={() => { setDialog(null); onChanged(); }} sourceTable={table} sourceId={item.id} sourceHeadline={title} />}
    </>
  );
}

function NoPicture({ kind, text }: { kind: MyStuffKind; text: string }) {
  const Icon = KIND_ICON[kind];
  return <span className="flex flex-col items-center gap-3 text-[13px] text-muted"><Icon className="h-8 w-8" aria-hidden="true" />{text}</span>;
}
