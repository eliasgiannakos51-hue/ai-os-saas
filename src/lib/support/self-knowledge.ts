import { normalize, type KnowledgeArticle } from "@/lib/support/knowledge-base";

/**
 * CHAT KNOWS THE APP IT IS IN (docs/QUEUE.md H41.2, «Chat απαντά για το Ionexa από τα άρθρα»; the switch
 * "self-knowledge"). A question that one article answers by itself never reaches a model
 * (lib/support/knowledge-base.ts). This is for the rest: «μπορώ να βάλω το site μου σε δικό μου domain στο Ionexa;»
 * has no article of its own, and a model asked with nothing beside it makes up a button. So the
 * articles nearest to the question go with it, and it may say only what is in them.
 *
 * ONLY WHEN IT IS ASKED. Most messages are about somebody's own work, and a page about Ionexa beside each
 * of them would cost tokens and turn the conversation to us.
 *
 * Pure: scripts/tests/self-knowledge.test.mjs runs it. The articles are published and the same for
 * everybody, so nothing of an account is here.
 */
export const MOST_ARTICLES = 4;
export const MOST_ARTICLE_CHARS = 900;

/** The app named, or spoken of as the place they are in. Folded as `normalize` folds: no accents, no capitals, no marks. */
const NAMED = ["ionexa", "ιονεξα", "αυτη η εφαρμογη", "αυτη την εφαρμογη", "αυτησ τησ εφαρμογησ", "this app", "diese app", "cette application", "cette appli", "esta aplicacion", "esta app", "questa app", "este aplicativo", "esta aplicacao", "هذا التطبيق", "このアプリ", "这个应用", "这个app", "τα credits", "my credits", "meine credits", "mes credits", "mis creditos", "miei crediti", "meus creditos"];
const WHAT_CAN_YOU = ["τι μπορεισ να κανεισ", "τι μπορω να κανω εδω", "τι ξερεισ να κανεισ", "what can you do", "what can i do here", "was kannst du", "que peux tu faire", "que puedes hacer", "cosa puoi fare", "che cosa puoi fare", "o que podes fazer", "o que voce pode fazer", "ماذا يمكنك ان تفعل", "ماذا يمكنك أن تفعل", "ماذا تستطيع ان تفعل", "ماذا تستطيع أن تفعل", "何ができますか", "何ができる", "你能做什么"];
/** A trigger this short («plan», «site») is an ordinary word and puts no article first. */
const LONG_TRIGGER = 9;

const has = (message: string, phrase: string): boolean => (/[\u3040-\u30ff\u4e00-\u9fff]/.test(phrase) ? message.includes(phrase) : ` ${message} `.includes(` ${phrase} `));
const words = (text: string): Set<string> => new Set(normalize(text).split(" ").filter((w) => w.length > 3).map((w) => w.slice(0, 6)));

/** The articles to send with a message, the nearest first; none when it is not about Ionexa. */
export function articlesFor<A extends KnowledgeArticle>(message: string, articles: readonly A[]): A[] {
  const said = normalize(message).slice(0, 1_000);
  if (!said) return [];
  // An article's own trigger is not enough: «επιστροφή χρημάτων» is also an email to somebody's customer.
  if (![...NAMED, ...WHAT_CAN_YOU].some((p) => said.includes(normalize(p)))) return [];
  const asked = words(said);
  const scored = articles.map((article, i) => {
    const triggered = article.triggers.some((t) => { const n = normalize(t); return n.length >= LONG_TRIGGER && has(said, n); });
    const shared = [...words(`${article.title} ${article.triggers.join(" ")}`)].filter((w) => asked.has(w)).length;
    return { article, i, score: (triggered ? 10 : 0) + shared };
  });
  const near = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, MOST_ARTICLES);
  // «Τι μπορείς να κάνεις;» names nothing: what Ionexa is answers it.
  return near.length ? near.map((s) => s.article) : articles.filter((a) => a.slug === "what-is-ionexa");
}

/** What goes beside the question, or "" when no article is near it. */
export function selfKnowledge(articles: readonly KnowledgeArticle[]): string {
  if (!articles.length) return "";
  return [
    "\n\nABOUT IONEXA, THE APP THIS CONVERSATION IS IN. When the person asks about Ionexa itself (what it does, where something is, how to do something in it), answer only from the pages below, in their own language, in a few sentences.",
    "Never make up a button, a page, a price, a limit or a feature. What is not in these pages you do not know: say so plainly, and send them to the Help page (/help).",
    "When a page has an address, end with it on a line of its own, as a link: → [the page's title](/address). If the question is not about Ionexa itself, do not mention any of this.",
    ...articles.slice(0, MOST_ARTICLES).map((a) => `\n## ${a.title}${a.href ? ` (address: ${a.href})` : ""}\n${a.body.slice(0, MOST_ARTICLE_CHARS)}`),
  ].join("\n");
}
