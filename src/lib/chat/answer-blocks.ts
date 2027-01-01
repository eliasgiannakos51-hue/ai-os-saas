import { truncate } from "@/lib/text/truncate";

/**
 * DRAWINGS AND CARDS INSIDE AN ANSWER (the owner's «30. CHAT: ΓΡΑΦΗΜΑΤΑ, ΔΙΑΓΡΑΜΜΑΤΑ ΚΑΙ ΚΑΡΤΕΣ
 * ΜΕΣΑ ΣΤΗΝ ΑΠΑΝΤΗΣΗ», parts 2, 3 and 5; docs/QUEUE.md CG1; the switch "chat-stage").
 *
 * The model writes what it means, as a small JSON inside a fence named `ionexa`, in the place of
 * the answer where it belongs; what it looks like is decided here and in
 * components/chat/answer-block.tsx. So it can choose a flow chart and its words, and never a
 * colour, a size or a line of markup. Nothing here is a measured number: those are the charts of
 * lib/chat/answer-chart.ts, which are computed from the person's own file.
 *
 * The block is part of the stored text, so a reload, the next question and a copy all have it.
 * answerAsText() is its twin in words, for what cannot draw: the clipboard and the voice.
 *
 * Pure, and bounded: whatever comes back is cut to what fits a phone, or refused whole.
 */
export const BLOCK_FENCE = "ionexa";

export type FlowBlock = { kind: "flow"; title: string; nodes: { id: string; text: string }[]; edges: { from: string; to: string; label: string }[] };
export type TimelineBlock = { kind: "timeline"; title: string; events: { when: string; what: string; note: string }[] };
export type TreeNode = { text: string; note: string; children: TreeNode[] };
export type TreeBlock = { kind: "tree"; title: string; root: TreeNode };
export type CompareBlock = { kind: "compare"; title: string; columns: string[]; rows: { label: string; values: string[] }[] };
export type StepsBlock = { kind: "steps"; title: string; steps: { title: string; text: string }[] };
export type RecipeBlock = { kind: "recipe"; title: string; servings: number; minutes: number | null; ingredients: { amount: number | null; unit: string; name: string }[]; steps: string[] };
export type QuizBlock = { kind: "quiz"; title: string; questions: { q: string; options: string[]; answer: number; why: string }[] };
export type AnswerBlock = FlowBlock | TimelineBlock | TreeBlock | CompareBlock | StepsBlock | RecipeBlock | QuizBlock;
export type BlockKind = AnswerBlock["kind"];
export const BLOCK_KINDS: readonly BlockKind[] = ["flow", "timeline", "tree", "compare", "steps", "recipe", "quiz"];

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** One line of words, cut at a word. Markdown's stars are not words here. */
function line(v: unknown, max: number): string {
  const s = (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
  return truncate(s, max);
}
const number = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+(?:[.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(",", ".")) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

function tree(raw: unknown, depth: number, left: { n: number }): TreeNode | null {
  const o = obj(raw) ?? (typeof raw === "string" ? { text: raw } : null), text = o ? line(o.text ?? o.name, 80) : "";
  if (!text || left.n <= 0) return null;
  left.n -= 1;
  return { text, note: line(o!.note, 80), children: depth >= 4 ? [] : list(o!.children).slice(0, 8).map((c) => tree(c, depth + 1, left)).filter((c): c is TreeNode => c !== null) };
}

const READ: Record<BlockKind, (o: Raw, title: string) => AnswerBlock | null> = {
  flow: (o, title) => {
    const nodes: FlowBlock["nodes"] = [], seen = new Set<string>();
    for (const raw of list(o.nodes).slice(0, 14)) {
      const n = obj(raw), id = n ? line(n.id, 40) : "", text = n ? line(n.text, 90) : "";
      if (id && text && !seen.has(id)) { seen.add(id); nodes.push({ id, text }); }
    }
    const edges = list(o.edges).slice(0, 24).map(obj).filter((e): e is Raw => e !== null)
      .map((e) => ({ from: line(e.from, 40), to: line(e.to, 40), label: line(e.label, 24) }))
      .filter((e, i, all) => seen.has(e.from) && seen.has(e.to) && e.from !== e.to && all.findIndex((x) => x.from === e.from && x.to === e.to) === i);
    return nodes.length >= 2 && edges.length >= 1 ? { kind: "flow", title, nodes, edges } : null;
  },
  timeline: (o, title) => {
    const events = list(o.events).slice(0, 16).map(obj).map((e) => ({ when: line(e?.when, 40), what: line(e?.what, 160), note: line(e?.note, 200) })).filter((e) => e.when && e.what);
    return events.length >= 2 ? { kind: "timeline", title, events } : null;
  },
  tree: (o, title) => {
    const root = tree(o.root, 0, { n: 30 });
    return root && root.children.length > 0 ? { kind: "tree", title, root } : null;
  },
  compare: (o, title) => {
    const columns = list(o.columns).slice(0, 4).map((c) => line(c, 60)).filter(Boolean);
    const rows = list(o.rows).slice(0, 14).map(obj).map((r) => ({ label: line(r?.label, 60), values: columns.map((_, i) => line(list(r?.values)[i], 180) || "—") })).filter((r) => r.label);
    return columns.length >= 2 && rows.length >= 1 ? { kind: "compare", title, columns, rows } : null;
  },
  steps: (o, title) => {
    const steps = list(o.steps).slice(0, 16).map((s) => { const x = obj(s); return x ? { title: line(x.title ?? x.text, 120), text: x.title ? line(x.text, 400) : "" } : { title: line(s, 400), text: "" }; }).filter((s) => s.title);
    return steps.length >= 2 ? { kind: "steps", title, steps } : null;
  },
  recipe: (o, title) => {
    const ingredients = list(o.ingredients).slice(0, 30).map(obj).map((i) => ({ amount: number(i?.amount, 0.01, 100_000), unit: line(i?.unit, 20), name: line(i?.name, 80) })).filter((i) => i.name);
    const steps = list(o.steps).slice(0, 20).map((s) => line(obj(s)?.text ?? s, 500)).filter(Boolean);
    return ingredients.length >= 1 && steps.length >= 1 ? { kind: "recipe", title, servings: Math.round(number(o.servings, 1, 50) ?? 4), minutes: number(o.minutes, 1, 3000), ingredients, steps } : null;
  },
  quiz: (o, title) => {
    const questions = list(o.questions).slice(0, 12).map(obj).map((q) => {
      const options = list(q?.options).slice(0, 5).map((x) => line(x, 160)).filter(Boolean), answer = number(q?.answer, 0, options.length - 1);
      return { q: line(q?.q ?? q?.question, 300), options, answer: answer === null ? -1 : Math.round(answer), why: line(q?.why, 400) };
    }).filter((q) => q.q && q.options.length >= 2 && q.answer >= 0);
    return questions.length >= 1 ? { kind: "quiz", title, questions } : null;
  },
};

/** What the fence holds, or null when it is not one of the seven or has too little in it. Never throws. */
export function parseAnswerBlock(source: unknown): AnswerBlock | null {
  let raw: unknown = source;
  if (typeof source === "string") { try { raw = JSON.parse(source.trim().replace(/,\s*([}\]])/g, "$1")); } catch { return null; } }
  const o = obj(raw), kind = o?.kind, title = o ? line(o.title, 120) : "";
  if (!o || !title || typeof kind !== "string" || !(BLOCK_KINDS as readonly string[]).includes(kind)) return null;
  try { return READ[kind as BlockKind](o, title); } catch { return null; }
}

/** 1.5 becomes 1,5 in Greek; a third of something is not written with ten digits. */
export const amountFor = (amount: number, from: number, to: number) => { const n = (amount * to) / from; return n >= 100 ? Math.round(n) : n >= 10 ? Math.round(n * 2) / 2 : Math.round(n * 4) / 4 || Math.round(n * 100) / 100; };

const inTree = (n: TreeNode, depth: number): string[] => [`${"  ".repeat(depth)}- ${n.text}${n.note ? ` (${n.note})` : ""}`, ...n.children.flatMap((c) => inTree(c, depth + 1))];
const cell = (s: string) => s.replace(/\|/g, "/");
/** The same thing in words, as markdown. */
export function blockAsText(b: AnswerBlock): string {
  const head = `**${b.title}**\n\n`;
  switch (b.kind) {
    case "flow": { const name = new Map(b.nodes.map((n) => [n.id, n.text])); return head + b.edges.map((e) => `- ${name.get(e.from)} → ${e.label ? `${e.label}: ` : ""}${name.get(e.to)}`).join("\n"); }
    case "timeline": return head + b.events.map((e) => `- ${e.when}: ${e.what}${e.note ? `. ${e.note}` : ""}`).join("\n");
    case "tree": return head + inTree(b.root, 0).join("\n");
    case "compare": return `${head}| | ${b.columns.map(cell).join(" | ")} |\n|${"---|".repeat(b.columns.length + 1)}\n${b.rows.map((r) => `| ${cell(r.label)} | ${r.values.map(cell).join(" | ")} |`).join("\n")}`;
    case "steps": return head + b.steps.map((s, i) => `${i + 1}. ${s.title}${s.text ? `. ${s.text}` : ""}`).join("\n");
    case "recipe": return `${head}${b.ingredients.map((i) => `- ${[i.amount ?? "", i.unit, i.name].filter((x) => x !== "").join(" ")}`).join("\n")}\n\n${b.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`;
    case "quiz": return head + b.questions.map((q, i) => `${i + 1}. ${q.q}\n${q.options.map((o, k) => `   ${String.fromCharCode(65 + k)}. ${o}`).join("\n")}`).join("\n");
  }
}
const FENCES = new RegExp(`^[ \\t]*\`\`\`${BLOCK_FENCE}[ \\t]*\\n([\\s\\S]*?)(?:^[ \\t]*\`\`\`[ \\t]*$|(?![\\s\\S]))`, "gm");
/** An answer as words only: each drawing as its twin, one that cannot be read left out. */
export const answerAsText = (answer: string) => answer.replace(FENCES, (_, inside: string) => { const b = parseAnswerBlock(inside); return b ? `${blockAsText(b)}\n` : ""; });

/**
 * WHAT THE MODEL IS TOLD. In Greek like the rest of the Chat's instructions
 * (src/app/api/chat/route.ts) and the same for everybody, so it is cached with them.
 * «Μόνο όταν βοηθά — απλή ερώτηση, απλή απάντηση» is the owner's own line.
 */
export const ANSWER_BLOCKS_INSTRUCTION = `

ΣΧΕΔΙΑ ΚΑΙ ΚΑΡΤΕΣ. Η οθόνη ζωγραφίζει ό,τι γράψεις σε μπλοκ κώδικα με γλώσσα ${BLOCK_FENCE} και ένα JSON μέσα. Χρησιμοποίησέ το ΜΟΝΟ όταν το σχήμα δείχνει κάτι που τα λόγια δεν δείχνουν καλά ή όταν ο χρήστης το ζητήσει. Απλή ερώτηση, απλή απάντηση χωρίς μπλοκ. Το πολύ ένα ανά απάντηση, δύο μόνο αν τα ζητήσει. Τα κείμενα στη γλώσσα του χρήστη, σύντομα, χωρίς markdown. Πριν ή μετά το μπλοκ λες με λόγια το συμπέρασμα, όχι τα ίδια ξανά. Τα είδη:
ροή ή διαδικασία με αποφάσεις: {"kind":"flow","title":"…","nodes":[{"id":"a","text":"…"},{"id":"b","text":"…"}],"edges":[{"from":"a","to":"b","label":"ναι"}]} (έως 12 κόμβοι)
χρονολόγιο: {"kind":"timeline","title":"…","events":[{"when":"1821","what":"…","note":""}]}
οργανόγραμμα ή ιεραρχία: {"kind":"tree","title":"…","root":{"text":"…","children":[{"text":"…","children":[]}]}}
σύγκριση 2 έως 4 επιλογών: {"kind":"compare","title":"…","columns":["Α","Β"],"rows":[{"label":"Τιμή","values":["…","…"]}]}
οδηγίες που ακολουθεί κανείς με τη σειρά: {"kind":"steps","title":"…","steps":[{"title":"…","text":"…"}]}
συνταγή: {"kind":"recipe","title":"…","servings":4,"minutes":40,"ingredients":[{"amount":200,"unit":"γρ.","name":"αλεύρι"}],"steps":["…"]}
κουίζ, μόνο αν ζητηθεί: {"kind":"quiz","title":"…","questions":[{"q":"…","options":["…","…","…"],"answer":0,"why":"…"}]} (answer = η θέση της σωστής από το 0)
Ποτέ μη ζωγραφίζεις γράφημα με αριθμούς: τα γραφήματα βγαίνουν από το αρχείο του χρήστη, υπολογισμένα από κώδικα. Αν σε ένα σχήμα λείπει κάτι που δεν ξέρεις, πες το με λόγια αντί να το επινοήσεις.`;
