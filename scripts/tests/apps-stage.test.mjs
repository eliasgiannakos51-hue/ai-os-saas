// APPS ON THEIR APPROVED SCREEN: the six looks can be read (src/lib/apps/app-look.ts), a change
// with words says which screen it is about and keeps the keys the saved rows live under
// (src/lib/apps/app-plan.ts), ten steps back, the memory an app is tried on checks what the
// database checks (src/lib/apps/app-data.ts), and its Excel file keeps words as words
// (src/lib/apps/app-workbook.ts).
//
// Run: node scripts/tests/apps-stage.test.mjs
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { tally } from "./lib/tally.mjs";

const { ok, end } = tally();
const K = await loadTs("src/lib/apps/app-look.ts");
const P = await loadTs("src/lib/apps/app-plan.ts");
const D = await loadTs("src/lib/apps/app-data.ts");
const V = await loadTs("src/lib/apps/app-public.ts");
const W = await loadTs("src/lib/apps/app-workbook.ts");
const code = (file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");

const PLAN = {
  title: "Παραγγελίες τούρτας",
  look: "warm",
  collections: [
    { key: "orders", label: "Παραγγελίες", visibility: "own", fields: [{ key: "taste", label: "Γεύση", type: "choice", required: true, options: ["Σοκολάτα", "Φράουλα"] }, { key: "people", label: "Άτομα", type: "number", required: false }, { key: "phone", label: "Τηλέφωνο", type: "phone", required: false }] },
    { key: "cakes", label: "Τούρτες", visibility: "owner", fields: [{ key: "name", label: "Όνομα", type: "text", required: true }] },
  ],
  screens: [{ key: "order", label: "Παράγγειλε τούρτα", kind: "form", collection: "orders", role: "customer" }, { key: "all", label: "Παραγγελίες", kind: "list", collection: "orders", role: "owner" }],
  notifications: [],
};
const definition = P.readDefinition(PLAN);

console.log("\nits look");
{
  const channel = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const light = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255); };
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const weak = K.APP_LOOK_IDS.flatMap((id) => { const c = K.APP_LOOKS[id]; return [["ink", "paper"], ["ink", "card"], ["soft", "paper"], ["soft", "card"], ["onAccent", "accent"], ["accent", "paper"], ["accent", "card"], ["paper", "ink"]].map(([a, b]) => [id, a, b, contrast(c[a], c[b])]).filter((x) => x[3] < 4.5); });
  ok(`${K.APP_LOOK_IDS.length} looks, and every ink is read on what it lies on`, K.APP_LOOK_IDS.length === 6 && weak.length === 0, weak);
  ok("the plan may pick one, and only one of them", definition.look === "warm" && P.readDefinition({ ...PLAN, look: "gold" }).look === undefined && P.readDefinition({ ...PLAN, look: "toString" }).look === undefined);
  ok("an app of before has none", !("look" in P.readDefinition({ ...PLAN, look: undefined })));
  ok("what strangers see is in the same look", V.publicView(definition).look === "warm" && V.publicView(definition).collections.length === 1);
}

console.log("\nchanged with words");
{
  const about = P.changeAppMessage(definition, "order", false, "Βάλε και ώρα παραλαβής", "el");
  ok("it says which screen is looked at, and that keys stay", about.includes('the screen order "Παράγγειλε τούρτα"') && /same key/.test(about) && about.includes("LOOK: warm") && about.includes("Βάλε και ώρα παραλαβής"), about);
  ok("a screen that is not there is not named", !/looking at the screen/.test(P.changeAppMessage(definition, "gone", false, "x", "el")) && !/ONE MORE/.test(about));
  ok("one more is asked for as one more", /ONE MORE screen/.test(P.changeAppMessage(definition, null, true, "Οι πελάτες μου", "el")));
  const words = about.slice(about.indexOf("What to change:"));
  ok("the person's words are fenced, after everything that is ours", words.includes("<untrusted") || words.includes("UNTRUSTED") || /\n.+\nΒάλε και ώρα παραλαβής\n.+/.test(words), words);
  const less = P.readDefinition({ ...PLAN, collections: [{ ...PLAN.collections[0], fields: PLAN.collections[0].fields.slice(0, 2) }] });
  ok("what it took away is said by name", P.takenAway(definition, less).join() === "Τηλέφωνο,Τούρτες", P.takenAway(definition, less));
  ok("and nothing, when nothing went", P.takenAway(definition, definition).length === 0);
}

console.log("\nsteps back");
{
  let kept = [];
  for (let i = 0; i < 14; i++) kept = P.withStep(kept, { ...definition, title: `v${i}` }, `αλλαγή ${i}`, `2027-01-0${(i % 9) + 1}`);
  ok("the last ten, newest first, each with what was asked", kept.length === P.MAX_APP_STEPS && kept[0].note === "αλλαγή 13" && kept[0].definition.title === "v13" && kept[9].definition.title === "v4", kept.map((k) => k.note));
  ok("what is not an app is not a step", P.readSteps([{ definition: { title: "x" }, note: "a" }, null, 3]).length === 0 && P.readSteps("x").length === 0);
}

console.log("\ntried on this page's memory");
{
  const d = D.memoryData(), [orders] = definition.collections;
  const empty = await d.add(orders, {});
  ok("the checks are the real ones", empty.ok === false && empty.field === "taste" && empty.reason === "required" && (await d.add(orders, { taste: "Βανίλια" })).reason === "invalid");
  await d.add(orders, { taste: "Σοκολάτα", people: "12" });
  await d.add(orders, { taste: "Φράουλα" });
  const rows = await d.list(orders);
  ok("newest first, and one can be taken away", rows.map((r) => r.data.taste).join() === "Φράουλα,Σοκολάτα" && (await d.remove(orders, rows[0].id)) && (await d.list(orders)).length === 1);
  ok("another app's memory is another", (await D.memoryData().list(orders)).length === 0);
  const day = "2027-01-09", all = ["text", "longText", "number", "date", "time", "choice", "email", "phone", "checkbox"];
  const every = { key: "e", label: "e", visibility: "own", fields: all.map((type) => ({ key: type, label: type, type, required: true, ...(type === "choice" ? { options: ["α"] } : {}) })) };
  const filled = await D.memoryData().add(every, Object.fromEntries(every.fields.map((f) => [f.key, D.fitting(f, day)])));
  ok("the hand that tries it has something that fits every kind of field", filled.ok === true, filled);
}

console.log("\nits Excel file");
{
  const sheets = W.appSheets(definition, { orders: [{ data: { taste: "Σοκολάτα", people: 12, phone: "0030210" }, created_at: "2027-01-01T09:30:00Z" }], cakes: [{ data: { name: '=HYPERLINK("http://x")' }, created_at: "2027-01-01T09:30:00Z" }] }, "Γράφτηκε");
  ok("a sheet for each thing it keeps", sheets.map((s) => s.name).join() === "Παραγγελίες,Τούρτες" && sheets[0].data.A1 === "Γεύση" && sheets[0].data.D1 === "Γράφτηκε" && sheets[0].data.D2 === "2027-01-01 09:30", sheets[0].data);
  ok("what somebody typed is words, and only the plan's numbers are numbers (the file itself: sheets-engine.itest.mjs)", sheets[0].text.has("A2") && !sheets[0].text.has("B2") && sheets[0].text.has("C2") && sheets[0].text.has("D2") && sheets[1].text.has("A2"), [...sheets[0].text]);
}

console.log("\nthe routes and the screen");
{
  const route = code("src/app/api/apps/[id]/route.ts"), records = code("src/app/api/apps/[id]/records/route.ts"), stage = code("src/components/app-builder/app-stage.tsx"), face = code("src/components/app-builder/app-face.tsx"), hand = code("src/lib/apps/try-app.ts");
  ok("its own actions stand behind the switch", /if \(action === "look" \|\| action === "restore" \|\| action === "change"\) \{\s*if \(!\(await isFeatureOn\("apps-stage", user\)\)\)/.test(route));
  ok("a change is charged, a look and a step back are not", /action: "appPlan"/.test(route) && /return keep\(\{ \.\.\.definition, look: body\.look \}, "look", 0\)/.test(route) && /return keep\(step\.definition, "restore", 0\)/.test(route));
  ok("each keeps what was there before it", /versions: withStep\(row\.versions, definition, note,/.test(route) && /versions: withStep\(row\.versions, definition, instruction,/.test(route));
  ok("the numbers and the file are of the person's own rows", [...records.matchAll(/from\("app_records"\)[\s\S]*?;/g)].filter((m) => !/insert/.test(m[0])).every((m) => /user\.id/.test(m[0])));
  ok("nothing is kept until the person says so", /approved \? routeData\(`\/api\/apps\/\$\{openId\}\/records`\) : memoryData\(\)/.test(stage));
  ok("it is tried on memory, never on its rows", /memoryData\(\)/.test(code("src/components/app-builder/app-trial.tsx")) && !/routeData|fetch\(/.test(code("src/components/app-builder/app-trial.tsx") + hand));
  ok("the hand finds every part it looks for", ["send", "wrong", "done", "again", "list", "row", "remove", "choice"].every((part) => hand.includes(`"${part}"`) || hand.includes(`data-app="${part}"`)) && ["send", "wrong", "done", "again", "list", "row", "remove", "choice"].every((part) => face.includes(`data-app="${part}"`)));
  ok("nothing a model wrote is run", !/dangerouslySetInnerHTML|srcDoc|eval\(/.test(stage + face));
  ok("a public address needs the other switch, which stays as it is", /const canPublish|canPublish = publicOn &&/.test(stage) && /isFeatureOn\("apps-public", user\)/.test(code("src/app/dashboard/app-builder/page.tsx")));
  const page = code("src/app/dashboard/app-builder/page.tsx");
  ok("off: Apps as before", /if \(await isFeatureOn\("apps-stage", user\)\)/.test(page) && /<AppBuilderShell /.test(page));
}
process.exit(end() > 0 ? 1 : 0);
