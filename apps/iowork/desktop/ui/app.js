// IOWork's window. It can only call the Rust commands in ../src-tauri/src/main.rs;
// every rule lives there and in apps/iowork/core. Text from IONEXA (a
// command's summary, an answer) is shown with textContent, never as markup.
//
// THE APPROVED WINDOW (docs/design/approved/23-iowork.png, 2027-01-01): the folders it may see
// with how many files each holds, what was asked and what waits for a press with every file and
// where it goes, and today's activity. Drawn in a real browser by
// scripts/tests/iowork-window.prodtest.mjs, which stands in for the Rust half.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const L = (navigator.language || "en").toLowerCase().startsWith("el") ? "el" : "en";
const T = {
  el: {
    tagline: "Το Ionexa στον υπολογιστή σου",
    connectTitle: "Σύνδεση με το IONEXA",
    connectHow: "Πάτα «Σύνδεση»: ανοίγει το IONEXA στον browser με τον κωδικό έτοιμο, και πατάς «Σύνδεσε» εκεί. Αν δεν ανοίξει, γράψε τον κωδικό στο IONEXA → IOWork → Υπολογιστές.",
    connect: "Σύνδεση", disconnect: "Αποσύνδεση",
    live: (who) => (who ? `Συνδεδεμένο με: ${who}` : "Συνδεδεμένο"), stopped: "Σταματημένο: αρνείται κάθε εντολή", offline: "Δεν είναι συνδεδεμένο",
    stop: "Σταμάτα τα πάντα", resume: "Συνέχεια",
    foldersTitle: "Φάκελοι που επιτρέπεις", addFolder: "Επίτρεψε κι άλλον φάκελο", remove: "Αφαίρεση", sure: "Σίγουρα;",
    foldersHow: "Το iowork βλέπει μόνο αυτούς. Ποτέ κωδικούς, κλειδιά, τον browser ή το email σου.",
    settings: "Ρυθμίσεις",
    trustTitle: "Εμπιστεύομαι τις εντολές μου από το IONEXA",
    trustHow: "Ό,τι επιβεβαιώνεις στο IONEXA γίνεται αμέσως εδώ, χωρίς δεύτερη έγκριση, και οι συνηθισμένοι φάκελοι (Επιφάνεια εργασίας, Έγγραφα, Λήψεις…) ανοίγουν μόνοι τους όταν τους ζητά η δουλειά. Ό,τι ζητάς από αυτό το παράθυρο, η απεγκατάσταση και η επανεκκίνηση ρωτούν πάντα εδώ.",
    handsTitle: "Χέρια",
    handsHow: "Η κάμερα βλέπει το χέρι σου: ο δείκτης κουνάει τον κέρσορα, αντίχειρας και δείκτης μαζί κάνουν κλικ (κρατημένα σέρνουν), δύο δάχτυλα πάνω-κάτω κάνουν κύλιση, ανοιχτή παλάμη σταματά κάθε δουλειά του IOWork. Δεν γράφει ποτέ. Η εικόνα της κάμερας δεν φεύγει από τον υπολογιστή. Κλείνει μόνο του μετά από 5 λεπτά χωρίς χέρι.",
    handsOn: "Άνοιξε τα χέρια", handsOff: "Κλείσε τα χέρια",
    updateText: "Υπάρχει νεότερη έκδοση του IOWork.", updateButton: "Ενημέρωση τώρα",
    updating: "Κατεβαίνει η νέα έκδοση… το IOWork θα κλείσει και θα ξανανοίξει μόνο του.", version: "Έκδοση",
    hello: "Τι να κάνω με τα αρχεία σου;",
    examples: ["Βάλε τα τιμολόγια του Σεπτεμβρίου σε έναν φάκελο «Σεπτέμβριος»", "Μετονόμασε τις φωτογραφίες με την ημερομηνία τους", "Φτιάξε ένα Excel με τα έξοδα από τις αποδείξεις μου"],
    field: "Ζήτα από το iowork να κάνει κάτι με τα αρχεία σου…", fieldNote: "Δουλεύει μόνο μέσα στους φακέλους που επιτρέπεις. Τα ονόματα των αρχείων πάνε στο IONEXA, όχι το περιεχόμενο.", send: "Στείλε", fieldOff: "Σύνδεσε πρώτα τον υπολογιστή",
    looking: "Κοιτάζω τους φακέλους σου…", see: "Δες τι θα γίνει και έγκρινε.", openPage: "Άνοιξέ το στον browser:",
    approve: "Έγκριση", refuse: "Άκυρο", again: "Πάτα ξανά για επιβεβαίωση", showAll: "Δείξε τα όλα", showLess: "Δείξε λιγότερα", more: (n) => `και ${n} ακόμα`,
    safe: "Τίποτα δεν διαγράφεται. Μπορείς να το αναιρέσεις.", onlyIf: "Γίνεται μόνο αν το εγκρίνεις.",
    careful: "Αυτό ΔΕΝ αναιρείται. Πάτα «Έγκριση» δύο φορές αν είσαι σίγουρος.",
    screenNote: "Θα χρησιμοποιήσει την οθόνη, το ποντίκι και το πληκτρολόγιο μέχρι να τελειώσει. Κουνώντας το ποντίκι ή πατώντας «Σταμάτα» το σταματάς. Σε πεδία κωδικών δεν γράφει ποτέ.",
    needsFolders: (f) => `Χρειάζεται πρόσβαση σε: ${f}`, allowFolders: "Επίτρεψε και συνέχισε",
    title: { move: (n) => (n === 1 ? "Μεταφορά ενός αρχείου" : `Μεταφορά ${n} αρχείων`), moveNew: (n) => (n === 1 ? "Μεταφορά ενός αρχείου σε νέο φάκελο" : `Μεταφορά ${n} αρχείων σε νέο φάκελο`), copy: (n) => `Αντιγραφή ${n} αρχείων`, rename: (n) => `Μετονομασία ${n} αρχείων`, trash: (n) => `${n} αρχεία στα απορρίμματα του iowork`, steps: (n) => `${n} βήματα` },
    what: { create_dir: "Νέος φάκελος", write_file: "Νέο αρχείο", make: "Νέο αρχείο", trash: "Στα απορρίμματα του iowork", read: "Διάβασμα", search: "Αναζήτηση", undo: "Αναίρεση της προηγούμενης αλλαγής", open_app: "Άνοιγμα εφαρμογής", quit_app: "Κλείσιμο εφαρμογής", setting: "Ρύθμιση", open_settings: "Άνοιγμα ρυθμίσεων", install: "Εγκατάσταση", uninstall: "Απεγκατάσταση", open_folder: "Άνοιγμα φακέλου", open_url: "Άνοιγμα σελίδας", email: "Γράψιμο email (το στέλνεις εσύ)", screenshot: "Στιγμιότυπο στο", restart: "Επανεκκίνηση του υπολογιστή", research: "Έρευνα", download: "Κατέβασμα", screen: "Στην οθόνη", list: "Οι φάκελοι που επιτρέπεις", steps: "Βήματα", rename_many: "Μετονομασία" },
    working: "Γίνεται…", finished: "Έγινε", failed: "Δεν έγινε", undo: "Αναίρεση", undone: "Αναιρέθηκε",
    no: { credits: "Δεν φτάνουν τα credits σου γι' αυτό. Δεν χρεώθηκε τίποτα.", busy: "Πολλά αιτήματα μαζί. Δοκίμασε σε λίγο.", closed: "Το iowork δεν είναι ανοιχτό για τον λογαριασμό σου.", unpaired: "Αυτός ο υπολογιστής αποσυνδέθηκε από το IONEXA. Σύνδεσέ τον ξανά.", answer: "Δεν βρέθηκε πώς να γίνει. Δεν χρεώθηκε τίποτα. Πες το με άλλα λόγια.", network: "Δεν υπάρχει σύνδεση με το IONEXA αυτή τη στιγμή." },
    today: "Δραστηριότητα · σήμερα", all: "Όλη η δραστηριότητα", seeAll: "Δες όλη τη δραστηριότητα", seeToday: "Μόνο τα σημερινά", nothingToday: "Τίποτα ακόμα.",
    ev: {
      waiting: (x) => `Περιμένει την έγκρισή σου: ${x}`, refused: (x) => `Δεν το ενέκρινες: ${x}`, blocked: (x) => `Μπλοκαρίστηκε: ${x}`, failed: (x) => `Δεν έγινε: ${x}`, outside: "ζήτησε κάτι έξω από τους φακέλους που επιτρέπεις",
      read: (a) => `Διάβασε «${a}»`, list: (a) => `Είδε τι έχει ο φάκελος «${a}»`, folders: "Είδε ποιους φακέλους επιτρέπεις", search: (a) => `Έψαξε «${a}»`, dir: (a) => `Έφτιαξε τον φάκελο «${a}»`, file: (a) => `Έφτιαξε το ${a}`, copy: (a, b) => `Αντέγραψε το ${a} στο «${b}»`, move: (a, b) => `Μετέφερε το ${a} στο «${b}»`, rename: (a, b) => `Μετονόμασε το ${a} σε ${b}`, trash: (a) => `Έβαλε στα απορρίμματα το ${a}`, undo: "Αναίρεσε μια αλλαγή", open: (a) => `Άνοιξε: ${a}`, quit: (a) => `Έκλεισε: ${a}`, steps: (n) => `${n} βήματα`, screen: (a) => `Στην οθόνη: ${a}`,
    },
  },
  en: {
    tagline: "Ionexa on your computer",
    connectTitle: "Connect to IONEXA",
    connectHow: "Press Connect: IONEXA opens in your browser with the code filled in, and you press Connect there. If it does not open, type the code in IONEXA → IOWork → Computers.",
    connect: "Connect", disconnect: "Sign out",
    live: (who) => (who ? `Connected as ${who}` : "Connected"), stopped: "Stopped: refusing every command", offline: "Not connected",
    stop: "Stop everything", resume: "Resume",
    foldersTitle: "Folders you allowed", addFolder: "Allow another folder", remove: "Remove", sure: "Sure?",
    foldersHow: "iowork sees only these folders. Never passwords, keys, your browser or email.",
    settings: "Settings",
    trustTitle: "I trust my commands from IONEXA",
    trustHow: "Whatever you confirm in IONEXA runs here at once, without a second approval, and the usual folders (Desktop, Documents, Downloads…) are allowed by themselves when a job needs them. What you ask from this window, an uninstall and a restart always ask here.",
    handsTitle: "Hands",
    handsHow: "The camera sees your hand: your index finger moves the pointer, thumb and index together click (held, they drag), two fingers up or down scroll, an open palm stops every IOWork task. It never types. The camera picture never leaves this computer. It turns itself off after 5 minutes without a hand.",
    handsOn: "Turn hands on", handsOff: "Turn hands off",
    updateText: "A newer IOWork is out.", updateButton: "Update now",
    updating: "Downloading the new version… IOWork will close and open again by itself.", version: "Version",
    hello: "What should I do with your files?",
    examples: ["Put the September invoices in a folder called “September”", "Rename the photos by their date", "Make an Excel of the expenses in my receipts"],
    field: "Ask iowork to do something with your files…", fieldNote: "Works only inside your allowed folders. File names go to IONEXA, never what is in them.", send: "Send", fieldOff: "Connect the computer first",
    looking: "Looking in your folders…", see: "See what will happen and approve it.", openPage: "Open it in your browser:",
    approve: "Approve", refuse: "Cancel", again: "Press again to confirm", showAll: "Show all", showLess: "Show fewer", more: (n) => `and ${n} more`,
    safe: "Nothing is deleted. You can undo it.", onlyIf: "It happens only if you approve it.",
    careful: "This CANNOT be undone. Press Approve twice if you are sure.",
    screenNote: "It will use the screen, mouse and keyboard until it is done. Move the mouse or press Stop to stop it. It never types into password fields.",
    needsFolders: (f) => `It needs access to: ${f}`, allowFolders: "Allow and continue",
    title: { move: (n) => (n === 1 ? "Move one file" : `Move ${n} files`), moveNew: (n) => (n === 1 ? "Move one file into a new folder" : `Move ${n} files into a new folder`), copy: (n) => `Copy ${n} files`, rename: (n) => `Rename ${n} files`, trash: (n) => `Put ${n} files in iowork's trash`, steps: (n) => `${n} steps` },
    what: { create_dir: "New folder", write_file: "New file", make: "New file", trash: "Into iowork's trash", read: "Read", search: "Search", undo: "Undo the change before", open_app: "Open", quit_app: "Close", setting: "Setting", open_settings: "Open settings", install: "Install", uninstall: "Uninstall", open_folder: "Open folder", open_url: "Open page", email: "Write an email (you send it)", screenshot: "Screenshot into", restart: "Restart the computer", research: "Research", download: "Download", screen: "On the screen", list: "The folders you allowed", steps: "Steps", rename_many: "Rename" },
    working: "Doing it…", finished: "Done", failed: "Not done", undo: "Undo", undone: "Undone",
    no: { credits: "Not enough credits for this. Nothing was charged.", busy: "Too many requests at once. Try again shortly.", closed: "iowork is not open for your account.", unpaired: "This computer was disconnected from IONEXA. Connect it again.", answer: "It did not find how to do that. Nothing was charged. Say it in other words.", network: "No connection to IONEXA right now." },
    today: "Activity · today", all: "All activity", seeAll: "See all activity", seeToday: "Only today", nothingToday: "Nothing yet.",
    ev: {
      waiting: (x) => `Waiting for your approval: ${x}`, refused: (x) => `You did not approve: ${x}`, blocked: (x) => `Blocked: ${x}`, failed: (x) => `Not done: ${x}`, outside: "asked for something outside your allowed folders",
      read: (a) => `Read ${a}`, list: (a) => `Looked in “${a}”`, folders: "Saw which folders you allow", search: (a) => `Searched for “${a}”`, dir: (a) => `Made the folder “${a}”`, file: (a) => `Created ${a}`, copy: (a, b) => `Copied ${a} into “${b}”`, move: (a, b) => `Moved ${a} into “${b}”`, rename: (a, b) => `Renamed ${a} to ${b}`, trash: (a) => `Put ${a} in the trash`, undo: "Undid a change", open: (a) => `Opened: ${a}`, quit: (a) => `Closed: ${a}`, steps: (n) => `${n} steps`, screen: (a) => `On the screen: ${a}`,
    },
  },
}[L];

document.documentElement.lang = L;
document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = T[el.dataset.t] ?? ""; });
const $ = (id) => document.getElementById(id);
const make = (tag, cls, text) => { const el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined) el.textContent = text; return el; };
const SVG = "http://www.w3.org/2000/svg";
function icon(name) {
  const s = document.createElementNS(SVG, "svg"), u = document.createElementNS(SVG, "use");
  s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", `#i-${name}`);
  s.append(u);
  return s;
}
function button(label, cls, onClick) {
  const b = make("button", cls, label);
  b.type = "button";
  b.addEventListener("click", async () => { b.disabled = true; try { await onClick(); } catch (e) { showError(e); } finally { b.disabled = false; render(); } });
  return b;
}
/** The first press only asks. */
function twice(label, sure, cls, onConfirm) {
  const b = make("button", cls, label);
  let armed = false;
  b.type = "button";
  b.addEventListener("click", async () => {
    if (!armed) { armed = true; b.textContent = sure; b.classList.add("sure"); setTimeout(() => { armed = false; b.textContent = label; b.classList.remove("sure"); }, 5000); return; }
    b.disabled = true;
    try { await onConfirm(); } catch (e) { showError(e); } finally { render(); }
  });
  return b;
}
// What a button's own call refused («Documents was not found…») stays on
// screen until the next press; render() used to wipe it at once with the
// app's own (usually empty) error, so a failed press looked like nothing.
let pressError = null;
function showError(e) { if (e) pressError = String(e); paintError(null); }
function paintError(appError) { const el = $("error"); const t = pressError || appError || ""; el.textContent = t; el.hidden = !t; }
document.addEventListener("click", (ev) => { if (ev.target.closest("button")) pressError = null; }, true);

const nameOf = (place) => place.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || place;
const folderOf = (place) => nameOf(place.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, ""));

// -- what waits for a press --
/** What can be taken back with one Undo, and deletes nothing. */
const SAFE = new Set(["move", "copy", "rename", "rename_many", "create_dir", "write_file", "trash", "make", "research", "download", "screenshot", "read", "list", "search", "undo"]);
function titleOf(w) {
  const files = w.lines.filter((l) => l.what !== "create_dir"), kinds = new Set(files.map((l) => l.what)), one = kinds.size === 1 ? files[0].what : null;
  if (one === "move") return files.length < w.lines.length ? T.title.moveNew(files.length) : T.title.move(files.length);
  if (files.length > 1 && (one === "copy" || one === "rename" || one === "trash")) return T.title[one](files.length);
  if (w.lines.length === 1) return lineText(w.lines[0]);
  return w.lines.length ? T.title.steps(w.lines.length) : w.summary;
}
const lineText = (l) => (l.what === "move" || l.what === "copy" || l.what === "rename" ? `${nameOf(l.from)} → ${l.to}` : [T.what[l.what] ?? l.what, l.what === "make" || l.what === "research" ? `${nameOf(l.to)}: ${l.from}` : l.from, l.what === "download" || l.what === "rename_many" ? `→ ${l.to}` : l.what === "email" ? l.to : ""].filter(Boolean).join(" · "));
function lineRow(l) {
  const pair = (l.what === "move" || l.what === "copy" || l.what === "rename") && l.to, row = make("div", pair ? "mv" : "mv one");
  if (pair) row.append(make("span", "", nameOf(l.from)), make("span", "to", "→"), make("span", "to", l.to));
  else row.append(make("span", "", lineText(l)));
  row.title = [l.from, l.to].filter(Boolean).join(" → ");
  return row;
}
const SHOWN = 4, opened = new Set(), titles = new Map();
function card(w) {
  const el = make("div", "appr"), head = make("div", "ah"), says = make("div", "grow"), title = titleOf(w);
  titles.set(w.id, title);
  el.setAttribute("role", "group"); el.setAttribute("aria-label", title); el.dataset.id = w.id;
  says.append(make("strong", "", title), make("span", w.irreversible ? "sub careful" : "sub", w.irreversible ? T.careful : w.screen ? T.screenNote : w.lines.length && w.lines.every((l) => SAFE.has(l.what)) ? T.safe : T.onlyIf));
  head.append(icon("folder"), says);
  el.append(head);
  const lines = w.lines.filter((l) => l.what !== "create_dir" || w.lines.length === 1 || titleOf(w) === T.title.steps(w.lines.length));
  if (w.lines.length > 1) {
    const list = make("div", "moves"), all = opened.has(w.id);
    list.append(...(all ? lines : lines.slice(0, SHOWN)).map(lineRow));
    el.append(list);
    if (lines.length > SHOWN) {
      const more = make("div", "more"), b = make("button", "btn", all ? T.showLess : T.showAll);
      b.type = "button";
      b.addEventListener("click", () => { if (all) opened.delete(w.id); else opened.add(w.id); render(); });
      more.append(make("span", "", all ? "" : T.more(lines.length - SHOWN)), b);
      el.append(more);
    }
  }
  const acts = make("div", "acts");
  acts.append(button(T.refuse, "btn", () => invoke("refuse", { id: w.id })));
  // A command that names usual folders not allowed yet: the person allows them here.
  if (w.needs_folders && w.needs_folders.length) {
    el.append(make("p", "ask2", T.needsFolders(w.needs_folders.join(", "))));
    acts.append(button(T.allowFolders, "btn pri", () => begin(w.id, () => invoke("allow_folders", { id: w.id }))));
  } else {
    const go = () => begin(w.id, () => invoke("approve", { id: w.id }));
    // Something Undo cannot take back (uninstall, restart) needs a second press.
    acts.append(w.irreversible ? twice(T.approve, T.again, "btn pri", go) : button(T.approve, "btn pri", go));
  }
  el.append(acts);
  return el;
}

// -- what was said, and how each approved job went --
const said = [], jobs = new Map();
function add(item) { said.push(item); while (said.length > 60) said.shift(); paintSaid(); $("thread").scrollTop = $("thread").scrollHeight; return item; }
async function begin(id, press) { jobs.set(id, { title: titles.get(id) ?? "", state: "working" }); add({ job: id }); await press(); }
function paintSaid() {
  $("said").replaceChildren(...said.map((m) => {
    if (m.job) {
      const j = jobs.get(m.job), row = make("div", j.state === "failed" ? "done bad" : "done");
      row.dataset.state = j.state;
      row.append(icon(j.state === "working" ? "clock" : j.state === "failed" ? "x" : "check"), make("span", "", `${j.state === "working" ? T.working : j.state === "failed" ? T.failed : j.state === "undone" ? T.undone : T.finished}: ${j.title}${j.why ? ` (${j.why})` : ""}`));
      if (j.state === "done") row.append(button(T.undo, "btn", () => invoke("undo_here", { plan: m.job }).then(() => { j.state = "undone"; })));
      return row;
    }
    if (m.url) {
      const p = make("p", "it", `${m.text ? `${m.text}\n` : ""}${T.openPage} `), c = make("code", "", m.url);
      p.append(c);
      return p;
    }
    return make("p", m.me ? "me" : m.looking ? "it looking" : "it", m.text);
  }));
  $("said").hidden = said.length === 0;
}

/** What IONEXA refused, in words: its codes are for the log (api/iowork/device/ask). */
function refusal(e) {
  const [, why] = [[/insufficient|402/, "credits"], [/not_paired|401|not connected to IONEXA/, "unpaired"], [/not_enabled|403|not open for this account/, "closed"], [/rateLimited|429|bypass_ceiling/, "busy"], [/no answer from IONEXA|internet/i, "network"], [/no_answer|502|too_long|413/, "answer"]].find(([re]) => re.test(e)) ?? [null, null];
  return why ? T.no[why] : `${T.failed}: ${e}`;
}
let paired = false, asking = false;
async function send() {
  const box = $("words"), words = box.value.trim();
  if (!words || asking || !paired) return;
  asking = true;
  box.value = ""; fit();
  add({ me: true, text: words });
  const answer = add({ looking: true, text: T.looking });
  try {
    const r = await invoke("ask", { words });
    answer.looking = false;
    answer.text = [r.say, r.queued ? T.see : ""].filter(Boolean).join("\n") || (r.url ? "" : T.failed);
    if (r.url) answer.url = r.url;
  } catch (e) {
    answer.looking = false; answer.text = refusal(String(e));
  } finally { asking = false; paintSaid(); render(); }
}
const fit = () => { const b = $("words"); b.style.height = "auto"; b.style.height = `${Math.min(180, b.scrollHeight)}px`; $("send").disabled = !paired || !b.value.trim(); };
$("words").placeholder = T.field; $("words").setAttribute("aria-label", T.field);
$("send").setAttribute("aria-label", T.send); $("addFolder2").setAttribute("aria-label", T.addFolder); $("addFolder2").title = T.addFolder;
$("words").addEventListener("input", fit);
$("words").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
$("ask").addEventListener("submit", (e) => { e.preventDefault(); send(); });
$("examples").append(...T.examples.map((x) => { const li = make("li"), b = make("button", "btn", x); b.type = "button"; b.addEventListener("click", () => { $("words").value = x; fit(); $("words").focus(); }); li.append(b); return li; }));

// -- what it did --
/** «move /Users/me/Invoices/a.pdf -> /Users/me/Invoices/Sep/a.pdf» (Op::summary in apps/iowork/core), as people say it. */
function happened(summary) {
  const m = (re) => re.exec(summary);
  let x;
  if (/^list the allowed folders$/.test(summary)) return T.ev.folders;
  if ((x = m(/^(?:copy|move) (.+) -> (.+)$/))) return T.ev[summary.startsWith("copy") ? "copy" : "move"](nameOf(x[1]), folderOf(x[2]));
  if ((x = m(/^rename (.+) -> (.+)$/))) return T.ev.rename(nameOf(x[1]), nameOf(x[2]));
  if ((x = m(/^read (.+)$/))) return T.ev.read(nameOf(x[1]));
  if ((x = m(/^list (.+)$/))) return T.ev.list(nameOf(x[1]));
  if ((x = m(/^search "?(.+?)"?$/))) return T.ev.search(x[1]);
  if ((x = m(/^create folder (.+)$/))) return T.ev.dir(nameOf(x[1]));
  if ((x = m(/^create file (.+?)(?: \(\d+ bytes\))?$/))) return T.ev.file(nameOf(x[1]));
  if ((x = m(/^move to trash (.+)$/))) return T.ev.trash(nameOf(x[1]));
  if (/^undo\b/.test(summary)) return T.ev.undo;
  if ((x = m(/^(\d+) steps\b/))) return T.ev.steps(x[1]);
  if ((x = m(/^screen task: (.+)$/))) return T.ev.screen(x[1]);
  if ((x = m(/^close app (.+)$/))) return T.ev.quit(x[1]);
  if ((x = m(/^open (?:app |the folder |the page |the )?(.+)$/))) return T.ev.open(/^open the folder/.test(summary) ? nameOf(x[1]) : x[1]);
  return summary;
}
let everything = false;
function readLog(lines) {
  return lines.map((l) => l.split("\t")).filter((p) => p.length >= 4).map(([secs, id, summary, outcome]) => ({ at: new Date(Number(secs) * 1000), id, summary, outcome }));
}
function paintActivity(log, waitingIds) {
  const last = new Map(log.map((e, i) => [e.id, i]));
  const day = new Date().toDateString();
  const shown = log.filter((e, i) => (everything || e.at.toDateString() === day)
    // «Waiting» is said only while it waits; once it was answered, the answer says it.
    && (!e.outcome.startsWith("waiting") || (waitingIds.has(e.id) && last.get(e.id) === i))).slice(-200).reverse();
  $("activityTitle").textContent = everything ? T.all : T.today;
  $("allActivity").textContent = everything ? T.seeToday : T.seeAll;
  $("activity").replaceChildren(...(shown.length ? shown.map((e) => {
    const what = titles.get(e.id) && /steps/.test(e.summary) ? titles.get(e.id) : happened(e.summary);
    const waits = e.outcome.startsWith("waiting"), byYou = e.outcome === "refused by the person" || e.outcome === "dropped", no = e.outcome.startsWith("refused:"), failed = e.outcome.startsWith("failed");
    const row = make("li", waits ? "wait" : no || failed ? "no" : byYou ? "now" : ""), t = make("time", "", everything && e.at.toDateString() !== day ? e.at.toLocaleDateString(L, { day: "numeric", month: "numeric" }) : e.at.toLocaleTimeString(L, { hour: "2-digit", minute: "2-digit", hour12: false }));
    t.dateTime = e.at.toISOString();
    const why = e.outcome.replace(/^(?:refused|failed):?\s*/, "");
    const text = waits ? T.ev.waiting(what) : byYou ? T.ev.refused(what) : no ? T.ev.blocked(/outside the folders/.test(why) ? T.ev.outside : `${what} (${why})`) : failed ? T.ev.failed(`${what}${why ? ` (${why})` : ""}`) : what;
    row.title = `${e.summary} · ${e.outcome}`;
    row.append(t, icon(waits ? "clock" : no ? "lock" : byYou || failed ? "x" : "check"), make("span", "", text));
    return row;
  }) : [make("li", "none", T.nothingToday)]));
}
$("allActivity").addEventListener("click", () => { everything = !everything; render(); });

let counts = new Map();
const number = (n) => n.toLocaleString(L);
async function recount() {
  try { counts = new Map((await invoke("folder_counts")).map((c) => [c.label, c.more ? `${number(c.files)}+` : number(c.files)])); } catch { /* the names stand without their numbers */ }
  document.querySelectorAll("#folders .files").forEach((el) => { el.textContent = counts.get(el.dataset.of) ?? ""; });
}

async function render() {
  const s = await invoke("status"), log = readLog(await invoke("activity"));
  paired = s.paired;
  $("state").textContent = s.stopped ? T.stopped : s.paired ? T.live(s.account ?? "") : T.offline;
  $("state").className = "sub state " + (s.stopped ? "stopped" : s.paired ? "live" : "");
  $("trust").checked = !!s.trust;
  $("stop").className = s.stopped ? "btn stop again" : "btn stop";
  $("stop").replaceChildren(icon(s.stopped ? "go" : "stop"), document.createTextNode(s.stopped ? T.resume : T.stop));

  $("pairing").hidden = s.paired;
  $("disconnect").hidden = !s.paired;
  $("code").hidden = !s.code;
  $("code").textContent = s.code ?? "";
  $("words").disabled = !s.paired;
  $("words").placeholder = s.paired ? T.field : T.fieldOff;

  // How each approved job went, from the same log the person reads.
  for (const [id, j] of jobs) {
    if (j.state === "undone") continue;
    const e = [...log].reverse().find((x) => x.id === id);
    if (!e || e.outcome.startsWith("waiting") || e.outcome === "running") continue;
    j.state = /^done/.test(e.outcome) ? "done" : "failed";
    j.why = j.state === "failed" ? e.outcome.replace(/^(?:refused|failed):?\s*/, "") : "";
  }
  paintSaid();
  // Drawn again only when something in them changed: a second press («Press again») is not taken away by a poll.
  const key = JSON.stringify([s.waiting, [...opened]]), box = $("waiting");
  if (box.dataset.key !== key) { const grew = s.waiting.length > box.children.length; box.replaceChildren(...s.waiting.map(card)); box.dataset.key = key; if (grew) $("thread").scrollTop = $("thread").scrollHeight; }
  $("hello").hidden = !s.paired || said.length > 0 || s.waiting.length > 0;

  const names = JSON.stringify(s.folders);
  if ($("folders").dataset.key !== names) {
    $("folders").dataset.key = names;
    $("folders").replaceChildren(...s.folders.map((f) => {
      const li = make("li"), n = make("span", "sub files", counts.get(f) ?? "");
      n.dataset.of = f;
      li.append(icon("folder"), make("span", "name", f), twice(T.remove, T.sure, "drop", () => invoke("remove_folder", { label: f })), n);
      return li;
    }));
    recount();
  }
  paintActivity(log, new Set(s.waiting.map((w) => w.id)));
  paintError(s.error);
  fit();
}

// HANDS (2026-12-29): the camera window and the pointer it drives live in
// ../src-tauri/src/hand_control.rs; this button only turns them on or off.
let handsOn = false;
const paintHands = () => { $("hands").textContent = handsOn ? T.handsOff : T.handsOn; };
paintHands();
$("hands").addEventListener("click", async () => {
  try { handsOn = await invoke("hand_mode", { on: !handsOn }); } catch (e) { showError(e); }
  paintHands();
});
listen("hand-mode", (ev) => { handsOn = !!ev.payload; paintHands(); });

$("trust").addEventListener("change", async (e) => { await invoke("set_trust", { on: e.target.checked }); render(); });
$("pair").addEventListener("click", async () => { try { await invoke("pair_start"); } catch (e) { showError(e); } render(); });
$("disconnect").addEventListener("click", async () => { await invoke("disconnect"); render(); });
for (const id of ["addFolder", "addFolder2"]) $(id).addEventListener("click", async () => { try { await invoke("add_folder"); } catch (e) { showError(e); } render(); });
$("stop").addEventListener("click", async () => {
  const s = await invoke("status");
  await invoke(s.stopped ? "resume" : "stop_all");
  render();
});

// One press: the app downloads the newest build, replaces itself (and
// ends any old copy still running), and opens again (update_now in main.rs).
$("getUpdate").addEventListener("click", async () => {
  const b = $("getUpdate");
  b.disabled = true;
  b.textContent = T.updating;
  try {
    await invoke("update_now");
  } catch (e) {
    b.disabled = false;
    b.textContent = T.updateButton;
    showError(e);
    invoke("open_download");
  }
});
// Asked at start AND every 20 minutes: an app left open all day never
// showed a version that came out after it opened (the owner, 2026-12-08:
// «δεν είδα κάτι στο IOWork… ενημέρωση»).
const checkVersion = () => invoke("version_info").then((v) => {
  $("version").textContent = `${T.version} ${v.build}`;
  $("update").hidden = !v.newer;
}).catch(() => {});
checkVersion();
setInterval(checkVersion, 20 * 60 * 1000);
// A job that ended may have changed how many files a folder holds.
listen("iowork-changed", () => { render(); recount(); });
render();
