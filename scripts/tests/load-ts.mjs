// Minimal TypeScript loader for the reproduction tests.
//
// The billing libs are plain functions with no runtime dependencies beyond
// each other, so they can be exercised without Next, without a bundler and
// without a database — which is the point. This transpiles a module and
// its `@/`-aliased imports on the fly and returns the live namespace.
//
// Deliberately not a general-purpose bundler: it handles the import forms
// these files actually use (named, type-only, relative and `@/`), and
// throws on anything else rather than silently mis-resolving.
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = process.cwd();
const cache = new Map();

// Marker packages with no runtime API. `server-only` exists purely so the
// Next bundler can fail a build that imports a server module from a client
// one; outside Next its index.js throws on sight. Dropping the import
// changes nothing about the module's behavior — unlike stubbing a real
// dependency, which would be substituting our own logic for the app's.
const MARKER_ONLY_PACKAGES = new Set(["server-only", "client-only"]);

function resolveSpecifier(spec, fromFile) {
  let base;
  if (spec.startsWith("@/")) base = path.join(ROOT, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null; // node_modules — left to the real resolver

  for (const ext of [".ts", ".tsx", "/index.ts", ".js", ".json"]) {
    if (existsSync(base + ext)) return base + ext;
  }
  if (existsSync(base)) return base;
  throw new Error(`Cannot resolve ${spec} from ${fromFile}`);
}

/**
 * Emits a JSON dependency as a plain binding.
 *
 * Keyed by file AND local name: the same JSON imported as `en` in one
 * module and `messages` in another needs both bindings, and emitting it
 * once under one name would leave the other module referencing an
 * undeclared identifier at evaluation time — a ReferenceError blamed on
 * the module under test rather than on the bundling.
 *
 * Default imports only. A named import from JSON (`import { a } from
 * "./x.json"`) is not something Next or the TS resolver supports here
 * either, so failing loudly beats emitting a binding that silently is not
 * what the source asked for.
 */
function collectJson(file, stmt, seen, out) {
  const localName = stmt.importClause?.name?.text;
  if (!localName) {
    throw new Error(
      `Only a default import is supported for JSON (${path.relative(ROOT, file)}); ` +
        `saw: ${stmt.getText().slice(0, 80)}`
    );
  }
  const key = `${path.resolve(file)}::${localName}`;
  if (seen.has(key)) return;
  seen.add(key);
  const data = JSON.parse(readFileSync(file, "utf8"));
  out.push(`const ${localName} = ${JSON.stringify(data)};`);
}

/**
 * THE BUNDLE IS ONE FLAT SCOPE, AND THAT IS WHERE THE NEXT PERSON LOSES
 * AN HOUR.
 *
 * Two local modules that each declare a module-level `const MB` are both
 * valid TypeScript and both fine in Next. Concatenated here they are
 * `SyntaxError: Identifier 'MB' has already been declared`, pointing at a
 * `data:text/javascript;base64,...` URL — sixty kilobytes of base64 with
 * no file name in it. That error names neither module, and the first
 * instinct is to suspect the module under test.
 *
 * hoistExternalImports below already fixes the same collision for
 * EXTERNAL imports, for the same reason and with the same sentence in its
 * header. This is the local half: it cannot merge the declarations (they
 * are different values), so it names them instead. Found on 2026-09-12
 * building lib/billing/feature-catalog.ts, which is the first module to
 * import six per-plan limit modules at once; four pairs collided
 * (`cached` x4, `UNLIMITED` x3, `MAX_SANE_LIMIT` x2, `MB` x2) and every
 * one of them arrived as that same anonymous SyntaxError.
 *
 * SCOPED TO ONE BUNDLE, which is the whole subtlety: the map is created
 * per `collect` root and threaded down, NOT held at module level. Two
 * gates in the same process that each load a different module are two
 * separate bundles and may freely share a name; a module-level map would
 * have failed the second one for a collision that does not exist, in
 * whichever of the 255 gates happened to run second.
 */
function recordTopLevelNames(sf, abs, declaredBy) {
  for (const st of sf.statements) {
    const names = [];
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) names.push(d.name.text);
      }
    } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) {
      names.push(st.name.text);
    }
    for (const name of names) {
      const owner = declaredBy.get(name);
      if (owner && owner !== abs) {
        throw new Error(
          `load-ts: "${name}" is declared at the top level of BOTH ` +
            `${path.relative(ROOT, owner)} and ${path.relative(ROOT, abs)}.\n` +
            `        The bundle is one flat scope, so the two cannot be loaded together. ` +
            `Rename one of them (the repository's convention is a resource suffix — ` +
            `MAX_SANE_AGENT_LIMIT, cachedPublishLimits, UNLIMITED_FILES).`
        );
      }
      declaredBy.set(name, abs);
    }
  }
}

/** Transpiles `file` and every local module it imports into one ES module. */
function collect(file, seen, out, allowExternals = false, declaredBy = new Map()) {
  const abs = path.resolve(file);
  if (seen.has(abs)) return;
  seen.add(abs);

  const source = readFileSync(abs, "utf8");

  // A .json import is DATA, and the real data is inlined rather than
  // stubbed. lib/module-labels.ts imports messages/en.json to derive the
  // English module names every prompt uses; handing it a `{}` would make
  // every one of those names undefined while the module still loaded,
  // which is the quiet kind of wrong this harness exists to avoid.
  //
  // Found while measuring what a chat request sends: the loader threw
  // "Debug Failure. Output generation failed" — TypeScript being asked to
  // transpile JSON — and the measuring script caught it and printed a
  // zero. Two bugs, and the zero was the worse one.
  const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.ES2022, true);
  recordTopLevelNames(sf, abs, declaredBy);

  // Depth-first: dependencies are emitted before the module that needs them,
  // so the concatenated bundle evaluates in a valid order.
  for (const stmt of sf.statements) {
    if (
      (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
      stmt.moduleSpecifier &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      // `import type { X } from "@/…"` HAS NO RUNTIME. TypeScript erases
      // the whole statement, and so does Next, so following it bundles a
      // module nothing executes — and fails the load when that module
      // imports a vendor package. lib/account/pending-deletion.ts types
      // its client as ReturnType<typeof createAdminClient>, a type-only
      // import of lib/supabase/admin.ts (supabase-js), which is what
      // scripts/tests/deferred-deletion.test.mjs found. A statement that
      // also imports a value (`import { type A, b }`) is still followed.
      if (stmt.importClause?.isTypeOnly || (ts.isExportDeclaration(stmt) && stmt.isTypeOnly)) continue;
      const resolved = resolveSpecifier(stmt.moduleSpecifier.text, abs);
      if (!resolved) continue;
      // A .json import is DATA, and the REAL data is inlined — never a
      // stub. lib/module-labels.ts imports messages/en.json to derive the
      // English module names every prompt uses; handing it `{}` would
      // leave every one of those names undefined while the module still
      // loaded, which is the quiet kind of wrong this harness exists to
      // avoid. ts.transpileModule returns undefined for a .json file, and
      // that surfaces as "Debug Failure. Output generation failed" naming
      // nothing at all.
      //
      // Bound to the importer's own local name, because the bundle is a
      // concatenation: the import statement is stripped, so the binding
      // has to already exist under the name that file used. collectJson
      // keys its dedup on file::localName rather than on the file alone,
      // which is the case the inline version could not serve: two modules
      // importing the SAME json under DIFFERENT names each need their own
      // binding, and keying by path emits only the first.
      if (resolved.endsWith(".json")) {
        collectJson(resolved, stmt, seen, out);
        continue;
      }
      // AN ALIASED LOCAL IMPORT HAS NOWHERE TO COME FROM. The bundle is a
      // concatenation and this statement is about to be dropped, so
      // `import { A as B } from "@/x"` leaves B undeclared and the module
      // fails at its first USE of B — a ReferenceError pointing at the
      // line that reads it, never at the import that was supposed to
      // provide it. Named here instead, at the import.
      const aliased = (stmt.importClause?.namedBindings?.elements ?? [])
        .filter((el) => el.propertyName && !stmt.importClause.isTypeOnly && !el.isTypeOnly)
        .map((el) => `${el.propertyName.text} as ${el.name.text}`);
      if (aliased.length > 0) {
        throw new Error(
          `load-ts: ${path.relative(ROOT, abs)} imports ${aliased.join(", ")} from ` +
            `"${stmt.moduleSpecifier.text}". The bundle is a concatenation, so a renamed ` +
            `local import has no binding to land on — import the name unchanged.`
        );
      }
      collect(resolved, seen, out, allowExternals, declaredBy);
    }
  }

  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      // A .tsx module is compiled to React.createElement calls, so a gate
      // can render the app's real PdfDocument (lib/pdf/document.tsx)
      // rather than a hand-built copy of it. Classic runtime on purpose:
      // "react" is a bare import the caller allows through
      // loadTsWithDeps, and the automatic runtime would add a second one
      // (react/jsx-runtime) that the concatenation has no way to satisfy.
      // Files that are not .tsx are unaffected.
      ...(abs.endsWith(".tsx") ? { jsx: ts.JsxEmit.React } : {}),
    },
    fileName: abs,
  }).outputText;

  // Local imports are satisfied by concatenation, so their statements are
  // dropped. A bare-specifier import is a real dependency: rejected in the
  // default mode (the billing libs genuinely have none, and a silent stub
  // would be a lie), kept verbatim when `allowExternals` is on — see
  // loadTsWithDeps.
  //
  // `node:` builtins are the one exception, and they are allowed in BOTH
  // modes. The rule they would otherwise trip exists to stop a build-gate
  // suite depending on node_modules — which is why
  // scripts/tests/billing-coverage.test.mjs forbids loadTsWithDeps in any
  // *.test.mjs. A Node builtin is not that: it needs no resolution, no
  // install and no bundle written to disk, and a data: URL imports it
  // directly (verified). Without this, a module that does nothing more
  // exotic than `import { createCipheriv } from "node:crypto"` could only
  // be tested by the mode that writes into node_modules — which would have
  // pushed the encryption tests for third-party OAuth tokens OUT of the
  // build gate, i.e. exactly the wrong place for them.
  const stripped = js
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      // `import "server-only";` has no `from` clause, so the test below
      // never sees it. Match the side-effect form explicitly.
      const bare = t.match(/^import\s+["']([^"']+)["'];?$/)?.[1];
      if (bare) return !MARKER_ONLY_PACKAGES.has(bare) && !bare.startsWith("@/") && !bare.startsWith(".");
      if (!/^(import|export)\s.*from\s+["']/.test(t)) return true;
      const spec = t.match(/from\s+["']([^"']+)["']/)?.[1] ?? "";
      if (spec.startsWith("@/") || spec.startsWith(".")) return false;
      if (spec.startsWith("node:")) return true;
      if (allowExternals) return true;
      throw new Error(`Unsupported external import in ${abs}: ${t}`);
    })
    .join("\n");

  out.push(stripped);
}

// External imports are HOISTED AND MERGED, not left where they were.
//
// Concatenating two modules that both `import { ... } from "node:crypto"`
// produces two import statements in one module scope, and any binding they
// share is a hard SyntaxError: "Identifier 'randomBytes' has already been
// declared". That is a property of the bundling, not of the code — both
// files are perfectly valid on their own — so it is fixed here rather than
// by contorting the modules under test to suit the test harness.
//
// Merging per specifier also keeps the default and namespace forms
// working: `import Anthropic from "@anthropic-ai/sdk"` in two files
// collapses to one binding rather than colliding.
function hoistExternalImports(chunks) {
  const named = new Map(); // specifier -> Set of "a" | "a as b"
  const defaults = new Map(); // specifier -> local name
  const bare = new Set();
  const body = [];

  const IMPORT_RE = /^import\s+(?:([\w$]+)\s*,\s*)?(?:\{([^}]*)\}|([\w$]+))?\s*from\s*["']([^"']+)["'];?$/;

  for (const chunk of chunks) {
    for (const line of chunk.split("\n")) {
      const trimmed = line.trim();
      const bareMatch = trimmed.match(/^import\s+["']([^"']+)["'];?$/);
      if (bareMatch) {
        bare.add(bareMatch[1]);
        continue;
      }
      const m = trimmed.match(IMPORT_RE);
      if (!m) {
        body.push(line);
        continue;
      }
      const [, defaultWithNamed, namedList, defaultOnly, specifier] = m;
      const defaultName = defaultWithNamed || defaultOnly;
      if (defaultName) defaults.set(specifier, defaultName);
      if (namedList) {
        const set = named.get(specifier) ?? new Set();
        for (const part of namedList.split(",")) {
          const name = part.trim();
          if (name) set.add(name);
        }
        named.set(specifier, set);
      }
      if (!defaultName && !namedList) bare.add(specifier);
    }
  }

  const header = [];
  for (const specifier of bare) header.push(`import "${nodeSpecifier(specifier)}";`);
  const specifiers = new Set([...named.keys(), ...defaults.keys()]);
  for (const specifier of specifiers) {
    const defaultName = defaults.get(specifier);
    const names = [...(named.get(specifier) ?? [])];
    const clause = [defaultName, names.length ? `{ ${names.join(", ")} }` : null]
      .filter(Boolean)
      .join(", ");
    header.push(`import ${clause} from "${nodeSpecifier(specifier)}";`);
  }
  return [...header, ...body].join("\n");
}

// A PACKAGE SUBPATH NODE'S ESM LOADER WILL NOT OPEN BARE (2026-12-24).
// `next/server` resolves under a bundler, but `next` declares no `exports`
// map, so Node's ESM loader looks for a file literally named `server` and
// reports that it cannot find the module. lib/automations/flow-access.ts imports
// it, and through it runner.ts, so automations.itest.mjs died at load —
// unnoticed in CI since 2026-12-19 behind the red database step before it.
// The same `.js` rule loadTsLinked's resolve hook already applies below.
function nodeSpecifier(spec) {
  if (spec.startsWith("node:") || spec.startsWith(".") || /\.[cm]?js$|\.json$/.test(spec)) return spec;
  const parts = spec.split("/");
  const pkgName = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  if (pkgName === spec) return spec;
  try {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "node_modules", pkgName, "package.json"), "utf8"));
    if (pkg.exports) return spec;
  } catch {
    return spec;
  }
  return existsSync(path.join(ROOT, "node_modules", `${spec}.js`)) ? `${spec}.js` : spec;
}

// Re-exports collapse into duplicates once the modules share a scope.
//
// `lib/classifier-modules.ts` declares `export function moduleHref`, and
// `lib/knowledge-graph.ts` re-exports it with a bare `export { moduleHref };`
// so its own consumers have one place to import from. Both files are
// valid; concatenated, they produce two exports of the same name and the
// module fails to parse with "Duplicate export of 'moduleHref'".
//
// Same category as the import hoisting above — an artefact of bundling by
// concatenation, not a property of the code — so it is fixed here rather
// than by asking the app's modules to stop re-exporting.
function dedupeReExports(code) {
  const declared = new Set();
  for (const m of code.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([\w$]+)/gm)) {
    declared.add(m[1]);
  }
  const seenInLists = new Set();
  return code
    .split("\n")
    .map((line) => {
      // Only bare `export { ... };` — an `export ... from "..."` still
      // names another module and is handled elsewhere.
      const m = line.trim().match(/^export\s*\{([^}]*)\}\s*;?$/);
      if (!m) return line;
      const kept = [];
      for (const part of m[1].split(",")) {
        const spec = part.trim();
        if (!spec) continue;
        // `a as b` exports `b`; that is the name that can collide.
        const exported = spec.split(/\s+as\s+/).pop().trim();
        if (declared.has(exported) || seenInLists.has(exported)) continue;
        seenInLists.add(exported);
        kept.push(spec);
      }
      return kept.length ? `export { ${kept.join(", ")} };` : "";
    })
    .join("\n");
}

function bundleOf(entry, allowExternals) {
  const out = [];
  collect(path.resolve(entry), new Set(), out, allowExternals, new Map());
  // Hoisted in both modes: two concatenated modules that each import
  // `node:crypto` would otherwise redeclare a shared binding and fail to
  // parse.
  return dedupeReExports(hoistExternalImports(out));
}

export async function loadTs(entry) {
  const key = path.resolve(entry);
  if (cache.has(key)) return cache.get(key);
  const mod = await import(
    "data:text/javascript;base64," + Buffer.from(bundleOf(entry, false)).toString("base64")
  );
  cache.set(key, mod);
  return mod;
}

/**
 * Same transpile, but external (node_modules) imports are KEPT — so a
 * module that genuinely depends on a real package can be exercised as
 * itself rather than as a rewritten copy of itself.
 *
 * A data: URL can't resolve bare specifiers, so the bundle is written
 * inside node_modules/, where Node's normal upward resolution finds the
 * project's real dependencies. Nothing about the module under test is
 * substituted: only `server-only`, a marker package with no runtime API,
 * is dropped.
 */
/**
 * Externals kept, NOTHING WRITTEN.
 *
 * loadTsWithDeps above writes its bundle into node_modules/ so that bare
 * specifiers resolve — and scripts/tests/billing-coverage.test.mjs (§10)
 * bans it from every *.test.mjs, because a suite that writes into
 * node_modules ran inside `next build` once and the deploy broke. The
 * intent of that rule is "no writes, no network inside the build", and
 * this loader honours it rather than the wording: each bare specifier
 * the bundle still carries is rewritten to the file: URL Node itself
 * resolves it to (`import.meta.resolve`), and the result is loaded from
 * a data: URL exactly as loadTs does. Nothing touches the disk.
 *
 * WHAT IT IS FOR. A gate that has to run the REAL exporter — pptxgenjs
 * writing a real .pptx, @react-pdf laying out a real page — cannot do
 * that through loadTs (which refuses the external import) and may not do
 * it through loadTsWithDeps (which writes). presentations.test.mjs is the
 * first caller; pdf-font-stack.test.mjs did the same job by importing
 * the renderer directly and re-registering the fonts in the gate, which
 * proves the engine but not the app's own file.
 */
function linkedBundleOf(entry, { extensionless = false } = {}) {
  return bundleOf(entry, true).replace(
    /^(import\s+(?:[^"'\n]*?\s+from\s+)?)["']([^"'./\n][^"'\n]*)["'](;?)$/gm,
    (whole, head, spec, semi) => {
      if (spec.startsWith("node:")) return whole;
      let url = import.meta.resolve(spec);
      // `next/headers` resolves to a path with no extension, which Node's
      // ESM loader will not open; the file beside it with `.js` is the
      // one a bundler would pick. Only probeTs asks for this.
      if (extensionless && url.startsWith("file:") && !/\.[cm]?js$|\.json$/.test(url) && existsSync(new URL(`${url}.js`))) url = `${url}.js`;
      return `${head}"${url}"${semi}`;
    }
  );
}

export async function loadTsLinked(entry) {
  const key = `linked:${path.resolve(entry)}`;
  if (cache.has(key)) return cache.get(key);
  const linked = linkedBundleOf(entry);
  const mod = await import("data:text/javascript;base64," + Buffer.from(linked).toString("base64"));
  cache.set(key, mod);
  return mod;
}

/**
 * The linked bundle, plus each of `expressions` evaluated INSIDE its
 * scope, returned in order — a string as itself, anything else as JSON,
 * a throw as `{ error }`.
 *
 * FOR MEASUREMENT, NOT FOR GATES. A route's system prompt is usually a
 * module-private function (`buildSystemPrompt()` in
 * src/app/api/create-studio/detect/route.ts), which no namespace import
 * can reach; the bundle is one flat scope, so an expression appended to
 * it can. scripts/measure-prompt-cache-headroom.mjs measures every
 * call site's real prompt this way. Nothing is written to disk.
 */
export async function probeTs(entry, expressions) {
  const probe = expressions
    .map((e) => `(() => { try { const v = (${e}); return typeof v === "string" ? v : JSON.stringify(v); } catch (err) { return { error: String(err && err.message) }; } })()`)
    .join(",\n");
  const code = `${linkedBundleOf(entry, { extensionless: true })}\nexport const __probe = [\n${probe}\n];\n`;
  const mod = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  return mod.__probe;
}

/**
 * THE BUNDLE, PLUS A SIBLING BUNDLE FOR EVERY MODULE IT LOADS LAZILY.
 *
 * `collect` follows STATIC imports and inlines them. A DYNAMIC one —
 * `await import("@/lib/…")` — is left in the emitted text, and `@/…` is
 * not a specifier Node can resolve from inside
 * node_modules/.ionexa-test-bundles/. The call therefore threw
 * "Cannot find package '@/lib'" at the moment it ran.
 *
 * That was invisible for as long as nothing loaded here did it. Then the
 * provider router made its four adapters lazy on purpose (ΛΘ-17: a
 * static import put the vendor SDK on the graph of every call site and
 * broke the gates that load them), and every migrated module inherited
 * a runCompletion that cannot reach an adapter. The failure was silent
 * where it mattered most: lib/chat/memory.ts wraps its call in a
 * try/catch that must never fail a chat turn, so brand-memory.itest.mjs
 * recorded zero rows and reported eight dead assertions instead of one
 * dead import.
 *
 * So each lazily-imported module gets its OWN bundle beside this one and
 * the specifier is rewritten to point at it. The lazy import stays lazy:
 * nothing is inlined, so loadTs's refusal of vendor packages is
 * untouched, and a module nobody loads at runtime is still never loaded.
 *
 * Named by path from src/, not by basename: two modules called x.ts in
 * different folders would otherwise write to one file and the second
 * would silently be the first.
 *
 * loadTs and loadTsLinked do NOT do this, deliberately. They import from
 * a data: URL with nowhere to put a sibling, and a build gate that
 * reached an adapter would be pulling a vendor package into the build —
 * which is the thing ΛΘ-17 exists to prevent. There it still throws, by
 * design and loudly.
 */
function writeBundleTree(entry, dir) {
  const DYNAMIC = /\bimport\(\s*["'](@\/[^"']+)["']\s*\)/g;
  const nameFor = (abs) => path.relative(path.join(ROOT, "src"), abs).replace(/\W/g, "_") + ".mjs";
  const written = new Map();
  const queue = [path.resolve(entry)];
  let entryFile = null;
  while (queue.length > 0) {
    const abs = queue.shift();
    if (written.has(abs)) continue;
    const fileName = nameFor(abs);
    written.set(abs, fileName);
    const text = bundleOf(abs, true).replace(DYNAMIC, (whole, spec) => {
      const target = resolveSpecifier(spec, abs);
      if (!target) return whole;
      if (!written.has(target)) queue.push(target);
      return `import("./${nameFor(target)}")`;
    });
    writeFileSync(path.join(dir, fileName), text);
    if (entryFile === null) entryFile = fileName;
  }
  return entryFile;
}

export async function loadTsWithDeps(entry) {
  const key = `deps:${path.resolve(entry)}`;
  if (cache.has(key)) return cache.get(key);

  const dir = path.join(ROOT, "node_modules", ".ionexa-test-bundles");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, writeBundleTree(entry, dir));
  // pathToFileURL, not the bare path. `import("/abs/path.mjs?v=1")` is
  // accepted on POSIX Node 22 but is not a valid module specifier — the
  // query string makes it look like a bare specifier to stricter
  // resolvers, and Node has been tightening this. A file: URL is the
  // documented form and behaves the same everywhere.
  const url = new URL(pathToFileURL(file));
  url.searchParams.set("v", String(process.pid));
  const mod = await import(url.href);
  cache.set(key, mod);
  return mod;
}
