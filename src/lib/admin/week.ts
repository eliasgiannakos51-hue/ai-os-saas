import { escapeHtml } from "@/lib/html-escape";

/**
 * THE OWNER'S WEEK (MASTER 13 ΣΤ, docs/QUEUE.md 13.ΣΤ, 2027-01-02): every Monday, one email to ADMIN_EMAILS with what came in, what the
 * models cost, who joined, and the five things that went wrong most, out of what people wrote, the answers they did not like and the
 * errors of the server. Sent by src/app/api/weekly-digest/route.ts after everybody else's.
 *
 * In Greek and nowhere in messages/: it is read by one person, like the other alerts of src/lib/email/owner-alert.ts.
 *
 * NO WORDS OF A PERSON ARE IN IT. What somebody wrote in «Πρόβλημα;» is read in Διαχείριση, where it is theirs to close; an email stays in a
 * mailbox for ever. Here are only the page, the reason and how many.
 *
 * Pure: scripts/tests/owner-week.test.mjs runs it.
 */
export type Week = {
  /** What the models cost, this week and the one before, in euros. */
  cost: number; before: number;
  actions: number; active: number; joined: number; accounts: number;
  /** Subscriptions of a month, in euros; `null` when a plan has no listed price and the sum would be wrong. */
  month: number | null; paying: number;
  /** Written by people and not closed yet. */
  open: number;
  /** Of those whose second week ended now, how many used it in it; and their fourth (BUILD-SPECS 1.9). */
  second: Back; fourth: Back;
};
export type Back = { of: number; back: number };
export type Said = { kind: string; reason: string; page: string };
/** `old`: it was there before this week too, and its count is from the first time. */
export type Fault = { route: string; times: number; old?: boolean };
export type Trouble = { what: string; where: string; times: number; old?: boolean };

const REASONS: Record<string, string> = { child: "παιδί σε κίνδυνο", illegal: "παράνομο περιεχόμενο", person: "δείχνει κάποιον χωρίς άδεια", copied: "ξένη δουλειά", deceives: "εξαπατά", other: "άλλο" };
/** A page without what stands after «?», and without the id of somebody's own thing. */
export const pageName = (page: string): string => page.split(/[?#]/)[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, "…").replace(/\/+$/, "") || "/";

export function fiveWorst(said: readonly Said[], disliked: number, faults: readonly Fault[]): Trouble[] {
  const all = new Map<string, Trouble>();
  const add = (what: string, where: string, times: number, old = false) => { const key = `${what}|${where}`, was = all.get(key); all.set(key, { what, where, times: (was?.times ?? 0) + times, ...(old || was?.old ? { old: true } : {}) }); };
  for (const s of said) add(s.kind === "content" ? `Αναφορά: ${REASONS[s.reason] ?? REASONS.other}` : s.kind === "answer" ? "Απάντηση που δεν βοήθησε" : "Πρόβλημα που έγραψε άνθρωπος", s.kind === "answer" ? "Chat" : pageName(s.page), 1);
  if (disliked > 0) add("Απαντήσεις με 👎", "Chat", disliked);
  for (const f of faults) if (f.times > 0) add("Σφάλμα του server", pageName(f.route), f.times, f.old);
  // A child in danger is read first, whatever its count.
  const first = (t: Trouble) => (t.what.endsWith(REASONS.child) ? 1 : 0);
  return [...all.values()].sort((a, b) => first(b) - first(a) || b.times - a.times || a.what.localeCompare(b.what, "el")).slice(0, 5);
}

const DAY = 86_400_000;
/**
 * WHO CAME BACK in the nth week after they joined: of everybody whose nth week ended in the seven days before `now`, how many did something in it.
 * A week is seven days from the moment each one joined, so nobody is counted before their week is over. What they did is read two
 * weeks back from `now`, and no such week begins earlier.
 */
export function cameBack(people: readonly { id: string; created_at: string }[], did: readonly { user_id: string | null; created_at: string }[], now: Date, week: number): Back {
  const ends = new Map<string, number>();
  for (const p of people) { const end = Date.parse(p.created_at) + week * 7 * DAY; if (end <= now.getTime() && end > now.getTime() - 7 * DAY) ends.set(p.id, end); }
  const back = new Set<string>();
  for (const d of did) { const end = ends.get(String(d.user_id)), at = Date.parse(d.created_at); if (end !== undefined && at < end && at >= end - 7 * DAY) back.add(String(d.user_id)); }
  return { of: ends.size, back: back.size };
}

const euro = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
/** «+20%», only where there is something to compare with. */
export function against(now: number, before: number): string {
  if (before < 1) return "";
  const part = Math.round(((now - before) / before) * 100);
  return part === 0 ? "όσο και την προηγούμενη" : `${part > 0 ? "+" : "−"}${Math.abs(part)}% από την προηγούμενη`;
}

/** Nothing happened and nothing waits: no email. */
export const worthSaying = (w: Week, worst: readonly Trouble[]): boolean => w.actions > 0 || w.joined > 0 || w.open > 0 || worst.length > 0;

export function ownerWeekEmail(w: Week, worst: readonly Trouble[], site: string): { subject: string; html: string } {
  const change = against(w.cost, w.before), line = (label: string, value: string, more = "") => `<tr><td style="padding:6px 16px 6px 0;color:#555">${label}</td><td style="padding:6px 0"><strong>${escapeHtml(value)}</strong>${more ? ` <span style="color:#555">${escapeHtml(more)}</span>` : ""}</td></tr>`;
  const rows = [
    line("Συνδρομές τον μήνα", w.month === null ? "δεν βγαίνει" : euro(w.month), w.month === null ? "ένα πλάνο δεν έχει τιμή στον κατάλογο" : many(w.paying, "συνδρομητής", "συνδρομητές")),
    line("Κόστος μοντέλων", euro(w.cost), change),
    line("Δουλειές που έγιναν", String(w.actions), many(w.active, "άνθρωπος", "άνθρωποι")),
    line("Νέοι λογαριασμοί", String(w.joined), `σύνολο ${w.accounts}`),
    ...([["Γύρισαν τη 2η εβδομάδα τους", w.second], ["Γύρισαν την 4η εβδομάδα τους", w.fourth]] as const).flatMap(([label, b]) => (b.of > 0 ? [line(label, `${b.back} από ${b.of}`, b.of >= 20 ? `${Math.round((b.back / b.of) * 100)}%` : "")] : [])),
    line("Περιμένουν εσένα", String(w.open), w.open > 0 ? "στη Διαχείριση" : ""),
  ].join("");
  const list = worst.length === 0 ? "<p>Κανένα πρόβλημα αυτή την εβδομάδα.</p>" : `<ol style="padding-left:20px">${worst.map((t) => `<li style="margin:6px 0">${escapeHtml(t.what)} <span style="color:#555">(${escapeHtml(t.where)})</span>: <strong>${t.times}</strong>${t.old ? " από την πρώτη φορά" : ""}</li>`).join("")}</ol>`;
  return {
    subject: `Η εβδομάδα του IONEXA: κόστος ${euro(w.cost)}, ${many(w.joined, "νέος", "νέοι")}${w.open > 0 ? `, ${many(w.open, "περιμένει", "περιμένουν")} εσένα` : ""}`,
    html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px"><h2 style="font-size:18px">Οι επτά ημέρες πίσω</h2><table style="border-collapse:collapse">${rows}</table><h2 style="font-size:18px">Τα πιο συχνά προβλήματα</h2>${list}<p><a href="${escapeHtml(site)}/dashboard/costs">Κόστος</a> · <a href="${escapeHtml(site)}/dashboard/admin">Διαχείριση</a> · <a href="${escapeHtml(site)}/dashboard/system-health">Υγεία του συστήματος</a></p></div>`,
  };
}
