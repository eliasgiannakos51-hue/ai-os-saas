/*
 * ONE SERVER MODULE RUN AS IT IS, with what it imports answered by the gate. load-ts.mjs bundles a module with everything under
 * it, which a module that reaches the database, the model and the cost log cannot be; here its own lines run, and each import
 * is an object the gate gives: a real module loaded beside it, or an answer.
 *
 * An import that was not given is an error, and not an undefined that a check then finds "as expected".
 */
import { readFileSync } from "node:fs";
import ts from "typescript";

let n = 0;
export async function runWith(file, around) {
  const key = `__runWith${n++}`;
  globalThis[key] = around;
  const js = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const own = js.replace(/^import "server-only";$/m, "").replace(/^import (\{[^}]+\}) from "([^"]+)";$/gm, (whole, names, from) => {
    // A package that the gate did not answer is the real one.
    if (!from.startsWith("@/") && !(from in around)) return from.startsWith("node:") ? whole : whole.replace(from, import.meta.resolve(from));
    for (const name of names.replace(/[{}]/g, "").split(",").map((x) => x.trim()).filter(Boolean)) if (!(name.split(" as ")[0] in (around[from] ?? {}))) throw new Error(`run-with: ${file} imports ${name} from ${from}, and the gate gave none`);
    return `const ${names.replace(/ as /g, ": ")} = globalThis[${JSON.stringify(key)}][${JSON.stringify(from)}];`;
  });
  return import(`data:text/javascript;base64,${Buffer.from(own).toString("base64")}`);
}

/** What PostgREST says in `or`: column.op.value, apart by commas, with and(…) inside it. */
function either(said) {
  const parts = said.match(/and\([^)]*\)|[^,]+/g) ?? [], one = (p) => { const [, k, op, v] = /^([a-z_]+)\.(is|eq|neq|gt|gte|lt|lte)\.(.*)$/.exec(p); return (r) => { const x = r[k] ?? null, s = String(x); return op === "is" ? x === null : x !== null && { eq: s === v, neq: s !== v, gt: s > v, gte: s >= v, lt: s < v, lte: s <= v }[op]; }; };
  const tests = parts.map((p) => (p.startsWith("and(") ? ((all) => (r) => all.every((t) => t(r)))(p.slice(4, -1).split(",").map(one)) : one(p)));
  return (r) => tests.some((t) => t(r));
}

/** A table that remembers, for the few words of PostgREST that one module says: select, insert, upsert, update, delete, eq, neq, gt, gte, lt, lte, in, or, is, not, order, limit, maybeSingle, single. `before`: what a trigger of the real table does to a row that is updated. */
export function smallTables(store, before = {}) {
  const from = (table) => {
    const rows = (store[table] ??= []), tests = [];
    let change = null, gone = false, made = [], sort = null;
    const hit = () => { const all = rows.filter((r) => tests.every((t) => t(r))); return sort ? all.sort((a, b) => (sort.up ? 1 : -1) * String(a[sort.by]).localeCompare(String(b[sort.by]))) : all; };
    const run = () => {
      const found = hit();
      if (gone) for (const r of found) rows.splice(rows.indexOf(r), 1);
      for (const r of made) { const there = made.key ? rows.find((x) => made.key.every((k) => x[k] === r[k])) : undefined; if (there) Object.assign(there, structuredClone(r)); else rows.push({ id: `${table}-${rows.length + 1}`, ...structuredClone(r) }); }
      if (made.length > 0 && !made.key) return { data: structuredClone(rows.slice(-made.length)), error: null };
      if (change) for (const r of found) { const was = structuredClone(r); Object.assign(r, structuredClone(change)); before[table]?.(was, r); }
      return { data: structuredClone(found), error: null, count: found.length };
    };
    const q = {
      select: () => q,
      eq: (k, v) => (tests.push((r) => (r[k] ?? null) === v), q),
      is: (k, v) => (tests.push((r) => (r[k] ?? null) === v), q),
      neq: (k, v) => (tests.push((r) => (r[k] ?? null) !== v), q),
      gte: (k, v) => (tests.push((r) => String(r[k]) >= String(v)), q),
      gt: (k, v) => (tests.push((r) => String(r[k]) > String(v)), q),
      lt: (k, v) => (tests.push((r) => String(r[k]) < String(v)), q),
      lte: (k, v) => (tests.push((r) => String(r[k]) <= String(v)), q),
      in: (k, all) => (tests.push((r) => all.includes(r[k])), q),
      or: (said) => (tests.push(either(said)), q),
      not: (k, op, v) => (tests.push((r) => op === "is" && (r[k] ?? null) !== v), q),
      order: (by, o) => ((sort = { by, up: o?.ascending !== false }), q),
      insert: (v) => ((made = [v].flat()), q),
      upsert: (v, o) => ((made = [v].flat()), (made.key = String(o?.onConflict ?? "id").split(",")), q),
      limit: () => q,
      update: (v) => ((change = v), q),
      delete: () => ((gone = true), q),
      maybeSingle: async () => { const { data } = run(); return { data: data[0] ?? null, error: null }; },
      single: async () => { const { data } = run(); return { data: data[0] ?? null, error: data.length === 1 ? null : { code: "PGRST116" } }; },
      then: (yes, no) => Promise.resolve(run()).then(yes, no),
    };
    return q;
  };
  return { from };
}
