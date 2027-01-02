// Tables that REMEMBER, for scripts/lib/mock-supabase.mjs's `handle` hook.
//
// The stand-in answers every read of a table with all of its rows and
// keeps no write. That is enough for a screen that only reads; it is not
// enough for a route that writes a row and reads it back (a job, an upload,
// a deck), where the second read must see the first write, filtered the
// way PostgREST filters it. scripts/tests/flows.prodtest.mjs grew its own
// copy of this; the package checks of 2026-10-08
// (research-slides.prodtest.mjs, file-pages.prodtest.mjs) share this one.
//
// What it does: eq / neq / is.null / in / gte / lte / gt / lt filters, `or`
// and `and` groups of them (2027-01-01), order
// and limit, the count header, a single object (or 406 PGRST116) when
// .single() asks for one, insert (POST), update (PATCH) and delete, and
// the RPCs a test names. Tables it is not given fall through to the
// stand-in, unchanged.
import { randomUUID } from "node:crypto";

/** One filter on one cell, as PostgREST means it. */
function holds(cell, op, value) {
  if (op === "eq" && String(cell) !== value) return false;
  if (op === "neq" && String(cell) === value) return false;
  if (op === "is" && value === "null" && cell !== null && cell !== undefined) return false;
  if (op === "not" && value === "is.null" && (cell === null || cell === undefined)) return false;
  if (op === "in") {
    const set = value.replace(/^\(|\)$/g, "").split(",").map((s) => s.replace(/"/g, ""));
    if (!set.includes(String(cell))) return false;
  }
  if (op === "gte" && !(String(cell) >= value)) return false;
  if (op === "lte" && !(String(cell) <= value)) return false;
  if (op === "gt" && !(String(cell) > value)) return false;
  if (op === "lt" && !(String(cell) < value)) return false;
  return true;
}
/** `(a.is.null,and(b.gte.x,b.lt.y))`: the commas that stand outside the brackets, and `and` or `or` inside them. */
function group(row, text, all) {
  const parts = [];
  let depth = 0, from = 1;
  for (let i = 1; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if ((text[i] === "," || i === text.length - 1) && depth === 0) { parts.push(text.slice(from, i)); from = i + 1; }
    else if (text[i] === ")") depth--;
  }
  const one = (part) => {
    const inner = part.match(/^(and|or)(\(.*\))$/);
    if (inner) return group(row, inner[2], inner[1] === "and");
    const [col, op, ...rest] = part.split(".");
    return holds(row[col], op, rest.join("."));
  };
  return all ? parts.every(one) : parts.some(one);
}

function matches(row, url) {
  for (const [key, raw] of url.searchParams) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(key)) continue;
    if (key === "or" || key === "and") { if (!group(row, raw, key === "and")) return false; continue; }
    const [op, ...rest] = raw.split(".");
    const value = rest.join(".");
    // A FIELD INSIDE A jsonb COLUMN. PostgREST spells it
    // `metadata->>outcome`, and lib/research/research-usage.ts is the
    // first place in this repo to filter on one — so the first stand-in
    // to be asked for it read `row["metadata->>outcome"]`, found
    // undefined, and answered "no rows" to a filter the real database
    // answers properly. A mock that cannot express a filter must not
    // quietly report zero.
    const cell = key.includes("->>")
      ? (() => {
          const [col, field] = key.split("->>");
          const json = row[col];
          return json && typeof json === "object" ? json[field] : undefined;
        })()
      : row[key];
    if (!holds(cell, op, value)) return false;
  }
  return true;
}

/**
 * @param {Record<string, object[]>} store  table -> its rows, kept and changed in place
 * @param {{ rpc?: Record<string, (args: object) => unknown>, defaults?: Record<string, object>, triggers?: Record<string, (was: object, now: object) => void> }} [options]
 *   `defaults`: a table's column defaults, as the database fills them on
 *   insert (a job's `running = false`, which its claim filters on). `triggers`: what the database does to a row by itself
 *   when it is updated (a document's number, 20270121000000_team_write.sql).
 * @returns the `handle` for startMockSupabase, with `writes` (every insert,
 *   update and delete, in order) and `rpcCalls` (every RPC, with its args).
 */
export function statefulTables(store, { rpc = {}, defaults = {}, triggers = {} } = {}) {
  const writes = [];
  const rpcCalls = [];
  function handle({ req, res, url, body, json }) {
    if (!url.pathname.startsWith("/rest/v1/")) return false;
    const table = url.pathname.slice("/rest/v1/".length);
    if (table.startsWith("rpc/")) {
      const name = table.slice(4);
      if (!(name in rpc)) return false;
      let args = {};
      try { args = JSON.parse(body || "{}"); } catch {}
      rpcCalls.push({ name, args });
      json(200, rpc[name](args) ?? null);
      return true;
    }
    if (!(table in store)) return false;
    const rows = store[table];
    const single = (req.headers.accept ?? "").includes("vnd.pgrst.object");
    const answer = (list) => {
      if ((req.headers.prefer ?? "").includes("count=")) {
        res.writeHead(200, { "Content-Type": "application/json", "Content-Range": list.length ? `0-${list.length - 1}/${list.length}` : "*/0" });
        res.end(req.method === "HEAD" ? "" : JSON.stringify(list));
        return true;
      }
      if (single) return list[0] ? json(200, list[0]) : json(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: "The result contains 0 rows", hint: null }), true;
      json(200, list);
      return true;
    };
    const hit = rows.filter((r) => matches(r, url));
    if (req.method === "GET" || req.method === "HEAD") {
      let list = [...hit];
      const order = url.searchParams.get("order");
      if (order) {
        const [col, dir] = order.split(",")[0].split(".");
        list.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : String(a[col]) > String(b[col]) ? 1 : 0) * (dir === "desc" ? -1 : 1));
      }
      const limit = Number(url.searchParams.get("limit"));
      if (limit) list = list.slice(0, limit);
      return answer(list);
    }
    if (req.method === "POST") {
      let input = [];
      try { input = JSON.parse(body || "[]"); } catch {}
      const now = new Date().toISOString();
      // «Write it, or write over it» (upsert): the row that has the same key already is the one that changes.
      const key = (url.searchParams.get("on_conflict") ?? "").split(",").filter(Boolean), over = key.length > 0 && /resolution=merge-duplicates/.test(String(req.headers.prefer ?? ""));
      const there = over ? (Array.isArray(input) ? input : [input]).map((r) => rows.find((x) => key.every((k) => x[k] === r[k]))) : [];
      if (over && there.every(Boolean)) {
        (Array.isArray(input) ? input : [input]).forEach((r, i) => Object.assign(there[i], r));
        writes.push({ table, method: "POST", rows: there });
        return answer(there);
      }
      const made = (Array.isArray(input) ? input : [input]).map((r) => ({ id: randomUUID(), created_at: now, updated_at: now, ...structuredClone(defaults[table] ?? {}), ...r }));
      rows.push(...made);
      writes.push({ table, method: "POST", rows: made });
      return answer(made);
    }
    if (req.method === "PATCH") {
      let patch = {};
      try { patch = JSON.parse(body || "{}"); } catch {}
      for (const r of hit) { const was = structuredClone(r); Object.assign(r, patch, { updated_at: new Date().toISOString() }); triggers[table]?.(was, r); }
      writes.push({ table, method: "PATCH", patch, count: hit.length });
      return answer(hit);
    }
    if (req.method === "DELETE") {
      for (const r of hit) rows.splice(rows.indexOf(r), 1);
      writes.push({ table, method: "DELETE", count: hit.length });
      return answer(hit);
    }
    return false;
  }
  handle.writes = writes;
  handle.rpcCalls = rpcCalls;
  return handle;
}
