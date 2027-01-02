"use client";

/**
 * n8n-STYLE VISUAL CANVAS using React Flow (@xyflow/react).
 *
 * Phase 1 of the n8n spec (2026-11-26):
 * - Square node cards (80px) with colored circular icon, title + subtitle
 * - Input port (rectangle, left), output port (circle, right)
 * - IF/Switch nodes: extra output with true/false labels
 * - Status badge (✓ count / ✕ / pulse / waiting) from run progress
 * - Trigger badge (⚡) on start nodes
 * - Maturity indicator: nodes that don't really execute show "soon"
 * - Waterfall layout: 8 nodes per row, then drops down
 *
 * Run: src/components/automations/automation-shell.tsx uses this via
 * FlowCanvasView (the exported wrapper).
 */

import React, { useCallback, useMemo, useState, useRef, useEffect } from "react";
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  MarkerType,
  Controls,
  MiniMap,
  type Node,
  type Edge,
  type Connection,
  type NodeTypes,
  type NodeProps,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
  useReactFlow,
  useNodesInitialized,
  ReactFlowProvider,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useTranslations } from "next-intl";
import { NOT_BUILT_KINDS } from "@/lib/automations/not-built";
import { AlertTriangle, ArrowUpDown, BarChart3, Calendar, Check, Clock, Code2, FileOutput, Filter, GitBranch, GitCompare, GitMerge, Globe, Hash, Heart, FileText, Layers, List, ListFilter, PauseCircle, RefreshCw, Reply, Scissors, Send, Sparkles, Split, Table2, Terminal, Timer, Type, X as XIcon, Zap, Play, Mail, Database, Webhook, ChevronRight, Plus, Search } from "lucide-react";
import dagre from "@dagrejs/dagre";
import { deriveEdgesFromList, type Box, type StartBox, type FlowEdge, type FlowGroup, type NodePosition } from "@/lib/automations/boxes";
import type { Connected } from "@/components/automations/flow-boxes";
import { matchesSearch } from "@/lib/text/search-match";
import type { BoxState, RunProgress, StepResult } from "@/lib/automations/run-progress";
import type { ShownFlow } from "@/lib/automations/flow-view";

/* ───────────────────── IONEXA COLOR PALETTE (spec §2) ───────────────────── */

/** Dark navy design system — premium enterprise SaaS styling. */
const C = {
  bg: "#0B0D16",        // canvas background
  panel: "#101321",     // panels and menus
  node: "#151A2B",      // node card background
  border: "#252C40",    // borders
  text: "#F5F7FF",      // primary text
  textSub: "#9299AC",   // secondary text
  blue: "#2684FF",      // primary blue
  green: "#20C997",     // green
  purple: "#8B5CF6",    // purple
  orange: "#F59E0B",    // orange
  red: "#EF4444",       // red
} as const;

const THEME: Record<Box["kind"], { accent: string }> = {
  start:     { accent: C.green },
  read:      { accent: C.blue },
  ai:        { accent: C.purple },
  condition: { accent: C.orange },
  approval:  { accent: C.orange },
  filter:    { accent: C.orange },
  switch:    { accent: C.orange },
  action:    { accent: C.blue },
  code:      { accent: "#0d7377" },
  wait:      { accent: C.purple },
  delay:     { accent: C.purple },
  date_time: { accent: C.purple },
  transform: { accent: "#357EF7" },
  note:      { accent: "#8d6e63" },
  error_handler: { accent: C.red },
  stop_error:    { accent: C.red },
  loop:          { accent: "#357EF7" },
  split:         { accent: C.green },
  merge:         { accent: C.purple },
  sort:              { accent: "#357EF7" },
  limit:             { accent: "#357EF7" },
  remove_duplicates: { accent: "#357EF7" },
  summarize:         { accent: C.purple },
  set:               { accent: "#357EF7" },
  compare:           { accent: "#357EF7" },
  aggregate:         { accent: "#357EF7" },
  split_out:         { accent: "#357EF7" },
  rename_keys:       { accent: "#357EF7" },
  xml:               { accent: C.green },
  markdown:          { accent: C.green },
  html_extract:      { accent: C.green },
  spreadsheet_parse: { accent: C.green },
  crypto:            { accent: C.green },
  text_classifier:   { accent: C.purple },
  sentiment:         { accent: C.purple },
  extract_info:      { accent: C.purple },
  ai_agent:          { accent: C.purple },
  llm_chain:         { accent: C.purple },
  retrieval_qa:      { accent: C.purple },
  summarization_chain: { accent: C.purple },
  respond_webhook:   { accent: C.blue },
  http_response:     { accent: C.blue },
  graphql:           { accent: C.blue },
  smtp_send:         { accent: "#1a73e8" },
  ftp:               { accent: "#1a73e8" },
  ssh:               { accent: "#0d7377" },
  execute_command:   { accent: "#0d7377" },
  execute_workflow:  { accent: "#6a1b9a" },
  read_file:         { accent: "#1a73e8" },
  write_file:        { accent: "#1a73e8" },
  no_op:             { accent: "#78909c" },
};

/** THE KINDS THAT DO NOT RUN YET, from the list the runner reads too
 *  (lib/automations/not-built.ts). They had been emptied out here under
 *  "all nodes are presented as production-ready", so a box that did nothing
 *  looked ready and its run reported success (2026-12-24). Now: left out of
 *  the add menu, and marked «Σύντομα» where one is already in a flow. */
const SOON_KINDS: ReadonlySet<Box["kind"]> = NOT_BUILT_KINDS;

/** Branching nodes that get extra output handles. */
const IF_KINDS = new Set<Box["kind"]>(["condition", "filter"]);
const SWITCH_KINDS = new Set<Box["kind"]>(["switch"]);

/* ───────────────────── KIND NAMES & DESCRIPTIONS ───────────────────── */

function useKindNames() {
  const t = useTranslations("dashboard.automations");
  return {
    start: t("kinds.start"), read: t("kinds.read"), ai: t("kinds.ai"),
    condition: t("kinds.condition"), approval: t("kinds.approval"), action: t("kinds.action"),
    // The kinds that run, in the screen's language (2026-12-24). The ones in
    // lib/automations/not-built.ts keep a plain technical name and carry
    // the «Σύντομα» mark wherever they appear.
    filter: t("canvas.kind.filter"), code: "Code", wait: t("canvas.kind.wait"), transform: t("canvas.kind.transform"), note: t("canvas.kind.note"),
    error_handler: t("canvas.kind.error_handler"), loop: t("canvas.kind.loop"), split: t("canvas.kind.split"), merge: t("canvas.kind.merge"), delay: t("canvas.kind.delay"),
    sort: t("canvas.kind.sort"), limit: t("canvas.kind.limit"), remove_duplicates: t("canvas.kind.remove_duplicates"), summarize: "Summarize",
    switch: t("canvas.kind.switch"), set: t("canvas.kind.set"), compare: "Compare", date_time: "Date/Time",
    html_extract: "HTML", text_classifier: "Classifier", sentiment: "Sentiment",
    extract_info: "Extract", respond_webhook: "Webhook Resp.", execute_command: "Command",
    aggregate: "Aggregate", split_out: "Split Out", rename_keys: "Rename",
    xml: "XML", markdown: "Markdown", crypto: "Crypto", spreadsheet_parse: "Sheet",
    no_op: "No Op", stop_error: "Stop", execute_workflow: t("canvas.kind.execute_workflow"),
    read_file: "Read File", write_file: "Write File", smtp_send: "Email",
    ftp: "FTP", ssh: "SSH", graphql: "GraphQL", ai_agent: t("canvas.kind.ai_agent"),
    llm_chain: t("canvas.kind.llm_chain"), retrieval_qa: t("canvas.kind.retrieval_qa"), summarization_chain: t("canvas.kind.summarization_chain"),
    http_response: "HTTP Resp.",
  };
}

function useDescribe() {
  const t = useTranslations("dashboard.automations");
  const src = (key: string) => { try { return t(`sources.${key}` as never); } catch { return key.replace(/_/g, " "); } };
  const act = (key: string) => { try { return t(`actions.${key}` as never); } catch { return key.replace(/_/g, " "); } };
  const weekday = [t("weekdays.d1"), t("weekdays.d2"), t("weekdays.d3"), t("weekdays.d4"), t("weekdays.d5"), t("weekdays.d6"), t("weekdays.d7")];
  return (box: Box): string => {
    if (box.kind === "start") {
      const s = box as StartBox;
      if (s.when === "file_uploaded") return t("start.file");
      if (s.when === "webhook") return t("start.webhook");
      if (s.when === "new_email") return t("start.new_email");
      if (s.when === "rss") return t("start.rss");
      if (s.when === "manual") return t("start.manual");
      if (s.when === "time") {
        if (s.every === "day") return t("start.day", { at: s.at });
        if (s.every === "week") return t("start.week", { day: weekday[(s.weekday ?? 1) - 1], at: s.at });
        return t("start.month", { day: s.monthDay ?? 1, at: s.at });
      }
      return t("start.file");
    }
    if (box.kind === "read") return src(box.source);
    if (box.kind === "ai") return box.instruction.slice(0, 30);
    if (box.kind === "condition") return t("condition");
    if (box.kind === "approval") return t("approval");
    if (box.kind === "filter") return box.expression.slice(0, 25);
    if (box.kind === "code") return box.language;
    if (box.kind === "wait") return `${box.duration} ${box.unit}`;
    if (box.kind === "transform") return box.instruction.slice(0, 25);
    if (box.kind === "note") return box.text.slice(0, 20) || t("canvas.kind.note");
    if (box.kind === "error_handler") return box.fallbackAction;
    if (box.kind === "loop") return t("canvas.maxTimes", { n: box.maxIterations });
    if (box.kind === "split") return t("canvas.batchOf", { n: box.batchSize });
    if (box.kind === "merge") return box.mode;
    if (box.kind === "delay") return `${box.delay} ${box.unit}`;
    if (box.kind === "sort") return box.field;
    if (box.kind === "limit") return `${box.maxItems}`;
    if (box.kind === "remove_duplicates") return box.field;
    if (box.kind === "summarize") return `${box.operation}(${box.field})`;
    if (box.kind === "switch") return box.field;
    if (box.kind === "set") return t("canvas.kind.set");
    if (box.kind === "compare") return box.mode.replace(/_/g, " ");
    if (box.kind === "date_time") return box.operation;
    if (box.kind === "html_extract") return box.selector.slice(0, 20);
    if (box.kind === "text_classifier") return box.categories.slice(0, 2).join(", ");
    if (box.kind === "sentiment") return "Analyze";
    if (box.kind === "extract_info") return box.fields.slice(0, 2).join(", ");
    if (box.kind === "respond_webhook") return `${box.statusCode}`;
    if (box.kind === "execute_command") return box.command.slice(0, 20);
    if (box.kind === "aggregate") return box.operation;
    if (box.kind === "split_out") return box.field;
    if (box.kind === "rename_keys") return "Rename";
    if (box.kind === "xml") return box.direction === "xml_to_json" ? "XML→JSON" : "JSON→XML";
    if (box.kind === "markdown") return box.direction === "md_to_html" ? "MD→HTML" : "HTML→MD";
    if (box.kind === "crypto") return box.operation;
    if (box.kind === "spreadsheet_parse") return box.format.toUpperCase();
    if (box.kind === "no_op") return "Pass";
    if (box.kind === "stop_error") return box.message.slice(0, 15);
    if (box.kind === "execute_workflow") return box.workflowId.slice(0, 12);
    if (box.kind === "read_file") return box.path.slice(0, 15);
    if (box.kind === "write_file") return box.path.slice(0, 15);
    if (box.kind === "smtp_send") return box.host.slice(0, 12);
    if (box.kind === "ftp") return box.operation;
    if (box.kind === "ssh") return box.command.slice(0, 15);
    if (box.kind === "graphql") return "Query";
    if (box.kind === "ai_agent") return box.instruction.slice(0, 20);
    if (box.kind === "llm_chain") return box.prompt.slice(0, 20);
    if (box.kind === "retrieval_qa") return box.question.slice(0, 20);
    if (box.kind === "summarization_chain") return t("canvas.kind.summarization_chain");
    if (box.kind === "http_response") return `${box.statusCode}`;
    if (box.kind === "action") return act(box.do);
    return "";
  };
}

/* ───────────────────── NODE ICON ───────────────────── */

/** Brand icon letters for services — shown as bold text in colored circles */
const SOURCE_BRAND: Record<string, { letter: string; color: string }> = {
  salesforce_records: { letter: "SF", color: "#00A1E0" },
  google_sheets: { letter: "G", color: "#0F9D58" },
  last_emails: { letter: "✉", color: "#EA4335" },
  shopify_orders: { letter: "S", color: "#96BF48" },
  hubspot_contacts: { letter: "H", color: "#FF7A59" },
  jira_issues: { letter: "J", color: "#0052CC" },
  github_issues: { letter: "GH", color: "#6e40c9" },
  zendesk_tickets: { letter: "Z", color: "#03363D" },
  notion_pages: { letter: "N", color: "#000000" },
  discord_messages: { letter: "D", color: "#5865F2" },
  slack_messages: { letter: "S", color: "#4A154B" },
  google_drive_files: { letter: "GD", color: "#1FA463" },
  dropbox_files: { letter: "DB", color: "#0061FF" },
  postgres_query: { letter: "PG", color: "#336791" },
  mysql_query: { letter: "MY", color: "#4479A1" },
  mongodb_query: { letter: "MG", color: "#47A248" },
  stripe_payments: { letter: "$", color: "#635BFF" },
  trello_cards: { letter: "T", color: "#0079BF" },
  asana_tasks: { letter: "A", color: "#F06A6A" },
  airtable_records: { letter: "AT", color: "#18BFFF" },
  rss_feed: { letter: "RSS", color: "#F26522" },
  http_request: { letter: "⇄", color: "#357EF7" },
  database_query: { letter: "DB", color: "#357EF7" },
  crm_contacts: { letter: "CRM", color: "#FF7A59" },
  analytics_report: { letter: "📊", color: "#F9AB00" },
  bigquery_query: { letter: "BQ", color: "#4285F4" },
  elasticsearch_query: { letter: "ES", color: "#FEC514" },
  woocommerce_orders: { letter: "WC", color: "#96588A" },
  linear_issues: { letter: "L", color: "#5E6AD2" },
};

const ACTION_BRAND: Record<string, { letter: string; color: string }> = {
  send_telegram: { letter: "TG", color: "#26A5E4" },
  send_email: { letter: "✉", color: "#EA4335" },
  send_slack: { letter: "S", color: "#4A154B" },
  send_discord: { letter: "D", color: "#5865F2" },
  send_whatsapp: { letter: "WA", color: "#25D366" },
  send_sms: { letter: "SMS", color: "#357EF7" },
  post_instagram: { letter: "IG", color: "#E4405F" },
  post_facebook: { letter: "FB", color: "#1877F2" },
  post_twitter: { letter: "X", color: "#000000" },
  post_linkedin: { letter: "in", color: "#0A66C2" },
  sheets_write: { letter: "G", color: "#0F9D58" },
  notion_write: { letter: "N", color: "#000000" },
  google_drive_upload: { letter: "GD", color: "#1FA463" },
  jira_create: { letter: "J", color: "#0052CC" },
  github_create: { letter: "GH", color: "#6e40c9" },
  hubspot_update: { letter: "H", color: "#FF7A59" },
  shopify_update: { letter: "S", color: "#96BF48" },
  http_request: { letter: "⇄", color: "#357EF7" },
  teams_send: { letter: "T", color: "#6264A7" },
  google_chat_send: { letter: "GC", color: "#00AC47" },
  salesforce_create: { letter: "SF", color: "#00A1E0" },
  stripe_charge: { letter: "$", color: "#635BFF" },
  s3_upload: { letter: "S3", color: "#FF9900" },
  wordpress_post: { letter: "WP", color: "#21759B" },
  youtube_upload: { letter: "YT", color: "#FF0000" },
  mailchimp_add: { letter: "MC", color: "#FFE01B" },
  openai_generate: { letter: "AI", color: "#10A37F" },
  postgres_insert: { letter: "PG", color: "#336791" },
  mongodb_insert: { letter: "MG", color: "#47A248" },
  mysql_insert: { letter: "MY", color: "#4479A1" },
  dropbox_upload: { letter: "DB", color: "#0061FF" },
  zendesk_create: { letter: "Z", color: "#03363D" },
};

/** Returns the brand icon for a Read source or Action, or the generic lucide icon. */
function NodeIcon({ kind, size = 16, box }: { kind: Box["kind"]; size?: number; box?: Box }) {
  // Brand icon for Read sources
  if (kind === "read" && box && "source" in box) {
    const brand = SOURCE_BRAND[box.source as string];
    if (brand) return <span style={{ fontSize: size * 0.7, fontWeight: 800, color: "#fff", lineHeight: 1 }}>{brand.letter}</span>;
  }
  // Brand icon for Actions
  if (kind === "action" && box && "do" in box) {
    const brand = ACTION_BRAND[box.do as string];
    if (brand) return <span style={{ fontSize: size * 0.7, fontWeight: 800, color: "#fff", lineHeight: 1 }}>{brand.letter}</span>;
  }

  const s = { width: size, height: size };
  const icons: Partial<Record<Box["kind"], React.ReactNode>> = {
    start: <Play style={s} />, read: <Database style={s} />, ai: <Sparkles style={s} />,
    condition: <GitBranch style={s} />, approval: <PauseCircle style={s} />, filter: <Filter style={s} />,
    code: <Code2 style={s} />, wait: <Clock style={s} />, transform: <Layers style={s} />,
    note: <FileText style={s} />, error_handler: <AlertTriangle style={s} />, loop: <RefreshCw style={s} />,
    split: <GitBranch style={s} />, merge: <GitMerge style={s} />, delay: <Timer style={s} />,
    sort: <ArrowUpDown style={s} />, limit: <ListFilter style={s} />, remove_duplicates: <Scissors style={s} />,
    summarize: <BarChart3 style={s} />, switch: <Split style={s} />, set: <Type style={s} />,
    compare: <GitCompare style={s} />, date_time: <Calendar style={s} />, html_extract: <Code2 style={s} />,
    text_classifier: <List style={s} />, sentiment: <Heart style={s} />, extract_info: <FileOutput style={s} />,
    respond_webhook: <Webhook style={s} />, execute_command: <Terminal style={s} />,
    aggregate: <Layers style={s} />, split_out: <GitBranch style={s} />, rename_keys: <Type style={s} />,
    xml: <Code2 style={s} />, markdown: <FileText style={s} />, crypto: <Hash style={s} />,
    spreadsheet_parse: <Table2 style={s} />, no_op: <ChevronRight style={s} />,
    stop_error: <AlertTriangle style={s} />, execute_workflow: <RefreshCw style={s} />,
    read_file: <FileText style={s} />, write_file: <FileOutput style={s} />, smtp_send: <Mail style={s} />,
    ftp: <Globe style={s} />, ssh: <Terminal style={s} />, graphql: <Globe style={s} />,
    ai_agent: <Sparkles style={s} />, llm_chain: <Sparkles style={s} />,
    retrieval_qa: <Sparkles style={s} />, summarization_chain: <Sparkles style={s} />,
    http_response: <Reply style={s} />, action: <Send style={s} />,
  };
  return icons[kind] ?? <Zap style={s} />;
}

/** Brand accent color for the icon circle — overrides the default THEME color. */
function brandAccent(box: Box): string | null {
  if (box.kind === "read" && "source" in box) return SOURCE_BRAND[box.source as string]?.color ?? null;
  if (box.kind === "action" && "do" in box) return ACTION_BRAND[box.do as string]?.color ?? null;
  return null;
}

/* ───────────────────── STATUS BADGE ───────────────────── */

function StatusBadge({ state, count, index }: { state: BoxState; count?: number; index?: number }) {
  const t = useTranslations("dashboard.automations");
  if (state === "idle") return null;
  if (state === "done") return (
    <div style={{ position: "absolute", top: -6, right: -6, display: "flex", alignItems: "center", gap: 2, background: C.green, color: "#fff", borderRadius: 10, padding: "1px 5px 1px 3px", fontSize: 9, fontWeight: 700, lineHeight: "14px", zIndex: 2 }}>
      <Check style={{ width: 10, height: 10 }} />
      {count != null && count > 0 && <span>{count}</span>}
    </div>
  );
  if (state === "active") return (
    <div style={{ position: "absolute", top: -6, right: -6, display: "flex", alignItems: "center", gap: 2, background: C.blue, color: "#fff", borderRadius: 10, padding: "1px 6px", fontSize: 9, fontWeight: 700, lineHeight: "14px", zIndex: 2, animation: "nodePulse 1.5s infinite" }}>
      <style>{`@keyframes nodePulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:0.8;transform:scale(1.05)}}`}</style>
      {index != null ? t("canvas.stepNow", { n: index + 1 }) : t("canvas.running")}
    </div>
  );
  if (state === "failed") return (
    <div style={{ position: "absolute", top: -6, right: -6, display: "flex", alignItems: "center", gap: 2, background: C.red, color: "#fff", borderRadius: 10, padding: "1px 5px", fontSize: 9, fontWeight: 700, zIndex: 2 }}>
      <XIcon style={{ width: 10, height: 10 }} /> {t("canvas.failedHere")}
    </div>
  );
  return null;
}

/* ───────────────────── n8n NODE CARD ───────────────────── */

/**
 * Phase 1 node card (spec §4):
 *
 *  [▌] ← input port (rectangle)     [●] ← output port (circle)
 *       ┌──────────────┐
 *  ⚡   │    (●icon)    │  [✓ 3] ← status badge
 *       └──────────────┘
 *         Node Name           ← title
 *         operation info      ← subtitle (gray)
 */
function AutomationNode({ data, selected }: NodeProps) {
  const tNode = useTranslations("dashboard.automations");
  const { box, kindName, description, theme, boxState, stepCount, disabled, customName, result } = data as {
    box: Box; kindName: string; description: string;
    theme: { accent: string }; index: number;
    boxState: BoxState; stepCount: number;
    disabled?: boolean;
    customName?: string | null;
    result?: StepResult | null;
  };
  const displayName = customName || kindName;

  const isStart = box.kind === "start";
  const isSoon = SOON_KINDS.has(box.kind);
  const accent = theme.accent;

  // State-based border
  let borderColor: string = selected ? C.blue : C.border;
  let borderWidth = selected ? 2 : 1;
  let borderStyle = "solid";
  if (boxState === "failed") { borderColor = C.red; borderWidth = 2; }
  if (boxState === "active") { borderColor = C.blue; borderWidth = 2; }
  if (disabled) { borderStyle = "dashed"; }

  return (
    <div style={{ cursor: "grab", position: "relative" }} data-testid="flow-box" data-kind={box.kind} data-state={boxState} data-chosen={selected}
      title={description && description !== displayName ? `${displayName}: ${description}` : displayName}>

      {/* Wide card: icon LEFT, title+subtitle RIGHT — always readable */}
      <div style={{
        width: 190, height: 58, borderRadius: 10,
        display: "flex", alignItems: "center",
        background: C.node,
        border: `${borderWidth}px ${borderStyle} ${borderColor}`,
        opacity: disabled ? 0.4 : 1,
        boxShadow: selected
          ? `0 0 0 3px ${accent}25, 0 4px 14px rgba(0,0,0,0.18)`
          : "0 1px 4px rgba(0,0,0,0.08)",
        // No overflow:hidden here: it clipped the round input/output dots in half
        // and made them impossible to grab, so no line could be drawn from them
        // (seen in the browser harness, 2026-11-28). The text boxes below clip themselves.
        position: "relative",
        transition: "all 0.15s",
      }}>

        {/* Colored left accent stripe */}
        <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 4, background: accent, borderRadius: "10px 0 0 10px" }} />

        {/* Trigger badge ⚡ */}
        {isStart && (
          <div style={{ position: "absolute", top: -4, left: -4, width: 16, height: 16, borderRadius: "50%", background: "#00b050", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2 }}>
            <Zap style={{ width: 9, height: 9, color: "#fff" }} />
          </div>
        )}

        <StatusBadge state={boxState} count={stepCount} index={(data as { index: number }).index} />

        {/* Input port */}
        {!isStart && (
          <Handle type="target" position={Position.Left} id="left"
            style={{ background: C.textSub, border: `2px solid ${C.panel}`, width: 10, height: 10, borderRadius: "50%", left: -5 }} />
        )}

        {/* Circular icon — brand color if available */}
        <div style={{
          marginLeft: 14, width: 34, height: 34, borderRadius: "50%", flexShrink: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: brandAccent(box) ?? accent, color: "#fff",
        }}>
          <NodeIcon kind={box.kind} size={16} box={box} />
        </div>

        {/* Title + subtitle INSIDE card */}
        <div style={{ marginLeft: 10, overflow: "hidden", flex: 1, paddingRight: 10 }}>
          <div style={{
            fontSize: 12, fontWeight: 600, color: C.text,
            lineHeight: "16px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }}>
            {displayName}
            {isSoon && (
              <span data-testid="node-soon" style={{ marginInlineStart: 6, fontSize: 9, fontWeight: 600, color: C.textSub, border: `1px solid ${C.border}`, borderRadius: 999, padding: "0 5px" }}>
                {tNode("canvas.soon")}
              </span>
            )}
          </div>
          {description && (
            <div style={{
              fontSize: 10, color: C.textSub,
              lineHeight: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 1,
            }}>
              {description}
            </div>
          )}
        </div>

        {/* Output port */}
        <Handle type="source" position={Position.Right} id="right"
          style={{ background: accent, border: `2px solid ${C.panel}`, width: 10, height: 10, borderRadius: "50%", right: -5 }} />
      </div>

      {/* WHAT THIS BOX PRODUCED in the followed run (n8n keeps it on the card). */}
      {result && <ResultChip result={result} />}

      {/* IF true/false labels */}
      {IF_KINDS.has(box.kind) && (
        <>
          <div style={{ position: "absolute", right: -30, top: 10, fontSize: 8, fontWeight: 600, color: "#16a34a" }}>{tNode("canvas.port.yes")}</div>
          <div style={{ position: "absolute", right: -30, bottom: 8, fontSize: 8, fontWeight: 600, color: "#dc2626" }}>{tNode("canvas.port.no")}</div>
        </>
      )}
    </div>
  );
}

function ResultChip({ result }: { result: StepResult }) {
  const t = useTranslations("dashboard.automations");
  const failed = result.status === "failed";
  const notBuilt = result.note === "not_built";
  const skipped = result.note === "skipped" || result.status === "skipped";
  const color = failed ? C.red : skipped ? C.textSub : C.green;
  const bits: string[] = [];
  if (failed) bits.push("✕");
  else if (notBuilt) bits.push(t("notes.not_built"));
  else if (skipped) bits.push(t("notes.skipped"));
  else bits.push("✓");
  if (result.count !== undefined && !skipped) bits.push(t("canvas.items", { count: result.count }));
  if (result.durationMs !== undefined && !skipped) bits.push(result.durationMs < 1000 ? `${result.durationMs}ms` : `${(result.durationMs / 1000).toFixed(1)}s`);
  const preview = result.preview?.replace(/\s+/g, " ").trim();
  return (
    <div data-testid="step-result" style={{ position: "absolute", top: 62, left: 0, width: 190, fontSize: 9, lineHeight: "12px", pointerEvents: "none" }}>
      <div style={{ color, fontWeight: 600 }}>{bits.join(" · ")}</div>
      {preview && !skipped && (
        <div style={{ color: C.textSub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{preview}</div>
      )}
    </div>
  );
}

/* ───────────────────── "+" ADD NODE ───────────────────── */

function AddNode({ data }: NodeProps) {
  const t = useTranslations("dashboard.automations");
  const { onAdd, kindNames, themes } = data as {
    onAdd: (kind: Box["kind"]) => void;
    kindNames: Record<string, string>;
    themes: typeof THEME;
  };
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open && inputRef.current) inputRef.current.focus(); }, [open]);

  // A kind that does not run yet is not offered (lib/automations/not-built.ts),
  // and a heading left with nothing under it is not drawn.
  const CATEGORIES: { label: string; kinds: Box["kind"][] }[] = ([
    { label: t("canvas.group.triggers"), kinds: ["read"] },
    { label: t("canvas.group.actions"), kinds: ["action", "ai", "approval"] },
    { label: t("canvas.group.flow"), kinds: ["condition", "switch", "filter", "loop", "split", "merge", "error_handler", "no_op", "stop_error", "execute_workflow"] },
    { label: t("canvas.group.transform"), kinds: ["transform", "set", "sort", "limit", "remove_duplicates", "summarize", "compare", "aggregate", "split_out", "rename_keys"] },
    { label: t("canvas.group.convert"), kinds: ["xml", "markdown", "html_extract", "spreadsheet_parse", "crypto"] },
    { label: t("canvas.group.timing"), kinds: ["wait", "delay", "date_time"] },
    { label: t("canvas.group.ai"), kinds: ["ai_agent", "llm_chain", "retrieval_qa", "summarization_chain", "text_classifier", "sentiment", "extract_info"] },
    { label: t("canvas.group.dev"), kinds: ["code", "execute_command", "ssh", "graphql"] },
    { label: t("canvas.group.files"), kinds: ["read_file", "write_file", "ftp"] },
    { label: t("canvas.group.http"), kinds: ["respond_webhook", "http_response", "smtp_send"] },
    { label: t("canvas.group.other"), kinds: ["note"] },
  ] as { label: string; kinds: Box["kind"][] }[])
    .map((c) => ({ ...c, kinds: c.kinds.filter((k) => !NOT_BUILT_KINDS.has(k)) }))
    .filter((c) => c.kinds.length > 0);

  const allKinds = CATEGORIES.flatMap((c) => c.kinds);
  const q = search.trim();
  const cats = q
    ? [{ label: t("canvas.group.results"), kinds: allKinds.filter((k) => matchesSearch(kindNames[k] ?? k, q)) }]
    : CATEGORIES;

  return (
    <div style={{ position: "relative" }}>
      <Handle type="target" position={Position.Left}
        style={{ background: C.textSub, border: `2px solid ${C.panel}`, width: 10, height: 10, borderRadius: "50%", left: -5 }} />
      <button type="button" onClick={() => { setOpen(!open); setSearch(""); }}
        style={{ width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", border: `2px dashed ${C.border}`, background: C.panel, color: C.textSub, cursor: "pointer", transition: "all 0.15s" }}>
        <Plus style={{ width: 16, height: 16 }} />
      </button>
      {open && (
        <div style={{ position: "absolute", top: 44, left: -110, zIndex: 50, width: 260, borderRadius: 10, background: C.panel, border: `1px solid ${C.border}`, boxShadow: "0 8px 30px rgba(0,0,0,0.4)", overflow: "hidden" }}>
          <div style={{ padding: "8px 8px 4px", borderBottom: `1px solid ${C.border}` }}>
            <div style={{ position: "relative" }}>
              <Search style={{ position: "absolute", left: 7, top: 6, width: 13, height: 13, color: C.textSub }} />
              <input ref={inputRef} type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("nodeEdit.canvasSearch")}
                style={{ width: "100%", padding: "5px 8px 5px 26px", borderRadius: 6, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: 11, outline: "none" }} />
            </div>
          </div>
          <div style={{ maxHeight: 300, overflowY: "auto", padding: "2px 0" }}>
            {cats.map((cat) => {
              if (cat.kinds.length === 0) return null;
              return (
                <div key={cat.label}>
                  <div style={{ padding: "5px 10px 2px", fontSize: 9, fontWeight: 600, color: C.textSub, textTransform: "uppercase", letterSpacing: "0.05em" }}>{cat.label}</div>
                  {cat.kinds.map((k) => {
                    const th = themes[k];
                    return (
                      <button key={k} type="button" onClick={() => { setOpen(false); setSearch(""); onAdd(k); }}
                        style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "5px 10px", border: "none", background: "transparent", cursor: "pointer", textAlign: "left", transition: "background 0.1s" }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = `${C.border}40`; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                        <div style={{ width: 22, height: 22, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: th.accent, color: "#fff", flexShrink: 0 }}>
                          <NodeIcon kind={k} size={11} />
                        </div>
                        <span style={{ fontSize: 11, fontWeight: 500, color: C.text }}>{kindNames[k] ?? k}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
            {q && cats[0]?.kinds.length === 0 && (
              <div style={{ padding: "14px 10px", textAlign: "center", fontSize: 11, color: C.textSub }}>{t("nodeEdit.canvasNone")}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Sticky note — spec Γ1: Notes are NOT workflow nodes. Yellow, no ports, free-floating. */
function StickyNoteNode({ data, selected }: NodeProps) {
  const tNote = useTranslations("dashboard.automations");
  const { box } = data as { box: Box };
  const text = "text" in box ? (box as { text: string }).text : "";
  return (
    <div style={{
      width: 160, minHeight: 60, padding: "10px 12px",
      background: "#fef9c3", borderRadius: 8, cursor: "grab",
      border: selected ? "2px solid #ca8a04" : "1px solid #fbbf2480",
      boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
      fontSize: 11, lineHeight: "15px", color: "#78350f",
      whiteSpace: "pre-wrap", wordBreak: "break-word",
    }}>
      {text || tNote("canvas.kind.note")}
    </div>
  );
}

const nodeTypes: NodeTypes = { automation: AutomationNode, addNode: AddNode, stickyNote: StickyNoteNode };

/* ───────────────────── LAYOUT ───────────────────── */

/**
 * HORIZONTAL FLOW — spec Γ3: NO waterfall.
 *
 * Every node goes to the RIGHT. Branch nodes (IF/Switch) spread the
 * next nodes vertically to show parallel paths. Merge brings back to
 * center. This is how n8n works.
 *
 * Notes are placed BELOW the main flow as sticky notes (separate y).
 * Saved layout positions override auto-layout.
 */
const X_STEP = 230;     // horizontal spacing — 180px card + 50px gap
const Y_STEP = 80;      // vertical offset for branching
const WRAP_COLS = 1000; // cards per row; one line like n8n — a long flow is panned, not wrapped
const OPEN_NODES = 9;   // how many cards the first view fits (about a screen at a readable size)
const ROW_STEP = 210;    // vertical distance between wrapped rows
const CENTER_Y = 0;     // main flow Y
const NOTE_OFFSET_Y = 250; // sticky notes go below the main flow

const BRANCH_KINDS = new Set(["condition", "switch", "filter", "error_handler"]);

/* ── SECTION GROUPS for n8n-style layout (spec §8) ──
 * When no graph edges exist the 113 nodes are grouped into logical
 * sections that flow left→right: START → DATA → TRANSFORM → AI →
 * CONVERT → FLOW → DEV → OUTPUT. Each section is one column, its
 * nodes stacked vertically — exactly the n8n look. */

const SECTION_ORDER: { key: string; kinds: Set<Box["kind"]> }[] = [
  { key: "start",     kinds: new Set<Box["kind"]>(["start"]) },
  { key: "data",      kinds: new Set<Box["kind"]>(["read", "read_file"]) },
  { key: "transform", kinds: new Set<Box["kind"]>(["transform", "merge", "sort", "limit", "remove_duplicates", "summarize", "set", "compare", "aggregate", "split_out", "rename_keys", "filter"]) },
  { key: "ai",        kinds: new Set<Box["kind"]>(["ai", "ai_agent", "llm_chain", "retrieval_qa", "summarization_chain", "text_classifier", "sentiment", "extract_info"]) },
  { key: "convert",   kinds: new Set<Box["kind"]>(["xml", "markdown", "html_extract", "spreadsheet_parse", "crypto", "date_time"]) },
  { key: "flow",      kinds: new Set<Box["kind"]>(["condition", "switch", "loop", "split", "error_handler", "no_op", "stop_error", "execute_workflow", "wait", "delay"]) },
  { key: "dev",       kinds: new Set<Box["kind"]>(["code", "execute_command", "ssh", "graphql", "ftp"]) },
  { key: "output",    kinds: new Set<Box["kind"]>(["action", "write_file", "respond_webhook", "http_response", "smtp_send", "approval"]) },
];

/**
 * n8n-style section layout: nodes grouped by kind into vertical columns
 * that flow left→right. Each column holds one logical section (data,
 * transform, AI, etc.), nodes within it are stacked vertically with
 * nodesep spacing. Columns are spaced by ranksep.
 */
function sectionLayout(
  boxes: Box[], nodeW: number, nodeH: number,
): Map<string, { x: number; y: number }> {
  const nodesep = 16;    // vertical gap between nodes in same section
  const ranksep = 60;    // horizontal gap between sections

  // Assign each box to a section
  const sections: { key: string; boxes: Box[] }[] = [];
  const placed = new Set<string>();
  for (const sec of SECTION_ORDER) {
    const members = boxes.filter((b) => sec.kinds.has(b.kind) && !placed.has(b.id));
    if (members.length > 0) {
      sections.push({ key: sec.key, boxes: members });
      for (const b of members) placed.add(b.id);
    }
  }
  // Uncategorized remainder
  const rest = boxes.filter((b) => !placed.has(b.id));
  if (rest.length > 0) sections.push({ key: "other", boxes: rest });

  const out = new Map<string, { x: number; y: number }>();
  let x = 0;
  for (const sec of sections) {
    const totalH = sec.boxes.length * nodeH + (sec.boxes.length - 1) * nodesep;
    const startY = -totalH / 2;
    for (let i = 0; i < sec.boxes.length; i++) {
      out.set(sec.boxes[i].id, { x, y: startY + i * (nodeH + nodesep) });
    }
    x += nodeW + ranksep;
  }
  return out;
}

/**
 * Dagre auto-layout for flows that have REAL graph edges.
 * LR direction, nodesep 50, ranksep 80 (spec §10).
 */
function dagreLayout(
  ids: string[], edges: FlowEdge[], nodeW: number, nodeH: number,
): Map<string, { x: number; y: number }> {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", nodesep: 50, ranksep: 80, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const id of ids) g.setNode(id, { width: nodeW, height: nodeH });

  const known = new Set(ids);
  for (const e of edges) {
    if (known.has(e.from) && known.has(e.to) && e.from !== e.to) g.setEdge(e.from, e.to);
  }

  dagre.layout(g);

  const out = new Map<string, { x: number; y: number }>();
  for (const id of ids) {
    const n = g.node(id);
    if (n) out.set(id, { x: n.x - nodeW / 2, y: n.y - nodeH / 2 });
  }
  return out;
}

function boxesToNodes(
  boxes: Box[], kindNames: Record<string, string>,
  describe: (b: Box) => string, progress: RunProgress | null,
  savedLayout: Record<string, NodePosition> | null,
  graphEdges: FlowEdge[] | null = null,
  results: Record<string, StepResult> | null = null,
): Node[] {
  // An empty sticky note says nothing; it is not drawn (owner, 2026-11-28:
  // ten blank yellow squares under «Daily Mega Pipeline»). A note with
  // words stays.
  boxes = boxes.filter((b) => !(b.kind === "note" && !b.text.trim()));
  if (boxes.length === 0) return [];

  // Separate notes from workflow boxes
  const workflowBoxes = boxes.filter((b) => b.kind !== "note");
  const noteBoxes = boxes.filter((b) => b.kind === "note");

  const positions: Map<string, { x: number; y: number }> = new Map();

  // Use saved positions if available
  if (savedLayout && Object.keys(savedLayout).length >= workflowBoxes.length * 0.5) {
    for (const box of boxes) {
      const saved = savedLayout[box.id];
      if (saved) positions.set(box.id, saved);
    }
  }

  // Auto-layout for workflow boxes without saved positions.
  // With real graph edges → dagre for proper branching layout.
  // Without graph edges → section layout: group by kind into vertical
  // columns that flow left→right (the n8n look).
  const needsAuto = workflowBoxes.filter((b) => !positions.has(b.id));
  if (needsAuto.length > 0) {
    let autoPos: Map<string, { x: number; y: number }>;
    if (graphEdges && graphEdges.length > 0) {
      autoPos = dagreLayout(workflowBoxes.map((b) => b.id), graphEdges, 190, 58);
    } else {
      autoPos = sectionLayout(needsAuto, 190, 58);
    }
    for (const box of needsAuto) {
      const at = autoPos.get(box.id);
      if (at) positions.set(box.id, at);
    }
  }

  // Place note sticky notes below the flow
  let noteXPos = 0;
  // Find the bottom-most y position among positioned workflow boxes
  let maxY = 0;
  for (const [, pos] of positions) if (pos.y > maxY) maxY = pos.y;
  for (const note of noteBoxes) {
    if (!positions.has(note.id)) {
      positions.set(note.id, { x: noteXPos, y: maxY + NOTE_OFFSET_Y });
      noteXPos += 180;
    }
  }

  const stepCounts: Record<string, number> = {};
  if (progress?.failed) stepCounts[progress.failed.box] = 0;

  return boxes.map((box, i) => ({
    id: box.id,
    type: box.kind === "note" ? "stickyNote" : "automation",
    position: positions.get(box.id) ?? { x: i * X_STEP, y: CENTER_Y },
    data: {
      box, kindName: kindNames[box.kind] ?? box.kind,
      description: describe(box), theme: THEME[box.kind], index: i,
      boxState: progress?.boxes[box.id] ?? ("idle" as BoxState),
      stepCount: stepCounts[box.id] ?? 0,
      disabled: false, // placeholder; shell passes disabledNodes set
      customName: null as string | null, // placeholder; shell passes customNames
      result: results?.[box.id] ?? null,
    },
  }));
}

export type EdgeWords = { port: (port: string) => string; items: (count: number) => string };
const PLAIN_WORDS: EdgeWords = { port: (p) => p, items: (n) => String(n) };

function edgeCaption(r: StepResult | undefined, port?: string, words: EdgeWords = PLAIN_WORDS): string | undefined {
  const bits: string[] = [];
  if (port && port !== "main") bits.push(words.port(port));
  if (r && r.status !== "failed" && r.note !== "skipped" && r.status !== "skipped" && r.count !== undefined) bits.push(words.items(r.count));
  return bits.length ? bits.join(" · ") : undefined;
}

function graphToEdges(graphEdges: FlowEdge[] | null, boxes: Box[], posMap: Map<string, { x: number; y: number }>, results: Record<string, StepResult> | null = null, words: EdgeWords = PLAIN_WORDS): Edge[] {
  if (graphEdges && graphEdges.length > 0) {
    return graphEdges.map((ge) => {
      const sp = posMap.get(ge.from), tp = posMap.get(ge.to);
      const goesLeft = tp && sp && tp.x < sp.x;
      let strokeColor = `${C.blue}80`;
      if (ge.fromPort === "true") strokeColor = C.green;
      if (ge.fromPort === "false") strokeColor = C.red;
      if (ge.fromPort === "error") strokeColor = C.red;
      return {
        id: ge.id,
        source: ge.from, sourceHandle: "right",
        target: ge.to, targetHandle: "left",
        type: goesLeft ? "smoothstep" : "default",
        animated: false,
        label: edgeCaption(results?.[ge.from], ge.fromPort, words),
        labelStyle: { fontSize: 9, fontWeight: 600, fill: C.text },
        labelBgStyle: { fill: C.node, fillOpacity: 0.95 },
        labelBgPadding: [4, 2] as [number, number],
        labelBgBorderRadius: 4,
        style: { stroke: strokeColor, strokeWidth: 2, opacity: 0.85 },
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: strokeColor },
      };
    });
  }
  // Linear edges: every node connects to the next in execution order.
  // Always right→left bezier — React Flow draws a clean curve even when
  // the target is below and to the left (row wrap).
  const connected = boxes.filter((b) => b.kind !== "note");
  return connected.slice(0, -1).map((box, i) => {
    const next = connected[i + 1];
    return {
      id: `e-${box.id}-${next.id}`,
      source: box.id, sourceHandle: "right",
      target: next.id, targetHandle: "left",
      type: "default",
      animated: false,
      label: edgeCaption(results?.[box.id], undefined, words),
      labelStyle: { fontSize: 9, fontWeight: 600, fill: C.text },
      labelBgStyle: { fill: C.node, fillOpacity: 0.95 },
      labelBgPadding: [4, 2] as [number, number],
      labelBgBorderRadius: 4,
      style: { stroke: `${C.blue}90`, strokeWidth: 2 },
      markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: `${C.blue}90` },
    };
  });
}

/* ───────────────────── CANVAS ───────────────────── */

function FlowCanvasInner({
  boxes, chosen, onChoose, connected, onAdd, onDelete, onUndo, progress, results,
  graphEdges, savedLayout, groups, onGraphChange,
  disabledNodes, onToggleDisable, onRun, onCopyNodes, onPasteNodes,
  onRenameNode, onPinNode, customNames,
}: {
  boxes: Box[]; chosen: string | null; onChoose: (id: string) => void;
  connected: Connected; onAdd?: (kind: Box["kind"]) => void;
  onDelete?: (boxId: string) => void; onUndo?: () => void;
  progress?: RunProgress | null;
  /** What each box produced in the followed run: drawn under the card and on the line out of it. */
  results?: Record<string, StepResult> | null;
  graphEdges?: FlowEdge[] | null;
  savedLayout?: Record<string, NodePosition> | null;
  groups?: FlowGroup[] | null;
  onGraphChange?: (patch: { edges?: FlowEdge[]; layout?: Record<string, NodePosition> }) => void;
  /** Set of box IDs that are disabled (skipped during execution). */
  disabledNodes?: Set<string>;
  /** Toggle disable on a node (n8n: D key). */
  onToggleDisable?: (boxId: string) => void;
  /** Execute workflow (n8n: Ctrl+Enter). */
  onRun?: () => void;
  /** Copy selected nodes to clipboard. */
  onCopyNodes?: (boxIds: string[]) => void;
  /** Paste nodes from clipboard. */
  onPasteNodes?: () => void;
  /** Rename a node (n8n: F2). */
  onRenameNode?: (boxId: string) => void;
  /** Pin/unpin data on a node (n8n: P key). */
  onPinNode?: (boxId: string) => void;
  /** Custom display names for nodes (overrides kindName). */
  customNames?: Record<string, string>;
}) {
  const t = useTranslations("dashboard.automations");
  const kindNames = useKindNames();
  const describe = useDescribe();

  const isLive = progress?.live ?? false;

  const { initialNodes, initialEdges } = useMemo(() => {
    const nodes = boxesToNodes(boxes, kindNames, describe, progress ?? null, savedLayout ?? null, graphEdges ?? null, results ?? null);
    // Apply disabled state and custom names
    for (const n of nodes) {
      const d = n.data as Record<string, unknown>;
      if (disabledNodes?.has(n.id)) d.disabled = true;
      if (customNames?.[n.id]) d.customName = customNames[n.id];
    }
    const posMap = new Map(nodes.map((n) => [n.id, n.position]));
    if (onAdd) {
      const lastPos = nodes.length > 0 ? nodes[nodes.length - 1].position : { x: 0, y: 0 };
      nodes.push({
        id: "__add__", type: "addNode",
        position: { x: lastPos.x + X_STEP, y: lastPos.y + 20 },
        data: { onAdd, kindNames, themes: THEME },
        draggable: false, selectable: false,
      });
    }
    const edges = graphToEdges(graphEdges ?? null, boxes, posMap, results ?? null, {
      port: (port) => port === "true" ? t("canvas.port.yes") : port === "false" ? t("canvas.port.no") : port === "fallback" ? t("notes.switch_fallback") : port === "loop" ? t("canvas.kind.loop") : port.startsWith("route_") ? t("notes.switch_route", { n: Number(port.slice(6)) + 1 }) : port,
      items: (count) => t("canvas.items", { count }),
    });
    // Animate edges during execution (n8n: flowing dots on active paths)
    if (isLive) for (const e of edges) e.animated = true;
    if (onAdd && boxes.length > 0) {
      edges.push({
        id: `e-${boxes[boxes.length - 1].id}-__add__`,
        source: boxes[boxes.length - 1].id, sourceHandle: "right",
        target: "__add__", targetHandle: "left", type: "default",
        animated: false, style: { stroke: C.border, strokeWidth: 1.5, strokeDasharray: "6 4", opacity: 0.5 },
      });
    }
    return { initialNodes: nodes, initialEdges: edges };
  }, [boxes, kindNames, describe, onAdd, progress, results, graphEdges, savedLayout, t]);

  const reactFlowInstance = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  // The state above only reads its first value: when the boxes, the
  // connections or the positions change (a card added, a line drawn) it must
  // be given the new ones.
  // Keyed on the PROPS, not on initialNodes: that memo is rebuilt whenever
  // the label hooks hand back a new object, and setting state from it loops
  // ("Maximum update depth", seen in the browser harness, 2026-11-28).
  useEffect(() => {
    // Apply local layout (from drag) on top of auto-layout, so nodes
    // stay where the user dragged them even if the server resets layout.
    const withLocal = Object.keys(localLayout).length > 0
      ? initialNodes.map((n) => localLayout[n.id] ? { ...n, position: localLayout[n.id] } : n)
      : initialNodes;
    setNodes(withLocal);
    setEdges(initialEdges);
  }, [boxes, graphEdges, savedLayout, progress, results]); // eslint-disable-line react-hooks/exhaustive-deps

  // Local layout: save dragged positions in-memory so they survive
  // re-renders even without the database migration.
  const [localLayout, setLocalLayout] = useState<Record<string, NodePosition>>({});

  // THE CONNECTIONS A PERSON DRAWS. The whole new set goes to the server
  // (PATCH edges), which refuses a cycle, a duplicate or an unknown box; the
  // canvas redraws from what it keeps. A flow with no saved connections is a
  // chain, so the chain is what a first new line is added to.
  const currentEdges = graphEdges && graphEdges.length > 0 ? graphEdges : deriveEdgesFromList(boxes);
  const onConnect = useCallback((c: Connection) => {
    if (!onGraphChange || !c.source || !c.target || c.source === c.target || c.source === "__add__" || c.target === "__add__") return;
    if (currentEdges.some((e) => e.from === c.source && e.to === c.target)) return;
    onGraphChange({ edges: [...currentEdges, { id: `e-${c.source}-${c.target}-${Date.now().toString(36)}`, from: c.source, fromPort: "main", to: c.target, toPort: "main" }] });
  }, [onGraphChange, currentEdges]);
  const onEdgesDelete = useCallback((gone: Edge[]) => {
    if (!onGraphChange) return;
    const ids = new Set(gone.map((e) => e.id));
    onGraphChange({ edges: currentEdges.filter((e) => !ids.has(e.id)) });
  }, [onGraphChange, currentEdges]);
  const onNodeDragStop = useCallback(() => {
    // Save positions locally so nodes stay where the user put them,
    // even if the server can't store layout (migration not run yet).
    const layout: Record<string, NodePosition> = {};
    for (const n of reactFlowInstance.getNodes()) if (n.id !== "__add__") layout[n.id] = { x: n.position.x, y: n.position.y };
    setLocalLayout(layout);
    if (onGraphChange) onGraphChange({ layout });
  }, [onGraphChange, reactFlowInstance]);

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    if (node.id !== "__add__") onChoose(node.id);
  }, [onChoose]);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; nodeId: string } | null>(null);
  const onNodeContextMenu = useCallback((e: React.MouseEvent, node: Node) => {
    e.preventDefault(); if (node.id === "__add__") return;
    setContextMenu({ x: e.clientX, y: e.clientY, nodeId: node.id });
  }, []);
  const closeContext = useCallback(() => setContextMenu(null), []);
  // Open on the first row once React Flow has MEASURED the cards. Fitting in
  // onInit ran before that, saw no sizes, and left the view on the middle of
  // the flow (owner's screenshot, 2026-11-28).
  const measured = useNodesInitialized();
  const fittedOnce = useRef(false);
  useEffect(() => {
    if (!measured || fittedOnce.current) return;
    fittedOnce.current = true;
    reactFlowInstance.fitView({ nodes: nodes.slice(0, OPEN_NODES).map((n) => ({ id: n.id })), padding: 0.12, maxZoom: 1, minZoom: 0.5 });
  }, [measured, nodes, reactFlowInstance]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    // Delete node
    if ((e.key === "Delete" || e.key === "Backspace") && chosen && onDelete) { e.preventDefault(); onDelete(chosen); }
    // Undo (Ctrl+Z)
    if (mod && e.key === "z" && !e.shiftKey && onUndo) { e.preventDefault(); onUndo(); }
    // Duplicate (Ctrl+D)
    if (mod && e.key === "d" && chosen && onAdd) {
      e.preventDefault(); const box = boxes.find((b) => b.id === chosen);
      if (box && box.kind !== "start") onAdd(box.kind);
    }
    // Execute workflow (Ctrl+Enter)
    if (mod && e.key === "Enter" && onRun) { e.preventDefault(); onRun(); }
    // Copy (Ctrl+C)
    if (mod && e.key === "c" && chosen && onCopyNodes) { e.preventDefault(); onCopyNodes([chosen]); }
    // Paste (Ctrl+V)
    if (mod && e.key === "v" && onPasteNodes) { e.preventDefault(); onPasteNodes(); }
    // Select all (Ctrl+A)
    if (mod && e.key === "a") {
      e.preventDefault();
      reactFlowInstance.setNodes((nds) => nds.map((n) => ({ ...n, selected: n.id !== "__add__" })));
    }
    // Disable node (D key, no modifier — n8n style)
    if (e.key === "d" && !mod && chosen && onToggleDisable) { e.preventDefault(); onToggleDisable(chosen); }
    // Fit to screen (1)
    if (e.key === "1" && !mod) reactFlowInstance.fitView({ padding: 0.08, duration: 300, minZoom: 0.7 });
    // Reset zoom (0)
    if (e.key === "0" && !mod) reactFlowInstance.zoomTo(1, { duration: 300 });
    // Zoom in (+/=)
    if ((e.key === "+" || e.key === "=") && !mod) reactFlowInstance.zoomIn({ duration: 200 });
    // Zoom out (-/_)
    if ((e.key === "-" || e.key === "_") && !mod) reactFlowInstance.zoomOut({ duration: 200 });
    // F2: Rename node
    if (e.key === "F2" && chosen && onRenameNode) { e.preventDefault(); onRenameNode(chosen); }
    // P: Pin data on node
    if (e.key === "p" && !mod && chosen && onPinNode) { e.preventDefault(); onPinNode(chosen); }
    // Enter opens chosen node
    if (e.key === "Enter" && !mod && chosen) { e.preventDefault(); onChoose(chosen); }
    // Shift+Arrow: select connected nodes to left/right
    if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && chosen) {
      e.preventDefault();
      const workflowBoxes = boxes.filter((b) => b.kind !== "note");
      const idx = workflowBoxes.findIndex((b) => b.id === chosen);
      if (idx >= 0) {
        const selectIds = e.key === "ArrowLeft"
          ? workflowBoxes.slice(0, idx + 1).map((b) => b.id)
          : workflowBoxes.slice(idx).map((b) => b.id);
        const selectSet = new Set(selectIds);
        reactFlowInstance.setNodes((nds) => nds.map((n) => ({ ...n, selected: selectSet.has(n.id) })));
      }
    }
    // Arrow keys: move selection to neighboring node
    if (!e.shiftKey && !mod && (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const workflowBoxes = boxes.filter((b) => b.kind !== "note");
      const idx = workflowBoxes.findIndex((b) => b.id === chosen);
      if (idx >= 0) {
        let next = idx;
        if (e.key === "ArrowRight" && idx < workflowBoxes.length - 1) next = idx + 1;
        if (e.key === "ArrowLeft" && idx > 0) next = idx - 1;
        if (e.key === "ArrowDown" && idx < workflowBoxes.length - 1) next = idx + 1;
        if (e.key === "ArrowUp" && idx > 0) next = idx - 1;
        if (next !== idx) { e.preventDefault(); onChoose(workflowBoxes[next].id); }
      }
    }
  }, [chosen, onDelete, onUndo, onAdd, boxes, reactFlowInstance, onRun, onCopyNodes, onPasteNodes, onToggleDisable, onChoose, onRenameNode, onPinNode]);

  return (
    <div style={{ height: 600, borderRadius: 10, border: `1px solid ${C.border}`, overflow: "hidden", position: "relative" }}
      onKeyDown={onKeyDown} tabIndex={0}>
      <ReactFlow
        nodes={nodes.map((n) => ({ ...n, selected: n.id === chosen, deletable: false }))}
        edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
        onNodeClick={(e, n) => { closeContext(); onNodeClick(e, n); }}
        onNodeDoubleClick={(_, n) => { if (n.id !== "__add__") onChoose(n.id); }}
        onNodeContextMenu={onNodeContextMenu} onPaneClick={closeContext}
        nodeTypes={nodeTypes}
        nodesConnectable={Boolean(onGraphChange)}
        onConnect={onConnect} onEdgesDelete={onEdgesDelete} onNodeDragStop={onNodeDragStop}
        minZoom={0.3} panOnDrag zoomOnScroll panOnScroll
        proOptions={{ hideAttribution: true }} style={{ background: C.bg }}
        deleteKeyCode={onGraphChange ? ["Delete", "Backspace"] : null} defaultEdgeOptions={{ type: "default", style: { stroke: `${C.blue}60`, strokeWidth: 2 }, markerEnd: { type: MarkerType.ArrowClosed, width: 12, height: 12, color: `${C.blue}60` } }}>
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color={`${C.textSub}30`} />
        <Controls showInteractive={false} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, boxShadow: "0 1px 4px rgba(0,0,0,0.25)" }} />
        {/* Minimap only when canvas is bigger than viewport (spec #15) */}
        {boxes.length > 8 && (
          <MiniMap
            nodeColor={(n) => THEME[(n.data as { box: Box })?.box?.kind]?.accent ?? "#6b7280"}
            maskColor={`${C.bg}d9`}
            style={{ background: `${C.panel}b3`, border: `1px solid ${C.border}`, borderRadius: 8, height: 100, width: 160 }} />
        )}
      </ReactFlow>

      {contextMenu && (
        <div style={{ position: "fixed", left: contextMenu.x, top: contextMenu.y, zIndex: 50, minWidth: 140, borderRadius: 8, background: C.panel, border: `1px solid ${C.border}`, boxShadow: "0 4px 16px rgba(0,0,0,0.35)", padding: "4px 0" }}>
          {[
            { label: t("canvas.menu.edit"), color: C.text, action: () => { onChoose(contextMenu.nodeId); closeContext(); } },
            ...(onRenameNode ? [{ label: t("canvas.menu.rename"), color: C.text, action: () => { onRenameNode(contextMenu.nodeId); closeContext(); } }] : []),
            ...(onToggleDisable ? [{ label: disabledNodes?.has(contextMenu.nodeId) ? t("canvas.menu.enable") : t("canvas.menu.disable"), color: C.textSub, action: () => { onToggleDisable(contextMenu.nodeId); closeContext(); } }] : []),
            ...(onPinNode ? [{ label: t("canvas.menu.pin"), color: C.textSub, action: () => { onPinNode(contextMenu.nodeId); closeContext(); } }] : []),
            ...(onAdd ? [{ label: t("canvas.menu.duplicate"), color: C.text, action: () => { const box = boxes.find((b) => b.id === contextMenu.nodeId); if (box && box.kind !== "start") onAdd(box.kind); closeContext(); } }] : []),
            ...(onDelete ? [{ label: t("canvas.menu.delete"), color: C.red, action: () => { onDelete(contextMenu.nodeId); closeContext(); } }] : []),
          ].map((item) => (
            <button key={item.label} type="button" onClick={item.action}
              style={{ display: "flex", width: "100%", alignItems: "center", padding: "6px 12px", border: "none", background: "transparent", cursor: "pointer", fontSize: 11, color: item.color, textAlign: "left" }}
              onMouseEnter={(e) => { e.currentTarget.style.background = `${C.border}40`; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 12px", background: `${C.panel}f2`, borderTop: `1px solid ${C.border}`, fontSize: 9, color: C.textSub }}>
        <span>{t("canvas.boxCount", { count: boxes.length })}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {/* Tidy up button — spec #13 */}
          <button type="button" onClick={() => {
            // Re-layout all nodes using auto-layout (remove saved positions)
            const newNodes = boxesToNodes(boxes, kindNames, describe, progress ?? null, null);
            // Note: this only updates the visual; saving layout requires the graph migration
            reactFlowInstance.setNodes(newNodes.map((n) => ({ ...n, selected: n.id === chosen })));
            setTimeout(() => reactFlowInstance.fitView({ padding: 0.08, duration: 300, minZoom: 0.7 }), 50);
          }} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 9, color: C.textSub, textDecoration: "underline" }}>
            {t("nodeEdit.canvasTidy")}
          </button>
          <span>{t("nodeEdit.canvasKeys")}</span>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────── EXPORT ───────────────────── */

export function FlowCanvasView(props: {
  boxes: Box[]; chosen: string | null; onChoose: (id: string) => void;
  connected: Connected; onAdd?: (kind: Box["kind"]) => void;
  onDelete?: (boxId: string) => void; onUndo?: () => void;
  progress?: RunProgress | null;
  results?: Record<string, StepResult> | null;
  graphEdges?: FlowEdge[] | null;
  savedLayout?: Record<string, NodePosition> | null;
  groups?: FlowGroup[] | null;
  /** The person drew or removed a connection, or moved cards: the whole new set to keep. Absent = the canvas is read-only. */
  onGraphChange?: (patch: { edges?: FlowEdge[]; layout?: Record<string, NodePosition> }) => void;
  disabledNodes?: Set<string>;
  onToggleDisable?: (boxId: string) => void;
  onRun?: () => void;
  onCopyNodes?: (boxIds: string[]) => void;
  onPasteNodes?: () => void;
  onRenameNode?: (boxId: string) => void;
  onPinNode?: (boxId: string) => void;
  customNames?: Record<string, string>;
}) {
  return (
    <ReactFlowProvider>
      <FlowCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
