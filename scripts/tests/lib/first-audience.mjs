// WHICH SWITCHES START OPEN TO EVERYBODY, read from the one place that says it (src/lib/flags/flags.ts FIRST_AUDIENCE). A walk that
// counts what a customer sees asks here: the owner opens one, and the number moves with it.
// Used by all-tools-empty-chat-edges.prodtest.mjs and design-home.prodtest.mjs.
import { readFileSync } from "node:fs";

const written = readFileSync("src/lib/flags/flags.ts", "utf8").match(/export const FIRST_AUDIENCE[^{]*\{([\s\S]*?)\n\};/)[1];
export const OPEN_FROM_THE_START = new Set([...written.matchAll(/^\s*"?([a-z0-9-]+)"?: "everyone"/gm)].map((m) => m[1]));
if (OPEN_FROM_THE_START.size < 5) throw new Error("FIRST_AUDIENCE was not read: has src/lib/flags/flags.ts changed its shape?");
/** For a walk about the switches themselves: the table as it is before anybody has pressed one, with nothing closed by the stand-in (scripts/lib/mock-supabase.mjs withTheRestClosed). */
export const AS_THEY_START = { key: "as-they-start", audience: "off" };
