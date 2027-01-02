/**
 * «ΔΕΝ ΜΟΥ ΚΑΝΕΙ», AND WHERE THE CREDITS WENT (docs/MASTER.md, Part 18 §2.1; the switch
 * "fair-credits"). What a person paid for a result that was no good goes back to them.
 *
 * THE LIMITS, as they were put to the owner with their cost (docs/part18-first-answers-2026-10-08.md
 * §2): a tenth of the plan's credits in a month, so that everybody using all of it every month costs
 * two in a hundred of what the plan is paid; ten minutes; once for each charge; and nobody who
 * returns more than three in ten of what they make. They are kept by the database, in one
 * transaction (supabase/migrations/20270109000000_credit_returns.sql).
 *
 * Pure: scripts/tests/fair-credits.test.mjs runs it.
 */
export const RETURN_MINUTES = 10;
export const RETURN_SHARE = 0.1;
export const RETURN_OFTEN = 0.3;
export const RETURN_REASONS = ["wrong", "ignored", "ugly", "other"] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];
export const isReturnReason = (v: unknown): v is ReturnReason => typeof v === "string" && (RETURN_REASONS as readonly string[]).includes(v);
/** What settle_reservation writes beside a charge for work, and beside nothing else. */
export const WORK_CHARGE = "AI usage (settled at real cost)";

/** The most that goes back in a month. */
export const returnCap = (monthlyCredits: number): number => Math.floor(Math.max(0, monthlyCredits) * RETURN_SHARE);

/** The tool a charge belongs to, by the name All tools gives it (dashboard.tools.names), or null for the few that are no tool's. */
const TOOL_OF: readonly (readonly [RegExp, string])[] = [
  [/^website_/, "site"], [/^presentation_/, "slides"], [/^posts?_/, "posts"], [/^(?:deep_)?research/, "research"], [/^(?:data_analysis|import_|insight_|file_)/, "analyze"],
  [/^(?:document_translate|text_translate|translate)/, "translate"], [/^document_/, "document"], [/^sheet_/, "sheets"], [/^game_/, "games"], [/^app_/, "apps"], [/^rebuild_/, "rebuild"],
  [/^image_/, "image"], [/^(?:video_cut|video_watch|subtitles)/, "editing"], [/^(?:video_|footage_)/, "video"], [/^film/, "films"], [/^(?:audio_|speech_|voice$)/, "audio"], [/^avatar/, "avatars"], [/^model_3d/, "threeD"],
  [/^code_/, "coding"], [/^meeting_/, "meetings"], [/^(?:agent_|scheduled_agent)/, "agents"], [/^automation_/, "automations"], [/^(?:iowork_|pilot_)/, "iowork"], [/^assistant_/, "assistant"],
  [/^contract_/, "contracts"], [/^learn_/, "learn"], [/^whiteboard/, "whiteboard"], [/^dashboards/, "dashboards"], [/^business_/, "business"], [/^sales_/, "sales"], [/^(?:mission_|weekly_reflection)/, "goals"], [/^my_stuff_/, "myStuff"], [/^memory_/, "memory"], [/^(?:skill_)/, "skills"], [/^discord_/, "discord"], [/^mcp_/, "connect"],
  [/^(?:chat_|api_|ask_ai|create_|text_action|transition_|clarification_|lead_)/, "chat"],
];
export const toolOfFeature = (feature: string): string | null => TOOL_OF.find(([re]) => re.test(feature))?.[1] ?? null;

export type Charge = { id: string; credits: number; feature: string; at: string };
export type Spent = { tool: string | null; credits: number; times: number };
/** What each tool took, the most first. */
export function spentByTool(charges: readonly Charge[]): Spent[] {
  const all = new Map<string | null, Spent>();
  for (const c of charges) {
    const tool = toolOfFeature(c.feature), s = all.get(tool) ?? { tool, credits: 0, times: 0 };
    s.credits += c.credits;
    s.times += 1;
    all.set(tool, s);
  }
  return [...all.values()].sort((a, b) => b.credits - a.credits || String(a.tool).localeCompare(String(b.tool)));
}
/** What was spent on each day of the month so far, the days with nothing among them. */
export function spentByDay(charges: readonly Charge[], now: Date, timezone: string): { day: string; credits: number }[] {
  const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const today = dayOf(now), month = today.slice(0, 8), days = Array.from({ length: Number(today.slice(8)) }, (_, i) => ({ day: `${month}${String(i + 1).padStart(2, "0")}`, credits: 0 }));
  for (const c of charges) { const d = days.find((x) => x.day === dayOf(new Date(c.at))); if (d) d.credits += c.credits; }
  return days;
}
/** Until when a charge can go back. */
export const returnableUntil = (at: string): number => Date.parse(at) + RETURN_MINUTES * 60_000;

export type Returned = { user_id: string; feature: string; credits: number; reason: string; note: string };
/** What people gave back, for the owner: which tool and why, the words they left, and who gives back most of it. */
export function returnsOverview(rows: readonly Returned[], madeBy: ReadonlyMap<string, number>) {
  const tools = new Map<string, { tool: string | null; times: number; credits: number; reasons: Partial<Record<ReturnReason, number>> }>(), people = new Map<string, number>();
  for (const r of rows) {
    const tool = toolOfFeature(r.feature), t = tools.get(String(tool)) ?? { tool, times: 0, credits: 0, reasons: {} };
    t.times += 1;
    t.credits += r.credits;
    if (isReturnReason(r.reason)) t.reasons[r.reason] = (t.reasons[r.reason] ?? 0) + 1;
    tools.set(String(tool), t);
    people.set(r.user_id, (people.get(r.user_id) ?? 0) + 1);
  }
  return {
    tools: [...tools.values()].sort((a, b) => b.times - a.times),
    notes: rows.filter((r) => r.note.trim()).slice(0, 20).map((r) => ({ tool: toolOfFeature(r.feature), note: r.note.trim() })),
    often: [...people].filter(([id, times]) => times >= 5 && times / Math.max(1, madeBy.get(id) ?? times) > RETURN_OFTEN).map(([userId, times]) => ({ userId, times })),
  };
}
