#!/usr/bin/env node
/*
 * CAN THE IMAGE GATES SEE A PRICE THAT GREW AFTER THE PRESS, A CHANGE THAT LEFT ITS AREA, OR A LABEL THAT IS NOT THERE?
 *
 * Run: node scripts/tests/image-stage.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const MODELS = "src/lib/images/picture-models.ts";
const LAYERS = "src/lib/images/layers.ts";
const MARK = "src/lib/images/ai-mark.ts";
const PIXELS = "src/lib/images/picture-pixels.ts";
const MAKE = "src/lib/images/make-picture.ts";
const WORDS = "src/lib/images/picture-words.ts";
const CHANGE = "src/app/api/images/[id]/change/route.ts";
const PAID = "src/lib/images/paid-picture.ts";
const DOTS = "scripts/tests/image-pixels.itest.mjs";

const MUTANTS = [
  { name: "another provider may cost more than the button said", file: MODELS, from: "return ready.filter((s, i) => i === 0 || s.usd <= ready[0].usd + 1e-9);", to: "return ready;", expect: "nobody pays more than the button said" },
  { name: "8K from a small picture is quoted as one", file: MODELS, from: '(needsTwo(s) ? PICTURE_MODELS["gemini-nano-banana-3"].usd["2K"] : 0)', to: "0", expect: "8K from a small picture is two pictures" },
  { name: "a provider with no key is asked", file: MODELS, from: "s !== null && keys[model(s.model).provider]", to: "s !== null", expect: "a model is asked only when its key is set" },
  { name: "the model is let draw letters", file: WORDS, from: '    STYLE[p.style],\n    NO_WORDS,\n', to: "    STYLE[p.style],\n", expect: "it never draws letters" },
  { name: "a layer may say any colour", file: LAYERS, from: ' && COLOR.test(l.color)', to: "", expect: "not a layer" },
  { name: "a layer stands at dots and not at shares", file: LAYERS, from: "ctx.fillText(s, l.x * size.width, top + i * step)", to: "ctx.fillText(s, l.x * 400, top + i * step)", expect: "it stands in the same place at any size" },
  { name: "the label says nothing", file: MARK, from: "${SOURCE[kind]}", to: "", expect: "the reader of such labels says AI made it" },
  { name: "the label breaks the picture's own check", file: MARK, from: "u32(crc(body))", to: "u32(0)", expect: "every piece of the PNG passes its own check" },
  { name: "what came back is taken whole", gate: DOTS, file: PIXELS, from: "const a = where[i] / 255;", to: "const a = 1;", expect: "outside it not one dot is different" },
  { name: "the edge is cut hard", gate: DOTS, file: PIXELS, from: "if (soft >= 0.3) m = m.blur(soft);", to: "", expect: "the edge between them is soft" },
  { name: "green stays on the subject's edge", gate: DOTS, file: PIXELS, from: "if (green) g = Math.min(g, Math.max(r, b) + Math.round(8 * a));", to: "if (green) g = g;", expect: "no green is left on its edge" },
  { name: "an answer may name any address to fetch", file: MAKE, from: '(url.hostname === "bfl.ai" || url.hostname.endsWith(".bfl.ai"))', to: "true", expect: "a picture is fetched only from the provider's own addresses" },
  { name: "a changed picture goes without the label", file: CHANGE, from: "Buffer.from(markAiMade(result.data))", to: "result.data", expect: "both stores put the label in" },
  { name: "a picture is made before anyone asks whether it may be", file: PAID, from: "  const spend = await spendingAllowed(user, gate, p.endpoint, fingerprintRequest(p.fingerprint, p.endpoint));", to: "  const early = await p.run(new CostAccumulator()); void early;\n  const spend = await spendingAllowed(user, gate, p.endpoint, fingerprintRequest(p.fingerprint, p.endpoint));", expect: "the breaker and the ceiling are asked before" },
  { name: "a picture stays locked after a failure", file: CHANGE, from: "  } finally {\n    await releaseImage(user.id, id);\n  }", to: "  } finally {\n  }", expect: "let go whatever happens" },
];

runMutations({ name: "image-stage", gate: "scripts/tests/image-stage.test.mjs", targets: [MODELS, LAYERS, MARK, PIXELS, MAKE, WORDS, CHANGE, PAID], mutants: MUTANTS });
