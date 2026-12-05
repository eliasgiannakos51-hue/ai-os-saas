// The window that stays on top while Pilot uses the mouse and keyboard, or
// while an approved restart counts down (../src-tauri/src/main.rs
// run_screen_blocking, run_restart_blocking). Its one button stops it.
const el = (navigator.language || "en").toLowerCase().startsWith("el");
const text = document.getElementById("text");
const stop = document.getElementById("stop");
const restart = Number(window.__IOWORK_RESTART || 0);
if (restart > 0) {
  let left = restart;
  const show = () => { text.textContent = el ? `Επανεκκίνηση σε ${left}″ — αποθήκευσε τη δουλειά σου` : `Restarting in ${left}s — save your work`; };
  show();
  setInterval(() => { if (left > 0) { left -= 1; show(); } }, 1000);
  stop.textContent = el ? "Ακύρωση" : "Cancel";
} else {
  text.textContent = el ? "Το IOWork χειρίζεται τον υπολογιστή" : "IOWork is using this computer";
  stop.textContent = el ? "■ Σταμάτα" : "■ Stop";
}
stop.addEventListener("click", () => window.__TAURI__.core.invoke("stop_screen"));
