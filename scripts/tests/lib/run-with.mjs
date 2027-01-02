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

/** A table that remembers, for the few words of PostgREST that one module says: select, insert, update, delete, eq, is, order, limit, maybeSingle. */
export function smallTables(store) {
  const from = (table) => {
    const rows = (store[table] ??= []), tests = [];
    let change = null, gone = false;
    const hit = () => rows.filter((r) => tests.every((t) => t(r)));
    const run = () => {
      const found = hit();
      if (gone) for (const r of found) rows.splice(rows.indexOf(r), 1);
      if (change) for (const r of found) Object.assign(r, structuredClone(change));
      return { data: structuredClone(found), error: null };
    };
    const q = {
      select: () => q,
      eq: (k, v) => (tests.push((r) => (r[k] ?? null) === v), q),
      is: (k, v) => (tests.push((r) => (r[k] ?? null) === v), q),
      order: () => q,
      limit: () => q,
      update: (v) => ((change = v), q),
      delete: () => ((gone = true), q),
      maybeSingle: async () => { const { data } = run(); return { data: data[0] ?? null, error: null }; },
      then: (yes, no) => Promise.resolve(run()).then(yes, no),
    };
    return q;
  };
  return { from };
}
