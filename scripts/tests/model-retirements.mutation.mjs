#!/usr/bin/env node
/*
 * CAN THE GATE SEE THIS APP ASK FOR A MODEL THAT WAS TURNED OFF?
 *
 * Run: node scripts/tests/model-retirements.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const LIST = "src/lib/ai/model-retirements.ts";
const DEPTH = "src/lib/agents/agent-depth.ts";
const CATALOG = "src/lib/ai/providers/catalog.ts";
const TABLE = "src/lib/ai/routing/model-table.json";
const FAILOVER = "src/lib/ai/providers/failover.ts";
const COMPLETE = "src/lib/ai/providers/complete.ts";
const OPENAI = "src/lib/ai/providers/adapters/openai.ts";
const GROQ = "src/lib/ai/providers/adapters/groq.ts";
const VOICE = "src/lib/voice/voice-providers.ts";
const LIVE = "src/lib/voice/live-provider.ts";
const GOOGLE = "src/lib/ai/providers/adapters/google.ts";

const MUTANTS = [
  { name: "the deepest agent asks for one that closes", file: DEPTH, from: '  deep: {\n    model: "claude-opus-4-6",', to: '  deep: {\n    model: "claude-opus-4-5",', expect: "none of them is asked for" },
  { name: "one that is gone is a row again", file: CATALOG, from: '    id: "openai/gpt-6-sol",', to: '    id: "openai/gpt-5",', expect: "none is a row that the router may choose" },
  { name: "a meeting is not written down at all", file: VOICE, from: "const plain = await transcribeAudio({ ...params, diarize: false });", to: "const plain = { ok: false } as never as TranscribeResult;", expect: "have something after it" },
  { name: "a live call does not open", file: LIVE, from: "      response = await ask(LIVE_TRANSCRIBE_NEXT);\n", to: "", expect: "have something after it" },
  { name: "the table names one nobody has", file: TABLE, from: '"fallback": "openai/gpt-6.1-terra"', to: '"fallback": "openai/gpt-7"', expect: "every model of the router's table is in the catalog" },
  { name: "the owner is told on the day itself", file: LIST, from: "NOTICE_DAYS = 60", to: "NOTICE_DAYS = 0", expect: "the owner is told sixty days ahead" },
  { name: "the owner is always told", file: LIST, from: "|| at(r.notBefore) - now.getTime() > NOTICE_DAYS * DAY", to: "", expect: "the owner is told sixty days ahead, and not before" },
  { name: "a person gets the error instead of the next model", file: FAILOVER, from: '  if (status === 404) return { outcome: "bad_request", failover: true, status };\n', to: "", expect: "a model that is gone is written to the log by name, and the next one answers" },
  { name: "nobody hears that it is gone", file: COMPLETE, from: "if (classified.status === 404) logApiError(", to: "if (false) logApiError(", expect: "a model that is gone is written to the log by name" },
  { name: "GPT-6 thinks beside a tool", file: OPENAI, from: 'request.tools?.length ? "none" : "low"', to: '"low"', expect: "GPT-6 not at all beside a tool" },
  { name: "gpt-oss thinks as much as it likes", file: GROQ, from: '  body.reasoning_effort = "low";\n', to: "", expect: "told to think little" },
  { name: "what Gemini thought is given away", file: GOOGLE, from: " + (raw.usageMetadata?.thoughtsTokenCount ?? 0)", to: "", expect: "what Gemini thought is counted" },
];

runMutations({ name: "model-retirements", gate: "scripts/tests/model-retirements.test.mjs", targets: [LIST, DEPTH, CATALOG, TABLE, FAILOVER, COMPLETE, OPENAI, GROQ, GOOGLE, VOICE, LIVE], mutants: MUTANTS });
