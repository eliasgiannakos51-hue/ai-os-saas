// Run: node scripts/tests/user-notes.test.mjs
// Notes (owner, 2026-12-03): the table is the person's own
// (supabase/migrations/20261203000000_user_notes.sql), the routes
// (src/app/api/notes/route.ts, src/app/api/notes/[id]/route.ts) check what
// they write with src/lib/notes/notes.ts, and Pilot writes to it on Confirm
// (src/components/pilot/pilot-shell.tsx).
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }
const strip = (s) => s.replace(/--.*$/gm, "").replace(/\/\/.*$/gm, "");

console.log("\n== 1. the table is the person's own ==");
const sql = strip(readFileSync("supabase/migrations/20261203000000_user_notes.sql", "utf8"));
check("row level security is on", /alter table public\.user_notes enable row level security/.test(sql));
for (const op of ["select", "insert", "update", "delete"]) {
  check(`${op} is the person's own row`, new RegExp(`for ${op} (?:using|with check) \\(auth\\.uid\\(\\) = user_id\\)`).test(sql));
}
check("nobody signed out can touch it", /revoke all on public\.user_notes from anon, authenticated/.test(sql) && !/grant [^;]* to anon/.test(sql));
const n = await loadTs("src/lib/notes/notes.ts");
const lim = sql.match(/length\(title\) <= (\d+) and length\(body\) <= (\d+)/);
check("the code's limits are the table's own", lim && Number(lim[1]) === n.NOTE_LIMITS.title && Number(lim[2]) === n.NOTE_LIMITS.body, JSON.stringify(lim));

console.log("\n== 2. what a note may be ==");
check("a note with a body is accepted", n.checkNoteInput({ body: "πάρε γάλα" }, false).ok === true);
check("an empty new note is refused", n.checkNoteInput({ title: "", body: "  " }, false).reason === "empty");
check("an edit may change one field only", n.checkNoteInput({ title: "x" }, true).ok === true);
check("a body over the limit is refused", n.checkNoteInput({ body: "x".repeat(n.NOTE_LIMITS.body + 1) }, false).reason === "too_long");
check("a made-up source is refused", n.checkNoteInput({ body: "x", source: "admin" }, false).reason === "bad_source");
check("a non-https source link is refused", n.checkNoteInput({ body: "x", sourceUrl: "javascript:alert(1)" }, false).reason === "bad_url");
check("garbage is refused", n.checkNoteInput(null, false).reason === "not_an_object");
check("a note with no title takes its first line", n.titleFromBody("\n# Συνταγή καρμπονάρα\nυλικά") === "Συνταγή καρμπονάρα");

console.log("\n== 3. the routes ==");
const list = strip(readFileSync("src/app/api/notes/route.ts", "utf8"));
const one = strip(readFileSync("src/app/api/notes/[id]/route.ts", "utf8"));
check("both are behind the switch user-notes", /isFeatureOn\("user-notes", user\)/.test(list) && (one.match(/isFeatureOn\("user-notes", user\)/g) ?? []).length === 2);
check("the list reads the person's own rows", /\.from\("user_notes"\)[\s\S]{0,80}\.eq\("user_id", user\.id\)/.test(list));
check("a new note is written as the person, never as a user_id the body names", /user_id: user\.id \}/.test(list) && !/body\.user_id|fields\.user_id/.test(list));
check("an edit and a delete are filtered by the person too", (one.match(/\.eq\("user_id", user\.id\)/g) ?? []).length === 2);
check("what is written went through checkNoteInput", /checkNoteInput\(/.test(list) && /checkNoteInput\(/.test(one));

console.log("\n== 4. Pilot writes to it ==");
const p = await loadTs("src/lib/pilot/intent.ts");
check("«σημείωσε: πάρε γάλα αύριο» is a note, free", p.planCommand("σημείωσε: πάρε γάλα αύριο").kind === "note" && p.planCommand("σημείωσε: πάρε γάλα αύριο").body === "πάρε γάλα αύριο");
check("…typed on an English layout too, and read back as Greek", p.planCommand("shmeivse: pare gala ayrio").body === "παρε γαλα αυριο", JSON.stringify(p.planCommand("shmeivse: pare gala ayrio")));
check("«note: call Nikos» in English", p.planCommand("note: call Nikos at 6").body === "call Nikos at 6");
check("notes about a topic, with no colon, go to the model to write", p.planCommand("κράτα μου σημειώσεις για το πώς φτιάχνεται καρμπονάρα").kind === "unsupported");
const a = await loadTs("src/lib/pilot/ai-plan.ts");
const written = a.readAiPlan({ action: "note", note_title: "Καρμπονάρα", note_body: "Υλικά:\n- σπαγγέτι", steps: ["Γράφω τη συνταγή"] });
check("the model's note comes back as a note", written.kind === "note" && written.title === "Καρμπονάρα" && written.body.startsWith("Υλικά"));
check("a note with no body is not a note", a.readAiPlan({ action: "note", note_title: "x", steps: ["a"] }).kind === "unsupported");
check("the prompt forbids notes claiming to come from a video it cannot read", /Never write notes that claim to come from something you cannot read here/.test(a.pilotSystemPrompt("el")));
const shell = strip(readFileSync("src/components/pilot/pilot-shell.tsx", "utf8"));
check("a note is saved only from its Save press", /onClick=\{\(\) => void saveNote\(msg\.id, msg\.notePlan!\)\}/.test(shell) && (shell.match(/fetch\("\/api\/notes"/g) ?? []).length === 1);
check("…as written by Pilot", /source: "pilot"/.test(shell));
check("…and said as saved only when the route answered ok", /setStatus\(id, res\.ok && data\?\.ok \? "noted" : "noteFailed"\)/.test(shell));

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
