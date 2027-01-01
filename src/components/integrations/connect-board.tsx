"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Check, Lock, Search, X } from "lucide-react";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useToast } from "@/components/toast/toast-context";
import { McpApps } from "@/components/integrations/mcp-apps";
import { TelegramConnect, type TelegramState } from "@/components/integrations/telegram-connect";
import { PROVIDERS, type IntegrationSummary, type ProviderId } from "@/lib/integrations/providers";
import type { McpServerSummary } from "@/lib/mcp/types";
import { matchesSearch } from "@/lib/text/search-match";

export type ReadEvent = { at: string; items: number; ok: boolean; source: string };
type Chosen = { kind: "provider"; id: ProviderId } | { kind: "server"; id: string } | { kind: "app"; id: string } | { kind: "telegram" } | { kind: "address" };
type Line = { when: string; what: string };

/** What is drawn of one app on the right: the four parts of the approved panel. */
type Panel = { can: string[]; waits: string[]; cannot: string[]; lines: Line[]; exact: string[] };

const FIRST_LINES = 5;

/**
 * CONNECT, AS THE APPROVED SCREEN SHOWS IT (docs/design/approved/02-Connect.png,
 * «12. CONNECT: ΝΕΑ ΟΘΟΝΗ»), behind the switch "connect-stage": the apps on the
 * left, the chosen one on the right.
 *
 * NOTHING HERE PROMISES WHAT IS NOT SO. An app is drawn only when it can be
 * connected on this deployment today; what Ionexa cannot do there stands beside
 * what it can; the last reads are the log the server keeps
 * (integration_sync_log, mcp_servers.activity), counts and times and never
 * contents.
 */
export function ConnectBoard({ integrations, readEvents, shown, cardsAllowed, encryptionReady, mcpServers, mcpCap, knownApps, telegram }: {
  integrations: IntegrationSummary[];
  /** By the connection's id, newest first. */
  readEvents: Record<string, ReadEvent[]>;
  shown: ProviderId[];
  /** False when the plan has no such connections: they are not offered then. */
  cardsAllowed: boolean;
  encryptionReady: boolean;
  mcpServers: McpServerSummary[];
  mcpCap: number;
  knownApps: { id: string; name: string; url: string }[];
  telegram: TelegramState | null;
}) {
  const t = useTranslations("dashboard.integrations.board");
  const tOld = useTranslations("dashboard.integrations");
  const tMcp = useTranslations("dashboard.integrations.mcp");
  const locale = useLocale();
  const router = useRouter();
  const { addToast } = useToast();
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const [servers, setServers] = useState(mcpServers);
  const [chosen, setChosen] = useState<Chosen | null>(() => {
    const back = params.get("app");
    if (back && mcpServers.some((s) => s.id === back)) return { kind: "server", id: back };
    const first = integrations.find((i) => i.status === "connected" && shown.includes(i.provider));
    return first ? { kind: "provider", id: first.provider } : null;
  });
  const [openedByHand, setOpenedByHand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const [exact, setExact] = useState(false);
  const [ending, setEnding] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => setServers(mcpServers), [mcpServers]);

  // The outcome of a round trip through somebody's sign-in comes back in the address.
  const status = params.get("status");
  useEffect(() => {
    if (!status) return;
    const said: Record<string, string> = {
      connected: tOld("status.connected"), cancelled: tOld("status.cancelled"), expired: tOld("status.expired"), invalid_state: tOld("status.invalid_state"), invalid_response: tOld("status.invalid_response"),
      exchange_failed: tOld("status.exchange_failed"), missing_scopes: tOld("status.missing_scopes"), save_failed: tOld("status.save_failed"), provider_error: tOld("status.provider_error"), no_tools: tMcp("errors.no_tools"),
    };
    addToast(said[status] ?? tOld("status.error"), status === "connected" ? "success" : "error");
    router.replace("/dashboard/integrations");
  }, [status, addToast, router, tOld, tMcp]);

  function choose(next: Chosen) {
    setChosen(next);
    setOpenedByHand(true);
    setAll(false);
    setExact(false);
    setEnding(false);
    requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: window.innerWidth >= 1024 }));
  }

  /** Begins the sign-in on the app's own page; false when it has none. */
  async function signIn(name: string, url: string, quiet = false): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch("/api/mcp/oauth/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, url }) });
      const data = await res.json().catch(() => null);
      if (data?.ok && /^https?:\/\//.test(String(data.address))) {
        window.location.assign(String(data.address));
        return true;
      }
      if (!quiet) addToast(data?.code === "limit" ? tMcp("errors.limit", { cap: mcpCap }) : data?.code === "rate_limited" ? tMcp("errors.rate_limited") : t("signInFailed", { name }), "error");
    } catch {
      if (!quiet) addToast(t("signInFailed", { name }), "error");
    }
    setBusy(false);
    return false;
  }

  async function end(what: Chosen) {
    if (!ending) {
      setEnding(true);
      return;
    }
    setEnding(false);
    setBusy(true);
    try {
      if (what.kind === "provider") {
        const data = await (await fetch(`/api/integrations/${what.id}`, { method: "DELETE" })).json();
        if (!data.ok) throw new Error("refused");
        addToast(data.revokedAtProvider ? tOld("disconnectSuccess") : tOld("disconnectLocalOnly"));
      } else if (what.kind === "server") {
        const data = await (await fetch(`/api/mcp/${what.id}`, { method: "DELETE" })).json();
        if (!data.ok) throw new Error("refused");
        setServers((list) => list.filter((s) => s.id !== what.id));
        addToast(t("ended"));
      }
      setChosen(null);
      setOpenedByHand(false);
      router.refresh();
    } catch {
      addToast(tOld("disconnectError"), "error");
    } finally {
      setBusy(false);
    }
  }

  const when = (iso: string) => {
    const d = new Date(iso);
    const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const ago = Math.round((day(new Date()) - day(d)) / 86_400_000);
    const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return ago === 0 || ago === 1 ? `${new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-ago, "day")} ${time}` : d.toLocaleDateString(locale, { day: "numeric", month: "short" });
  };

  // Literal keys, so the message slicer can bound them.
  const words: Record<ProviderId, { line: string } & Omit<Panel, "lines" | "exact">> = {
    gmail: { line: t("gmail.line"), can: [t("gmail.can1"), t("gmail.can2")], waits: [], cannot: [t("gmail.no1"), t("gmail.no2"), t("gmail.no3")] },
    google_drive: { line: t("drive.line"), can: [t("drive.can1"), t("drive.can2")], waits: [], cannot: [t("drive.no1"), t("drive.no2")] },
    google_calendar: { line: t("calendar.line"), can: [t("calendar.can1"), t("calendar.can2")], waits: [], cannot: [t("calendar.no1"), t("calendar.no2")] },
    slack: { line: t("slack.line"), can: [t("slack.can1")], waits: [t("slack.waits1")], cannot: [t("slack.no1"), t("slack.no2")] },
  };
  const readLine = (e: ReadEvent): Line => ({
    when: when(e.at),
    what: !e.ok ? t("readFailed") : e.source === "agent" ? t("readAgent", { count: e.items }) : e.source === "chat" ? t("readChat", { count: e.items }) : t("readOther", { count: e.items }),
  });

  const find = (name: string) => matchesSearch(name, query.trim());
  const byProvider = new Map(integrations.map((i) => [i.provider, i]));
  const mine = PROVIDERS.filter((p) => byProvider.has(p.id) && find(p.name));
  const offered = cardsAllowed ? PROVIDERS.filter((p) => shown.includes(p.id) && !byProvider.has(p.id) && find(p.name)) : [];
  const myServers = servers.filter((s) => find(s.name));
  const offeredApps = knownApps.filter((a) => !servers.some((s) => s.url.replace(/\/+$/, "") === a.url.replace(/\/+$/, "")) && find(a.name));
  const telegramOn = telegram?.status === "connected";
  const showTelegram = telegram !== null && find("Telegram");
  const connectedCount = mine.length + myServers.length + (telegramOn && showTelegram ? 1 : 0);

  const is = (c: Chosen) => JSON.stringify(c) === JSON.stringify(chosen);
  const mark = (name: string, large = false) => (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-item bg-panel font-semibold text-foreground ${large ? "h-11 w-11 text-base" : "h-9 w-9 text-sm"}`}>{[...name][0]?.toLocaleUpperCase(locale)}</span>
  );
  const dot = (ok: boolean) => <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${ok ? "bg-success" : "bg-warning"}`} />;

  const connectedRow = (key: string, c: Chosen, name: string, line: string, ok: boolean, said: string) => (
    <li key={key}>
      <button type="button" onClick={() => choose(c)} aria-pressed={is(c)} data-testid="connect-row" data-app={key} className={`panel-frame flex min-h-[64px] w-full items-center gap-3 px-3 py-3 text-start ${is(c) ? "bg-panel-hover ring-1 ring-foreground" : "hover:bg-panel-hover"}`}>
        {mark(name)}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-foreground">{name}</span>
          <span className="block truncate text-xs text-muted">{line}</span>
        </span>
        <span className="hidden items-center gap-1.5 text-xs text-muted sm:inline-flex">{dot(ok)}{said}</span>
        <span className="chip-link pointer-events-none text-foreground max-sm:hidden" aria-hidden="true">{t("manage")}</span>
        <span className="sm:hidden">{dot(ok)}<span className="sr-only">{said}</span></span>
      </button>
    </li>
  );
  const offeredTile = (key: string, c: Chosen, name: string) => (
    <li key={key}>
      <button type="button" onClick={() => choose(c)} aria-pressed={is(c)} data-testid="connect-offer" data-app={key} className={`panel-frame flex min-h-[60px] w-full items-center gap-3 px-3 py-2.5 text-start ${is(c) ? "bg-panel-hover ring-1 ring-foreground" : "hover:bg-panel-hover"}`}>
        {mark(name)}
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{name}</span>
        <span className="chip-link pointer-events-none text-foreground" aria-hidden="true">{t("connect")}</span>
      </button>
    </li>
  );

  const list = (title: string, icon: ReactNode, items: readonly string[], testId: string) =>
    items.length > 0 && (
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <ul data-testid={testId} className="space-y-2">
          {items.map((line) => (
            <li key={line} className="flex gap-2.5 text-sm leading-relaxed text-body">
              <span className="mt-1 shrink-0">{icon}</span>
              <span className="min-w-0 break-words">{line}</span>
            </li>
          ))}
        </ul>
      </section>
    );

  const details = (o: { name: string; said: string; ok: boolean; panel: Panel; body?: ReactNode; again?: () => void; onEnd: Chosen }) => (
    <div className="flex flex-1 flex-col gap-6">
      <header className="flex items-center gap-3">
        {mark(o.name, true)}
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-foreground">{o.name}</h2>
          <p className="flex items-center gap-1.5 text-xs text-muted">{dot(o.ok)}<span className="min-w-0 truncate">{o.said}</span></p>
        </div>
      </header>
      {o.again && !o.ok && (
        <button type="button" disabled={busy} onClick={o.again} data-testid="connect-again" className="btn-outline self-start font-semibold">{t("again")}</button>
      )}
      {o.body}
      {list(t("can"), <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />, o.panel.can, "connect-can")}
      {list(t("waits"), <Lock className="h-3.5 w-3.5 text-foreground" aria-hidden="true" />, o.panel.waits, "connect-waits")}
      {list(t("cannot"), <X className="h-3.5 w-3.5 text-muted" aria-hidden="true" />, o.panel.cannot, "connect-cannot")}
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-foreground">{t("activity")}</h3>
        {o.panel.lines.length === 0 ? (
          <p className="text-sm text-muted">{t("noActivity")}</p>
        ) : (
          <ul data-testid="connect-activity" className="space-y-1.5">
            {(all ? o.panel.lines : o.panel.lines.slice(0, FIRST_LINES)).map((l, i) => (
              <li key={i} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 text-sm">
                <span className="text-muted">{l.when}</span>
                <span className="break-words text-body">{l.what}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {exact && (
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold text-foreground">{tOld("scopesLabel")}</h3>
          <ul data-testid="connect-exact" className="space-y-1">
            {o.panel.exact.map((s) => <li key={s} className="break-all font-mono text-xs text-muted">{s}</li>)}
          </ul>
        </section>
      )}
      <footer className="mt-auto flex flex-wrap items-center gap-2 pt-2">
        {o.panel.exact.length > 0 && <button type="button" aria-pressed={exact} onClick={() => setExact((v) => !v)} data-testid="connect-permissions" className="chip-link">{t("permissions")}</button>}
        {o.panel.lines.length > FIRST_LINES && <button type="button" aria-pressed={all} onClick={() => setAll((v) => !v)} data-testid="connect-all" className="chip-link">{all ? t("seeLess") : t("seeAll")}</button>}
        <button type="button" disabled={busy} onClick={() => void end(o.onEnd)} data-testid="connect-end" className="ms-auto inline-flex min-h-[44px] items-center gap-2 rounded-item px-2 text-sm text-danger hover:bg-panel-hover disabled:opacity-50">
          {busy && <ThinkingIndicator size="sm" />}
          {ending ? t("sureEnd") : tOld("disconnect")}
        </button>
      </footer>
    </div>
  );

  function panel(): ReactNode {
    if (!chosen) return <p className="text-sm leading-relaxed text-muted">{t("pick")}</p>;
    if (chosen.kind === "provider") {
      const meta = PROVIDERS.find((p) => p.id === chosen.id)!;
      const it = byProvider.get(chosen.id);
      const w = words[chosen.id];
      if (it) {
        const ok = it.status === "connected";
        return details({
          name: meta.name,
          ok,
          said: ok ? (it.account_label ? t("connectedAs", { name: it.account_label }) : tOld("statusConnected")) : it.status === "expired" ? tOld("statusExpired") : it.status === "revoked" ? tOld("statusRevoked") : tOld("statusError"),
          panel: { ...w, lines: (readEvents[it.id] ?? []).map(readLine), exact: meta.scopes },
          again: shown.includes(meta.id) ? () => window.location.assign(`/api/integrations/${meta.id}/connect`) : undefined,
          onEnd: chosen,
        });
      }
      return (
        <div className="space-y-6" data-testid="integration-consent">
          <header className="flex items-center gap-3">{mark(meta.name, true)}<h2 className="text-lg font-semibold text-foreground">{meta.name}</h2></header>
          <p className="text-sm leading-relaxed text-body">{meta.id === "gmail" ? tOld("providers.gmail.consent") : meta.id === "google_drive" ? tOld("providers.googleDrive.consent") : meta.id === "google_calendar" ? tOld("providers.googleCalendar.consent") : tOld("providers.slack.consent")}</p>
          {list(t("can"), <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />, w.can, "connect-can")}
          {list(t("waits"), <Lock className="h-3.5 w-3.5 text-foreground" aria-hidden="true" />, w.waits, "connect-waits")}
          {list(t("cannot"), <X className="h-3.5 w-3.5 text-muted" aria-hidden="true" />, w.cannot, "connect-cannot")}
          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold text-foreground">{tOld("scopesLabel")}</h3>
            <ul data-testid="connect-exact" className="space-y-1">{meta.scopes.map((s) => <li key={s} className="break-all font-mono text-xs text-muted">{s}</li>)}</ul>
          </section>
          {encryptionReady ? (
            <a href={`/api/integrations/${meta.id}/connect`} data-testid="connect-go" className="btn-outline inline-flex font-semibold">{tOld("consentApprove", { name: meta.name })}</a>
          ) : (
            <p className="text-sm text-warning">{tOld("notConfigured")}</p>
          )}
          <p className="text-xs leading-relaxed text-muted">{tOld("consentPointRevoke")}</p>
        </div>
      );
    }
    if (chosen.kind === "app") {
      const app = knownApps.find((a) => a.id === chosen.id);
      if (!app) return null;
      return (
        <div className="space-y-6">
          <header className="flex items-center gap-3">{mark(app.name, true)}<div className="min-w-0"><h2 className="text-lg font-semibold text-foreground">{app.name}</h2><p className="truncate text-xs text-muted">{new URL(app.url).host}</p></div></header>
          <p className="text-sm leading-relaxed text-body">{t("signInWhat", { name: app.name })}</p>
          {list(t("can"), <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />, [t("server.can")], "connect-can")}
          {list(t("waits"), <Lock className="h-3.5 w-3.5 text-foreground" aria-hidden="true" />, [t("server.waits")], "connect-waits")}
          {list(t("cannot"), <X className="h-3.5 w-3.5 text-muted" aria-hidden="true" />, [t("server.no1"), t("server.no2")], "connect-cannot")}
          <button type="button" disabled={busy} onClick={() => void signIn(app.name, app.url)} data-testid="connect-go" className="btn-outline font-semibold">
            {busy && <ThinkingIndicator size="sm" />}
            {t("signIn", { name: app.name })}
          </button>
        </div>
      );
    }
    if (chosen.kind === "server") {
      const s = servers.find((x) => x.id === chosen.id);
      if (!s) return <p className="text-sm leading-relaxed text-muted">{t("pick")}</p>;
      const named = (list: typeof s.tools) => (list.length === 0 ? [] : list.slice(0, 6).map((x) => x.description ? `${x.name} — ${x.description.split(/(?<=[.!?])\s/)[0].slice(0, 120)}` : x.name));
      return details({
        name: s.name,
        ok: s.status === "connected",
        said: s.status === "connected" ? `${s.host} · ${tMcp("toolsCount", { count: s.tools.length })}` : tMcp("statusError"),
        panel: {
          can: named(s.tools.filter((x) => x.readOnly)),
          waits: named(s.tools.filter((x) => !x.readOnly)),
          cannot: [t("server.no1"), t("server.no2")],
          lines: s.activity.map((u) => ({ when: when(u.at), what: !u.ok ? t("usedFailed", { tool: u.tool }) : u.pressed ? t("usedPressed", { tool: u.tool }) : t("used", { tool: u.tool }) })),
          exact: s.tools.map((x) => `${x.name} · ${x.readOnly ? tMcp("readOnly") : tMcp("needsPress")}`),
        },
        body: <McpApps key={s.id} initialServers={servers} cap={mcpCap} view={{ kind: "server", id: s.id }} />,
        again: s.signedIn ? () => void signIn(s.name, s.url) : undefined,
        onEnd: chosen,
      });
    }
    if (chosen.kind === "telegram") return telegram && <TelegramConnect initialState={telegram} />;
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-foreground">{t("address")}</h2>
        <p className="text-sm leading-relaxed text-body">{t("addressWhat")}</p>
        <McpApps initialServers={servers} cap={mcpCap} view={{ kind: "add" }} onServers={(next) => { setServers(next); if (next.length > servers.length) choose({ kind: "server", id: next[0].id }); }} onSignIn={(name, url) => signIn(name, url, true)} />
      </div>
    );
  }

  return (
    <div data-testid="connect-board" className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className={`space-y-5 px-4 py-5 sm:px-6 ${openedByHand ? "max-lg:hidden" : ""}`}>
        <label className="field-box flex min-h-[48px] items-center gap-3 px-4">
          <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <span className="sr-only">{t("find")}</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("find")} data-testid="connect-find" className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted" />
        </label>
        {connectedCount > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-xs font-medium text-muted">{t("connected", { count: connectedCount })}</h2>
            <ul className="space-y-2.5">
              {mine.map((p) => {
                const it = byProvider.get(p.id)!;
                return connectedRow(p.id, { kind: "provider", id: p.id }, p.name, words[p.id].line, it.status === "connected", it.status === "connected" ? tOld("statusConnected") : it.status === "expired" ? tOld("statusExpired") : tOld("statusError"));
              })}
              {myServers.map((s) => connectedRow(s.id, { kind: "server", id: s.id }, s.name, s.host, s.status === "connected", s.status === "connected" ? tOld("statusConnected") : tMcp("statusError")))}
              {telegramOn && showTelegram && connectedRow("telegram", { kind: "telegram" }, "Telegram", t("telegramLine"), true, tOld("statusConnected"))}
            </ul>
          </section>
        )}
        <section className="space-y-2.5">
          <h2 className="text-xs font-medium text-muted">{t("available")}</h2>
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {offered.map((p) => offeredTile(p.id, { kind: "provider", id: p.id }, p.name))}
            {offeredApps.map((a) => offeredTile(a.id, { kind: "app", id: a.id }, a.name))}
            {showTelegram && !telegramOn && offeredTile("telegram", { kind: "telegram" }, "Telegram")}
            {(query.trim() === "" || find(t("address"))) && offeredTile("address", { kind: "address" }, t("address"))}
          </ul>
        </section>
        <p className="text-xs leading-relaxed text-muted">{t("note")}</p>
      </div>
      <aside ref={panelRef} tabIndex={-1} aria-live="polite" data-testid="connect-panel" className={`flex flex-col bg-panel/40 px-4 py-5 outline-none sm:px-6 lg:sticky lg:top-0 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto lg:border-s lg:border-divider ${openedByHand ? "" : "max-lg:hidden"}`}>
        <button type="button" onClick={() => setOpenedByHand(false)} data-testid="connect-back" className="mb-3 inline-flex min-h-[44px] items-center gap-2 self-start text-sm text-muted hover:text-foreground lg:hidden">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t("back")}
        </button>
        {panel()}
      </aside>
    </div>
  );
}
