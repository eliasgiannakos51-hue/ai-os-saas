import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { logApiError } from "@/lib/log-error";
import { keepVersion, type VersionTool } from "@/lib/work/versions";
import { nextVersionNumber } from "@/lib/website-versioning";
import { normalisePages } from "@/lib/publishing/website-pages";
import { disagreements, eachString, withPrices, wordsOf, type Change, type Disagreement } from "@/lib/business/prices";
import { apart, linksOut, type Apart } from "@/lib/business/before";
import type { Product, Profile } from "@/lib/business/profile";
import { publicPageState } from "@/lib/rebuild/reference";

/**
 * WHERE ELSE A PRICE IS WRITTEN, AND CHANGING IT THERE (docs/MASTER.md, Part 18 §5.1). The sites,
 * documents, decks and posts of the account itself, the newest of each. By rules and for no credits;
 * what each was is kept first, in the history the tool already has, so «back» is where it always is.
 */
const TOOLS = {
  site: { table: "user_websites", body: "html_content", also: "pages", title: "name", href: "/dashboard/website-builder?project=" },
  document: { table: "user_documents", body: "content", also: null, title: "title", href: "/dashboard/documents?record=" },
  slides: { table: "ai_presentations", body: "slides", also: null, title: "title", href: "/dashboard/presentations?record=" },
  posts: { table: "generated_posts", body: "posts", also: null, title: "description", href: "/dashboard/posts?record=" },
} as const;
export type SpreadTool = keyof typeof TOOLS;
export const isSpreadTool = (v: unknown): v is SpreadTool => typeof v === "string" && Object.prototype.hasOwnProperty.call(TOOLS, v);
export const NEWEST = 40;
export type Place = { tool: SpreadTool; id: string; title: string; href: string; wrong: Disagreement[] };

type Row = Record<string, unknown>;
const columns = (t: SpreadTool) => ["id", TOOLS[t].title, TOOLS[t].body, TOOLS[t].also, ...(t === "site" ? ["status"] : [])].filter(Boolean).join(", ");
const bodyOf = (t: SpreadTool, row: Row) => [row[TOOLS[t].body], TOOLS[t].also ? row[TOOLS[t].also as string] : null];
const wrongIn = (t: SpreadTool, row: Row, products: readonly Product[]) => disagreements(wordsOf(bodyOf(t, row)), products);

/** The pieces of work where one of these products has another price than the profile's, or `only` that one. One tool that cannot be read does not hide the others. */
export async function placesOf(supabase: SupabaseClient, userId: string, products: readonly Product[], only?: { tool: SpreadTool; id: string }): Promise<Place[]> {
  const priced = products.filter((p) => p.price !== null);
  if (!priced.length) return [];
  const found = await Promise.all(
    (only ? [only.tool] : (Object.keys(TOOLS) as SpreadTool[])).map(async (tool): Promise<Place[]> => {
      const all = supabase.from(TOOLS[tool].table).select(columns(tool)).eq("user_id", userId);
      const { data, error } = await (only ? all.eq("id", only.id).limit(1) : all.order("created_at", { ascending: false }).limit(NEWEST));
      if (error) {
        logApiError("business:placesOf", error, { tool });
        return [];
      }
      return ((data ?? []) as unknown as Row[]).map((row) => ({ tool, id: String(row.id), title: String(row[TOOLS[tool].title] ?? "").slice(0, 120), href: `${TOOLS[tool].href}${row.id}`, wrong: wrongIn(tool, row, priced).slice(0, 20) })).filter((p) => p.wrong.length > 0);
    }),
  );
  return found.flat();
}

/** What one site or one set of posts says apart from the profile, besides its prices (lib/business/before.ts), and which of its links no longer open. Looks only; null when it is not theirs. */
export async function apartIn(supabase: SupabaseClient, userId: string, tool: "site" | "posts", id: string, p: Profile): Promise<Apart[] | null> {
  const { data, error } = await supabase.from(TOOLS[tool].table).select(columns(tool)).eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const text = wordsOf(bodyOf(tool, data as unknown as Row)), said = apart(text, p);
  // «Gone» is what the page itself says; one that is slow or turns programs away may well open for a visitor.
  const gone = tool === "site" ? await Promise.all(linksOut(text).map(async (url) => ((await publicPageState(url)) === "gone" ? [{ what: "link" as const, said: url }] : []))) : [];
  return [...said, ...gone.flat()];
}

/** The profile's prices, written into one piece of work wherever it has another one. How many were changed; null when it is not theirs or is being written at this moment. */
export async function putPrices(supabase: SupabaseClient, userId: string, tool: SpreadTool, id: string, products: readonly Product[], note: string): Promise<number | null> {
  const at = TOOLS[tool], { data, error } = await supabase.from(at.table).select(columns(tool)).eq("id", id).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  const row = data as unknown as Row | null;
  if (!row || (tool === "site" && row.status !== "completed")) return null;
  const changes: Change[] = wrongIn(tool, row, products).map((w) => ({ name: w.name, was: w.price, now: w.real }));
  if (!changes.length) return 0;
  let count = 0;
  const put = <T,>(v: T): T => eachString(v, (s) => { const r = withEach(s, products, changes); count += r.count; return r.text; });
  const body = put(row[at.body]);
  if (tool !== "site") {
    await keepVersion(supabase, { userId, tool: tool as VersionTool, itemId: id, title: String(row[at.title] ?? ""), content: row[at.body], note });
    const { error: saveError } = await supabase.from(at.table).update({ [at.body]: body }).eq("id", id).eq("user_id", userId);
    if (saveError) throw saveError;
    return count;
  }
  const pages = normalisePages(put(row.pages)).pages, kept = pages.length ? pages : null;
  // A change by words may be writing this site: as api/websites/[id]/motion waits for it.
  const { data: written, error: siteError } = await createAdminClient().from("user_websites").update({ html_content: body, pages: kept }).eq("id", id).eq("user_id", userId)
    .or(`editing_started_at.is.null,editing_started_at.lt.${new Date(Date.now() - 2 * 60_000).toISOString()}`).select("id");
  if (siteError) throw siteError;
  if (!written?.length) return null;
  const { count: versions } = await supabase.from("website_versions").select("id", { count: "exact", head: true }).eq("website_id", id).eq("user_id", userId);
  const { error: versionError } = await supabase.from("website_versions").insert({ user_id: userId, website_id: id, version_number: nextVersionNumber(versions ?? 0), html_content: body, pages: kept, change_description: note });
  if (versionError) logApiError("business:putPrices", versionError, { stage: "insert_version", websiteId: id });
  return count;
}

/** Two prices of one product may both be wrong: each is a change of its own, and none touches what another has just written. */
function withEach(text: string, products: readonly Product[], changes: readonly Change[]): { text: string; count: number } {
  let out = text, count = 0;
  const done = new Set<string>();
  for (const c of changes) {
    const key = `${c.name}|${c.was}`;
    if (done.has(key)) continue;
    done.add(key);
    const r = withPrices(out, products, [c]);
    out = r.text;
    count += r.count;
  }
  return { text: out, count };
}
