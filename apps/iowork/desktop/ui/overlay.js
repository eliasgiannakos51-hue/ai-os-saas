// The window that stays on top while Pilot uses the mouse and keyboard
// (../src-tauri/src/main.rs start_screen_task). Its one button stops it.
const el = (navigator.language || "en").toLowerCase().startsWith("el");
document.getElementById("text").textContent = el ? "Ο Pilot χειρίζεται τον υπολογιστή" : "Pilot is using this computer";
const stop = document.getElementById("stop");
stop.textContent = el ? "■ Σταμάτα" : "■ Stop";
stop.addEventListener("click", () => window.__TAURI__.core.invoke("stop_screen"));
