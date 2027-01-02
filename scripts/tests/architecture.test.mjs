#!/usr/bin/env node
/*
 * THE GUIDE SAYS WHAT THE CODE IS (docs/ARCHITECTURE.md, MASTER 13 Δ, 2027-01-02).
 *
 * Run: node scripts/tests/architecture.test.mjs
 *
 * Somebody who opens the code for the first time reads the guide, and believes it. So a folder of src/lib, a job that runs by itself
 * and a variable that the code asks for cannot be added without a line there, and nothing may be named there that is gone.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
const check = (name, ok, detail = "") => { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } };
const list = (xs) => xs.slice(0, 12).join(", ");

const guide = readFileSync("docs/ARCHITECTURE.md", "utf8"), said = new Set([...guide.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]));
const section = (title) => guide.slice(guide.indexOf(`\n## ${title}`), guide.indexOf("\n## ", guide.indexOf(`\n## ${title}`) + 4));

const folders = readdirSync("src/lib", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const named = new Set([...section("Τα συστήματα").split("\n").filter((l) => l.startsWith("|")).join("\n").matchAll(/`([^`]+)`/g)].map((m) => m[1]));
check(`every folder of src/lib has its line (${folders.length})`, folders.length > 60 && folders.every((f) => named.has(f)), list(folders.filter((f) => !named.has(f))));
check("...and no folder is named that is not there", [...named].every((f) => folders.includes(f)), list([...named].filter((f) => !folders.includes(f))));

const crons = JSON.parse(readFileSync("vercel.json", "utf8")).crons.map((c) => c.path), table = new Set([...section("Τι τρέχει μόνο του").matchAll(/^\| `(\/api\/[^`]+)`/gm)].map((m) => m[1]));
check(`every job that runs by itself is in the table (${crons.length})`, crons.length >= 15 && crons.every((c) => table.has(c)), list(crons.filter((c) => !table.has(c))));
check("...and no job is in the table that does not run", [...table].every((c) => crons.includes(c)), list([...table].filter((c) => !crons.includes(c))));

const files = (dir) => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : []; });
const source = [...files("src"), "next.config.mjs"].map((f) => readFileSync(f, "utf8")).join("\n"), env = await loadTs("src/lib/env-check.ts");
const asked = new Set([...[...source.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]), ...env.ENV_REQUIREMENTS.map((e) => e.name)]);
check(`every variable that the code asks for is named, without a value (${asked.size})`, asked.size > 60 && [...asked].every((n) => said.has(n)), list([...asked].filter((n) => !said.has(n))));
const variables = [...section("Κάθε μεταβλητή").matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map((m) => m[1]);
check("...and none is named that nothing asks for", variables.length >= 5 && variables.every((n) => asked.has(n) || source.includes(n)), list(variables.filter((n) => !asked.has(n) && !source.includes(n))));
check("no value stands beside a variable", !/[A-Z_]{6,}=\S/.test(guide) && !/\b(sk-|sk_live|whsec_|AIza)/.test(guide));
const paths = [...said].filter((s) => /^(src|scripts|docs|supabase|apps)\//.test(s));
check(`every path in it exists (${paths.length})`, paths.length > 15 && paths.every((p) => existsSync(p)), list(paths.filter((p) => !existsSync(p))));

console.log(fail ? `\nFAILURES: ${pass} passed, ${fail} failed` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(fail === 0 ? 0 : 1);
