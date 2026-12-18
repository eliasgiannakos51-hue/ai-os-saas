"use client";

import { RepeatThis, ScheduleList } from "@/components/pilot/iowork-schedules";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatDateTime } from "@/lib/format-number";
import { History, Plus, Trash2, FolderOpen, Laptop, Monitor, Send, CheckCircle2, ExternalLink, ArrowRight, Globe, FileText, Music, Video, Mail, MessageSquare, ShoppingCart, Calendar, Map, Languages, Search, XCircle, AlertTriangle } from "lucide-react";
import { batchFinished, madeFiles, missedSteps, missedSummary, openedPages, progressOf, stepStates, stepsDone } from "@/lib/iowork/progress";
import { planCommand, type PilotPlan, type PilotPrevious, type PilotStepKey } from "@/lib/pilot/intent";
import { ChatComposer, type ChatComposerHandle } from "@/components/chat/chat-composer";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { useCredits } from "@/components/credits/credits-context";
import type { PilotAiPlan } from "@/lib/pilot/ai-plan";
import type { IoworkCommand } from "@/lib/iowork/commands";
import { IOWORK_DOWNLOADS } from "@/lib/iowork/downloads";

/**
 * IONEXA Pilot — say it, confirm it, watch it open.
 *
 * Run: node scripts/tests/pilot-intent.test.mjs
 * Drawn by: src/app/dashboard/iowork/page.tsx (switch "iowork-tool") — the
 *          owner merged Pilot into IOWork on 2026-12-03: one tile, this
 *          screen, with the connected computers one press away.
 * Plans with: src/lib/pilot/intent.ts
 *
 * WHAT IS REAL. A command becomes an address (a YouTube video at its
 * second, a search already typed, a new Doc, a route on the map); the
 * screen shows the steps that address carries out, and NOTHING opens
 * until the person presses Confirm. Then it opens, in a new tab, from
 * that press — a browser only lets a page open a tab from a click.
 *
 * ON THE COMPUTER. With a computer connected through the IOWork app, the
 * model may answer with one named operation for it (lib/iowork/commands.ts).
 * Confirm sends it (api/iowork/commands); the computer checks it against
 * its own rules and, for any change, waits for a press ON THE COMPUTER —
 * this screen follows the request and says which of those it is waiting
 * for, never "done" before the computer said so.
 *
 * A command nothing can carry out is answered with that sentence, never
 * with steps that do not happen.
 */

const C = {
  bg: "#0B0D16",
  panel: "#101321",
  node: "#151A2B",
  border: "#252C40",
  text: "#F5F7FF",
  textSub: "#9299AC",
  blue: "#2684FF",
  green: "#20C997",
  purple: "#8B5CF6",
  orange: "#F59E0B",
  red: "#EF4444",
} as const;

/** A plan from the rules, or from the model (lib/pilot/ai-plan.ts), which
 *  names its app and writes its own steps and note. */
type OpenPlan = Extract<PilotPlan, { kind: "open" }> & { appLabel?: string; stepText?: string[]; note?: string };
type PilotStatus =
  | "thinking" | "awaiting" | "opened" | "openingApp" | "openedApp" | "appUnsure" | "blocked" | "cancelled"
  | "unsupported" | "needsLink" | "noCredits" | "aiFailed" | "noting" | "noted" | "noteFailed"
  | "needsComputer"
  | "computerSending" | "computerWaiting" | "computerApprove" | "computerRunning" | "computerDone" | "computerRefused" | "computerFailed" | "computerExpired" | "computerStopped";

/** One operation for the connected computer, and what it answered. */
type ComputerPlan = {
  command: IoworkCommand;
  device: { id: string; label: string };
  stepText: string[];
  note?: string;
  commandId?: string;
  result?: Record<string, unknown> | null;
};

/** Something Pilot will save to Notes on Confirm (lib/pilot/intent.ts readNoteCommand, or the model). */
type NotePlan = { title: string; body: string; stepText?: string[] };

type PilotMessage =
  | { id: string; role: "user"; text: string; at: Date }
  | { id: string; role: "pilot"; plan: OpenPlan | null; status: PilotStatus; at: Date; needName?: string; note?: string; failReason?: string; notePlan?: NotePlan; computer?: ComputerPlan; waitingComputer?: Omit<ComputerPlan, "device"> };

/** How long the screen follows a command: the person may take a while to press Approve. */
// Past the computer's own ceiling for a screen task (8 hours since
// 2026-12-11, core screen.rs) with room for a list of several: a long
// job is followed to its end, not dropped half way.
/** How long a kept list waits for a computer to connect before it stops looking. */
const WAIT_FOR_COMPUTER_MS = 30 * 60 * 1000;
/** A computer that asked for work this recently is listening (the app asks every few seconds). */
const LIVE_WITHIN_MS = 90_000;
/** Where this browser keeps the IOWork conversation, and how much of it. */
const STORE_KEY = "iowork-chat-v1";
const CHAT_ID_KEY = "iowork-chat-id-v1";
/** A save to the account waits this long after the last change. */
const SAVE_AFTER_MS = 800;

/** Messages back from storage or the account: dates as dates. */
function revive(list: PilotMessage[]): PilotMessage[] {
  return (Array.isArray(list) ? list : []).map((m) => ({ ...m, at: new Date(m.at) }));
}

/**
 * The folders a job worked in, for «Άνοιξε στον υπολογιστή»: a folder it
 * made or opened, and the folder of every file it wrote, copied, moved,
 * renamed or saved a screenshot in. At most five, in the order met.
 */
function touchedFolders(command: IoworkCommand): string[] {
  const steps: { kind: string; args: Record<string, unknown> }[] =
    command.kind === "batch" && Array.isArray((command.args as { steps?: unknown }).steps)
      ? ((command.args as { steps: { kind: string; args: Record<string, unknown> }[] }).steps)
      : [{ kind: command.kind, args: command.args as Record<string, unknown> }];
  const out: string[] = [];
  const add = (p: unknown, isFolder: boolean) => {
    if (typeof p !== "string" || !p.includes("/") && !isFolder) return;
    const folder = isFolder ? p : p.slice(0, p.lastIndexOf("/"));
    if (folder && !out.includes(folder)) out.push(folder);
  };
  for (const st of steps) {
    const a = st.args ?? {};
    if (st.kind === "create_dir" || st.kind === "open_folder") add(a.path, true);
    else if (st.kind === "screenshot" || st.kind === "download" || st.kind === "rename_many") add(a.folder, true);
    else if (st.kind === "write_file" || st.kind === "rename" || st.kind === "research" || st.kind === "make_file") add(a.path, false);
    else if (st.kind === "copy" || st.kind === "move") add(a.to, false);
  }
  return out.slice(0, 5);
}
const KEPT_MESSAGES = 60;
/** How long a command may sit untaken before the chat says IOWork is not listening. */
const NOT_PICKED_MS = 20_000;
const COMPUTER_FOLLOW_MS = 24 * 60 * 60 * 1000;
const COMPUTER_POLL_MS = 1500;
/** The one wait in this screen: between two questions to api/iowork/commands about a real request. */
const pauseBeforeAsking = () => new Promise<void>((resolve) => window.setTimeout(resolve, COMPUTER_POLL_MS));

/** The usual folders the computer asks for («Documents»), said as one list, or "". */
function needsFolders(result: Record<string, unknown> | null | undefined): string {
  const f = result?.needsFolders;
  return Array.isArray(f) ? f.filter((x): x is string => typeof x === "string").join(", ") : "";
}

/** Why the computer did not do it: its rules' reason, or a screen task's last sentence. */
function computerReason(result: Record<string, unknown> | null | undefined): string {
  if (typeof result?.reason === "string") return result.reason;
  if (typeof result?.say === "string") return result.say;
  return "";
}

/** What the computer answered, as lines to show (lib/iowork/commands.ts kinds). */
function resultLines(result: Record<string, unknown> | null | undefined): string[] {
  if (!result) return [];
  // A batch: one line per step, as the computer reported it.
  if (Array.isArray(result.steps)) {
    // …and what a step brought back (a file read, a search, the folders),
    // indented under it: «διάβασέ μου τι γράφει» is answered on the screen.
    return (result.steps as { summary?: unknown; status?: unknown; say?: unknown; result?: Record<string, unknown> }[]).slice(0, 200).flatMap((s) => {
      const what = typeof s.summary === "string" ? s.summary : "";
      const why = typeof s.say === "string" && s.say ? ` — ${s.say}` : "";
      const head = `${s.status === "done" ? "✓" : "✗"} ${what}${why}`;
      const inner = s.result && !Array.isArray(s.result.steps) ? resultLines(s.result).slice(0, 20).map((l) => `    ${l.slice(0, 600)}`) : [];
      return [head, ...inner];
    });
  }
  for (const k of ["folders", "entries", "found"] as const) {
    const v = result[k];
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string").slice(0, 200);
  }
  if (typeof result.text === "string") return [result.text.slice(0, 4000)];
  if (typeof result.say === "string") return [result.say.slice(0, 400)];
  return [];
}

const APPS = [
  { icon: Video, key: "youtube", color: "#FF0000" },
  { icon: Send, key: "telegram", color: "#26A5E4" },
  { icon: Search, key: "google", color: C.blue },
  { icon: Map, key: "maps", color: C.green },
  { icon: Mail, key: "email", color: C.orange },
  { icon: FileText, key: "docs", color: C.blue },
  { icon: Calendar, key: "calendar", color: C.purple },
  { icon: Music, key: "spotify", color: "#1DB954" },
  { icon: MessageSquare, key: "whatsapp", color: "#25D366" },
  { icon: MessageSquare, key: "discord", color: "#5865F2" },
  { icon: MessageSquare, key: "slack", color: "#E01E5A" },
  { icon: Video, key: "zoom", color: "#2D8CFF" },
  { icon: Languages, key: "translate", color: C.blue },
  { icon: ShoppingCart, key: "shopping", color: C.red },
  { icon: Globe, key: "link", color: C.textSub },
] as const;

const PERMIT_KEY = "ionexa.pilot.permitted";

const clock = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};

export function PilotShell({ title, computers, openComputers }: { title?: string; computers?: ReactNode; openComputers?: boolean } = {}) {
  const t = useTranslations("dashboard.pilot");
  const locale = useLocale();
  const heading = title ?? t("title");
  // Open from the start when the desktop app sent the person here to connect it.
  const [showComputers, setShowComputers] = useState(!!openComputers);
  const [permitted, setPermitted] = useState(false);
  // ON A PHONE (the owner, 2026-12-04: «για το κινητό μην το βάλεις να τα
  // κάνει όλα και να το ελέγχει, αλλά να μπορεί να ανοίγει το YouTube κλπ,
  // όπως το Claude»): Pilot never controls the phone. It opens the app the
  // command is about through the app's own https link, which the phone
  // hands to the installed app (iOS universal links, Android app links) and
  // otherwise shows as the website. Read after mount: the server has no phone.
  const [onPhone, setOnPhone] = useState(false);
  useEffect(() => {
    const ua = navigator.userAgent;
    setOnPhone(/Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1));
  }, []);
  const [messages, setMessages] = useState<PilotMessage[]>([]);
  // The latest messages, for loops that outlive a render (waitForComputer).
  const messagesRef = useRef<PilotMessage[]>([]);
  messagesRef.current = messages;
  const composerRef = useRef<ChatComposerHandle>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  // The balance in the top bar follows a charge at once (lib credits context).
  const { reportUsage } = useCredits();

  // Remembered per browser; a blocked or private storage just asks again.
  useEffect(() => {
    try { if (localStorage.getItem(PERMIT_KEY) === "1") setPermitted(true); } catch { /* ask again */ }
  }, []);
  const grant = () => {
    setPermitted(true);
    try { localStorage.setItem(PERMIT_KEY, "1"); } catch { /* this visit only */ }
  };
  const revoke = () => {
    setPermitted(false);
    try { localStorage.removeItem(PERMIT_KEY); } catch { /* nothing kept */ }
  };

  // THE PRESS STAYS IN SIGHT (the owner, 2026-12-12, on the page the app
  // opened: the restored conversation scrolled to its last card and the
  // connect button sat above, out of view). While the page was opened to
  // connect a computer, or one on the same address is asking, it holds the
  // top; the person's own next message lets the conversation follow again.
  const topRef = useRef<HTMLDivElement>(null);
  const holdTop = useRef(!!openComputers);
  useEffect(() => {
    if (holdTop.current) { topRef.current?.scrollIntoView({ block: "start" }); return; }
    chatEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const awaiting = messages.some((m) => m.role === "pilot" && (m.status === "awaiting" || m.status === "thinking" || m.status === "computerSending"));

  const setStatus = (id: string, status: PilotStatus) =>
    setMessages((prev) => prev.map((m) => (m.id === id && m.role === "pilot" ? { ...m, status } : m)));

  const submit = (said: string) => {
    const text = said.trim();
    if (!text || awaiting) return;
    holdTop.current = false;
    // The last thing Pilot planned, so "na pas sto prwto mhnyma" right
    // after a Telegram chat stays in that chat.
    let lastPlan: OpenPlan | undefined;
    for (const m of messages) if (m.role === "pilot" && m.plan) lastPlan = m.plan;
    const previous: PilotPrevious = lastPlan ? { app: lastPlan.app, chat: lastPlan.app === "telegram" && lastPlan.query ? lastPlan.query : undefined } : null;
    const plan = planCommand(text, previous);
    const id = `m${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: `${id}-u`, role: "user", text, at: new Date() },
      plan.kind === "open"
        ? { id, role: "pilot", plan, status: "awaiting", at: new Date() }
        : plan.kind === "note"
          ? { id, role: "pilot", plan: null, notePlan: { title: plan.title, body: plan.body }, status: "awaiting", at: new Date() }
          : plan.kind === "needsLink"
          ? { id, role: "pilot", plan: null, status: "needsLink", needName: plan.name, at: new Date() }
          : { id, role: "pilot", plan: null, status: "thinking", at: new Date() },
    ]);
    // THE RULES DID NOT KNOW IT: the model finds the address
    // (api/pilot/plan, lib/pilot/ai-plan.ts). Only here is anything charged.
    if (plan.kind === "unsupported") void askModel(id, text, lastPlan ? { appLabel: appName(lastPlan), url: lastPlan.url } : null);
  };

  const askModel = async (id: string, command: string, prev: { appLabel: string; url: string } | null) => {
    const settle = (patch: Partial<Extract<PilotMessage, { role: "pilot" }>>) =>
      setMessages((all) => all.map((m) => (m.id === id && m.role === "pilot" ? { ...m, ...patch } : m)));
    try {
      const res = await fetch("/api/pilot/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command, previous: prev }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; code?: string; reason?: string; plan?: PilotAiPlan; device?: { id: string; label: string } | null } | null;
      if (data) void reportUsage(data);
      if (res.status === 402) return settle({ status: "noCredits" });
      // Said as what it is, not as «could not find an answer» (2026-12-05).
      if (data?.code === "too_long") return settle({ status: "unsupported", note: t("tooLong") });
      // What IONEXA said went wrong, under the message (2026-12-16): the next
      // «could not find an answer» names its cause instead of being a guess.
      if (!res.ok || !data?.ok || !data.plan) return settle({ status: "aiFailed", failReason: typeof data?.reason === "string" ? data.reason.slice(0, 300) : res.ok ? undefined : `HTTP ${res.status}` });
      const ai = data.plan;
      if (ai.kind === "note") return settle({ status: "awaiting", notePlan: { title: ai.title, body: ai.body, stepText: ai.stepText } });
      if (ai.kind === "computer") {
        // NO COMPUTER YET (2026-12-05, the owner: «κάν' το να κάνει τις
        // δουλειές, όχι άλλα error»): the plan is kept, with what to do to
        // connect one, and «Στείλ' το τώρα» sends it the moment one is there.
        // A COMPUTER THAT IS NOT LISTENING is no computer (2026-12-11): five
        // tests went to a Mac last heard from on 7 December and waited ten
        // minutes each. The list waits HERE instead, says how to connect,
        // and goes by itself the moment a computer is listening.
        const live = data.device ? await liveDevice() : null;
        if (!live) {
          const waiting = { command: ai.command, stepText: ai.stepText, note: ai.note };
          settle({ status: "needsComputer", waitingComputer: waiting });
          void waitForComputer(id, waiting);
          return;
        }
        return settle({ status: "awaiting", computer: { command: ai.command, device: live, stepText: ai.stepText, note: ai.note } });
      }
      if (ai.kind !== "open") {
        return settle({
          status: "unsupported",
          note: ai.reason === "content_not_readable" ? t("contentNotReadable") : ai.reason === "no_computer" ? t("noComputer") : ai.note,
        });
      }
      settle({
        status: "awaiting",
        plan: { kind: "open", app: "link", url: ai.url, appUrl: ai.appUrl, query: "", steps: [], seconds: null, appLabel: ai.appLabel, stepText: ai.stepText, note: ai.note },
      });
    } catch {
      settle({ status: "aiFailed" });
    }
  };

  // ON THE COMPUTER: Confirm stores the request (api/iowork/commands), then
  // this follows it until the computer says how it ended. Reading answers
  // at once; a change waits for the press on the computer, and the screen
  // says so. Nothing here ever says "done" on its own.
  const patchComputer = (id: string, status: PilotStatus, extra: Partial<ComputerPlan> = {}) =>
    setMessages((all) => all.map((m) => (m.id === id && m.role === "pilot" && m.computer ? { ...m, status, computer: { ...m.computer, ...extra } } : m)));

  const sendToComputer = async (id: string, comp: ComputerPlan) => {
    patchComputer(id, "computerSending");
    try {
      const res = await fetch("/api/iowork/commands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: comp.device.id, kind: comp.command.kind, args: comp.command.args }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; id?: string } | null;
      // Said with its reason, never a bare «It did not happen» (2026-12-06).
      if (!res.ok || !data?.ok || !data.id) {
        const code = (data as { code?: string } | null)?.code ?? "";
        const reason = code === "migration_missing" ? t("failMigration")
          : code === "no_device" ? t("failNoDevice")
          : code === "not_enabled" ? t("failNotEnabled")
          : code === "bad_command" ? t("failBadCommand")
          : code === "rateLimited" ? t("failRateLimited")
          : t("failServer", { status: res.status });
        return patchComputer(id, "computerFailed", { result: { reason } });
      }
      const commandId = data.id;
      patchComputer(id, "computerWaiting", { commandId });
      await follow(id, commandId);
    } catch {
      patchComputer(id, "computerFailed", { result: null });
    }
  };

  // Follows one command to its end. Also picked up again after a refresh or
  // a closed tab (the owner, 2026-12-08: «να μη σταματάει η δουλειά αν
  // κάνεις refresh ή κλείσεις»): the work itself lives on the server and the
  // computer, so only this watching has to start again (STORE_KEY below).
  const follow = async (id: string, commandId: string, since: number = Date.now()) => {
    try {
      const started = since;
      // When the computer's IOWork last spoke to IONEXA, kept for the
      // closing line too: «did not answer» alone said nothing about why.
      let seenAt: string | null = null;
      while (Date.now() - started < COMPUTER_FOLLOW_MS) {
        await pauseBeforeAsking();
        const poll = await fetch(`/api/iowork/commands?id=${encodeURIComponent(commandId)}`).catch(() => null);
        const body = poll ? ((await poll.json().catch(() => null)) as { command?: { status: string; result: Record<string, unknown> | null }; deviceSeenAt?: string | null } | null) : null;
        const c = body?.command;
        if (!c) continue;
        if (body?.deviceSeenAt) seenAt = body.deviceSeenAt;
        // Not taken in 20 seconds: the app polls every few, so IOWork is not
        // open, or open but not connected. Said now, not after the ten
        // minutes it takes to expire (2026-12-07).
        if (c.status === "pending" && Date.now() - started > NOT_PICKED_MS) patchComputer(id, "computerWaiting", { result: { notPicked: true, seenAt: body?.deviceSeenAt ?? null } });
        if (c.status === "awaiting_approval") patchComputer(id, "computerApprove", { result: c.result });
        else if (c.status === "running") patchComputer(id, "computerRunning", { result: c.result });
        else if (c.status === "done") return patchComputer(id, "computerDone", { result: c.result });
        else if (c.status === "refused") return patchComputer(id, "computerRefused", { result: c.result });
        else if (c.status === "failed") return patchComputer(id, "computerFailed", { result: c.result });
        else if (c.status === "cancelled") return patchComputer(id, "computerStopped");
        else if (c.status === "expired") return patchComputer(id, "computerExpired", { result: { seenAt } });
      }
      patchComputer(id, "computerExpired", { result: { seenAt } });
    } catch {
      patchComputer(id, "computerFailed", { result: null });
    }
  };

  // STOP (2026-12-08): ends it in IONEXA at once, and on the computer at
  // its next step (api/iowork/commands DELETE → the poll's "cancelled").
  const stopComputer = async (id: string, commandId: string) => {
    const res = await fetch(`/api/iowork/commands?id=${encodeURIComponent(commandId)}`, { method: "DELETE" }).catch(() => null);
    if (res?.ok) patchComputer(id, "computerStopped");
  };

  // IS THE COMPUTER LISTENING? (2026-12-09). The header said «Ready» for
  // four days while the Mac's IOWork was open but not connected, and every
  // command sat untaken. It now says what IONEXA knows: when the computer's
  // IOWork last asked for work (it asks every few seconds while it runs).
  const [link, setLink] = useState<{ live: boolean; label: string | null; seenAt: string | null } | null>(null);
  useEffect(() => {
    if (!computers) return;
    let stop = false;
    const look = async () => {
      const res = await fetch("/api/iowork/devices").catch(() => null);
      const body = res ? ((await res.json().catch(() => null)) as { ok?: boolean; devices?: { label: string; last_seen_at: string }[] } | null) : null;
      if (stop || !body?.ok || !Array.isArray(body.devices)) return;
      const newest = [...body.devices].sort((a, b) => Date.parse(b.last_seen_at) - Date.parse(a.last_seen_at))[0];
      setLink(newest
        ? { live: Date.now() - Date.parse(newest.last_seen_at) < LIVE_WITHIN_MS, label: newest.label, seenAt: newest.last_seen_at }
        : { live: false, label: null, seenAt: null });
    };
    void look();
    const timer = window.setInterval(look, 30_000);
    return () => { stop = true; window.clearInterval(timer); };
  }, [computers]);

  // A COMPUTER NEXT TO YOU ASKS TO BE CONNECTED (2026-12-12): no code, no
  // app window. While no computer listens, the page asks every few seconds
  // whether one on the same internet address is waiting
  // (api/iowork/pair/nearby) and offers it here, by name, for one press.
  const [nearby, setNearby] = useState<{ code: string; label: string } | null>(null);
  const [joining, setJoining] = useState<"idle" | "busy" | "done" | "failed">("idle");
  const dismissed = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!computers || link?.live) { setNearby(null); return; }
    let stop = false;
    const look = async () => {
      const res = await fetch("/api/iowork/pair/nearby").catch(() => null);
      const body = res ? ((await res.json().catch(() => null)) as { ok?: boolean; waiting?: { code: string; label: string }[] } | null) : null;
      if (stop || !body?.ok) return;
      setNearby((body.waiting ?? []).find((w) => !dismissed.current.has(w.code)) ?? null);
    };
    void look();
    const timer = window.setInterval(look, 5000);
    return () => { stop = true; window.clearInterval(timer); };
  }, [computers, link?.live]);
  useEffect(() => {
    if (!nearby) return;
    holdTop.current = true;
    topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [nearby]);
  const joinNearby = async (code: string) => {
    setJoining("busy");
    const res = await fetch("/api/iowork/devices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, action: "confirm" }) }).catch(() => null);
    const ok = !!res && ((await res.json().catch(() => null)) as { ok?: boolean } | null)?.ok === true;
    setJoining(ok ? "done" : "failed");
    if (ok) { dismissed.current.add(code); setNearby(null); }
  };
  const refuseNearby = async (code: string) => {
    dismissed.current.add(code);
    setNearby(null);
    await fetch("/api/iowork/devices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, action: "cancel" }) }).catch(() => null);
  };

  // KEPT ACROSS A REFRESH OR A CLOSED TAB: the conversation, in this
  // browser. What was still on its way to the computer is followed again.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    let kept: PilotMessage[] = [];
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) kept = revive(JSON.parse(raw) as PilotMessage[]);
      const kid = localStorage.getItem(CHAT_ID_KEY);
      if (kid) setChatId(kid);
    } catch { /* nothing kept */ }
    const live: { id: string; commandId: string; at: number }[] = [];
    kept = kept.map((m) => {
      if (m.role !== "pilot") return m;
      // A question to the model that a refresh cut off has no answer to wait for.
      if (m.status === "thinking") return { ...m, status: "aiFailed" as const };
      if (m.status === "computerSending") return { ...m, status: "computerFailed" as const };
      if ((m.status === "computerWaiting" || m.status === "computerApprove" || m.status === "computerRunning") && m.computer?.commandId) {
        live.push({ id: m.id, commandId: m.computer.commandId, at: m.at.getTime() });
      }
      return m;
    });
    if (kept.length > 0) setMessages(kept);
    setRestored(true);
    for (const l of live) void follow(l.id, l.commandId, l.at);
    // A list still waiting for a computer keeps waiting after a refresh.
    for (const m of kept) if (m.role === "pilot" && m.status === "needsComputer" && m.waitingComputer) void waitForComputer(m.id, m.waitingComputer);
    void loadHistory();
    // Once, on arriving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!restored) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(messages.slice(-KEPT_MESSAGES))); } catch { /* this visit only */ }
  }, [messages, restored]);

  // THE HISTORY (the owner, 2026-12-08: «σαν chat, με το history»): every
  // conversation is saved to the account (api/iowork/chats), a moment after
  // it changes, and listed under «Ιστορικό». Before its migration is run
  // the routes say migration_missing and only this browser keeps it.
  const [chatId, setChatId] = useState<string | null>(null);
  const [history, setHistory] = useState<{ id: string; title: string; updated_at: string }[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const savingFor = useRef<string | null>(null);
  const loadHistory = async () => {
    const res = await fetch("/api/iowork/chats").catch(() => null);
    const body = res ? ((await res.json().catch(() => null)) as { ok?: boolean; chats?: { id: string; title: string; updated_at: string }[] } | null) : null;
    setHistory(body?.ok ? body.chats ?? [] : null);
  };
  useEffect(() => {
    if (!restored || messages.length === 0) return;
    const timer = window.setTimeout(async () => {
      const firstSaid = messages.find((m) => m.role === "user");
      const title = firstSaid && firstSaid.role === "user" ? firstSaid.text.slice(0, 80) : "IOWork";
      const payload = JSON.stringify({ title, messages: messages.slice(-KEPT_MESSAGES) });
      if (chatId) {
        await fetch(`/api/iowork/chats/${encodeURIComponent(chatId)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: payload }).catch(() => null);
        return;
      }
      // One new row per conversation, even if two saves overlap.
      if (savingFor.current === "new") return;
      savingFor.current = "new";
      const res = await fetch("/api/iowork/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload }).catch(() => null);
      const body = res ? ((await res.json().catch(() => null)) as { ok?: boolean; id?: string } | null) : null;
      savingFor.current = null;
      if (body?.ok && body.id) {
        setChatId(body.id);
        try { localStorage.setItem(CHAT_ID_KEY, body.id); } catch { /* this visit only */ }
        void loadHistory();
      }
    }, SAVE_AFTER_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, restored, chatId]);

  const newChat = () => {
    setMessages([]);
    setChatId(null);
    try { localStorage.removeItem(STORE_KEY); localStorage.removeItem(CHAT_ID_KEY); } catch { /* nothing kept */ }
    setShowHistory(false);
  };
  const openChat = async (cid: string) => {
    const res = await fetch(`/api/iowork/chats/${encodeURIComponent(cid)}`).catch(() => null);
    const body = res ? ((await res.json().catch(() => null)) as { ok?: boolean; chat?: { id: string; messages: PilotMessage[] } } | null) : null;
    if (!body?.ok || !body.chat) return;
    const kept = revive(body.chat.messages ?? []);
    setMessages(kept);
    setChatId(body.chat.id);
    try { localStorage.setItem(CHAT_ID_KEY, body.chat.id); } catch { /* this visit only */ }
    setShowHistory(false);
    // What was still on its way is followed again, as after a refresh.
    for (const m of kept) {
      if (m.role === "pilot" && (m.status === "computerWaiting" || m.status === "computerApprove" || m.status === "computerRunning") && m.computer?.commandId) {
        void follow(m.id, m.computer.commandId, m.at.getTime());
      }
    }
  };
  const deleteChat = async (cid: string) => {
    await fetch(`/api/iowork/chats/${encodeURIComponent(cid)}`, { method: "DELETE" }).catch(() => null);
    if (cid === chatId) newChat();
    void loadHistory();
  };

  // «ΔΕΙΞΕ ΜΟΥ ΣΤΟΝ ΥΠΟΛΟΓΙΣΤΗ» (2026-12-08): a finished job lists the
  // folders it worked in, and one press opens that folder on the computer
  // (an open_folder command — the computer still asks for its own press,
  // unless the person trusts their commands there).
  const [opening, setOpening] = useState<Record<string, "sent" | "done" | "failed">>({});
  const openOnComputer = async (key: string, deviceId: string, folder: string) => {
    setOpening((o) => ({ ...o, [key]: "sent" }));
    const res = await fetch("/api/iowork/commands", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, kind: "open_folder", args: { path: folder } }),
    }).catch(() => null);
    const data = res ? ((await res.json().catch(() => null)) as { ok?: boolean; id?: string } | null) : null;
    if (!data?.ok || !data.id) return setOpening((o) => ({ ...o, [key]: "failed" }));
    const started = Date.now();
    while (Date.now() - started < 10 * 60 * 1000) {
      await pauseBeforeAsking();
      const poll = await fetch(`/api/iowork/commands?id=${encodeURIComponent(data.id)}`).catch(() => null);
      const c = poll ? ((await poll.json().catch(() => null)) as { command?: { status: string } } | null)?.command : null;
      if (c?.status === "done") return setOpening((o) => ({ ...o, [key]: "done" }));
      if (c && ["refused", "failed", "cancelled", "expired"].includes(c.status)) return setOpening((o) => ({ ...o, [key]: "failed" }));
    }
    setOpening((o) => ({ ...o, [key]: "failed" }));
  };

  /** The computer whose IOWork asked for work in the last LIVE_WITHIN_MS, or null. */
  const liveDevice = async (): Promise<{ id: string; label: string } | null> => {
    const res = await fetch("/api/iowork/devices").catch(() => null);
    const body = res ? ((await res.json().catch(() => null)) as { devices?: { id: string; label: string; last_seen_at: string }[] } | null) : null;
    const newest = [...(body?.devices ?? [])].sort((a, b) => Date.parse(b.last_seen_at) - Date.parse(a.last_seen_at))[0];
    return newest && Date.now() - Date.parse(newest.last_seen_at) < LIVE_WITHIN_MS ? { id: newest.id, label: newest.label } : null;
  };

  // Looks every few seconds for a listening computer, for up to WAIT_FOR_COMPUTER_MS,
  // and sends the kept list the moment there is one: connect, and it goes.
  const waitForComputer = async (id: string, waiting: Omit<ComputerPlan, "device">) => {
    const started = Date.now();
    let turn = 0;
    while (Date.now() - started < WAIT_FOR_COMPUTER_MS) {
      await pauseBeforeAsking();
      // Every fourth pause (~6 s): often enough to feel immediate, few enough requests.
      if (++turn % 4 !== 0) continue;
      // Stopped waiting if the person sent it by hand or left the conversation.
      const still = messagesRef.current.find((m) => m.id === id);
      if (!still || still.role !== "pilot" || still.status !== "needsComputer") return;
      const device = await liveDevice();
      if (device) {
        const comp: ComputerPlan = { ...waiting, device };
        setMessages((all) => all.map((m) => (m.id === id && m.role === "pilot" ? { ...m, status: "awaiting", computer: comp, waitingComputer: undefined, note: undefined } : m)));
        void sendToComputer(id, comp);
        return;
      }
    }
  };

  // The computer is connected now? Then the kept plan goes to it.
  const sendWhenConnected = async (id: string, waiting: Omit<ComputerPlan, "device">) => {
    const device = await liveDevice();
    if (!device) {
      setMessages((all) => all.map((m) => (m.id === id && m.role === "pilot" ? { ...m, note: t("stillNoComputer") } : m)));
      setShowComputers(true);
      return;
    }
    const comp: ComputerPlan = { ...waiting, device: { id: device.id, label: device.label } };
    setMessages((all) => all.map((m) => (m.id === id && m.role === "pilot" ? { ...m, status: "awaiting", computer: comp, waitingComputer: undefined, note: undefined } : m)));
    void sendToComputer(id, comp);
  };

  // A NOTE, saved on Confirm to the person's Notes (api/notes, source
  // "pilot"). Said as saved only when the route answered with the note.
  // (The page that draws this is behind "iowork-tool" since 2026-12-03.)
  const saveNote = async (id: string, note: NotePlan) => {
    setStatus(id, "noting");
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: note.title, body: note.body, source: "pilot" }),
      });
      const data = await res.json().catch(() => null);
      setStatus(id, res.ok && data?.ok ? "noted" : "noteFailed");
    } catch {
      setStatus(id, "noteFailed");
    }
  };

  // AN INSTALLED APP, by its own address (tg://, spotify:, discord://).
  // A page cannot ask whether an app is installed; what it CAN see is
  // whether it lost the focus straight after, which is what an app taking
  // over does. Seen: "opened in the app". Not seen: said as unsure, with
  // the web link beside it — never claimed either way without evidence.
  const openApp = (id: string, appUrl: string) => {
    let left = false;
    const onBlur = () => { left = true; };
    window.addEventListener("blur", onBlur);
    setStatus(id, "openingApp");
    window.location.href = appUrl;
    window.setTimeout(() => {
      window.removeEventListener("blur", onBlur);
      setStatus(id, left || !document.hasFocus() ? "openedApp" : "appUnsure");
    }, 1500);
  };

  // THE WEB VERSION in a new tab — also the "Στο web" press beside Confirm.
  // Opened WITHOUT "noopener" so the browser answers: with it, every
  // browser returns null even on success and a block cannot be told
  // apart. The link back is cut by hand straight after.
  const openWeb = (id: string, plan: OpenPlan) => {
    const win = window.open(plan.url, "_blank");
    if (!win) {
      setStatus(id, "blocked");
      return;
    }
    win.opener = null;
    setStatus(id, "opened");
  };

  // THE ONE PLACE ANYTHING OPENS — from the Confirm click itself.
  const confirm = (id: string, plan: OpenPlan) => {
    // A phone: the https link, in this tab, from this tap — the one way
    // both iOS and Android hand a link to the installed app (youtube.com →
    // YouTube, open.spotify.com → Spotify); a new tab stays in the browser
    // on iOS. Not the custom scheme (spotify:, tg://): on a phone without
    // the app, iOS answers that with an error box instead of the website.
    if (onPhone && plan.url.startsWith("https://")) {
      window.location.href = plan.url;
      setStatus(id, "opened");
      return;
    }
    if (plan.appUrl) {
      openApp(id, plan.appUrl);
      return;
    }
    // An email hands off to the mail app; there is no tab to open.
    if (plan.url.startsWith("mailto:")) {
      window.location.href = plan.url;
      setStatus(id, "opened");
      return;
    }
    openWeb(id, plan);
  };

  const appName = (plan: OpenPlan) => plan.appLabel ?? t(`apps.${plan.app}`);
  const stepLabel = (step: PilotStepKey, plan: OpenPlan) =>
    t(`steps.${step}`, { query: plan.query, app: appName(plan), time: plan.seconds !== null ? clock(plan.seconds) : "" });

  // ── PERMISSION ──
  if (!permitted) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center p-4" style={{ background: C.bg }}>
        <div className="w-full max-w-md space-y-6 rounded-card p-8" style={{ background: C.panel, border: `1px solid ${C.border}` }}>
          <div className="text-center space-y-3">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full" style={{ background: `${C.blue}20`, border: `2px solid ${C.blue}40` }}>
              <Monitor className="h-8 w-8" style={{ color: C.blue }} />
            </div>
            <h1 className="text-xl font-bold" style={{ color: C.text }}>{heading}</h1>
            <p className="text-sm" style={{ color: C.textSub }}>{t("subtitle")}</p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium" style={{ color: C.textSub }}>{t("canDo")}</p>
            <div className="flex flex-wrap gap-2">
              {APPS.map((app) => (
                <div key={app.key} className="flex items-center gap-1.5 rounded-item px-2.5 py-1.5" style={{ background: C.node, border: `1px solid ${C.border}` }}>
                  <app.icon className="h-3.5 w-3.5" style={{ color: app.color }} />
                  <span className="text-[11px]" style={{ color: C.text }}>{t(`apps.${app.key}`)}</span>
                </div>
              ))}
            </div>
            <p className="text-[11px]" style={{ color: C.textSub }}>{t("anythingElse")}</p>
          </div>

          <div className="space-y-2 rounded-item p-3" style={{ background: C.node, border: `1px solid ${C.border}` }}>
            <span className="text-xs font-medium" style={{ color: C.text }}>{t("permissionsNeeded")}</span>
            <ul className="space-y-1.5">
              {([onPhone ? "permScreenPhone" : "permScreen", "permClick", "permType"] as const).map((k) => (
                <li key={k} className="flex items-start gap-2 text-[11px]" style={{ color: C.textSub }}>
                  <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" style={{ color: C.green }} />
                  {t(k)}
                </li>
              ))}
            </ul>
            <p className="text-[10px] pt-1" style={{ color: C.textSub }}>{t("permNote")}</p>
          </div>

          <button type="button" onClick={grant}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-item px-4 py-3 text-sm font-semibold hover:opacity-90"
            style={{ background: C.blue, color: C.text }}>
            {t("grant")}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // ── CHAT ──
  return (
    <div className="flex h-full flex-col" style={{ background: C.bg, minHeight: "80vh" }}>
      <div ref={topRef} className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: C.border, background: C.panel }}>
        <div className="flex h-8 w-8 items-center justify-center rounded-full" style={{ background: `${C.green}20` }}>
          <Monitor className="h-4 w-4" style={{ color: C.green }} />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-semibold" style={{ color: C.text }}>{heading}</h1>
          {computers && link ? (
            <span className="text-[10px]" style={{ color: link.live ? C.green : C.orange }}>
              ● {link.live ? t("computerLive", { name: link.label ?? "" }) : link.label ? t("computerAsleep", { name: link.label ?? "", when: link.seenAt ? formatDateTime(link.seenAt, locale) : "—" }) : t("computerNone")}
            </span>
          ) : (
            <span className="text-[10px]" style={{ color: C.green }}>● {t("connected")}</span>
          )}
        </div>
        <button type="button" onClick={() => { setShowHistory((v) => !v); void loadHistory(); }} aria-expanded={showHistory}
          className="ms-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-3 text-[11px] hover:opacity-80"
          style={{ color: showHistory ? C.text : C.textSub, background: showHistory ? C.node : "transparent" }}>
          <History className="h-3.5 w-3.5" /> {t("history")}
        </button>
        <button type="button" onClick={newChat}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-3 text-[11px] hover:opacity-80" style={{ color: C.textSub }}>
          <Plus className="h-3.5 w-3.5" /> {t("newChat")}
        </button>
        {computers && (
          <button type="button" onClick={() => setShowComputers((v) => !v)} aria-expanded={showComputers}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-3 text-[11px] hover:opacity-80"
            style={{ color: showComputers ? C.text : C.textSub, background: showComputers ? C.node : "transparent" }}>
            <Laptop className="h-3.5 w-3.5" /> {t("computers")}
          </button>
        )}
        <button type="button" onClick={revoke} className="min-h-[44px] rounded-item px-3 text-[11px] hover:opacity-80" style={{ color: C.textSub }}>
          {t("revoke")}
        </button>
      </div>
      {/* THE CONNECTED COMPUTERS, one press away: connect one with its code,
          see what is connected, disconnect (components/iowork/iowork-devices.tsx). */}
      {nearby && (
        <div className="px-4 py-3" style={{ borderBottom: `1px solid ${C.border}`, background: `${C.blue}14` }}>
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3">
            <Laptop className="h-4 w-4 shrink-0" style={{ color: C.blue }} />
            <p className="min-w-0 flex-1 text-[13px]" style={{ color: C.text }}>{t("nearbyAsks", { name: nearby.label })}</p>
            <button type="button" disabled={joining === "busy"} onClick={() => void joinNearby(nearby.code)}
              className="inline-flex min-h-[44px] items-center rounded-item px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-60" style={{ background: C.blue, color: C.text }}>
              {t("nearbyConnect")}
            </button>
            <button type="button" onClick={() => void refuseNearby(nearby.code)}
              className="inline-flex min-h-[44px] items-center rounded-item px-3 text-xs hover:opacity-80" style={{ color: C.textSub }}>
              {t("nearbyNotMine")}
            </button>
          </div>
        </div>
      )}
      {joining === "done" && !nearby && !link?.live && (
        <p className="px-4 py-2 text-center text-[12px]" style={{ color: C.green }}>{t("nearbyDone")}</p>
      )}
      {joining === "failed" && <p className="px-4 py-2 text-center text-[12px]" style={{ color: C.orange }}>{t("nearbyFailed")}</p>}
      {showHistory && (
        <div className="px-4 py-3" style={{ borderBottom: `1px solid ${C.border}`, background: C.panel }}>
          <div className="mx-auto max-w-3xl space-y-1">
            {history === null && <p className="text-[12px]" style={{ color: C.textSub }}>{t("historyUnavailable")}</p>}
            {history !== null && history.length === 0 && <p className="text-[12px]" style={{ color: C.textSub }}>{t("historyEmpty")}</p>}
            {history?.map((h) => (
              <div key={h.id} className="flex items-center gap-2">
                <button type="button" onClick={() => void openChat(h.id)}
                  className="min-h-[44px] min-w-0 flex-1 truncate rounded-item px-3 text-start text-[12px] hover:opacity-80"
                  style={{ background: h.id === chatId ? C.node : "transparent", color: C.text }}>
                  {h.title} <span style={{ color: C.textSub }}>· {formatDateTime(h.updated_at, locale)}</span>
                </button>
                <button type="button" onClick={() => void deleteChat(h.id)} aria-label={t("deleteChat")}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-item hover:opacity-80" style={{ color: C.textSub }}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {computers && showComputers && (
        <div className="bg-background px-4 py-4" style={{ borderBottom: `1px solid ${C.border}` }}>
          <div className="mx-auto max-w-3xl">{computers}</div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {computers && <ScheduleList colours={{ ...C, onBlue: C.text }} />}
        {messages.length === 0 && (
          <div className="text-center py-16 space-y-4">
            <Monitor className="mx-auto h-12 w-12" style={{ color: C.border }} />
            <div>
              <p className="text-sm font-medium" style={{ color: C.textSub }}>{t("empty")}</p>
              <p className="text-xs mt-1" style={{ color: C.textSub }}>{t("emptyHint")}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 mt-4">
              {(["suggestion1", "suggestion4", "suggestion5", "suggestion2", "suggestion3"] as const).map((k) => (
                <button key={k} type="button" onClick={() => { composerRef.current?.setText(t(k)); composerRef.current?.focus(); }}
                  className="min-h-[44px] rounded-item px-3 py-1.5 text-[11px] hover:opacity-80"
                  style={{ background: C.node, color: C.textSub, border: `1px solid ${C.border}` }}>
                  {t(k)}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) =>
          msg.role === "user" ? (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[80%] rounded-card px-4 py-3" style={{ background: C.blue }}>
                <p className="text-sm break-words" style={{ color: C.text }}>{msg.text}</p>
              </div>
            </div>
          ) : (
            <div key={msg.id} className="flex justify-start">
              <div className="max-w-[85%] min-w-0 rounded-card px-4 py-3 space-y-2" style={{ background: C.panel, border: `1px solid ${C.border}` }}>
                {msg.status === "thinking" ? (
                  <p className="flex items-center gap-2 text-sm" style={{ color: C.textSub }}>
                    <ThinkingIndicator size="sm" /> {t("thinking")}
                  </p>
                ) : msg.status === "needsComputer" && msg.waitingComputer ? (
                  <>
                    <p className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: C.textSub }}>
                      <Laptop className="h-3.5 w-3.5" /> {t("needsComputer")}
                    </p>
                    <ol className="space-y-1.5">
                      {msg.waitingComputer.stepText.map((label, i) => (
                        <li key={i} className="flex items-center gap-2 text-[12px]" style={{ color: C.text }}>
                          <span className="h-3 w-3 shrink-0 rounded-full" style={{ border: `1px solid ${C.textSub}` }} />
                          <span className="min-w-0 break-words">{label}</span>
                        </li>
                      ))}
                    </ol>
                    <p className="whitespace-pre-line text-[12px] break-words" style={{ color: C.textSub }}>{t("needsComputerHow")}</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <a href={IOWORK_DOWNLOADS.mac} className="inline-flex min-h-[44px] items-center rounded-item px-4 text-xs hover:opacity-80" style={{ background: C.node, color: C.text, border: `1px solid ${C.border}` }}>
                        {t("downloadMac")}
                      </a>
                      <a href={IOWORK_DOWNLOADS.windows} className="inline-flex min-h-[44px] items-center rounded-item px-4 text-xs hover:opacity-80" style={{ background: C.node, color: C.text, border: `1px solid ${C.border}` }}>
                        {t("downloadWindows")}
                      </a>
                      {computers && (
                        <button type="button" onClick={() => setShowComputers(true)}
                          className="inline-flex min-h-[44px] items-center rounded-item px-4 text-xs hover:opacity-80"
                          style={{ background: C.node, color: C.text, border: `1px solid ${C.border}` }}>
                          {t("connectComputer")}
                        </button>
                      )}
                      <button type="button" onClick={() => void sendWhenConnected(msg.id, msg.waitingComputer!)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-4 text-xs font-semibold hover:opacity-90"
                        style={{ background: C.blue, color: C.text }}>
                        <Laptop className="h-3.5 w-3.5" /> {t("sendNow")}
                      </button>
                    </div>
                    {msg.note && <p className="text-[12px] break-words" style={{ color: C.orange }}>{msg.note}</p>}
                  </>
                ) : msg.computer ? (
                  <>
                    <p className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: C.textSub }}>
                      <Laptop className="h-3.5 w-3.5" /> {t("computerPlan", { device: msg.computer.device.label })}
                    </p>
                    {(() => {
                      const states = stepStates(msg.status, msg.computer.result, msg.computer.stepText.length);
                      const p = progressOf(states);
                      const showBar = ["computerRunning", "computerDone", "computerFailed", "computerStopped"].includes(msg.status);
                      return (
                        <>
                          <ol className="space-y-1.5">
                            {msg.computer.stepText.map((label, i) => (
                              <li key={i} data-step-state={states[i]} className="flex items-center gap-2 text-[12px]"
                                style={{ color: states[i] === "done" ? C.green : states[i] === "missed" ? C.orange : states[i] === "now" ? C.blue : C.text }}>
                                {states[i] === "done" ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                  : states[i] === "missed" ? <XCircle className="h-3.5 w-3.5 shrink-0" />
                                  : states[i] === "now" ? <ThinkingIndicator size="sm" />
                                  : <span className="h-3 w-3 shrink-0 rounded-full" style={{ border: `1px solid ${C.textSub}` }} />}
                                <span className="min-w-0 break-words">{label}</span>
                              </li>
                            ))}
                          </ol>
                          {showBar && (
                            <div className="space-y-1 pt-1" data-testid="iowork-progress">
                              <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: C.node }}
                                role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.pct}>
                                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(p.pct, msg.status === "computerRunning" ? 1 : 0)}%`, background: C.green }} />
                              </div>
                              <p className="text-[11px]" style={{ color: C.textSub }}>{t("progress", { done: p.finished, of: states.length, pct: p.pct })}</p>
                            </div>
                          )}
                        </>
                      );
                    })()}
                    {/* A list's own summary («21 steps: create dir …») is the circles again, in English. */}
                    {msg.computer.command.kind !== "batch" && (
                      <p className="truncate text-[10px]" style={{ color: C.textSub }}>{msg.computer.command.summary}</p>
                    )}
                    {msg.computer.note && <p className="text-[11px] break-words" style={{ color: C.orange }}>{msg.computer.note}</p>}
                    {msg.status === "awaiting" && (
                      <div className="flex gap-2 pt-1">
                        <button type="button" onClick={() => void sendToComputer(msg.id, msg.computer!)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-4 text-xs font-semibold hover:opacity-90"
                          style={{ background: C.blue, color: C.text }}>
                          <Laptop className="h-3.5 w-3.5" /> {t("sendToComputer")}
                        </button>
                        <button type="button" onClick={() => setStatus(msg.id, "cancelled")}
                          className="inline-flex min-h-[44px] items-center rounded-item px-4 text-xs hover:opacity-80"
                          style={{ background: C.node, color: C.textSub, border: `1px solid ${C.border}` }}>
                          {t("cancel")}
                        </button>
                      </div>
                    )}
                    {(msg.status === "computerSending" || msg.status === "computerWaiting") && (
                      <p className="flex items-center gap-2 text-[12px]" style={{ color: C.textSub }}><ThinkingIndicator size="sm" /> {t("computerSent")}</p>
                    )}
                    {msg.status === "computerWaiting" && msg.computer.result?.notPicked === true && (
                      <p className="text-[12px] break-words" style={{ color: C.orange }}>
                        {t("computerNotPicked")}{" "}
                        {typeof msg.computer.result?.seenAt === "string" && (
                          <span style={{ color: C.textSub }}>{t("computerLastSeen", { when: formatDateTime(msg.computer.result.seenAt, locale) })}</span>
                        )}
                      </p>
                    )}
                    {msg.status === "computerRunning" && (
                      <p className="flex items-center gap-2 text-[12px]" style={{ color: C.blue }}>
                        <ThinkingIndicator size="sm" /> {msg.computer.command.kind === "restart" ? t("computerRestarting") : t("computerRunning")}
                        {typeof msg.computer.result?.of === "number" && ` (${Number(msg.computer.result.done ?? 0)}/${msg.computer.result.of})`}
                      </p>
                    )}
                    {msg.status === "computerApprove" && (
                      <p className="flex items-center gap-2 text-[12px]" style={{ color: C.orange }}><ThinkingIndicator size="sm" /> {needsFolders(msg.computer.result) ? t("computerAllowFolders", { folders: needsFolders(msg.computer.result) }) : t("computerApprove")}</p>
                    )}
                    {(msg.status === "computerDone" || (msg.status === "computerFailed" && batchFinished(msg.computer.result))) && (
                      <>
                        {msg.status === "computerDone" && (
                          <p className="flex items-center gap-1.5 text-[12px]" style={{ color: C.green }}><CheckCircle2 className="h-3.5 w-3.5" /> {t("computerDone")}</p>
                        )}
                        {/* A list's lines are already the circles above. */}
                        {!Array.isArray(msg.computer.result?.steps) && resultLines(msg.computer.result).length > 0 && (
                          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-item p-2 text-[12px] font-sans" style={{ background: C.node, color: C.text }}>
                            {resultLines(msg.computer.result).join("\n")}
                          </pre>
                        )}
                        {/* THE CLOSING MESSAGE (2026-12-08, and for every job
                            from 2026-12-12): what it did, what it could not,
                            the pages it opened, and where to see it on the
                            computer — also when some steps did not happen. */}
                        <div className="space-y-2 rounded-item p-3" data-testid="iowork-closing" style={{ background: `${C.green}12`, border: `1px solid ${C.green}40` }}>
                          <p className="text-[12px] font-semibold" style={{ color: C.text }}>
                            {typeof msg.computer.result?.of === "number"
                              ? t("closingBatch", { done: stepsDone(msg.computer.result), of: Number(msg.computer.result.of) })
                              : t("closingOne", { what: msg.computer.command.summary })}
                          </p>
                          {missedSteps(msg.computer.result).length > 0 && (
                            <>
                              {missedSummary(msg.computer.result).shared && (
                                <p className="rounded-item p-2 text-[12px] font-semibold break-words" data-testid="iowork-shared-reason"
                                  style={{ background: `${C.orange}18`, border: `1px solid ${C.orange}55`, color: C.text }}>
                                  {missedSummary(msg.computer.result).shared}
                                </p>
                              )}
                              <p className="text-[12px]" style={{ color: C.orange }}>{t("closingMissed")}</p>
                              <ul className="space-y-0.5 text-[12px]" style={{ color: C.textSub }}>
                                {missedSteps(msg.computer.result).map((m, i) => <li key={i} className="break-words">✗ {m}</li>)}
                              </ul>
                            </>
                          )}
                          {openedPages(msg.computer.command).length > 0 && (
                            <>
                              <p className="text-[12px]" style={{ color: C.textSub }}>{t("closingPages")}</p>
                              <div className="flex flex-wrap gap-2">
                                {openedPages(msg.computer.command).map((u) => (
                                  <a key={u} href={u} target="_blank" rel="noopener noreferrer"
                                    className="inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-item px-3 text-[12px] hover:opacity-80"
                                    style={{ background: C.node, color: C.text, border: `1px solid ${C.border}` }}>
                                    <ExternalLink className="h-3.5 w-3.5 shrink-0" style={{ color: C.blue }} />
                                    <span className="truncate">{u.replace(/^https:\/\/(www\.)?/, "").slice(0, 60)}</span>
                                  </a>
                                ))}
                              </div>
                            </>
                          )}
                          {(touchedFolders(msg.computer.command).length > 0 || madeFiles(msg.computer.command, msg.computer.result).length > 0) && (
                            <>
                              <p className="text-[12px]" style={{ color: C.textSub }}>{t("closingSee")}</p>
                              <div className="flex flex-wrap gap-2">
                                {/* The files first — what the work made — then their folders. */}
                                {[...madeFiles(msg.computer.command, msg.computer.result), ...touchedFolders(msg.computer.command)].map((f) => {
                                  const key = `${msg.id}:${f}`;
                                  const state = opening[key];
                                  return (
                                    <button key={f} type="button" disabled={state === "sent"}
                                      onClick={() => void openOnComputer(key, msg.computer!.device.id, f)}
                                      className="inline-flex min-h-[44px] items-center gap-2 rounded-item px-3 text-[12px] hover:opacity-80 disabled:opacity-60"
                                      style={{ background: C.node, color: C.text, border: `1px solid ${C.border}` }}>
                                      {/\.[a-z0-9]{2,5}$/i.test(f)
                                        ? <FileText className="h-3.5 w-3.5" style={{ color: C.green }} />
                                        : <FolderOpen className="h-3.5 w-3.5" style={{ color: C.blue }} />}
                                      {t("openOnComputer", { folder: /\.[a-z0-9]{2,5}$/i.test(f) ? f.split("/").pop()! : f })}
                                      {state === "sent" && <span style={{ color: C.textSub }}> · {t("openingSent")}</span>}
                                      {state === "done" && <span style={{ color: C.green }}> · {t("openingDone")}</span>}
                                      {state === "failed" && <span style={{ color: C.orange }}> · {t("openingFailed")}</span>}
                                    </button>
                                  );
                                })}
                              </div>
                            </>
                          )}
                          {/* The same steps again, on chosen days (api/iowork/schedules). */}
                          {msg.status === "computerDone" && msg.computer.commandId && <RepeatThis commandId={msg.computer.commandId} colours={{ ...C, onBlue: C.text }} />}
                        </div>
                      </>
                    )}
                    {msg.status === "computerRefused" && (
                      <p className="text-[12px] break-words" style={{ color: C.orange }}>
                        {t("computerRefused", { reason: computerReason(msg.computer.result) })}
                      </p>
                    )}
                    {/* Every report from IOWork 980c3f1 on carries "build"; a
                        refusal without it came from a copy older than the
                        fixes, and only replacing it helps (2026-12-07). */}
                    {msg.status === "computerRefused" && !msg.computer.result?.build && (
                      <p className="text-[12px] break-words" style={{ color: C.orange }}>{t("computerOldApp")}</p>
                    )}
                    {msg.status === "computerFailed" && !batchFinished(msg.computer.result) && (
                      <p className="text-[12px] break-words" style={{ color: C.orange }}>
                        {t("computerFailed", { reason: computerReason(msg.computer.result) })}
                      </p>
                    )}
                    {msg.status === "computerFailed" && !batchFinished(msg.computer.result) && Array.isArray(msg.computer.result?.steps) && (
                      <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-item p-2 text-[12px] font-sans" style={{ background: C.node, color: C.text }}>
                        {resultLines(msg.computer.result).join("\n")}
                      </pre>
                    )}
                    {msg.status === "computerExpired" && (
                      <p className="text-[12px] break-words" style={{ color: C.orange }}>
                        {t("computerExpired")}{" "}
                        <span style={{ color: C.textSub }}>
                          {typeof msg.computer.result?.seenAt === "string"
                            ? t("computerLastSeen", { when: formatDateTime(msg.computer.result.seenAt, locale) })
                            : t("computerNeverSeen")}
                        </span>
                      </p>
                    )}
                    {msg.status === "computerStopped" && <p className="text-[12px]" style={{ color: C.textSub }}>{t("computerStopped")}</p>}
                    {(msg.status === "computerWaiting" || msg.status === "computerApprove" || msg.status === "computerRunning") && msg.computer.commandId && (
                      <div>
                        <button type="button" onClick={() => void stopComputer(msg.id, msg.computer!.commandId!)}
                          className="inline-flex min-h-[44px] items-center gap-2 rounded-item px-4 text-xs font-semibold hover:opacity-80"
                          style={{ background: C.node, color: C.red, border: `1px solid ${C.border}` }}>
                          {t("computerStop")}
                        </button>
                      </div>
                    )}
                    {msg.status === "cancelled" && <p className="text-[12px]" style={{ color: C.textSub }}>{t("cancelled")}</p>}
                  </>
                ) : msg.notePlan ? (
                  <>
                    <p className="text-[11px] font-medium" style={{ color: C.textSub }}>{t("notePlan")}</p>
                    <p className="text-sm font-semibold break-words" style={{ color: C.text }}>{msg.notePlan.title}</p>
                    <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-item p-2 text-[12px] font-sans" style={{ background: C.node, color: C.text }}>{msg.notePlan.body}</pre>
                    {msg.status === "awaiting" && (
                      <div className="flex gap-2 pt-1">
                        <button type="button" onClick={() => void saveNote(msg.id, msg.notePlan!)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-4 text-xs font-semibold hover:opacity-90"
                          style={{ background: C.blue, color: C.text }}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> {t("saveNote")}
                        </button>
                        <button type="button" onClick={() => setStatus(msg.id, "cancelled")}
                          className="inline-flex min-h-[44px] items-center rounded-item px-4 text-xs hover:opacity-80"
                          style={{ background: C.node, color: C.textSub, border: `1px solid ${C.border}` }}>
                          {t("cancel")}
                        </button>
                      </div>
                    )}
                    {msg.status === "noting" && <p className="text-[12px]" style={{ color: C.textSub }}>{t("noting")}</p>}
                    {msg.status === "noted" && (
                      <p className="flex items-center gap-1.5 text-[12px]" style={{ color: C.green }}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> {t("noted")}{" "}
                        <a href="/dashboard/notes" className="underline" style={{ color: C.blue }}>{t("openNotes")}</a>
                      </p>
                    )}
                    {msg.status === "noteFailed" && <p className="text-[12px]" style={{ color: C.orange }}>{t("noteFailed")}</p>}
                    {msg.status === "cancelled" && <p className="text-[12px]" style={{ color: C.textSub }}>{t("cancelled")}</p>}
                  </>
                ) : msg.status === "unsupported" || msg.status === "needsLink" || msg.status === "noCredits" || msg.status === "aiFailed" || !msg.plan ? (
                  <p className="flex items-start gap-2 text-sm" style={{ color: C.text }}>
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: C.orange }} />
                    <span className="min-w-0 break-words">
                      {msg.status === "needsLink"
                        ? t("telegramNeedsLink", { name: msg.needName ?? "" })
                        : msg.status === "noCredits"
                          ? t("noCredits")
                          : msg.status === "aiFailed"
                            ? t("aiFailed")
                            : msg.note ?? t("unsupported")}
                      {msg.status === "aiFailed" && msg.failReason && (
                        <span className="mt-1 block text-[10px]" style={{ color: C.textSub }}>{msg.failReason}</span>
                      )}
                    </span>
                  </p>
                ) : (
                  <>
                    <p className="text-[11px] font-medium" style={{ color: C.textSub }}>{t("plan")}</p>
                    <ol className="space-y-1.5">
                      {(msg.plan.stepText ?? msg.plan.steps.map((step) => stepLabel(step, msg.plan!))).map((label, i) => (
                        <li key={i} className="flex items-center gap-2 text-[12px]"
                          style={{ color: msg.status === "opened" || msg.status === "openedApp" ? C.green : C.text }}>
                          {msg.status === "opened" || msg.status === "openedApp"
                            ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            : <span className="h-3 w-3 shrink-0 rounded-full" style={{ border: `1px solid ${C.textSub}` }} />}
                          <span className="min-w-0 break-words">{label}</span>
                        </li>
                      ))}
                    </ol>
                    {msg.plan.app === "youtube" && msg.plan.seconds !== null && !msg.plan.steps.includes("seek") && (
                      <p className="text-[11px]" style={{ color: C.orange }}>{t("noSeek", { time: clock(msg.plan.seconds) })}</p>
                    )}
                    {msg.plan.date && <p className="text-[11px]" style={{ color: C.orange }}>{t("noDate", { date: msg.plan.date })}</p>}
                    {msg.plan.note && <p className="text-[11px] break-words" style={{ color: C.orange }}>{msg.plan.note}</p>}
                    {msg.plan.stepText && <p className="text-[10px]" style={{ color: C.textSub }}>{t("foundByAi", { app: appName(msg.plan) })}</p>}
                    <p className="truncate text-[10px]" style={{ color: C.textSub }} title={msg.plan.appUrl ?? msg.plan.url}>{msg.plan.appUrl ?? msg.plan.url}</p>

                    {msg.status === "awaiting" && (
                      <div className="flex gap-2 pt-1">
                        <button type="button" onClick={() => confirm(msg.id, msg.plan!)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-item px-4 text-xs font-semibold hover:opacity-90"
                          style={{ background: C.blue, color: C.text }}>
                          <ExternalLink className="h-3.5 w-3.5" /> {t("confirm")}
                        </button>
                        {msg.plan.appUrl && (
                          <button type="button" onClick={() => openWeb(msg.id, msg.plan!)}
                            className="inline-flex min-h-[44px] items-center rounded-item px-4 text-xs hover:opacity-80"
                            style={{ background: C.node, color: C.text, border: `1px solid ${C.border}` }}>
                            {t("inWeb")}
                          </button>
                        )}
                        <button type="button" onClick={() => setStatus(msg.id, "cancelled")}
                          className="inline-flex min-h-[44px] items-center rounded-item px-4 text-xs hover:opacity-80"
                          style={{ background: C.node, color: C.textSub, border: `1px solid ${C.border}` }}>
                          {t("cancel")}
                        </button>
                      </div>
                    )}
                    {msg.status === "opened" && (
                      <p className="flex items-center gap-1.5 text-[12px]" style={{ color: C.green }}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> {t("opened")}
                      </p>
                    )}
                    {msg.status === "openingApp" && (
                      <p className="text-[12px]" style={{ color: C.textSub }}>{t("openingApp", { app: appName(msg.plan) })}</p>
                    )}
                    {msg.status === "openedApp" && (
                      <p className="flex items-center gap-1.5 text-[12px]" style={{ color: C.green }}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> {t("openedApp", { app: appName(msg.plan) })}
                      </p>
                    )}
                    {msg.status === "appUnsure" && (
                      <p className="text-[12px]" style={{ color: C.orange }}>
                        {t("appUnsure", { app: appName(msg.plan) })}{" "}
                        <button type="button" onClick={() => openWeb(msg.id, msg.plan!)} className="underline" style={{ color: C.blue }}>
                          {t("openWeb")}
                        </button>
                      </p>
                    )}
                    {msg.status === "blocked" && (
                      <p className="text-[12px]" style={{ color: C.orange }}>
                        {t("blocked")}{" "}
                        <a href={msg.plan.url} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: C.blue }}>
                          {t("openHere")}
                        </a>
                      </p>
                    )}
                    {msg.status === "cancelled" && (
                      <p className="flex items-center gap-1.5 text-[12px]" style={{ color: C.textSub }}>
                        <XCircle className="h-3.5 w-3.5" /> {t("cancelled")}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          ),
        )}
        <div ref={chatEnd} />
      </div>

      {/* THE SAME FIELD AS CHAT (components/chat/chat-composer.tsx), not a
          box of Pilot's own: the owner's "σαν chat να είναι" (2026-12-02). */}
      <div className="mx-auto w-full max-w-3xl px-4 pb-4">
        <ChatComposer ref={composerRef} sending={false} onSend={submit} holdSend={awaiting} placeholder={t("placeholder")}>
          {awaiting && <p className="mt-2 text-[11px] text-muted">{t("confirmFirst")}</p>}
        </ChatComposer>
      </div>
    </div>
  );
}
