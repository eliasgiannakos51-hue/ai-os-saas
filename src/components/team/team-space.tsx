"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { CopyButton } from "@/components/ui/copy-button";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { ACCESS, letsFor, mayInviteAs, mayRemove, type Access, type Act, type Lets, type Standing, type TeamKind } from "@/lib/team/space";

type Item = { id: string; kind: TeamKind; title: string; by: string; mine: boolean; at: string; /** Null before it can be changed. */ lets: Lets | null };
type Person = { id: string; name: string; email: string; access: Access; joined: boolean };
type Space = { standing: Standing; may: Act[]; owner: string; items: Item[]; people: Person[]; log: { id: string; who: string; what: "invited" | "joined" | "access" | "removed" | "shared" | "unshared" | "copied" | "kept" | "lets"; about: string; at: string }[]; business: { shared: boolean; name: string; written: boolean; own: boolean } };
type Own = { kind: TeamKind; id: string; title: string; at: string };

/** THE TEAM'S SPACE (docs/QUEUE.md TM46; the switch "team-space"; lib/team/space.ts): what is in common, who is in the team and what each may do, a link that asks somebody in, and what happened. Each part is drawn only for whom it does something; the routes ask again. */
export function TeamSpace() {
  const t = useTranslations("teamSpace"), locale = useLocale(), { addToast } = useToast();
  const [space, setSpace] = useState<Space | null>(null), [own, setOwn] = useState<Own[] | null>(null), [busy, setBusy] = useState<string | null>(null), [leaving, setLeaving] = useState<string | null>(null), [as, setAs] = useState<Access>("member"), [link, setLink] = useState<string | null>(null);
  const read = useCallback(async () => { const d = await fetch("/api/team/space").then((r) => r.json()).catch(() => null); if (d?.ok) setSpace(d as Space); }, []);
  useEffect(() => { void read(); }, [read]);
  const kinds: Record<TeamKind, string> = { document: t("kinds.document"), slides: t("kinds.slides"), sheet: t("kinds.sheet"), dashboard: t("kinds.dashboard"), whiteboard: t("kinds.whiteboard"), project: t("kinds.project") };
  const access: Record<Standing, string> = { owner: t("access.owner"), admin: t("access.admin"), member: t("access.member"), viewer: t("access.viewer") }, why: Record<Access, string> = { admin: t("accessWhy.admin"), member: t("accessWhy.member"), viewer: t("accessWhy.viewer") };
  const letsName: Record<Lets, string> = { see: t("lets.see"), comment: t("lets.comment"), write: t("lets.write") };
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }), moment = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  async function send(key: string, url: string, method: string, body: unknown): Promise<Record<string, unknown> | null> {
    setBusy(key);
    const d = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.ok) return d;
    addToast(d?.code === "there" ? t("there") : t("failed"), "error");
    return null;
  }
  async function openOwn() {
    if (own) return setOwn(null);
    setBusy("own");
    const d = await fetch("/api/team/space?mine=1").then((r) => r.json()).catch(() => null);
    setBusy(null);
    if (d?.ok) setOwn(d.mine as Own[]); else addToast(t("failed"), "error");
  }
  if (!space) return null;
  const can = (act: Act) => space.may.includes(act), field = "min-h-[44px] rounded-item bg-panel-hover px-3 text-sm text-foreground";
  const line = (l: Space["log"][number]) => { const v = { who: l.who, about: l.about }; return { invited: t("did.invited", v), joined: t("did.joined", v), access: t("did.access", v), removed: t("did.removed", v), shared: t("did.shared", v), unshared: t("did.unshared", v), copied: t("did.copied", v), lets: t("did.lets", v), kept: t("did.kept", v) }[l.what]; };
  return (
    <div data-testid="team-space" data-standing={space.standing} className="mb-6 flex flex-col gap-6">
      <section aria-labelledby="team-common" className="surface">
        <h2 id="team-common" className="text-base font-semibold text-foreground">{t("title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("why")}</p>
        {can("share") && <button type="button" onClick={() => void openOwn()} aria-expanded={own !== null} disabled={busy !== null} data-testid="team-add" className="btn-outline mt-3">{busy === "own" && <ThinkingIndicator size="sm" />}{own ? t("close") : t("add")}</button>}
        {own && (own.length === 0 ? <p data-testid="team-own-none" className="mt-3 text-sm text-body">{t("addNone")}</p> : (
          <ul data-testid="team-own" className="mt-3 max-h-80 overflow-y-auto rounded-item bg-panel-hover p-1">
            {own.map((o) => <li key={`${o.kind}:${o.id}`}><button type="button" disabled={busy !== null} data-testid="team-own-item" onClick={async () => { if (await send("share", "/api/team/space", "POST", { kind: o.kind, id: o.id })) { setOwn(null); await read(); } }} className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-item px-3 text-start text-sm text-foreground hover:bg-panel"><span dir="auto" className="min-w-0 truncate">{o.title}</span><span className="shrink-0 text-[13px] text-muted">{kinds[o.kind]}</span></button></li>)}
          </ul>
        ))}
        {space.items.length === 0 ? <p data-testid="team-empty" className="mt-4 text-sm text-body">{t("empty")}</p> : (
          <ul data-testid="team-items" className="mt-4 flex flex-col">
            {space.items.map((i) => (
              <li key={i.id} data-testid="team-item" data-kind={i.kind} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
                <Link href={`/dashboard/team?item=${i.id}`} className="flex min-h-[44px] min-w-0 flex-1 basis-52 flex-col justify-center hover:underline">
                  <span dir="auto" className="break-words text-sm text-foreground">{i.title || kinds[i.kind]}</span>
                  <span className="text-[13px] text-muted">{[kinds[i.kind], i.mine ? t("mine") : t("by", { name: i.by }), day.format(new Date(i.at))].join(" · ")}</span>
                </Link>
                {i.lets && (can(i.mine ? "take_back_own" : "take_back_any") ? (
                  <select value={i.lets} disabled={busy !== null} aria-label={t("letsOf", { what: i.title })} data-testid="team-lets" onChange={async (e) => { if (await send(i.id, "/api/team/space", "PATCH", { item: i.id, lets: e.target.value })) await read(); }} className={field}>{letsFor(i.kind).map((l) => <option key={l} value={l}>{letsName[l]}</option>)}</select>
                ) : <span className="text-[13px] text-muted">{letsName[i.lets]}</span>)}
                {can(i.mine ? "take_back_own" : "take_back_any") && <button type="button" disabled={busy !== null} aria-label={t("takeBack", { what: i.title })} title={t("takeBack", { what: i.title })} data-testid="team-take-back" onClick={async () => { if (await send(i.id, "/api/team/space", "DELETE", { id: i.id })) await read(); }} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground disabled:opacity-40">{busy === i.id ? <ThinkingIndicator size="sm" /> : "✕"}</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="team-people" className="surface">
        <h2 id="team-people" className="text-base font-semibold text-foreground">{t("people")}</h2>
        <p className="mt-1 text-sm text-muted">{t("ownerIs", { name: space.owner })}</p>
        <ul data-testid="team-people" className="mt-3 flex flex-col">
          {space.people.map((p) => {
            const who = p.name || p.email;
            return (
              <li key={p.id} data-testid="team-person" data-access={p.access} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="min-w-0 flex-1 basis-44"><span dir="auto" className="block break-words text-sm text-foreground">{who}</span>{(!p.joined || (p.name && p.email)) && <span className="block break-all text-[13px] text-muted">{p.joined ? p.email : t("waiting")}</span>}</span>
                {can("set_access") ? (
                  <select value={p.access} disabled={busy !== null} aria-label={t("accessOf", { who })} data-testid="team-access" onChange={async (e) => { if (await send(p.id, "/api/team/space", "PATCH", { member: p.id, access: e.target.value })) await read(); }} className={field}>{ACCESS.map((a) => <option key={a} value={a}>{access[a]}</option>)}</select>
                ) : <span className="text-[13px] text-muted">{access[p.access]}</span>}
                {mayRemove(space.standing, p.access) && can("remove") && <button type="button" disabled={busy !== null} aria-label={t("remove", { who })} title={t("remove", { who })} data-testid="team-remove" onClick={() => setLeaving(leaving === p.id ? null : p.id)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground disabled:opacity-40">✕</button>}
                {leaving === p.id && (
                  <div role="group" aria-label={t("remove", { who })} data-testid="team-leaving" className="basis-full rounded-item bg-panel-hover p-3">
                    <p className="text-sm text-body">{t("removeWhy")}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" disabled={busy !== null} data-testid="team-remove-yes" onClick={async () => { if (await send(p.id, "/api/team/remove", "POST", { memberId: p.id })) { setLeaving(null); await read(); } }} className="btn-outline">{busy === p.id && <ThinkingIndicator size="sm" />}{t("removeYes")}</button>
                      <button type="button" onClick={() => setLeaving(null)} className="btn-quiet">{t("leave")}</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {can("invite") && (
          <div data-testid="team-link" className="mt-4">
            <h3 className="text-sm font-semibold text-foreground">{t("link")}</h3>
            <p className="mt-1 text-[13px] text-muted">{t("linkWhy", { days: 7 })}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-[13px] text-muted">{t("linkAs")}<select value={as} data-testid="team-link-as" onChange={(e) => { setAs(e.target.value as Access); setLink(null); }} className={field}>{ACCESS.filter((a) => mayInviteAs(space.standing, a)).map((a) => <option key={a} value={a}>{access[a]}</option>)}</select></label>
              <button type="button" disabled={busy !== null} data-testid="team-link-make" onClick={async () => { const d = await send("link", "/api/team/join", "POST", { access: as }); if (d) { setLink(String(d.url)); await read(); } }} className="btn-outline">{busy === "link" && <ThinkingIndicator size="sm" />}{t("linkMake")}</button>
            </div>
            <p className="mt-2 text-[13px] text-muted">{why[as]}</p>
            {link && <div className="mt-3 flex flex-wrap items-center gap-2"><code data-testid="team-link-url" dir="ltr" className="min-w-0 flex-1 basis-52 break-all rounded-item bg-panel-hover px-3 py-2 text-[13px] text-foreground">{link}</code><CopyButton text={link} /><p className="basis-full text-[13px] text-muted">{t("linkOnce")}</p></div>}
          </div>
        )}
      </section>

      {(space.standing === "owner" || space.business.shared) && (
        <section aria-labelledby="team-business" data-testid="team-business" data-shared={space.business.shared} className="surface">
          <h2 id="team-business" className="text-base font-semibold text-foreground">{t("business.title")}</h2>
          {space.standing !== "owner" ? <p className="mt-1 text-sm text-body">{space.business.own ? t("business.yours") : t("business.uses", { name: space.business.name || space.owner })}</p> : !space.business.written ? (
            <><p className="mt-1 text-sm text-body">{t("business.none")}</p><Link href="/dashboard/my-business" data-testid="team-business-write" className="btn-quiet mt-2">{t("business.write")}</Link></>
          ) : (
            <label className="mt-1 flex min-h-[44px] cursor-pointer items-start gap-3 text-sm text-body"><input type="checkbox" checked={space.business.shared} disabled={busy !== null} data-testid="team-business-share" onChange={async (e) => { if (await send("business", "/api/team/space", "PATCH", { business: e.target.checked })) await read(); }} className="mt-1 h-5 w-5 shrink-0" /><span>{t("business.share", { name: space.business.name || t("business.title") })}</span></label>
          )}
        </section>
      )}

      {can("see_log") && space.log.length > 0 && (
        <details data-testid="team-log" className="surface">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-base font-semibold text-foreground">{t("log")}</summary>
          <ul className="mt-2 flex flex-col gap-2 text-sm text-body">{space.log.map((l) => <li key={l.id} dir="auto" className="break-words">{line(l)} <span className="text-[13px] text-muted">{moment.format(new Date(l.at))}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}
