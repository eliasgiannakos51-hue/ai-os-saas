// The window that stays on top while Pilot uses the mouse and keyboard, or
// while an approved restart counts down (../src-tauri/src/main.rs
// start_screen_task, start_restart_countdown). Its one button stops it.
const el = (navigator.language || "en").toLowerCase().startsWith("el");
const text = document.getElementById("text");
const stop = document.getElementById("stop");
const restart = Number(new URLSearchParams(location.search).get("restart") || 0);
if (restart > 0) {
  let left = restart;
  const show = () => { text.textContent = el ? `Επανεκκίνηση σε ${left}″ — αποθήκευσε τη δουλειά σου` : `Restarting in ${left}s — save your work`; };
  show();
  setInterval(() => { if (left > 0) { left -= 1; show(); } }, 1000);
  stop.textContent = el ? "Ακύρωση" : "Cancel";
} else {
  text.textContent = el ? "Ο Pilot χειρίζεται τον υπολογιστή" : "Pilot is using this computer";
  stop.textContent = el ? "■ Σταμάτα" : "■ Stop";
}
stop.addEventListener("click", () => window.__TAURI__.core.invoke("stop_screen"));
