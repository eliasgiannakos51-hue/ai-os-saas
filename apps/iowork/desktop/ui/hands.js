// THE HANDS WINDOW (../src-tauri/src/hand_control.rs opens it): the camera,
// the hand tracker, and what the hand does sent to IOWork as a point and
// «pressed / released». The picture never leaves this window.
//
// The tracker is MediaPipe's hand landmarker (Apache-2.0, Google): its code
// is inside the app (vendor/mediapipe, from the npm package at build time,
// .github/workflows/iowork-desktop.yml); its model file is fetched once from
// Google's own address. The gesture rules are gestures.js, held equal to
// IONEXA's by scripts/tests/assistant-gestures.test.mjs.
import { readHand, PointerFilter, Held } from "./gestures.js";

const { invoke } = window.__TAURI__.core;
const el = (navigator.language || "en").toLowerCase().startsWith("el");
const W = el
  ? { starting: "Ανοίγει η κάμερα…", ready: "Δείξε το χέρι σου στην κάμερα", seen: "Βλέπω το χέρι σου", none: "Δεν βλέπω χέρι", stopped: "Σταμάτησαν όλα", failed: "Η κάμερα δεν άνοιξε. Δώσε άδεια στο IOWork: Ρυθμίσεις συστήματος → Απόρρητο και ασφάλεια → Κάμερα.", off: "Κλείσε τα χέρια" }
  : { starting: "Starting the camera…", ready: "Show your hand to the camera", seen: "I see your hand", none: "No hand in sight", stopped: "Everything stopped", failed: "The camera did not start. Allow IOWork in System Settings → Privacy & Security → Camera.", off: "Turn hands off" };
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const PALM_MS = 450;
/** Scrolling: lines per tenth of the camera's height moved with two fingers. */
const SCROLL_PER_TENTH = 3;

const state = document.getElementById("state");
const video = document.getElementById("cam");
const dots = document.getElementById("dots").getContext("2d");
const say = (t) => { state.textContent = t; };
document.getElementById("off").textContent = W.off;
document.getElementById("off").addEventListener("click", () => invoke("hand_mode", { on: false }));
// Closing the window lets go of the mouse, whatever was held.
window.addEventListener("beforeunload", () => { invoke("hand_button", { down: false }).catch(() => {}); });

function draw(lm) {
  dots.clearRect(0, 0, 240, 180);
  if (!lm) return;
  dots.fillStyle = "#38bdf8";
  for (const p of lm) { dots.beginPath(); dots.arc(p.x * 240, p.y * 180, 2.5, 0, Math.PI * 2); dots.fill(); }
}

async function start() {
  say(W.starting);
  let landmarker;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
    video.srcObject = stream;
    await video.play();
    const { FilesetResolver, HandLandmarker } = await import("./vendor/mediapipe/vision_bundle.mjs");
    const fileset = await FilesetResolver.forVisionTasks("./vendor/mediapipe/wasm");
    landmarker = await HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 1,
    });
  } catch {
    say(W.failed);
    return;
  }
  say(W.ready);
  const filter = new PointerFilter();
  const palm = new Held(PALM_MS);
  let pinching = false;
  let scrollFrom = null;
  let lastTime = -1;
  const loop = () => {
    requestAnimationFrame(loop);
    if (video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const lm = landmarker.detectForVideo(video, performance.now()).landmarks?.[0];
    draw(lm);
    const hand = readHand(lm, pinching);
    if (!hand) {
      if (pinching) { pinching = false; invoke("hand_button", { down: false }); }
      filter.reset();
      scrollFrom = null;
      palm.step(false, performance.now());
      say(W.none);
      return;
    }
    say(W.seen);
    if (palm.step(hand.openPalm, performance.now())) { say(W.stopped); invoke("hand_stop"); return; }
    if (hand.twoFingers) {
      // Two fingers move the page, not the pointer.
      if (scrollFrom === null) scrollFrom = hand.point.y;
      const tenths = (hand.point.y - scrollFrom) * 10;
      if (Math.abs(tenths) >= 1) { invoke("hand_scroll", { lines: Math.round(tenths * SCROLL_PER_TENTH) }); scrollFrom = hand.point.y; }
      return;
    }
    scrollFrom = null;
    const p = filter.next(hand.point);
    invoke("hand_move", { x: p.x, y: p.y });
    if (hand.pinch !== pinching) { pinching = hand.pinch; invoke("hand_button", { down: pinching }); }
  };
  requestAnimationFrame(loop);
}

start();
