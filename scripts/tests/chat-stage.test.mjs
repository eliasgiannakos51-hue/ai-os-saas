/*
 * THE CHAT AS IT WAS ASKED FOR: drawings and cards in an answer, «Κράτα το», a photo without its
 * place, dictation while you speak, «Διάβασέ το» (docs/QUEUE.md CD1 and CG1; the switch "chat-stage").
 *
 * Run: node scripts/tests/chat-stage.test.mjs
 *
 * The rules are run, not read: every function here is the shipped one. What only a browser can
 * show (the microphone, the picture written again, the lines of a drawing) is in
 * scripts/tests/chat-stage.prodtest.mjs. Each clause is held by chat-stage.mutation.mjs.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
/** Code only: a comment that says the right thing is not the right thing. */
const code = (p) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

console.log("== 1. a drawing is read, cut to size, or refused whole ==");
const B = await loadTs("src/lib/chat/answer-blocks.ts");
const J = (o) => JSON.stringify(o);
const flow = { kind: "flow", title: "Παραγγελία", nodes: [{ id: "a", text: "Έρχεται" }, { id: "b", text: "Έχει απόθεμα;" }, { id: "c", text: "Φεύγει" }, { id: "d", text: "Παραγγέλνω" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c", label: "ναι" }, { from: "b", to: "d", label: "όχι" }, { from: "d", to: "b" }] };
const recipe = { kind: "recipe", title: "Τηγανίτες", servings: 4, minutes: "20", ingredients: [{ amount: 200, unit: "γρ.", name: "αλεύρι" }, { amount: "1,5", unit: "φλ.", name: "γάλα" }, { name: "αλάτι" }], steps: ["Ανακάτεψε", { text: "Ψήσε" }] };
const quiz = { kind: "quiz", title: "Ιστορία", questions: [{ q: "Πότε;", options: ["1821", "1912"], answer: 0, why: "Τότε άρχισε." }, { q: "Χωρίς σωστή", options: ["α", "β"], answer: 7 }] };
const compare = { kind: "compare", title: "Δύο δάνεια", columns: ["Α", "Β"], rows: [{ label: "Επιτόκιο", values: ["3%"] }, { label: "", values: ["x", "y"] }] };
ok("a flow keeps its boxes and its lines", B.parseAnswerBlock(J(flow))?.edges.length === 4);
ok("a line to a box that is not there is left out", B.parseAnswerBlock({ ...flow, edges: [...flow.edges, { from: "a", to: "nowhere" }] }).edges.length === 4);
ok("a comma too many does not lose the drawing", B.parseAnswerBlock('{"kind":"steps","title":"Α","steps":["ένα","δύο",],}')?.steps.length === 2);
ok("a kind nobody draws, no title, half a JSON and nothing at all are refused", [{ ...flow, kind: "iframe" }, { ...flow, title: " " }, J(flow).slice(0, 80), null, 7, [], { kind: "flow", title: "x" }].every((x) => B.parseAnswerBlock(x) === null));
ok("what is too long for a phone is cut, and what is too many is left out", (() => { const b = B.parseAnswerBlock({ kind: "timeline", title: "τ".repeat(500), events: Array.from({ length: 90 }, () => ({ when: "1".repeat(300), what: "λέξη ".repeat(200) })) }); return b.title.length <= 120 && b.events.length === 16 && b.events[0].when.length <= 40 && b.events[0].what.length <= 160; })());
ok("a tree stops at five levels and thirty people, whatever comes", (() => { const deep = (n) => ({ text: `ν${n}`, children: n > 0 ? [deep(n - 1), deep(n - 1)] : [] }), b = B.parseAnswerBlock({ kind: "tree", title: "Δέντρο", root: deep(9) }); let count = 0, far = 0; const walk = (x, d) => { count++; far = Math.max(far, d); x.children.forEach((c) => walk(c, d + 1)); }; walk(b.root, 0); return count <= 30 && far <= 4; })());
ok("a comparison has a value under every column, a dash where there was none", (() => { const b = B.parseAnswerBlock(compare); return b.rows.length === 1 && b.rows[0].values.join() === "3%,—"; })());
ok("a question whose answer is not one of its options is not asked", B.parseAnswerBlock(quiz).questions.length === 1);
ok("amounts are numbers, also written with a comma, and «λίγο αλάτι» has none", (() => { const b = B.parseAnswerBlock(recipe); return b.ingredients.map((i) => i.amount).join() === "200,1.5," && b.minutes === 20 && b.steps.length === 2; })());
ok("another number of people is worked out here: 200 for 4 is 350 for 7, a third of a cup is not ten digits", B.amountFor(200, 4, 7) === 350 && B.amountFor(1.5, 4, 6) === 2.25 && B.amountFor(1, 3, 1) === 0.25 && B.amountFor(0.1, 4, 4) === 0.1, [B.amountFor(1, 3, 1), B.amountFor(0.1, 4, 4)]);

console.log("\n== 2. the same thing in words ==");
const fence = (o) => `Να πώς γίνεται.\n\n\`\`\`ionexa\n${J(o)}\n\`\`\`\n\nΠες μου αν θες κάτι άλλο.`;
ok("a copy and the voice get words, never the JSON", (() => { const t = B.answerAsText(fence(flow)); return /Έχει απόθεμα; → ναι: Φεύγει/.test(t) && !/[{}]|ionexa/.test(t) && /Να πώς γίνεται/.test(t) && /κάτι άλλο/.test(t); })(), B.answerAsText(fence(flow)));
ok("one cut off in the middle, or that cannot be read, leaves no trace of itself", !/[{"]/.test(B.answerAsText(`Ορίστε:\n\n\`\`\`ionexa\n{"kind":"flow","ti`)) && B.answerAsText("α\n```ionexa\nxx\n```\nβ").replace(/\s/g, "") === "αβ");
ok("code in an answer stays code", B.answerAsText("```js\nlet a = {};\n```") === "```js\nlet a = {};\n```");
ok("a quiz in words does not give its answers away", !/Τότε άρχισε/.test(B.blockAsText(B.parseAnswerBlock(quiz))));
ok("the model is told every kind that is drawn, and to draw only when it helps", B.BLOCK_KINDS.every((k) => B.ANSWER_BLOCKS_INSTRUCTION.includes(`"kind":"${k}"`)) && /Απλή ερώτηση, απλή απάντηση/.test(B.ANSWER_BLOCKS_INSTRUCTION));
ok("and every example it is given is one it would draw", [...B.ANSWER_BLOCKS_INSTRUCTION.matchAll(/\{"kind":"(?:flow|timeline|tree|recipe)".*?\}(?=\s|$|\()/gm)].length >= 3);

console.log("\n== 3. where the boxes go ==");
const F = await loadTs("src/lib/chat/flow-layout.ts");
ok("each box under what leads to it, and a way back does not move anything", J(F.rowsOf(["a", "b", "c", "d"], flow.edges)) === J([["a"], ["b"], ["c", "d"]]), F.rowsOf(["a", "b", "c", "d"], flow.edges));
ok("two people who only answer each other still start at the top, beside what starts there", J(F.rowsOf(["r", "s", "x", "y"], [{ from: "r", to: "s" }, { from: "x", to: "y" }, { from: "y", to: "x" }])) === J([["r", "x"], ["s", "y"]]));
ok("a box that two roads lead to stands after the longer one", J(F.rowsOf(["a", "b", "c", "d"], [{ from: "a", to: "d" }, { from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }])) === J([["a"], ["b"], ["c"], ["d"]]));
ok("a circle with no beginning still has one, and every box is drawn once", (() => { const r = F.rowsOf(["x", "y", "z"], [{ from: "x", to: "y" }, { from: "y", to: "z" }, { from: "z", to: "x" }]); return r.flat().sort().join() === "x,y,z" && r[0][0] === "x"; })());
ok("children stand under their own parent, so lines do not cross", J(F.rowsOf(["r", "p", "q", "q1", "p1"], [{ from: "r", to: "p" }, { from: "r", to: "q" }, { from: "q", to: "q1" }, { from: "p", to: "p1" }])[2]) === J(["p1", "q1"]));

console.log("\n== 4. «Κράτα το» ==");
const K = await loadTs("src/lib/chat/keep-block.ts"), words = JSON.parse(readFileSync("messages/el.json", "utf8")).dashboard.chat.keep.words;
const kept = (o) => ({ block: B.parseAnswerBlock(o) });
ok("a recipe kept as a sheet follows its servings: one cell changes and the amounts with it", (() => { const s = K.keepAsSheet(kept(recipe), words); return s.B2 === "4" && s.A4 === "αλεύρι" && s.B4 === "=ROUND(200*$B$2/4,2)" && s.C4 === "γρ." && s.B6 === undefined && s.A8 === "1. Ανακάτεψε"; })(), K.keepAsSheet(kept(recipe), words));
ok("words that begin like a sum are written as words", K.keepAsSheet(kept({ ...compare, rows: [{ label: "=1+1", values: ["=HYPERLINK(1)", "β"] }] }), words).A3 === "'=1+1");
ok("a comparison kept as slides has one for each choice, after the first", (() => { const d = K.keepAsDeck(kept(compare), words, "el"); return d.slides.length === 3 && d.slides[0].layout === "title" && d.slides[1].title === "Α" && d.slides[1].bullets[0] === "Επιτόκιο: 3%"; })());
ok("many lines go over many slides, six to each and twenty slides at most", (() => { const d = K.keepAsDeck(kept({ kind: "steps", title: "Πολλά", steps: Array.from({ length: 16 }, (_, i) => `βήμα ${i}`) }), words, "el"); return d.slides.length === 4 && d.slides.slice(1).every((s) => s.bullets.length <= 6) && / \(1\/3\)$/.test(d.slides[1].title); })());
ok("a quiz kept as a document has its answers at the end, in their order", (() => { const d = K.keepAsDocument(kept(quiz), words), text = d.map((b) => (b.runs ?? []).map((r) => r.text).join("")); return text.indexOf(words.answer) > text.indexOf("1912") && text.at(-1) === "1821. Τότε άρχισε."; })());
const chart = { kind: "bar", title: "Πωλήσεις", points: [{ label: "Αθήνα", value: 16 }, { label: "Πάτρα", value: 4 }], gathered: false, source: { dataId: "d", file: "πωλήσεις.csv", x: "Πόλη", y: "Ποσό", aggregation: "sum", rows: 20 } };
ok("a chart is kept with its own numbers: drawn on a slide, and as numbers in a sheet", (() => { const d = K.keepAsDeck({ chart }, words, "el"), s = K.keepAsSheet({ chart }, words); return d.slides[1].layout === "chart" && d.slides[1].chart.points[0].value === 16 && s.A3 === "Αθήνα" && s.B3 === "16"; })());
{
  const route = code("src/app/api/chat/keep/route.ts");
  ok("what is kept is read again on the server as the screen read it, and is stored for its owner alone", /parseAnswerBlock\(body\?\.block\)/.test(route) && /readAnswerChart\(body\?\.chart\)/.test(route) && (route.match(/user_id: user\.id/g) ?? []).length === 3);
  ok("behind the switch, bounded, and nothing is asked of a model or charged", /isFeatureOn\("chat-stage", user\)/.test(route) && /checkRateLimit\(\{ scope: "chat_keep"/.test(route) && /text\.length <= 60_000/.test(route) && !/runCompletion|reserveCredits|anthropic/i.test(route));
}

console.log("\n== 5. a photograph, without its place ==");
const P = await loadTs("src/lib/chat/prepare-photo.ts"), A = await loadTs("src/lib/chat/attach-admit.ts");
ok("it is never made bigger, and a large one fits whole", J(P.photoSize(4032, 3024)) === J({ width: 2048, height: 1536 }) && J(P.photoSize(300, 200)) === J({ width: 300, height: 200 }) && P.photoSize(20000, 3).height === 1);
ok("its name says what it became", P.photoName("IMG_0042.HEIC", "image/jpeg") === "IMG_0042.jpg" && P.photoName("οθόνη.png", "image/png") === "οθόνη.png" && P.photoName(".heic", "image/jpeg") === "photo.jpg");
ok("any picture is a photo, by its type or its ending, and a drawing with code in it is not", P.isPhoto({ type: "image/heic", name: "a" }) && P.isPhoto({ type: "", name: "IMG.HEIC" }) && !P.isPhoto({ type: "image/svg+xml", name: "a.svg" }) && !P.isPhoto({ type: "", name: "a.exe" }));
const file = (name, type, size = 10) => ({ name, type, size }), none = { pdfs: 0, images: 0, data: 0 };
ok("with the switch a large photo, a HEIC, a Word and a text file are taken; a program never is", (() => { const r = A.admitFiles([file("a.jpg", "image/jpeg", 9e6), file("b.heic", "image/heic"), file("γ.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"), file("δ.md", ""), file("ε.exe", "application/x-msdownload")], none, true); return r.taken.map((t) => t.kind).join() === "image,image,pdf,pdf" && r.refused.length === 1 && r.refused[0].why === "type"; })());
ok("without it nothing changed: five megabytes, JPG and PNG, PDF", (() => { const r = A.admitFiles([file("a.jpg", "image/jpeg", 9e6), file("b.heic", "image/heic"), file("γ.docx", "")], none); return r.taken.length === 0 && r.refused.map((x) => x.why).join() === "imageTooLarge,type,type"; })());
{
  const tray = code("src/components/chat/chat-attachments.tsx"), prepare = code("src/lib/chat/prepare-photo.ts");
  ok("what goes up is the one written again here, never the phone's own file", /file: made\.file, clean: true/.test(tray) && /toBlob\(/.test(prepare) && !/return \{ ok: true, file \}/.test(prepare));
  ok("and until it is ready the message waits", /kind === "data" \|\| all \? "reading"/.test(tray));
}

console.log("\n== 6. written while it is said ==");
const D = await loadTs("src/lib/voice/dictation.ts");
const P1 = D.PIECE;
ok("a piece ends at a breath, never before somebody spoke, and always in the end", D.pieceEnds({ lastedMs: 3000, spokeMs: 2000, quietMs: P1.pauseMs }) && !D.pieceEnds({ lastedMs: 3000, spokeMs: 2000, quietMs: P1.pauseMs - 50 }) && !D.pieceEnds({ lastedMs: 6000, spokeMs: 100, quietMs: 5900 }) && D.pieceEnds({ lastedMs: P1.maxMs, spokeMs: 0, quietMs: 0 }));
ok("somebody who does not stop is cut at a small gap after nine seconds", D.pieceEnds({ lastedMs: 9500, spokeMs: 9000, quietMs: P1.gapMs }) && !D.pieceEnds({ lastedMs: 8000, spokeMs: 7900, quietMs: P1.gapMs }));
ok("a fan is not a voice, and a voice in a quiet room is", (() => { let room = 0.01; for (let i = 0; i < 4000; i++) room = D.learnRoom(room, 0.02); return !D.isVoice(0.022, room) && D.isVoice(0.06, room) && D.isVoice(0.02, 0.003); })());
ok("a breath in the middle of a sentence leaves no full stop behind it", D.joinHeard("Θέλω μια προσφορά.", "για τον Νίκο.") === "Θέλω μια προσφορά για τον Νίκο." && D.joinHeard("Τέλος.", "Άλλο θέμα.") === "Τέλος. Άλλο θέμα.");
ok("what was typed is never changed: three dots, a new line, a name in small letters", D.joinHeard("περίμενε...", "ναι") === "περίμενε... ναι" && D.joinHeard("α\n", "Β") === "α\nΒ" && D.joinHeard("", "Γεια") === "Γεια" && D.joinHeard("γεια", "  ") === "γεια");
ok("Chinese and Japanese are joined with no space, Arabic with one, and a script with no capitals keeps its full stops", D.joinHeard("你好。", "谢谢。") === "你好。谢谢。" && D.joinHeard("こんにちは。", "お願いします。") === "こんにちは。お願いします。" && D.joinHeard("مرحبا.", "كيف حالك؟") === "مرحبا. كيف حالك؟");
ok("a minute of talking costs what a minute costs, however small it is cut", (() => {
  const per = D.secondsPerCredit();
  for (const size of [1, 3, 4, 7, 15]) { let used = 1234, credits = 0; for (let s = 0; s < 600; s += size) { credits += D.creditsPassed(used, used + size, per); used += size; } const due = (used - 1234) / per; if (Math.abs(credits - due) > 1) return false; }
  return per > 10;
})(), D.secondsPerCredit());
ok("nobody is charged twice for the same second, and never below nothing", D.creditsPassed(100, 100, 30) === 0 && D.creditsPassed(-5, 10, 30) === 0 && D.creditsPassed(29, 31, 30) === 1);
{
  const route = code("src/app/api/voice/transcribe/route.ts"), hook = code("src/components/voice/use-dictation.ts"), box = code("src/components/chat/chat-composer.tsx"), button = code("src/components/voice/voice-dictation.tsx");
  ok("a piece is charged by the month's own count, and only where the switch is on", /searchParams\.get\("piece"\) === "1" && \(await isFeatureOn\("chat-stage", user\)\)/.test(route) && /creditsPassed\(consumed\.usedSeconds - seconds, consumed\.usedSeconds, perCredit\)/.test(route));
  ok("an empty account is refused before anything is asked of the provider", /piece && passed === 0\) \{[\s\S]{0,200}hasEnoughCredits\(user\.id, 1, plan\)/.test(route) && route.indexOf("hasEnoughCredits(user.id, 1, plan)") < route.indexOf("await transcribeAudio("));
  ok("the microphone closes when the page goes, when nobody speaks, and after ten minutes", /gone\.current = true; stop\(\);/.test(hook) && /now - began >= PIECE\.maxTotalMs \|\| now - heardAt >= PIECE\.nobodyMs/.test(hook));
  ok("it never sends: the field's own button does, and it waits for the last words", !/requestSubmit|onSend/.test(button + hook) && /await voice\.current\.finish\(\)/.test(box));
}

console.log("\n== 7. the model that writes it ==");
{
  const prices = code("src/lib/voice/voice-pricing.ts"), call = code("src/lib/voice/voice-providers.ts");
  ok("the one OpenAI removes in February is only asked when the new one is refused", /transcribe: "gpt-transcribe"/.test(prices) && /if \(!params\.diarize && \(response\.status === 400 \|\| response\.status === 404\)\)/.test(call) && /model = VOICE_MODELS\.transcribeOld/.test(call));
  ok("each is asked in its own way: a list of languages and json, or one and verbose_json", /form\.append\("response_format", "json"\);\s*if \(params\.languageHint\) form\.append\("languages\[\]"/.test(call) && /form\.append\("response_format", "verbose_json"\);\s*if \(params\.languageHint\) form\.append\("language",/.test(call));
  const V = await loadTs("src/lib/voice/voice-pricing.ts");
  ok("a large recording said to be a second long is charged by its size, and raw sound is not", V.secondsInBytes({ size: 960_000, type: "audio/webm;codecs=opus" }) === 30 && V.secondsInBytes({ size: 960_000, type: "audio/wav" }) === 0);
  ok("the cost is that of the model that answered", /transcribeCostUsd\(seconds, rate\)/.test(call) && V.transcribeCostUsd(60) < V.transcribeCostUsd(60, V.VOICE_RATES_USD.transcribeOldPerMinute));
}

console.log("\n== 8. «Διάβασέ το» ==");
const R = await loadTs("src/lib/voice/reading.ts");
ok("the first part is short so the voice starts soon, and nothing is lost between the parts", (() => { const text = Array.from({ length: 40 }, (_, i) => `Αυτή είναι η πρόταση με αριθμό ${i} και λέει κάτι.`).join(" "), p = R.readingParts(text); return p[0].length <= R.FIRST_PART && p.slice(1).every((x) => x.length <= R.PART) && p.join(" ") === text; })());
ok("no star, no table line and no address is ever said", !/[*|#]|https?:/.test(R.readingParts("# Τίτλος\n\n**Έντονο** και [σύνδεσμος](https://a.b)\n\n| α | β |\n|---|---|\n| 1 | 2 |").join(" ")));
{
  const aloud = code("src/components/voice/read-aloud.tsx"), row = code("src/components/chat/answer-actions.tsx"), page = code("src/components/chat/chat-workspace.tsx");
  ok("one voice at a time, and a second press stops it", /hush\?\.\(\);/.test(aloud) && /if \(voice\.state !== "off"\) \{ voice\.stop\(\)/.test(aloud));
  ok("its price is on the button, and it reads the words and not the drawing", /t\("reading\.price", \{ credits \}\)/.test(aloud) && /<ReadAloud text=\{answerAsText\(text\)\}/.test(row) && /<CopyButton text=\{answerAsText\(text\)\}/.test(row));
  ok("the old line under the answer is there only without the switch", /\{!stage && <div className="mt-1">/.test(page) && /aloud=\{stage\}/.test(page));
}

console.log("\n== 9. one switch ==");
{
  const page = code("src/app/dashboard/chat/page.tsx"), route = code("src/app/api/chat/route.ts");
  ok("the switch of the Chat brings files and charts with it, on the page and on the server", /attachments=\{stage \|\|/.test(page) && /const attachmentsOn = chatStageOn \|\|/.test(route) && /const chatChartsOn = chatStageOn \|\|/.test(route));
  ok("the drawings are told to the model only with it, in the part that is the same for everybody, and never to an answer that is spoken", /buildSystemPrompt\(personaName\)\) \+\s*\(chatStageOn && !assistantVoice \? ANSWER_BLOCKS_INSTRUCTION : ""\)/.test(route));
  ok("a drawing already in a conversation is drawn whatever the switch says", /drawingIn\(children\) \?\?/.test(code("src/components/chat/message-content.tsx")));
}

process.exit(end() > 0 ? 1 : 0);
