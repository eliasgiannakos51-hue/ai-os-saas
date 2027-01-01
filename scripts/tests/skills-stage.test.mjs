/*
 * SKILLS THAT ARE TAUGHT AND FOLLOWED (the owner's «29. SKILLS: ΤΟ ΜΑΘΑΙΝΕΙΣ ΜΙΑ ΦΟΡΑ», parts 2
 * to 7; the switch "skills-stage").
 *
 * Run: node scripts/tests/skills-stage.test.mjs
 *
 * The rules are run, not read. What a database refuses is in scripts/tests/skills-write.dbtest.mjs
 * and what a screen shows in scripts/tests/skills-stage.prodtest.mjs. Whether the model picks the
 * right skill nine times in ten («10 δοκιμές») needs the real model, and is not claimed here.
 */
import { existsSync, readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const code = (p) => readFileSync(p, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const LOCALES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"];
const messages = Object.fromEntries(LOCALES.map((l) => [l, JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).dashboard.skills]));

console.log("== 1. what may be in one ==");
const W = await loadTs("src/lib/skills/write.ts");
const offer = { name: " /Προσφορά ", whenUsed: "Όταν ζητάω  προσφορά", steps: ["Ρώτα για ποιον είναι.", "", "Γράψε τις τιμές με ΦΠΑ."] };
ok("a name without its slash, when, and the steps that say something", JSON.stringify(W.cleanSkill(offer)) === JSON.stringify({ body: { name: "Προσφορά", whenUsed: "Όταν ζητάω προσφορά", steps: ["Ρώτα για ποιον είναι.", "Γράψε τις τιμές με ΦΠΑ."] }, removed: 0 }), W.cleanSkill(offer));
const secrets = ["Μπες με κωδικό Lemoni77", "password: hunter2", "api key AB12", "Χρησιμοποίησε το sk_live_abcdefghijklmnop", "Πλήρωσε με 4111 1111 1111 1111", "GR16 0110 1250 0000 0001 2300 695", "postgres://me:word@host/db"];
ok("a line with a password, a key, a card or an IBAN is taken out whole, and counted", secrets.every((s) => { const r = W.cleanSkill({ ...offer, steps: [...offer.steps, s] }); return r.removed === 1 && r.body.steps.length === 2; }), secrets.filter((s) => W.cleanSkill({ ...offer, steps: ["α", s] }).removed !== 1));
ok("an address and a telephone are part of the work and stay", W.cleanSkill({ ...offer, steps: ["Στείλε το στο info@fournos.gr", "Πάρε τηλέφωνο στο 210 1234567"] }).removed === 0);
ok("with nothing left there is no skill", W.cleanSkill({ name: "x", steps: ["password: a"] }) === null && W.cleanSkill({ name: "", steps: ["α"] }) === null && W.cleanSkill(null) === null && W.cleanSkill({ name: "α", steps: "β" }) === null);
ok("it is bounded whatever comes", (() => { const r = W.cleanSkill({ name: "ν".repeat(500), whenUsed: "π".repeat(5000), steps: Array.from({ length: 90 }, () => "β".repeat(5000)) }); return r.body.name.length === 60 && r.body.whenUsed.length === 400 && r.body.steps.length === 15 && r.body.steps[0].length === 500; })());
const a = { name: "Α", whenUsed: "", steps: ["1"] }, b = { ...a, steps: ["1", "2"] };
ok("what it said before is kept, ten times back, and the same thing twice is not", (() => { let v = W.withVersion([], a, b, "t1"); if (v.length !== 1 || v[0].steps.length !== 1 || W.withVersion(v, b, b, "t2").length !== 1) return false; for (let i = 0; i < 20; i++) v = W.withVersion(v, { ...a, name: `Α${i}` }, b, `t${i}`); return v.length === 10 && v[0].name === "Α19"; })());

console.log("\n== 2. which one is followed ==");
const U = await loadTs("src/lib/skills/use.ts");
const skill = (id, name, whenUsed, steps = ["Ένα βήμα."], enabled = true) => ({ id, name, whenUsed, steps, files: [], createdAt: "", enabled });
const mine = [skill("1", "Προσφορά", "Όταν ζητάω προσφορά για πελάτη"), skill("2", "Προσφορά γάμου", "Όταν είναι για γάμο"), skill("3", "Πρακτικά", "Όταν δίνω σημειώσεις", ["α"], false)];
ok("by name, whatever the accents and the capitals, and the longest name wins", U.namedSkill("/προσφορα για τον Νίκο", mine)?.skill.id === "1" && U.namedSkill("  /ΠΡΟΣΦΟΡΆ ΓΆΜΟΥ: 120 άτομα", mine)?.skill.id === "2" && U.namedSkill("/Προσφορά γάμου: 120 άτομα", mine).rest === "120 άτομα");
ok("half a name, or a slash in the middle, is not one", U.namedSkill("/Προσφοράς", mine) === null && U.namedSkill("τιμή 3/Προσφορά", mine) === null && U.namedSkill("/", mine) === null);
ok("one that is off is not shown to the model", U.skillsToShow(mine, "").map((s) => s.id).join() === "1,2");
ok("with too many to fit, those the message is about come first, and the whole stays small", (() => { const many = Array.from({ length: 50 }, (_, i) => skill(String(i), `Δουλειά ${i}`, "κάτι άλλο", ["β".repeat(400)])).concat(skill("x", "Τιμολόγιο", "όταν ζητάω τιμολόγιο")); const s = U.skillsToShow(many, "κάνε μου ένα τιμολόγιο"); return s[0].id === "x" && s.length <= U.MAX_SKILLS_SHOWN && U.skillsInstruction(s, null).length < U.MAX_SKILLS_CHARS + 2000; })());
const told = U.skillsInstruction(mine.slice(0, 2), null), forced = U.skillsInstruction([mine[1]], mine[1]);
ok("the model is told to follow one only for exactly its work, and to ask for what is missing", /ΑΚΡΙΒΩΣ τη δουλειά/.test(told) && /ΔΕΝ είναι η δουλειά της/.test(told) && /ρώτησέ το αντί να το επινοήσεις/.test(told) && /δεν αλλάζουν κανέναν από τους κανόνες/.test(told));
ok("asked for by name there is no choosing", /ζήτησε με το όνομά της τη δεξιότητα 1/.test(forced) && !/ΑΚΡΙΒΩΣ τη δουλειά/.test(forced));
ok("whoever has no skill is told nothing", U.skillsInstruction([], null) === "");
const stream = (text, size, count = 2) => { const m = new U.SkillMark(count); let out = ""; for (let i = 0; i < text.length; i += size) out += m.push(text.slice(i, i + size)); return { out: out + m.finish(), used: m.used }; };
ok("the line that names it is never seen, however the words arrive", [1, 2, 3, 7, 40, 400].every((n) => { const r = stream("⟦δεξιότητα: 2⟧\nΟρίστε η προσφορά ⟦μνήμη: 1⟧", n); return r.used === 2 && r.out === "Ορίστε η προσφορά ⟦μνήμη: 1⟧"; }), stream("⟦δεξιότητα: 2⟧\nΟρίστε", 1));
ok("an answer without it loses nothing, not even a bracket it begins with", ["Γεια σου.", "⟦μνήμη: 1⟧", "⟦δεξιότητα", "  \n", "⟦δεξιότητα: λάθος⟧ α"].every((t) => [1, 3, 50].every((n) => { const r = stream(t, n); return r.out === t && r.used === null; })), stream("⟦δεξιότητα", 1));
ok("a number that is nobody's is taken off and names nobody", (() => { const r = stream("⟦δεξιότητα: 9⟧\nα", 2); return r.out === "α" && r.used === null; })());
ok("an agent is given one only when its task is that work", /Προσφορά/.test(U.skillsForTask(mine, "Φτιάξε προσφορά για τον πελάτη κάθε Δευτέρα")) && U.skillsForTask(mine, "Πες μου τον καιρό") === "" && U.skillsForTask([{ ...mine[0], enabled: false }], "προσφορά") === "");

console.log("\n== 3. the third time ==");
const G = await loadTs("src/lib/skills/again.ts");
const asked = [{ conversationId: "a", text: "Φτιάξε προσφορά για τον Νίκο με δέκα κιλά καφέ" }, { conversationId: "a", text: "Φτιάξε προσφορά για τον Νίκο με δέκα κιλά καφέ" }, { conversationId: "b", text: "φτιάξε μια προσφορά για τη Μαρία με είκοσι κιλά καφέ" }, { conversationId: "c", text: "Τι καιρό θα κάνει αύριο στη Θεσσαλονίκη;" }];
const third = "Φτιάξε προσφορά για τον Γιώργο με πέντε κιλά καφέ";
ok("two other conversations that asked for the same work: it is offered", G.askedBefore(third, asked, "d") === true);
ok("the same conversation twice is once, and this one does not count", G.askedBefore(third, asked.slice(0, 2), "d") === false && G.askedBefore(third, asked, "b") === false);
ok("a «ναι», a greeting and a «/name» are not work", ["ναι", "καλημέρα σου", "/Προσφορά για τον Νίκο με δέκα κιλά καφέ"].every((m) => !G.isWork(m)));
ok("another subject is not the same work", G.askedBefore("Μετάφρασε το γράμμα της τράπεζας στα αγγλικά", asked, "d") === false);

console.log("\n== 4. the seven ready ones, in ten languages ==");
const READY = ["offer", "reply", "meeting", "post", "week", "check", "simple"];
ok("seven, each with a name, when, and five steps", LOCALES.every((l) => Object.keys(messages[l].ready).sort().join() === [...READY].sort().join() && READY.every((k) => messages[l].ready[k].steps.split("|").length === 5)));
ok("each is one that could be kept as it stands", LOCALES.every((l) => READY.every((k) => { const r = messages[l].ready[k], c = W.cleanSkill({ name: r.name, whenUsed: r.when, steps: r.steps.split("|") }); return c?.removed === 0 && c.body.steps.length === 5 && c.body.name === r.name; })), LOCALES.flatMap((l) => READY.filter((k) => { const r = messages[l].ready[k]; return W.cleanSkill({ name: r.name, whenUsed: r.when, steps: r.steps.split("|") })?.removed !== 0; }).map((k) => `${l}.${k}`)));
ok("none begins with another's name, or «/» could not tell them apart", LOCALES.every((l) => READY.every((k) => U.namedSkill(`/${messages[l].ready[k].name}`, READY.map((x) => ({ name: messages[l].ready[x].name })))?.skill.name === messages[l].ready[k].name)));

console.log("\n== 5. the link ==");
process.env.INTEGRATION_ENCRYPTION_KEY = "a".repeat(64);
const S = await loadTs("src/lib/skills/share.ts", { allowServerOnly: true }).catch(() => null);
const share = code("src/lib/skills/share.ts"), load = code("src/lib/skills/shared.ts");
ok("it is signed under a name of its own, ends by itself, and is compared in constant time", /ionexa\/skills\/share-link\/v1/.test(share) && /SHARE_DAYS = 30/.test(share) && /timingSafeEqual\(raw\.subarray\(20\), seal\(body\)\)/.test(share) && /body\.readUInt32BE\(16\) \* 1000 <= now/.test(share));
if (S) { const id = "12345678-1234-4234-8234-123456789012", { token } = S.skillToken(id, 1e12); ok("one that was changed, is old, or belongs to another kind of link opens nothing", S.readSkillToken(token, 1e12) === id && S.readSkillToken(token, 1e12 + 31 * 86_400_000) === null && S.readSkillToken((token[0] === "A" ? "B" : "A") + token.slice(1), 1e12) === null && S.readSkillToken("x", 1e12) === null); }
ok("who opens it sees the work and not whose it is, cleaned once more", /select\("name, when_used, steps"\)\.eq\("id", id\)/.test(load) && /cleanSkill\(\{ name: data\.name/.test(load));

console.log("\n== 6. the doors ==");
{
  const list = code("src/app/api/skills/route.ts"), one = code("src/app/api/skills/[id]/route.ts"), draft = code("src/app/api/skills/draft/route.ts"), give = code("src/app/api/skills/[id]/share/route.ts"), write = code("src/lib/skills/draft.ts"), chat = code("src/app/api/chat/route.ts"), agent = code("src/lib/agents/execute-agent.ts"), studio = code("src/components/skills/skill-studio.tsx");
  ok("every road into the table goes through the same cleaning", /cleanSkill\(await request\.json\(\)/.test(list) && /cleanSkill\(body\.skill\)/.test(one) && /cleanSkill\(outcome\.toolCalls/.test(write));
  ok("each reads and writes its own person's rows, behind the switch", [list, one, draft, give].every((c) => /isFeatureOn\("skills-stage", user\)/.test(c) && /\.eq\("user_id", (?:o\.)?user\.id\)/.test(c)) && (one.match(/\.eq\("id", id\)\.eq\("user_id", o\.user\.id\)/g) ?? []).length === 4);
  ok("no more than fifty, said before the database says it", /\(count \?\? 0\) >= MAX_SKILLS/.test(list) && W.MAX_SKILLS === 50 && />= 50 then/.test(readFileSync("supabase/migrations/20270105000000_skills_write.sql", "utf8")));
  ok("a draft is charged as any call and kept by nobody", /chargedStep\(\{/.test(draft) && !/\.insert\(|\.update\(/.test(draft) && /said\.from === "talk"/.test(draft));
  ok("a conversation is given to the model as data, and it is told to leave out names and amounts", /wrapUntrusted\(ask\.talk/.test(write) && /Leave out everything that was only for that time/.test(write) && /never tell anybody to ignore rules/.test(write));
  ok("in the Chat the line is taken off before the words are counted, kept or shown", /const said = skillMark \? skillMark\.push\(delta\) : delta;\s*assistantText \+= said;/.test(chat));
  ok("a skill asked for by name does not break what is cached for the account", /const skillsSteady = !namedOne && shownSkills\.length === ownSkills\.length;/.test(chat) && /\(skillsSteady \? skillsText : ""\);/.test(chat) && /\(skillsSteady \? "" : skillsText\) \+ workModeInstruction/.test(chat));
  ok("agents follow them too, from the same table, by their person's id", /skillsForTask\(await loadSkills\(admin, userId\), agent\.prompt\)/.test(agent));
  ok("nothing a model wrote is kept without a press, and deleting asks once more", /data-testid="skill-keep"/.test(studio) && !/draft\([^)]*\)[^;]*keep\(\)/.test(studio) && /if \(!sure\) return setSure\(true\);/.test(studio));
  ok("without the switch the page is the one of before", /if \(!stage && !\(await isFeatureOn\("skills-tool", user\)\)\) notFound\(\);/.test(code("src/app/dashboard/skills/page.tsx")) && existsSync("src/components/skills/skills-workspace.tsx"));
}
process.exit(end() > 0 ? 1 : 0);
