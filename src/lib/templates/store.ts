import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { readEdges } from "@/lib/automations/boxes";
import { loadEdges } from "@/lib/automations/graph-store";
import { SCHEMA_MISSING } from "@/lib/health/classify";
import { toHelper } from "@/lib/helpers/helper";
import { logApiError } from "@/lib/log-error";
import { MOST_ABOUT, WORKED_TIMES, readBody, readLabel, stripFlow, type FlowBody, type HelperTemplate } from "@/lib/templates/strip";

/** What is offered, what waits for the owner and what others begin from (docs/QUEUE.md E.8). Every query of somebody's own names the account; what is given to others has no account in it. */
export type Kind = "automation" | "helper";
export type Source = { kind: "automation"; name: string; about: string; body: FlowBody } | { kind: "helper"; name: string; about: string; body: HelperTemplate };
export type Offer = { id: string; status: "waiting" | "approved" | "refused"; given: boolean };
export type Shared = { id: string; kind: Kind; name: string; about: string; body: unknown; taken: number };
export type Waiting = { id: string; kind: Kind; locale: string; name: string; about: string; body: unknown; looked: boolean; at: string };
const notYet = (err: unknown): boolean => SCHEMA_MISSING.has(String((err as { code?: unknown } | null)?.code));

/** Whether it may be offered: how many times it worked, and what would go. Null when it is not theirs or has something that is not given to others. */
export async function sourceOf(userId: string, kind: Kind, id: string): Promise<{ times: number; source: Source } | null> {
  const admin = createAdminClient();
  if (kind === "helper") {
    const [row, talks] = await Promise.all([
      admin.from("user_helpers").select("*").eq("id", id).eq("user_id", userId).maybeSingle(),
      admin.from("chat_conversations").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("helper_id", id),
    ]);
    if (row.error ?? talks.error) throw row.error ?? talks.error;
    if (!row.data) return null;
    const h = toHelper(row.data);
    return { times: talks.count ?? 0, source: { kind, name: h.name, about: h.does.replace(/\s+/g, " ").slice(0, MOST_ABOUT), body: { does: h.does, asks: h.asks } } };
  }
  const [row, runs] = await Promise.all([
    admin.from("automation_flows").select("name, said, boxes").eq("id", id).eq("user_id", userId).maybeSingle(),
    admin.from("automation_runs").select("id", { count: "exact", head: true }).eq("flow_id", id).eq("user_id", userId).eq("status", "done").neq("started_by", "dry"),
  ]);
  if (row.error ?? runs.error) throw row.error ?? runs.error;
  const edges = row.data ? readEdges(await loadEdges(id, userId)) : null, body = row.data && Array.isArray(row.data.boxes) ? stripFlow(row.data.boxes, edges) : null;
  return row.data && body ? { times: runs.count ?? 0, source: { kind, name: String(row.data.name ?? ""), about: String(row.data.said ?? "").replace(/\s+/g, " ").slice(0, MOST_ABOUT), body } } : null;
}
export const enough = (times: number): boolean => times >= WORKED_TIMES;

export async function offerOf(userId: string, kind: Kind, sourceId: string): Promise<Offer | null | "not_ready"> {
  const { data, error } = await createAdminClient().from("offered_templates").select("id, status, shared_id").eq("user_id", userId).eq("kind", kind).eq("source_id", sourceId).maybeSingle();
  if (error) { if (notYet(error)) return "not_ready"; throw error; }
  return data ? { id: String(data.id), status: data.status as Offer["status"], given: data.shared_id !== null } : null;
}
export async function saveOffer(p: { userId: string; kind: Kind; sourceId: string; locale: string; name: string; about: string; body: unknown; looked: boolean }): Promise<void> {
  const { error } = await createAdminClient().from("offered_templates").insert({ user_id: p.userId, kind: p.kind, source_id: p.sourceId, locale: p.locale, name: p.name, about: p.about, body: p.body, looked: p.looked });
  if (error) throw error;
}
/** Their word is taken back: what waits is gone, and so is what others were shown. What somebody already made from it is that person's. */
export async function takeBack(userId: string, kind: Kind, sourceId: string): Promise<void> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("offered_templates").delete().eq("user_id", userId).eq("kind", kind).eq("source_id", sourceId).select("shared_id").maybeSingle();
  if (error) throw error;
  if (data?.shared_id) { const gone = await admin.from("shared_templates").delete().eq("id", data.shared_id); if (gone.error) throw gone.error; }
}

/** What others may begin from, in the reader's language: the instructions in it are in that language, and a model answers in the language it is told in. */
export async function sharedFor(kind: Kind, locale: string, most = 30): Promise<Shared[]> {
  const { data, error } = await createAdminClient().from("shared_templates").select("id, kind, name, about, body, taken").eq("kind", kind).eq("locale", locale).order("taken", { ascending: false }).order("created_at", { ascending: false }).limit(most);
  if (error) { if (!notYet(error)) logApiError("templates:shared", error, {}); return []; }
  return (data ?? []).flatMap((r) => { const read = readBody(r.kind, r.body), label = readLabel(r); return read && label ? [{ id: String(r.id), kind, ...label, body: read.body, taken: Number(r.taken) }] : []; });
}
export async function takeShared(kind: Kind, id: string): Promise<Shared | null> {
  const admin = createAdminClient(), { data, error } = await admin.from("shared_templates").select("id, kind, name, about, body, taken").eq("kind", kind).eq("id", id).maybeSingle();
  if (error) throw error;
  const read = data ? readBody(data.kind, data.body) : null, label = data ? readLabel(data) : null;
  if (!data || !read || !label) return null;
  const counted = await admin.rpc("template_taken", { p_id: id });
  if (counted.error) logApiError("templates:taken", counted.error, {});
  return { id: String(data.id), kind, ...label, body: read.body, taken: Number(data.taken) };
}

/** For the owner: what waits, with no word of who it is from. Null before the migration. */
export async function waitingOffers(): Promise<Waiting[] | null> {
  const { data, error } = await createAdminClient().from("offered_templates").select("id, kind, locale, name, about, body, looked, created_at").eq("status", "waiting").order("created_at").limit(50);
  if (error) { if (!notYet(error)) logApiError("templates:waiting", error, {}); return null; }
  return (data ?? []).map((r) => ({ id: String(r.id), kind: r.kind as Kind, locale: String(r.locale), name: String(r.name), about: String(r.about), body: readBody(r.kind, r.body)?.body ?? null, looked: r.looked === true, at: String(r.created_at) }));
}
export async function decideOffer(id: string, yes: boolean): Promise<string> {
  const { data, error } = await createAdminClient().rpc("template_decide", { p_offer: id, p_yes: yes });
  if (error) throw error;
  return String(data);
}
