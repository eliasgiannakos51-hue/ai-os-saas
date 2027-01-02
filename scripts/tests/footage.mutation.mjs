#!/usr/bin/env node
/*
 * CAN THE GATE OF VIDEO AND FILMS SEE A CLIP CHARGED TWICE, A SCENE CHANGED THAT NOBODY CHOSE, OR A REAL FACE SET MOVING?
 *
 * Run: node scripts/tests/footage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const PLAN = "src/lib/footage/plan.ts";
const MODELS = "src/lib/footage/clip-models.ts";
const WORDS = "src/lib/footage/words.ts";
const MARK = "src/lib/footage/ai-video-mark.ts";
const MAKE = "src/lib/footage/make.ts";
const WRITE = "src/lib/footage/write.ts";
const SHOOT = "src/app/api/footage/[id]/shoot/route.ts";
const HOOK = "src/app/api/webhooks/footage/route.ts";

const PAPER = "src/app/api/footage/[id]/pdf/route.ts", SCRIPT = "src/lib/footage/script-pdf.ts";

const MUTANTS = [
  { name: "any path may be one of the person's photos", file: PLAN, from: 'typeof p === "string" && p.length < 300 && mayHold(p)', to: 'typeof p === "string" && p.length < 300', expect: "a photo that is not the person's own is not in it" },
  { name: "the scenes come to another length", file: PLAN, from: "base + (i < total - base * n ? 1 : 0)", to: "base", expect: "add up to what was asked for" },
  { name: "words on the picture cost a new one", file: PLAN, from: "? { words: str(e.words, 120) } : {}),", to: "? { words: str(e.words, 120), rev: scene.rev + 1 } : {}),", expect: "words on the picture are free" },
  { name: "a change to one scene changes another", file: PLAN, from: "if (!said || (only && was.id !== only)) return was;", to: "if (!said) return was;", expect: "no other changes, whatever comes back" },
  { name: "an old picture is shown for a changed scene", file: PLAN, from: "t.scene === target.id && t.rev === target.rev", to: "t.scene === target.id", expect: "a picture made for what it said before" },
  { name: "a clip of another length is taken for this one's", file: PLAN, from: "(target.seconds === undefined || t.seconds === target.seconds)", to: "true", expect: "a clip that runs for other seconds" },
  { name: "the 4K price is the 2K one", file: MODELS, from: '"2K": 0.28, "4K": 0.41', to: '"2K": 0.28, "4K": 0.28', expect: "the provider's list price" },
  { name: "what is offered instead costs as much", file: MODELS, from: "x.usd < now - 1e-9", to: "x.usd <= now", expect: "what is offered instead always costs less" },
  { name: "real people may be written", file: WORDS, from: "real people (living or dead, famous or private), ", to: "", expect: "no real people, politicians" },
  { name: "the label says nothing", file: MARK, from: 'aiLabel("made")', to: '"".padEnd(40)', expect: "it says AI made it" },
  { name: "charged before it is kept", file: MAKE, from: '  if (!(await take(row.id, ["storing"], { status: "ready", path, provider_url: null, finished_at: new Date().toISOString() }))) return;\n', to: "", expect: "ready first and charged after" },
  { name: "two can keep one clip", file: MAKE, from: 'const mine = await take(row.id, ["working"], { status: "storing" });', to: "const mine = row;", expect: "a clip is taken by one alone" },
  { name: "a film spends past what was approved", file: MAKE, from: "    if (r.credits > room) return;\n", to: "", expect: "a film spends no more than was approved" },
  { name: "a failed clip keeps its hold", file: MAKE, from: "if (await end(row.id, status, why)) await releaseReservation(row.user_id, row.reservation_id ?? \"\");", to: "await end(row.id, status, why);", expect: "gives its credits back" },
  { name: "a photo nobody looked at is set moving", file: WRITE, from: "(seen[i]?.person === false ? [] : [i])", to: "(seen[i]?.person === true ? [i] : [])", expect: "a photo with somebody in it" },
  { name: "a price that grew is taken anyway", file: SHOOT, from: 'if (typeof body?.credits === "number" && price > body.credits) return', to: 'if (false) return', expect: "a price that grew since the press" },
  { name: "a clip without the approved picture", file: SHOOT, from: 'if (what === "clip" && !now.picture) return', to: 'if (false) return', expect: "no clip without the picture" },
  { name: "anybody may say a clip is ready", file: HOOK, from: 'if (!UUID.test(id) || !isTheirCall(id, request.headers.get("x-webhook-secret")))', to: "if (!UUID.test(id))", expect: "a call that is not the provider's does nothing" },
  { name: "what was added is not told apart on paper", file: SCRIPT, from: "l.own || l.kind === \"scene\" ?", to: "true ?", expect: "the script on paper" },
  { name: "anybody's script on paper", file: PAPER, from: '.eq("user_id", user.id).eq("kind", "film")', to: '.eq("kind", "film")', expect: "for its owner, behind the switch" },
  { name: "the paper does not say AI", file: PAPER, from: '      footerNote: t("scriptMadeWith"),\n', to: "", expect: "for its owner, behind the switch" },
];

runMutations({ name: "footage", gate: "scripts/tests/footage.test.mjs", targets: [PLAN, MODELS, WORDS, MARK, MAKE, WRITE, SHOOT, HOOK, PAPER, SCRIPT], mutants: MUTANTS });
