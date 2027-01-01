import { escapeHtml, escapeTelegramHtml } from "@/lib/html-escape";

/**
 * AN ANSWER AS TELEGRAM SHOWS ONE: its own few marks for bold, code and links, in messages it will
 * take (4.096 characters each), never cut inside a word or a mark. Anything it has no mark for is
 * written so that it reads well without one. Pure: scripts/tests/telegram-stage.test.mjs runs it.
 */
export const MAX_TELEGRAM_MESSAGE = 3_900;
const HELD = "\uE000";

/** The marks inside a line. What is in code is left as it is. */
function inline(line: string): string {
  const kept: string[] = [], keep = (html: string) => { kept.push(html); return `${HELD}${kept.length - 1}${HELD}`; };
  const out = line.replaceAll(HELD, "")
    .replace(/`([^`\n]+)`/g, (_, c: string) => keep(`<code>${escapeTelegramHtml(c)}</code>`))
    .replace(/\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]{1,1500})\)/g, (_, t: string, url: string) => keep(`<a href="${escapeHtml(url)}">${escapeTelegramHtml(t)}</a>`));
  return escapeTelegramHtml(out)
    .replace(/\*\*(?=\S)([^*\n]+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[\s(])__(?=\S)([^_\n]+?)__(?=$|[\s).,;:!?·])/g, "$1<b>$2</b>")
    .replace(/(^|[\s(])\*(?=\S)([^*\n]+?)\*(?=$|[\s).,;:!?·])/g, "$1<i>$2</i>")
    .replace(new RegExp(`${HELD}(\\d+)${HELD}`, "g"), (_, i: string) => kept[Number(i)] ?? "");
}
type Block = { html: string; plain: string };
function blocksOf(md: string): Block[] {
  const out: Block[] = [], lines = md.replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const fence = /^\s*```/.test(lines[i]);
    if (fence || (/^\s*\|.*\|\s*$/.test(lines[i]) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? ""))) {
      const body: string[] = [];
      if (fence) { i++; while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]); }
      // A table is rows of words with a dot between: Telegram has no table, and lines do not fit a phone.
      else { const row = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()).join(" · "); body.push(row(lines[i])); i += 2; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++])); i--; }
      const plain = body.join("\n").trim();
      if (plain) out.push({ plain, html: fence ? `<pre>${escapeTelegramHtml(plain)}</pre>` : body.map((l, n) => (n === 0 ? `<b>${inline(l).replace(/<\/?b>/g, "")}</b>` : inline(l))).join("\n") });
      continue;
    }
    const head = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/.exec(lines[i]), item = /^(\s*)[-*+]\s+(.*)$/.exec(lines[i]);
    const plain = head ? head[1] : item ? `${"  ".repeat(Math.min(3, Math.floor(item[1].length / 2)))}• ${item[2]}` : /^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i]) ? "" : lines[i].trimEnd();
    out.push({ plain, html: head ? `<b>${inline(plain).replace(/<\/?b>/g, "")}</b>` : inline(plain) });
  }
  return out;
}
/** A piece that is longer than a message by itself, cut where a sentence or a word ends. */
function parts(text: string, most: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > most) {
    const head = rest.slice(0, most), end = Math.max(head.lastIndexOf("\n"), ...[". ", "! ", "; ", "? ", "。", "؟ "].map((m) => head.lastIndexOf(m) + 1)), space = head.lastIndexOf(" ");
    const at = end > most * 0.5 ? end : space > most * 0.5 ? space : [...head].slice(0, -1).join("").length;
    out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim();
  }
  return rest ? [...out, rest] : out;
}
export function toTelegram(markdown: string): string[] {
  const messages: string[] = [];
  let now = "";
  const close = () => { const t = now.replace(/\n{3,}/g, "\n\n").trim(); if (t) messages.push(t); now = ""; };
  for (const b of blocksOf(markdown.trim())) {
    const pieces = b.html.length <= MAX_TELEGRAM_MESSAGE ? [b.html] : parts(b.plain, MAX_TELEGRAM_MESSAGE * 0.8).map((p) => (b.html.startsWith("<pre>") ? `<pre>${escapeTelegramHtml(p)}</pre>` : escapeTelegramHtml(p)));
    for (const p of pieces) { if (now.length + p.length + 1 > MAX_TELEGRAM_MESSAGE) close(); now += `${now ? "\n" : ""}${p}`; }
  }
  close();
  return messages;
}
