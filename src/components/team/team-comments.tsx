"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { ProposalPrice, TeamProposal } from "@/components/team/team-proposal";
import { MOST_TEXT, threadsOf, type TeamComment } from "@/lib/team/comments";
import { IONEXA, asksIonexa, type Proposal } from "@/lib/team/proposal";

/** On a document's sections alone: what has been proposed, how long the document is, and whose it is. */
export type Proposals = { by: Record<string, Proposal>; chars: number; has: boolean; owner: string };

/** WHAT THE TEAM SAYS OF ONE PART (docs/QUEUE.md CO51.2; lib/team/comments.ts): threads, answers, names with @, and «settled». Somebody who only looks reads them. */
export function TeamComments({ item, part, label, parts, first, people, me, mayWrite, mayTakeAny, proposals = null }: { item: string; part: string; label: string; parts: { key: string; name: string }[]; first: TeamComment[]; people: string[]; /** One's own name, as the others will read it. */ me: string; mayWrite: boolean; mayTakeAny: boolean; proposals?: Proposals | null }) {
  const t = useTranslations("teamTalk"), locale = useLocale(), { addToast } = useToast(), when = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const [all, setAll] = useState(first), [open, setOpen] = useState<string | null>(null), [words, setWords] = useState(""), [busy, setBusy] = useState(false), [fresh, setFresh] = useState<string | null>(null), threads = threadsOf(all, part, parts);

  async function send(method: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>): Promise<{ comment?: TeamComment } | null> {
    setBusy(true);
    const d = await fetch("/api/team/comments", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
    setBusy(false);
    if (d?.ok) return d;
    addToast(d?.code === "not_found" || d?.code === "no_team" ? t("gone") : d?.code === "full" ? t("full") : d?.code === "rate_limited" ? t("tooMany") : t("failed"), "error");
    return null;
  }
  async function write(replyTo: string | null) {
    if (!words.trim() || busy) return;
    const d = await send("POST", { item, part, body: words, replyTo });
    if (!d?.comment) return;
    setAll((v) => [...v.map((c) => (c.id === replyTo ? { ...c, doneAt: null, doneBy: null } : c)), d.comment as TeamComment]);
    if (proposals && mayAsk && asksIonexa(words)) setFresh(d.comment.id);
    setWords(""); setOpen(null);
  }
  // The whole of a document is not written again from one comment: one section is, and that is what can be read before it is put in.
  const mayAsk = Boolean(proposals) && part !== "", names = mayAsk ? [IONEXA, ...people] : people;
  const form = (replyTo: string | null) => (
    <form data-testid="team-comment-form" onSubmit={(e) => { e.preventDefault(); void write(replyTo); }} className="mt-2">
      <textarea autoFocus dir="auto" rows={3} value={words} maxLength={MOST_TEXT} aria-label={replyTo ? t("answer") : t("writeOn", { part: label })} data-testid="team-comment-words" onChange={(e) => setWords(e.target.value)} className="input w-full resize-y" />
      {names.length > 0 && <div className="mt-1 flex flex-wrap gap-1" aria-label={t("name")} role="group">{names.map((name) => <button key={name} type="button" data-testid="team-name" onClick={() => setWords((w) => `${w}${w && !/\s$/.test(w) ? " " : ""}@${name} `.slice(0, MOST_TEXT))} className="min-h-[44px] rounded-item px-2.5 text-[13px] text-muted hover:bg-panel-hover hover:text-foreground">@{name}</button>)}</div>}
      {proposals && mayAsk && asksIonexa(words) && <ProposalPrice chars={proposals.chars} words={words.length} />}
      <div className="mt-1 flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !words.trim()} data-testid="team-comment-send" className="btn-outline">{busy && <ThinkingIndicator size="sm" />}{replyTo ? t("answer") : t("send")}</button>
        <button type="button" onClick={() => { setOpen(null); setWords(""); }} className="btn-quiet">{t("close")}</button>
      </div>
    </form>
  );
  const one = (c: TeamComment) => (
    <div data-testid="team-comment" className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-muted"><span dir="auto" className="font-semibold text-foreground">{c.author || t("somebody")}</span> · {when.format(new Date(c.at))}</p>
        <p dir="auto" className="mt-0.5 whitespace-pre-line break-words text-sm text-body">{c.body}</p>
        {proposals && (proposals.by[c.id] || (mayAsk && mayWrite && c.mine && asksIonexa(c.body))) && <TeamProposal item={item} id={c.id} first={proposals.by[c.id] ?? null} mine={c.mine && mayWrite} chars={proposals.chars} has={proposals.has && mayWrite} by={proposals.owner} mayLeave={mayWrite && (c.mine || proposals.has || mayTakeAny)} start={fresh === c.id} onUsed={() => setAll((v) => v.map((x) => (x.id === (c.replyTo ?? c.id) ? { ...x, doneAt: new Date().toISOString(), doneBy: me } : x)))} />}
      </div>
      {mayWrite && (c.mine || mayTakeAny) && <button type="button" disabled={busy} aria-label={t("takeBack")} title={t("takeBack")} data-testid="team-comment-back" onClick={async () => { if (await send("DELETE", { id: c.id })) setAll((v) => v.filter((x) => x.id !== c.id && x.replyTo !== c.id)); }} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground">✕</button>}
    </div>
  );
  if (!mayWrite && threads.length === 0) return null;
  return (
    <div data-testid="team-comments" data-part={part} className="mt-3">
      {threads.length > 0 && (
        <ul className="flex flex-col gap-2">
          {threads.map(({ first: c, answers }) => (
            <li key={c.id} data-testid="team-thread" data-done={Boolean(c.doneAt)} className={`rounded-item bg-panel p-3 ${c.doneAt ? "opacity-70" : ""}`}>
              {part === "" && c.partName && <p dir="auto" className="mb-1 text-[13px] text-muted">{t("wasOn", { part: c.partName })}</p>}
              {one(c)}
              {answers.length > 0 && <div className="mt-2 flex flex-col gap-2 border-s border-border ps-3">{answers.map((a) => <div key={a.id}>{one(a)}</div>)}</div>}
              {c.doneAt && <p data-testid="team-settled" className="mt-2 text-[13px] text-muted">{t("settledBy", { name: c.doneBy || t("somebody") })}</p>}
              {mayWrite && (open === c.id ? form(c.id) : (
                <div className="mt-1 flex flex-wrap gap-1">
                  <button type="button" data-testid="team-answer" onClick={() => { setWords(""); setOpen(c.id); }} className="btn-quiet">{t("answer")}</button>
                  <button type="button" disabled={busy} data-testid="team-settle" onClick={async () => { const done = !c.doneAt; if (await send("PATCH", { id: c.id, done })) setAll((v) => v.map((x) => (x.id === c.id ? { ...x, doneAt: done ? new Date().toISOString() : null, doneBy: done ? me : null } : x))); }} className="btn-quiet">{c.doneAt ? t("openAgain") : t("settle")}</button>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
      {mayWrite && (open === "new" ? form(null) : <button type="button" data-testid="team-comment-write" aria-label={t("writeOn", { part: label })} onClick={() => { setWords(""); setOpen("new"); }} className="btn-quiet mt-1">{t("write")}</button>)}
    </div>
  );
}
