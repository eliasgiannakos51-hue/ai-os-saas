"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown, ArrowLeft, ArrowUp, Link2, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { HelpTip } from "@/components/ui/help-tip";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { useCredits } from "@/components/credits/credits-context";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { ChatComposer } from "@/components/chat/chat-composer";
import { formatDateTime } from "@/lib/format-number";
import { MAX_SKILL_NAME, MAX_SKILL_STEP, MAX_SKILL_STEPS, MAX_SKILL_WHEN, type SkillVersion } from "@/lib/skills/write";
import type { Skill, SkillBody } from "@/lib/skills/types";

/**
 * SKILLS, TAUGHT AND CHANGED (the owner's «29. SKILLS: ΤΟ ΜΑΘΑΙΝΕΙΣ ΜΙΑ ΦΟΡΑ», parts 2, 5 and 7;
 * the switch "skills-stage"; components/skills/skills-workspace.tsx is the page before it). The
 * list on the left, the one that is open on the right, and the one field under it: with nothing
 * open it is where a job is described, with one open it says what to change in it.
 *
 * Whatever a model wrote is a draft until «Κράτα τη»: the person reads it here first, and can
 * write over any word of it. Words that were typed and not kept are never thrown away silently.
 */
type Open = { id: string | null; body: SkillBody; kept: SkillBody | null; versions: SkillVersion[]; /** Where a new one came from. */ from: "words" | "talk" | "hand" | "ready" | "link" | null };
const same = (a: SkillBody | null, b: SkillBody) => a !== null && JSON.stringify([a.name, a.whenUsed, a.steps]) === JSON.stringify([b.name, b.whenUsed, b.steps]);
const bodyOf = (s: Skill): SkillBody => ({ name: s.name, whenUsed: s.whenUsed, steps: s.steps });

export function SkillStudio({ initialSkills, openId, talk, shared, sharedGone, links }: { initialSkills: Skill[]; openId: string | null; /** A conversation to write one from: nothing is written before the press. */ talk: string | null; shared: SkillBody | null; sharedGone: boolean; links: boolean }) {
  const t = useTranslations("dashboard.skills"), locale = useLocale(), router = useRouter(), { addToast } = useToast(), { reportUsage } = useCredits();
  const [skills, setSkills] = useState(initialSkills);
  const first = initialSkills.find((s) => s.id === openId) ?? null;
  const [open, setOpen] = useState<Open | null>(shared ? { id: null, body: shared, kept: null, versions: [], from: "link" } : first ? { id: first.id, body: bodyOf(first), kept: bodyOf(first), versions: [], from: null } : null);
  const [busy, setBusy] = useState<"draft" | "keep" | "share" | null>(null), [length, setLength] = useState(0), [sure, setSure] = useState(false), [link, setLink] = useState<string | null>(null);
  const [talking, setTalking] = useState(talk), [fresh, setFresh] = useState(false), stop = useRef<AbortController | null>(null);
  // On a phone the list and the page of a new one are two screens; on a computer they stand side by side.
  const listed = skills.length > 0 && !open && !talking && !fresh;
  const dirty = open !== null && !same(open.kept, open.body);
  const price = useCostEstimate("skillDraft", { inputChars: 1_800 + (talking && !open ? 9_000 : length + (open ? JSON.stringify(open.body).length : 0)), model: "claude-sonnet-4-6" }).credits;
  const ready = useMemo<SkillBody[]>(() => ([
    [t("ready.offer.name"), t("ready.offer.when"), t("ready.offer.steps")], [t("ready.reply.name"), t("ready.reply.when"), t("ready.reply.steps")], [t("ready.meeting.name"), t("ready.meeting.when"), t("ready.meeting.steps")], [t("ready.post.name"), t("ready.post.when"), t("ready.post.steps")],
    [t("ready.week.name"), t("ready.week.when"), t("ready.week.steps")], [t("ready.check.name"), t("ready.check.when"), t("ready.check.steps")], [t("ready.simple.name"), t("ready.simple.when"), t("ready.simple.steps")],
  ]).map(([name, whenUsed, steps]) => ({ name, whenUsed, steps: steps.split("|").map((s) => s.trim()).filter(Boolean) })), [t]);

  const openOne = open?.id ?? null;
  useEffect(() => {
    setSure(false); setLink(null);
    if (!openOne) return;
    let here = true;
    fetch(`/api/skills/${openOne}`).then((r) => r.json()).then((d) => { if (here && d?.ok) setOpen((o) => (o?.id === openOne ? { ...o, versions: d.versions } : o)); }).catch(() => undefined);
    return () => { here = false; };
  }, [openOne]);

  const fail = (code: unknown) => addToast(code === "too_many" ? t("stage.tooMany") : code === "insufficient_credits" ? t("stage.noCredits") : code === "rate_limited" ? t("stage.slow") : code === "too_short" ? t("stage.short") : code === "not_configured" ? t("stage.notReady") : code === "invalid" ? t("stage.invalid") : t("stage.failed"), "error");
  const saidRemoved = (n: unknown) => { if (typeof n === "number" && n > 0) addToast(t("stage.removed", { count: n })); };
  const show = (s: Skill | null) => { setOpen(s ? { id: s.id, body: bodyOf(s), kept: bodyOf(s), versions: [], from: null } : null); router.replace(s ? `/dashboard/skills?record=${s.id}` : "/dashboard/skills", { scroll: false }); };
  const edit = (change: Partial<SkillBody>) => setOpen((o) => (o ? { ...o, body: { ...o.body, ...change } } : o));

  async function draft(ask: { words?: string; conversationId?: string; skillId?: string }) {
    setBusy("draft");
    const controller = new AbortController();
    stop.current = controller;
    try {
      const answer = await fetch("/api/skills/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...ask, locale }), signal: controller.signal }).then((r) => r.json());
      if (!answer?.ok) return fail(answer?.code);
      void reportUsage(answer);
      setOpen((o) => (ask.skillId && o ? { ...o, body: answer.skill } : { id: null, body: answer.skill, kept: null, versions: [], from: ask.conversationId ? "talk" : "words" }));
      setTalking(null);
      saidRemoved(answer.removed);
    } catch { if (!controller.signal.aborted) fail(null); } finally { setBusy(null); }
  }
  async function keep() {
    if (!open) return;
    setBusy("keep");
    try {
      const body = { ...open.body, steps: open.body.steps.map((s) => s.trim()).filter(Boolean) };
      const answer = await fetch(open.id ? `/api/skills/${open.id}` : "/api/skills", { method: open.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(open.id ? { skill: body } : body) }).then((r) => r.json());
      if (!answer?.ok) return fail(answer?.code);
      const now = answer.skill as Skill;
      setSkills((l) => (open.id ? l.map((s) => (s.id === now.id ? now : s)) : [now, ...l]));
      setOpen({ id: now.id, body: bodyOf(now), kept: bodyOf(now), versions: answer.versions ?? [], from: null });
      router.replace(`/dashboard/skills?record=${now.id}`, { scroll: false });
      addToast(t("stage.saved", { name: now.name }), "success");
      saidRemoved(answer.removed);
    } catch { fail(null); } finally { setBusy(null); }
  }
  async function turn(s: Skill) {
    const next = !s.enabled;
    setSkills((l) => l.map((x) => (x.id === s.id ? { ...x, enabled: next } : x)));
    const answer = await fetch(`/api/skills/${s.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: next }) }).then((r) => r.json()).catch(() => null);
    if (!answer?.ok) { setSkills((l) => l.map((x) => (x.id === s.id ? { ...x, enabled: !next } : x))); fail(answer?.code); }
  }
  async function remove() {
    if (!open?.id) return;
    if (!sure) return setSure(true);
    const id = open.id, answer = await fetch(`/api/skills/${id}`, { method: "DELETE" }).then((r) => r.json()).catch(() => null);
    if (!answer?.ok) return fail(answer?.code);
    setSkills((l) => l.filter((s) => s.id !== id));
    show(null);
  }
  async function share() {
    if (!open?.id) return;
    setBusy("share");
    const answer = await fetch(`/api/skills/${open.id}/share`, { method: "POST" }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (!answer?.ok) return fail(answer?.code);
    setLink(answer.url);
    await navigator.clipboard?.writeText(answer.url).then(() => addToast(t("stage.linkCopied"), "success"), () => undefined);
  }

  const quiet = "inline-flex min-h-[44px] items-center gap-2 rounded-item px-3 text-[13px] text-muted transition-colors hover:bg-panel-hover hover:text-foreground disabled:opacity-40";
  const field = "w-full resize-none rounded-item bg-input px-3 py-2.5 text-sm leading-relaxed text-foreground outline-none placeholder:text-muted";
  return (
    <div className="flex h-full flex-col overflow-hidden" data-testid="skill-studio">
      <div className="flex min-h-[52px] items-center gap-2 px-4">
        <h1 className="min-w-0 break-words text-sm font-semibold text-foreground">{t("name")}</h1>
        <HelpTip helpKey="help.skillStudio" />
        <button type="button" onClick={() => { show(null); setFresh(true); }} data-testid="skill-new" className={`${quiet} ms-auto`}><Plus className="h-4 w-4" aria-hidden="true" />{t("stage.new")}</button>
      </div>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className={`h-full min-h-0 w-full shrink-0 overflow-y-auto px-2 pb-6 lg:w-[340px] ${listed ? "" : "max-lg:hidden"} ${skills.length === 0 ? "hidden" : ""}`}>
          <ul className="space-y-1" data-testid="skill-list">
            {skills.map((s) => (
              <li key={s.id} className={`flex items-start gap-1 rounded-item ${open?.id === s.id ? "bg-panel" : ""}`}>
                <button type="button" onClick={() => show(s)} aria-current={open?.id === s.id ? "true" : undefined} data-testid="skill-row" className="flex min-h-[44px] min-w-0 flex-1 flex-col gap-0.5 rounded-item px-3 py-2.5 text-start">
                  <span className={`break-words text-sm font-medium ${s.enabled ? "text-foreground" : "text-muted"}`}>{s.name}</span>
                  {s.whenUsed && <span className="break-words text-xs leading-relaxed text-muted">{s.whenUsed}</span>}
                </button>
                <button type="button" role="switch" aria-checked={s.enabled} aria-label={t("stage.follow", { name: s.name })} onClick={() => void turn(s)} data-testid="skill-switch" className="flex h-11 w-14 shrink-0 items-center justify-center">
                  <span aria-hidden="true" className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${s.enabled ? "justify-end bg-foreground" : "justify-start bg-panel-hover"}`}><span className={`h-4 w-4 rounded-full ${s.enabled ? "bg-background" : "bg-muted"}`} /></span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className={`flex h-full min-h-0 min-w-0 flex-1 flex-col ${listed ? "max-lg:hidden" : ""}`}>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6">
            <div className="mx-auto max-w-[680px]">
              {open ? (
                <section data-testid="skill-open" aria-label={open.body.name}>
                  <div className="flex flex-wrap items-center gap-1 py-1">
                    <button type="button" onClick={() => { show(null); setFresh(false); }} aria-label={t("details.back")} data-testid="skill-back" className="-ms-2 flex h-11 w-11 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground lg:hidden"><ArrowLeft className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /></button>
                    {open.id === null && <p className="text-[13px] text-muted" data-testid="skill-draft-note">{open.from === "link" ? t("stage.fromLink") : t("stage.draft")}</p>}
                    <span className="flex-1" />
                    {open.id && links && <button type="button" onClick={() => void share()} disabled={busy !== null} data-testid="skill-share" className={quiet}><Link2 className="h-4 w-4" aria-hidden="true" />{t("stage.share")}</button>}
                    {open.id && <button type="button" onClick={() => void remove()} data-testid="skill-delete" className={`${quiet} ${sure ? "!text-danger" : ""}`}><Trash2 className="h-4 w-4" aria-hidden="true" />{sure ? t("stage.sure") : t("stage.delete")}</button>}
                  </div>
                  {link && <div className="surface-tight mb-3 text-[13px]" data-testid="skill-link"><p className="text-foreground">{t("stage.linkSays")}</p><p dir="ltr" className="mt-1 select-all break-all text-muted">{link}</p></div>}
                  <label className="block text-xs text-muted" htmlFor="skill-name">{t("stage.nameLabel")}</label>
                  <input id="skill-name" value={open.body.name} maxLength={MAX_SKILL_NAME} onChange={(e) => edit({ name: e.target.value })} data-testid="skill-name" className={`${field} mt-1 text-base font-semibold`} />
                  <label className="mt-4 block text-xs text-muted" htmlFor="skill-when">{t("details.whenUsedLabel")}</label>
                  <textarea id="skill-when" rows={2} value={open.body.whenUsed} maxLength={MAX_SKILL_WHEN} onChange={(e) => edit({ whenUsed: e.target.value })} data-testid="skill-when" className={`${field} mt-1 [field-sizing:content]`} />
                  <p className="mt-4 text-xs text-muted">{t("details.stepsLabel")}</p>
                  <ol className="mt-1 space-y-2" data-testid="skill-steps">
                    {open.body.steps.map((step, i) => {
                      const put = (steps: string[]) => edit({ steps });
                      const move = (by: number) => { const steps = [...open.body.steps]; [steps[i], steps[i + by]] = [steps[i + by], steps[i]]; put(steps); };
                      return (
                        <li key={i} className="group flex flex-wrap items-start gap-x-1">
                          <span aria-hidden="true" className="w-6 shrink-0 pt-2.5 text-end text-[13px] tabular-nums text-muted">{i + 1}.</span>
                          <textarea rows={1} value={step} maxLength={MAX_SKILL_STEP} aria-label={t("stage.step", { n: i + 1 })} onChange={(e) => put(open.body.steps.map((s, k) => (k === i ? e.target.value : s)))} data-testid="skill-step" className={`${field} min-h-[44px] min-w-0 flex-1 [field-sizing:content]`} />
                          <div className="flex shrink-0 justify-end max-sm:hidden max-sm:basis-full max-sm:group-focus-within:flex">
                            <button type="button" disabled={i === 0} onClick={() => move(-1)} aria-label={t("stage.up", { n: i + 1 })} data-testid="skill-step-up" className="flex h-11 w-9 items-center justify-center rounded-item text-muted hover:text-foreground disabled:opacity-25 max-sm:w-11"><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
                            <button type="button" disabled={i === open.body.steps.length - 1} onClick={() => move(1)} aria-label={t("stage.down", { n: i + 1 })} className="flex h-11 w-9 items-center justify-center rounded-item text-muted hover:text-foreground disabled:opacity-25 max-sm:w-11"><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
                            <button type="button" disabled={open.body.steps.length === 1} onClick={() => put(open.body.steps.filter((_, k) => k !== i))} aria-label={t("stage.drop", { n: i + 1 })} className="flex h-11 w-9 items-center justify-center rounded-item text-muted hover:text-foreground disabled:opacity-25 max-sm:w-11"><X className="h-3.5 w-3.5" aria-hidden="true" /></button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  {open.body.steps.length < MAX_SKILL_STEPS && <button type="button" onClick={() => edit({ steps: [...open.body.steps, ""] })} data-testid="skill-step-add" className={`${quiet} mt-2`}><Plus className="h-4 w-4" aria-hidden="true" />{t("stage.addStep")}</button>}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => void keep()} disabled={!dirty || busy !== null || !open.body.name.trim() || !open.body.steps.some((s) => s.trim())} data-testid="skill-keep" className="inline-flex min-h-[44px] items-center gap-2 rounded-item bg-foreground/15 px-5 text-sm font-semibold text-foreground transition-colors hover:bg-foreground/25 disabled:opacity-40">{busy === "keep" && <ThinkingIndicator size="sm" />}{open.id ? t("stage.keepChange") : t("stage.keep")}</button>
                    {open.kept && dirty && <button type="button" onClick={() => edit(open.kept!)} className={quiet}><RotateCcw className="h-4 w-4" aria-hidden="true" />{t("stage.undo")}</button>}
                  </div>
                  {open.id && <p className="mt-3 text-[13px] text-muted">{t("stage.howToUse", { name: open.kept?.name ?? open.body.name })}</p>}
                  {open.versions.length > 0 && (
                    <details className="mt-5" data-testid="skill-versions">
                      <summary className="flex min-h-[44px] cursor-pointer items-center text-[13px] text-muted hover:text-foreground">{t("stage.versions", { count: open.versions.length })}</summary>
                      <ul>{open.versions.map((v) => <li key={v.at}><button type="button" onClick={() => edit({ name: v.name, whenUsed: v.whenUsed, steps: v.steps })} data-testid="skill-version" className={`${quiet} w-full justify-between text-start`}><span className="min-w-0 truncate">{v.name} · {t("stage.stepsCount", { count: v.steps.length })}</span><span className="shrink-0 text-xs" suppressHydrationWarning>{formatDateTime(v.at, locale)}</span></button></li>)}</ul>
                    </details>
                  )}
                </section>
              ) : (
                <section data-testid="skill-start">
                  {fresh && skills.length > 0 && <button type="button" onClick={() => setFresh(false)} aria-label={t("details.back")} className="-ms-2 mt-1 flex h-11 w-11 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground lg:hidden"><ArrowLeft className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /></button>}
                  {sharedGone && <p role="status" className="surface-tight mb-3 text-[13px] text-foreground" data-testid="skill-link-gone">{t("stage.linkGone")}</p>}
                  {talking ? (
                    <div className="surface mt-6" data-testid="skill-from-talk">
                      <p className="text-sm font-semibold text-foreground">{t("stage.talkTitle")}</p>
                      <p className="mt-1 text-[13px] leading-relaxed text-muted">{t("stage.talkWhy")}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => void draft({ conversationId: talking })} disabled={busy !== null} data-testid="skill-from-talk-go" className="inline-flex min-h-[44px] items-center gap-2 rounded-item bg-foreground/15 px-4 text-[13px] font-semibold text-foreground transition-colors hover:bg-foreground/25 disabled:opacity-40">{busy === "draft" && <ThinkingIndicator size="sm" />}{t("stage.talkGo", { credits: price })}</button>
                        <button type="button" onClick={() => setTalking(null)} className={quiet}>{t("stage.offerNo")}</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h2 className="pt-6 text-lg font-semibold text-foreground">{t("stage.title")}</h2>
                      <p className="mt-1 text-sm leading-relaxed text-muted">{t("stage.why")}</p>
                      <button type="button" onClick={() => setOpen({ id: null, body: { name: "", whenUsed: "", steps: [""] }, kept: null, versions: [], from: "hand" })} data-testid="skill-by-hand" className={`${quiet} -ms-3 mt-2`}><Plus className="h-4 w-4" aria-hidden="true" />{t("stage.byHand")}</button>
                      <p className="mt-5 text-xs text-muted">{t("stage.readyTitle")}</p>
                      <ul className="mt-2 grid gap-2 sm:grid-cols-2" data-testid="skill-ready">
                        {ready.map((r) => <li key={r.name}><button type="button" onClick={() => setOpen({ id: null, body: r, kept: null, versions: [], from: "ready" })} className="surface-tight h-full w-full text-start transition-colors hover:bg-panel-hover"><span className="block text-sm font-medium text-foreground">{r.name}</span><span className="mt-0.5 block text-[12px] leading-relaxed text-muted">{r.whenUsed}</span></button></li>)}
                      </ul>
                    </>
                  )}
                </section>
              )}
            </div>
          </div>
          {!talking && open?.from !== "link" && (
            <div className="px-4 pb-4 sm:px-6">
              <div className="mx-auto max-w-[680px]">
                <ChatComposer
                  key={open?.id ?? "new"}
                  sending={busy === "draft"}
                  onStop={() => stop.current?.abort()}
                  onLengthChange={setLength}
                  onSend={(words) => { if (open?.id) void draft({ skillId: open.id, words }); else if (open) void draft({ words: `${words}\n\n${JSON.stringify(open.body)}` }); else void draft({ words }); }}
                  placeholder={open ? t("stage.changeThis") : t("stage.describe")}
                >
                  <p className="mt-1.5 text-[11px] text-muted" data-testid="skill-price">{t("stage.price", { credits: price })}</p>
                </ChatComposer>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
