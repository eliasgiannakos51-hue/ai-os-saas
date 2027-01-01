import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readFlow } from "@/lib/automations/boxes";
import { readShownRun } from "@/lib/automations/flow-view";
import { resumeFrom } from "@/lib/automations/answers";
import { CLIENT_HOME, type ClientKind } from "@/lib/client-link/rules";
import { PLATFORMS, parseStoredPostSet, postClipboardText } from "@/lib/posts/platforms";
import { toBooking } from "@/lib/business/desk-store";
import { logApiError } from "@/lib/log-error";
import { inOrder, type WaitingItem } from "@/lib/waiting/list";

const AT_MOST = 50;

/** Everything of one account that waits for its yes, each kind by itself: one that does not answer leaves the others. */
export async function waitingFor(db: SupabaseClient, userId: string, now = new Date()): Promise<WaitingItem[]> {
  const safe = async (name: string, read: () => Promise<(WaitingItem & { made?: string })[]>) => {
    try { return await read(); } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code !== "42P01" && code !== "PGRST205") logApiError("waiting:load", err, { userId, name });
      return [];
    }
  };
  const ok = <T>(r: { data: T | null; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };
  const all = await Promise.all([
    safe("runs", async () => {
      const runs = ok(await db.from("automation_runs").select("id, flow_id, started_by, status, steps, state, approval_expires_at, started_at").eq("user_id", userId).eq("status", "waiting_approval").gt("approval_expires_at", now.toISOString()).order("approval_expires_at", { ascending: true }).limit(AT_MOST)) as Record<string, unknown>[];
      if (!runs.length) return [];
      const flows = new Map((ok(await db.from("automation_flows").select("id, name, boxes").eq("user_id", userId).in("id", [...new Set(runs.map((r) => String(r.flow_id)))])) as { id: string; name: string; boxes: unknown }[]).map((f) => [f.id, f]));
      return runs.flatMap((row) => {
        const run = readShownRun(row), flow = flows.get(run.flowId), read = readFlow(flow?.boxes), boxes = read.ok ? read.boxes : [], from = resumeFrom(row.state, row.steps)?.at ?? boxes.length;
        // The automation was deleted meanwhile: there is nothing that a yes would do.
        return flow ? [{ id: run.id, kind: "run" as const, title: flow.name, words: run.output ?? "", then: boxes.slice(from).flatMap((b) => (b.kind === "action" ? [b.do as string] : [])), at: run.approvalExpiresAt, href: `/dashboard/automation?flow=${flow.id}` }] : [];
      });
    }),
    safe("posts", async () => (ok(await db.from("generated_posts").select("id, posts").eq("user_id", userId).order("created_at", { ascending: false }).limit(AT_MOST)) as { id: string; posts: unknown }[]).flatMap((row) =>
      (parseStoredPostSet(row.posts)?.posts ?? []).filter((p) => p.at && !p.approvedAt && Date.parse(p.at) > now.getTime()).map((p) => ({ id: `${row.id}:${p.platform}`, kind: "post" as const, title: PLATFORMS[p.platform].label, words: postClipboardText(p), then: [], at: p.at!, href: `/dashboard/posts?record=${row.id}`, set: row.id, platform: p.platform })))),
    safe("bookings", async () => {
      const today = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10), rows = ok(await db.from("business_bookings").select("id, name, contact, day, hour, people, note, status, reply, created_at").eq("user_id", userId).eq("status", "waiting").gte("day", today).order("day", { ascending: true }).limit(AT_MOST)) as Record<string, unknown>[];
      return rows.map((row) => { const b = toBooking(row); return { id: b.id, kind: "booking" as const, title: b.name, words: [b.contact, b.note].filter(Boolean).join("\n"), then: [], at: `${b.day}T${b.hour || "00:00"}:00Z`, day: b.day, hour: b.hour, people: b.people, href: "/dashboard/my-business#desk" }; });
    }),
    safe("comments", async () => {
      const rows = ok(await db.from("client_comments").select("id, link_id, author, part_name, body, created_at").eq("user_id", userId).is("done_at", null).order("created_at", { ascending: false }).limit(AT_MOST)) as { id: string; link_id: string; author: string; part_name: string; body: string; created_at: string }[];
      if (!rows.length) return [];
      const links = new Map((ok(await db.from("client_links").select("id, kind, item_id").eq("user_id", userId).in("id", [...new Set(rows.map((r) => r.link_id))])) as { id: string; kind: ClientKind; item_id: string }[]).map((l) => [l.id, l]));
      return rows.flatMap((r) => { const l = links.get(r.link_id); return l ? [{ id: r.id, kind: "comment" as const, title: r.author, words: r.part_name ? `${r.part_name}: ${r.body}` : r.body, then: [], at: null, href: `${CLIENT_HOME[l.kind]}${l.item_id}`, made: r.created_at }] : []; });
    }),
  ]);
  return inOrder(all.flat());
}
