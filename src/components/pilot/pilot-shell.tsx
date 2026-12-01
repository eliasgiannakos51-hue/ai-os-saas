"use client";

import { useState, useRef, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Monitor, Shield, Send, Loader2, CheckCircle2, Eye, MousePointer2, Keyboard, ArrowRight, Globe, FileText, Music, Video, Mail, MessageSquare, ShoppingCart, Calendar, Map } from "lucide-react";

/**
 * IONEXA Pilot — Device Control Agent (UI Phase).
 *
 * Run: src/components/pilot/pilot-shell.tsx
 * Drawn by: src/app/dashboard/pilot/page.tsx
 * Feature flag: pilot-device-agent (lib/flags/flags.ts)
 *
 * Phase 1 (this file): the UI — permission screen, chat interface,
 * live action log. No actual device connection yet; the backend that
 * captures screen and sends inputs needs a desktop app or extension.
 *
 * The IONEXA dark palette (flow-canvas.tsx C.*) is used throughout
 * so the Pilot feels part of the same product.
 */

// IONEXA palette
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

type PilotStep = {
  id: string;
  action: string;
  status: "pending" | "running" | "done";
  detail?: string;
};

type PilotMessage = {
  id: string;
  role: "user" | "pilot";
  text: string;
  steps?: PilotStep[];
  timestamp: Date;
};

// App categories the Pilot can interact with
const APP_CATEGORIES = [
  { icon: Globe, name: "Browser", color: C.blue },
  { icon: Video, name: "YouTube", color: "#FF0000" },
  { icon: Mail, name: "Email", color: C.green },
  { icon: MessageSquare, name: "Messages", color: C.purple },
  { icon: FileText, name: "Documents", color: C.orange },
  { icon: Music, name: "Music", color: "#1DB954" },
  { icon: ShoppingCart, name: "Shopping", color: C.red },
  { icon: Calendar, name: "Calendar", color: C.blue },
  { icon: Map, name: "Maps", color: C.green },
];

// Demo: simulate what the pilot would do
function simulateSteps(command: string): PilotStep[] {
  if (/youtube|video|βίντεο/i.test(command)) {
    return [
      { id: "s1", action: "Opening browser", status: "pending" },
      { id: "s2", action: "Navigating to YouTube", status: "pending" },
      { id: "s3", action: "Typing search query", status: "pending" },
      { id: "s4", action: "Clicking on video", status: "pending" },
      { id: "s5", action: "Seeking to timestamp", status: "pending" },
    ];
  }
  if (/email|mail|μήνυμα/i.test(command)) {
    return [
      { id: "s1", action: "Opening email app", status: "pending" },
      { id: "s2", action: "Composing new message", status: "pending" },
      { id: "s3", action: "Filling in recipient", status: "pending" },
      { id: "s4", action: "Writing message body", status: "pending" },
      { id: "s5", action: "Sending email", status: "pending" },
    ];
  }
  return [
    { id: "s1", action: "Understanding command", status: "pending" },
    { id: "s2", action: "Opening target app", status: "pending" },
    { id: "s3", action: "Performing action", status: "pending" },
    { id: "s4", action: "Verifying result", status: "pending" },
  ];
}

export function PilotShell() {
  const t = useTranslations("dashboard.pilot");
  const [permitted, setPermitted] = useState(false);
  const [messages, setMessages] = useState<PilotMessage[]>([]);
  const [input, setInput] = useState("");
  const [executing, setExecuting] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Simulate step-by-step execution
  const execute = async (command: string) => {
    const steps = simulateSteps(command);
    const msgId = `msg-${Date.now()}`;

    // Add user message
    setMessages((prev) => [
      ...prev,
      { id: `${msgId}-user`, role: "user", text: command, timestamp: new Date() },
    ]);

    // Add pilot response with pending steps
    const pilotMsg: PilotMessage = {
      id: `${msgId}-pilot`,
      role: "pilot",
      text: "",
      steps: [...steps],
      timestamp: new Date(),
    };
    setMessages((prev) => [...prev, pilotMsg]);
    setExecuting(true);

    // Animate steps one by one
    for (let i = 0; i < steps.length; i++) {
      await new Promise((r) => setTimeout(r, 600 + Math.random() * 400));
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pilotMsg.id
            ? {
                ...m,
                steps: m.steps?.map((s, j) =>
                  j === i ? { ...s, status: "running" } : j < i ? { ...s, status: "done" } : s
                ),
              }
            : m
        )
      );
      await new Promise((r) => setTimeout(r, 400 + Math.random() * 300));
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pilotMsg.id
            ? {
                ...m,
                steps: m.steps?.map((s, j) => (j <= i ? { ...s, status: "done" } : s)),
                text: i === steps.length - 1 ? (t("done") ?? "Done — action completed.") : "",
              }
            : m
        )
      );
    }
    setExecuting(false);
  };

  const handleSubmit = () => {
    if (!input.trim() || executing) return;
    const cmd = input.trim();
    setInput("");
    void execute(cmd);
  };

  // ── PERMISSION SCREEN ──
  if (!permitted) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center p-4" style={{ background: C.bg }}>
        <div className="w-full max-w-md space-y-6 rounded-card p-8" style={{ background: C.panel, border: `1px solid ${C.border}` }}>
          {/* Header */}
          <div className="text-center space-y-3">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full" style={{ background: `${C.blue}20`, border: `2px solid ${C.blue}40` }}>
              <Monitor className="h-8 w-8" style={{ color: C.blue }} />
            </div>
            <h1 className="text-xl font-bold" style={{ color: C.text }}>
              {t("title") ?? "IONEXA Pilot"}
            </h1>
            <p className="text-sm" style={{ color: C.textSub }}>
              {t("subtitle") ?? "Control your device with natural language. Tell Pilot what to do and watch it happen — fast."}
            </p>
          </div>

          {/* What it can do */}
          <div className="space-y-2">
            <p className="text-xs font-medium" style={{ color: C.textSub }}>
              {t("canDo") ?? "What Pilot can do:"}
            </p>
            <div className="flex flex-wrap gap-2">
              {APP_CATEGORIES.map((app) => (
                <div key={app.name} className="flex items-center gap-1.5 rounded-item px-2.5 py-1.5"
                  style={{ background: C.node, border: `1px solid ${C.border}` }}>
                  <app.icon className="h-3.5 w-3.5" style={{ color: app.color }} />
                  <span className="text-[11px]" style={{ color: C.text }}>{app.name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Permissions needed */}
          <div className="space-y-2 rounded-item p-3" style={{ background: C.node, border: `1px solid ${C.border}` }}>
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4" style={{ color: C.orange }} />
              <span className="text-xs font-medium" style={{ color: C.text }}>
                {t("permissionsNeeded") ?? "Permissions needed"}
              </span>
            </div>
            <ul className="space-y-1.5 ps-6">
              <li className="flex items-center gap-2 text-[11px]" style={{ color: C.textSub }}>
                <Eye className="h-3 w-3 shrink-0" style={{ color: C.blue }} />
                {t("permScreen") ?? "See your screen"}
              </li>
              <li className="flex items-center gap-2 text-[11px]" style={{ color: C.textSub }}>
                <MousePointer2 className="h-3 w-3 shrink-0" style={{ color: C.green }} />
                {t("permClick") ?? "Click and scroll"}
              </li>
              <li className="flex items-center gap-2 text-[11px]" style={{ color: C.textSub }}>
                <Keyboard className="h-3 w-3 shrink-0" style={{ color: C.purple }} />
                {t("permType") ?? "Type text"}
              </li>
            </ul>
            <p className="text-[10px] mt-2" style={{ color: C.textSub }}>
              {t("permNote") ?? "You can revoke access at any time. Pilot only acts when you confirm."}
            </p>
          </div>

          {/* Grant button */}
          <button
            type="button"
            onClick={() => setPermitted(true)}
            className="flex w-full items-center justify-center gap-2 rounded-item px-4 py-3 text-sm font-semibold transition-opacity hover:opacity-90"
            style={{ background: C.blue, color: C.text }}
          >
            {t("grant") ?? "Allow Pilot Access"}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // ── CHAT INTERFACE (after permission granted) ──
  return (
    <div className="flex h-full flex-col" style={{ background: C.bg, minHeight: "80vh" }}>
      {/* Header */}
      <div className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: C.border, background: C.panel }}>
        <div className="flex h-8 w-8 items-center justify-center rounded-full" style={{ background: `${C.green}20` }}>
          <Monitor className="h-4 w-4" style={{ color: C.green }} />
        </div>
        <div>
          <h1 className="text-sm font-semibold" style={{ color: C.text }}>
            {t("title") ?? "IONEXA Pilot"}
          </h1>
          <span className="text-[10px]" style={{ color: C.green }}>
            ● {t("connected") ?? "Connected to your device"}
          </span>
        </div>
        <div className="ms-auto flex items-center gap-2">
          {executing && (
            <span className="flex items-center gap-1.5 rounded-item px-2 py-1 text-[10px]"
              style={{ background: `${C.blue}20`, color: C.blue, border: `1px solid ${C.blue}30` }}>
              <Loader2 className="h-3 w-3 animate-spin" />
              {t("executing") ?? "Executing..."}
            </span>
          )}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="text-center py-16 space-y-4">
            <Monitor className="mx-auto h-12 w-12" style={{ color: C.border }} />
            <div>
              <p className="text-sm font-medium" style={{ color: C.textSub }}>
                {t("empty") ?? "Tell Pilot what to do"}
              </p>
              <p className="text-xs mt-1" style={{ color: C.border }}>
                {t("emptyHint") ?? 'e.g. "Open YouTube and search for lofi music"'}
              </p>
            </div>
            {/* Quick suggestions */}
            <div className="flex flex-wrap justify-center gap-2 mt-4">
              {[
                t("suggestion1") ?? "Open YouTube and play lofi music",
                t("suggestion2") ?? "Send an email to the team",
                t("suggestion3") ?? "Open Google Docs and create a new document",
              ].map((s) => (
                <button key={s} type="button"
                  onClick={() => { setInput(s); }}
                  className="rounded-item px-3 py-1.5 text-[11px] transition-colors hover:opacity-80"
                  style={{ background: C.node, color: C.textSub, border: `1px solid ${C.border}` }}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className="max-w-[80%] rounded-card px-4 py-3 space-y-2"
              style={{
                background: msg.role === "user" ? C.blue : C.panel,
                border: msg.role === "user" ? "none" : `1px solid ${C.border}`,
              }}>
              {msg.text && (
                <p className="text-sm" style={{ color: C.text }}>{msg.text}</p>
              )}
              {msg.steps && msg.steps.length > 0 && (
                <div className="space-y-1.5">
                  {msg.steps.map((step) => (
                    <div key={step.id} className="flex items-center gap-2 text-[11px]"
                      style={{ color: step.status === "done" ? C.green : step.status === "running" ? C.blue : C.textSub }}>
                      {step.status === "done" && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                      {step.status === "running" && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
                      {step.status === "pending" && <span className="h-3 w-3 shrink-0 rounded-full" style={{ border: `1px solid ${C.border}` }} />}
                      <span>{step.action}</span>
                    </div>
                  ))}
                </div>
              )}
              <span className="text-[9px] block" style={{ color: msg.role === "user" ? `${C.text}80` : C.textSub }}>
                {msg.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
          </div>
        ))}
        <div ref={chatEnd} />
      </div>

      {/* Input bar */}
      <div className="border-t p-4" style={{ borderColor: C.border, background: C.panel }}>
        <div className="flex items-center gap-2 rounded-card px-3 py-2" style={{ background: C.node, border: `1px solid ${C.border}` }}>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSubmit(); } }}
            placeholder={t("placeholder") ?? "Tell Pilot what to do..."}
            disabled={executing}
            className="flex-1 bg-transparent text-sm outline-none placeholder:opacity-50"
            style={{ color: C.text }}
          />
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!input.trim() || executing}
            className="flex h-8 w-8 items-center justify-center rounded-full transition-opacity hover:opacity-80 disabled:opacity-30"
            style={{ background: C.blue }}
          >
            {executing ? <Loader2 className="h-4 w-4 animate-spin" style={{ color: C.text }} /> : <Send className="h-4 w-4" style={{ color: C.text }} />}
          </button>
        </div>
      </div>
    </div>
  );
}
