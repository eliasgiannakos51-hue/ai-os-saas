// IOWork's window. It can only call the Rust commands in ../src-tauri/src/main.rs;
// every rule lives there and in apps/iowork/core. Text from IONEXA (a
// command's summary) is shown with textContent, never as markup.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

const L = (navigator.language || "en").toLowerCase().startsWith("el") ? "el" : "en";
const T = {
  el: {
    connectTitle: "Σύνδεση με το IONEXA",
    connectHow: "Πάτα «Σύνδεση»: ανοίγει το IONEXA στον browser με τον κωδικό έτοιμο, και πατάς «Σύνδεσε» εκεί. Αν δεν ανοίξει, γράψε τον κωδικό στο IONEXA → IOWork → Υπολογιστές.",
    connect: "Σύνδεση", connectedTo: "Συνδεδεμένο με:",
    wrongAccount: "Αν δεν είναι ο δικός σου λογαριασμός, πάτα «Αποσύνδεση» αμέσως.",
    disconnect: "Αποσύνδεση",
    waitingTitle: "Περιμένουν την έγκρισή σου",
    noWaiting: "Τίποτα. Ό,τι αλλάζει κάτι στον υπολογιστή θα εμφανιστεί εδώ πρώτα.",
    approve: "Έγκριση", refuse: "Άρνηση",
    irreversibleNote: "Αυτό ΔΕΝ αναιρείται. Πάτα «Έγκριση» δύο φορές αν είσαι σίγουρος.",
    confirmAgain: "Πάτα ξανά για επιβεβαίωση",
    screenNote: "Το IOWork θα χρησιμοποιήσει την οθόνη, το ποντίκι και το πληκτρολόγιο μέχρι να τελειώσει. Κουνώντας το ποντίκι ή πατώντας «Σταμάτα» το σταματάς. Σε πεδία κωδικών δεν γράφει ποτέ.",
    foldersTitle: "Φάκελοι που επιτρέπεις",
    foldersHow: "Το IOWork βλέπει μόνο αυτούς. Κλειδιά, κωδικοί και .env δεν φαίνονται ποτέ, ούτε μέσα τους.",
    addFolder: "Πρόσθεσε φάκελο", remove: "Αφαίρεση",
    activityTitle: "Τι έκανε το IOWork",
    stop: "Σταμάτα τα πάντα", resume: "Συνέχεια",
    trustTitle: "Εμπιστεύομαι τις εντολές μου από το IONEXA",
    trustHow: "Ανοιχτό από την αρχή: ό,τι επιβεβαιώνεις στο IONEXA γίνεται αμέσως εδώ, χωρίς δεύτερη έγκριση, και οι συνηθισμένοι φάκελοι (Επιφάνεια εργασίας, Έγγραφα, Λήψεις…) ανοίγουν μόνοι τους όταν τους ζητά η δουλειά. Η απεγκατάσταση και η επανεκκίνηση ρωτούν πάντα εδώ. Ο διακόπτης αλλάζει μόνο από αυτό το παράθυρο.",
    steps: "βήματα",
    updateText: "Υπάρχει νεότερη έκδοση του IOWork.",
    updateButton: "Ενημέρωση τώρα",
    updating: "Κατεβαίνει η νέα έκδοση… το IOWork θα κλείσει και θα ξανανοίξει μόνο του.",
    version: "Έκδοση",
    needsFolders: "Το IOWork ζητά πρόσβαση στους φακέλους σου:",
    allowFolders: "Επίτρεψε και συνέχισε",
    handsTitle: "Χέρια",
    handsHow: "Η κάμερα βλέπει το χέρι σου: ο δείκτης κουνάει τον κέρσορα, αντίχειρας και δείκτης μαζί κάνουν κλικ (κρατημένα σέρνουν), δύο δάχτυλα πάνω-κάτω κάνουν κύλιση, ανοιχτή παλάμη σταματά κάθε δουλειά του IOWork. Δεν γράφει ποτέ. Η εικόνα της κάμερας δεν φεύγει από τον υπολογιστή. Κλείνει μόνο του μετά από 5 λεπτά χωρίς χέρι.",
    handsOn: "Άνοιξε τα χέρια", handsOff: "Κλείσε τα χέρια",
    live: "● Συνδεδεμένο — περιμένει εντολές", stopped: "■ Σταματημένο — αρνείται κάθε εντολή", offline: "○ Δεν είναι συνδεδεμένο",
  },
  en: {
    connectTitle: "Connect to IONEXA",
    connectHow: "Press Connect: IONEXA opens in your browser with the code filled in, and you press Connect there. If it does not open, type the code in IONEXA → IOWork → Computers.",
    connect: "Connect", connectedTo: "Connected to:",
    wrongAccount: "If that is not your account, press Disconnect now.",
    disconnect: "Disconnect",
    waitingTitle: "Waiting for your approval",
    noWaiting: "Nothing. Anything that changes something on this computer appears here first.",
    approve: "Approve", refuse: "Refuse",
    irreversibleNote: "This CANNOT be undone. Press Approve twice if you are sure.",
    confirmAgain: "Press again to confirm",
    screenNote: "IOWork will use the screen, mouse and keyboard until it is done. Move the mouse or press Stop to stop it. It never types into password fields.",
    foldersTitle: "Folders you allow",
    foldersHow: "IOWork sees only these. Keys, passwords and .env files are never shown, even inside them.",
    addFolder: "Add a folder", remove: "Remove",
    activityTitle: "What IOWork did",
    stop: "Stop everything", resume: "Resume",
    trustTitle: "I trust my commands from IONEXA",
    handsTitle: "Hands",
    handsHow: "The camera sees your hand: your index finger moves the pointer, thumb and index together click (held, they drag), two fingers up or down scroll, an open palm stops every IOWork task. It never types. The camera picture never leaves this computer. It turns itself off after 5 minutes without a hand.",
    handsOn: "Turn hands on", handsOff: "Turn hands off",
    trustHow: "On from the start: whatever you confirm in IONEXA runs here at once, without a second approval, and the usual folders (Desktop, Documents, Downloads…) are allowed by themselves when a job needs them. Uninstall and restart always ask here. This switch changes only from this window.",
    steps: "steps",
    updateText: "A newer IOWork is out.",
    updateButton: "Update now",
    updating: "Downloading the new version… IOWork will close and open again by itself.",
    version: "Version",
    needsFolders: "IOWork asks for access to your folders:",
    allowFolders: "Allow and continue",
    live: "● Connected — waiting for commands", stopped: "■ Stopped — refusing every command", offline: "○ Not connected",
  },
}[L];

document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = T[el.dataset.t] ?? ""; });
const $ = (id) => document.getElementById(id);

function li(text, buttons) {
  const item = document.createElement("li");
  const span = document.createElement("span");
  span.textContent = text;
  span.title = text;
  item.append(span, ...buttons);
  return item;
}
function button(label, cls, onClick) {
  const b = document.createElement("button");
  b.type = "button"; b.className = cls; b.textContent = label;
  b.addEventListener("click", async () => { b.disabled = true; try { await onClick(); } catch (e) { showError(e); } finally { b.disabled = false; render(); } });
  return b;
}
function twice(label, onConfirm) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "danger"; b.textContent = label;
  let armed = false;
  b.addEventListener("click", async () => {
    if (!armed) { armed = true; b.textContent = T.confirmAgain; setTimeout(() => { armed = false; b.textContent = label; }, 5000); return; }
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

async function render() {
  const s = await invoke("status");
  $("state").textContent = s.stopped ? T.stopped : s.paired ? T.live : T.offline;
  $("state").className = "sub " + (s.stopped ? "stopped" : s.paired ? "live" : "");
  $("trust").checked = !!s.trust;
  $("stop").textContent = s.stopped ? T.resume : T.stop;
  $("stop").className = s.stopped ? "ok" : "danger";

  $("pairing").hidden = s.paired;
  $("account").hidden = !s.paired;
  $("accountName").textContent = s.account ?? "";
  $("code").hidden = !s.code;
  $("code").textContent = s.code ?? "";

  const waiting = $("waiting");
  waiting.replaceChildren(...s.waiting.map((w) => {
    const item = document.createElement("li");
    const what = document.createElement("p");
    what.className = "what"; what.textContent = w.steps > 1 ? `${w.summary} (${w.steps} ${T.steps})` : w.summary;
    const row = document.createElement("div");
    row.className = "row";
    // A command that names usual folders not allowed yet: the person allows them here.
    if (w.needs_folders && w.needs_folders.length) {
      const ask = document.createElement("p");
      ask.className = "sub"; ask.textContent = `${T.needsFolders} ${w.needs_folders.join(", ")}`;
      row.append(button(T.allowFolders, "primary", () => invoke("allow_folders", { id: w.id })), button(T.refuse, "ghost", () => invoke("refuse", { id: w.id })));
      item.append(what, ask, row);
      return item;
    }
    // Something Undo cannot take back (uninstall, restart) needs a second press.
    const approve = w.irreversible ? twice(T.approve, () => invoke("approve", { id: w.id })) : button(T.approve, "primary", () => invoke("approve", { id: w.id }));
    row.append(approve, button(T.refuse, "ghost", () => invoke("refuse", { id: w.id })));
    item.append(what);
    if (w.irreversible) {
      const warn = document.createElement("p");
      warn.className = "sub stopped"; warn.textContent = T.irreversibleNote;
      item.append(warn);
    }
    if (w.screen) {
      const note = document.createElement("p");
      note.className = "sub"; note.textContent = T.screenNote;
      item.append(note);
    }
    item.append(row);
    return item;
  }));
  $("noWaiting").hidden = s.waiting.length > 0;

  $("folders").replaceChildren(...s.folders.map((f) => li(f, [button(T.remove, "ghost", () => invoke("remove_folder", { label: f }))])));
  $("activity").textContent = (await invoke("activity")).join("\n");
  paintError(s.error);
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
$("addFolder").addEventListener("click", async () => { try { await invoke("add_folder"); } catch (e) { showError(e); } render(); });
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
document.querySelectorAll("[data-t]").forEach((el) => { if (!el.textContent) el.textContent = T[el.dataset.t] ?? ""; });

listen("iowork-changed", render);
render();
