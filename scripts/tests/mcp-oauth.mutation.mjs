#!/usr/bin/env node
/*
 * CAN mcp-oauth.test.mjs SEE A SIGN-IN THAT SENDS THE PERSON TO SOMEBODY ELSE'S DOOR?
 *
 * Run: node scripts/tests/mcp-oauth.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const O = "src/lib/mcp/oauth.ts";
const P = "src/lib/mcp/pending.ts";

const MUTANTS = [
  { name: "metadata of any issuer will do", file: O, from: '!meta || typeof meta.issuer !== "string" || bare(meta.issuer) !== bare(issuer)', to: '!meta || typeof meta.issuer !== "string"', expect: "metadata of another issuer is nobody's" },
  { name: "an address the app gives is not checked", file: O, from: "return parsed.ok ? parsed.url.toString() : null;\n}\n\nconst bare", to: "return v;\n}\n\nconst bare", expect: "a door inside a network, or without https, is no door" },
  { name: "a sign-in without PKCE is taken", file: O, from: '  if (!Array.isArray(methods) || !methods.includes("S256")) return null;\n', to: "", expect: "without proof of who asked" },
  { name: "access is asked for whatever the app names", file: O, from: "named && new URL(named).origin === url.origin ?", to: "named ?", expect: "access is asked for THIS app" },
  { name: "the proof itself goes in the address", file: O, from: 'p.set("code_challenge", o.challenge);', to: 'p.set("code_challenge", o.state);', expect: "the address carries the proof's print" },
  { name: "the old refresh token is thrown away", file: O, from: "refreshToken: next.refreshToken ?? keep.refreshToken", to: "refreshToken: next.refreshToken", expect: "keeps the old one" },
];

runMutations({ name: "mcp-oauth", gate: "scripts/tests/mcp-oauth.test.mjs", targets: [O, P], mutants: MUTANTS });
