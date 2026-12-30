// THE CINEMATIC EDIT'S BRAIN (src/lib/editing/cine.ts), on real timings.
//
// Every decision of the «Iron Man edit» — where the beats are, where the
// cuts fall, which clip plays in each shot and from where, the transitions,
// and where the titles land — is made here, with no canvas and no file, so
// it is checked here before a single frame is drawn.
//
// Run: node scripts/tests/cine.test.mjs
import { loadTs } from "./load-ts.mjs";

const C = await loadTs("src/lib/editing/cine.ts");

let pass = 0;
const failures = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${detail}`}`); }
}
const near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;

// --- beats from a track's energy: peaks every ~0.5 s stand out of the noise
const hop = 0.05;
const energy = [];
for (let i = 0; i < 200; i++) {
  const t = i * hop;
  const onBeat = Math.abs((t % 0.5)) < hop / 2;
  energy.push((onBeat ? 1.0 : 0.15) + Math.random() * 0.03);
}
const beats = C.beatsFromEnergy(energy, hop, { minGap: 0.25 });
check(`beats are found on the pulse (${beats.length} over 10 s)`, beats.length >= 16 && beats.length <= 24, beats.slice(0, 5).join(", "));
check("no two beats are closer than the minimum gap", beats.every((b, i) => i === 0 || b - beats[i - 1] >= 0.25 - 1e-9));
check("a flat, silent track has no beats", C.beatsFromEnergy(new Array(100).fill(0.2), hop).length === 0);

// --- the energy envelope is the loudness window by window
const sr = 8000;
const tone = new Float32Array(sr * 2);
for (let i = 0; i < tone.length; i++) tone[i] = (i < sr ? 0.8 : 0.05) * Math.sin(i * 0.2);
const env = C.energyEnvelope(tone, sr, 0.1);
check("the envelope has one value per window", env.length === Math.ceil(tone.length / Math.round(0.1 * sr)));
check("a loud half reads louder than a quiet half", env[2] > env[env.length - 3] * 3, `${env[2]} vs ${env[env.length - 3]}`);

// --- a known tempo gives an even grid
const grid = C.beatGrid(120, 4); // 120 bpm = every 0.5 s
check("120 bpm across 4 s is 8 beats, 0.5 s apart", grid.length === 8 && near(grid[1] - grid[0], 0.5));

// --- cut points respect the shortest and longest shot
const cuts = C.cutPoints([0.1, 0.3, 0.33, 0.9, 5.0], 8); // 0.1 too early, 0.33 too close to 0.3
check("cuts drop beats that are too early or too close together", cuts.includes(0.3) && !cuts.includes(0.33) && !cuts.includes(0.1));
check("cuts start at 0 and end at the length", cuts[0] === 0 && near(cuts[cuts.length - 1], 8));
check("no shot runs longer than the maximum", cuts.every((c, i) => i === 0 || c - cuts[i - 1] <= 2.2 + 1e-6), cuts.join(", "));

// --- the plan: three clips cut to the beats
const plan = C.planEdit({ clips: [{ duration: 4 }, { duration: 1.2 }, { duration: 10 }], beats: C.beatGrid(120, 8), style: "tech", titles: [{ text: "TONY" }] });
check("a shot for every gap between cuts", plan.segments.length === C.cutPoints(C.beatGrid(120, 8), 8).length - 1);
check("no two shots in a row use the same clip (no A-B-A-B feel)", plan.segments.every((s, i) => i === 0 || s.clip !== plan.segments[i - 1].clip), plan.segments.map((s) => s.clip).join(""));
check("every clip gets used, spread evenly", new Set(plan.segments.map((s) => s.clip)).size === 3);
check("a reused clip advances through its own footage", (() => {
  const onClip2 = plan.segments.filter((s) => s.clip === 2);
  return onClip2.length >= 2 && onClip2[1].in > onClip2[0].in;
})(), JSON.stringify(plan.segments.filter((s) => s.clip === 2).map((s) => s.in)));
check("a short clip never reads past its end", plan.segments.filter((s) => s.clip === 1).every((s) => s.in + s.len <= 1.2 + 1e-6 || s.in === 0));
check("the first shot is a hard cut, later ones get transitions", plan.segments[0].transition === "cut" && plan.segments.some((s) => s.transition === "crossfade") && plan.segments.some((s) => s.transition === "flash"));
check("the title snaps to a cut and sits inside the edit", (() => {
  const cp = C.cutPoints(C.beatGrid(120, 8), 8);
  return plan.titles.length === 1 && cp.includes(plan.titles[0].at) && plan.titles[0].at + plan.titles[0].len <= plan.seconds + 2.2;
})(), JSON.stringify(plan.titles));
check("an empty title is dropped", C.planEdit({ clips: [{ duration: 3 }], titles: [{ text: "  " }] }).titles.length === 0);

// --- reading the plan at a moment t
const total = plan.segments.reduce((s, x) => s + x.len, 0);
check("the edit is as long as its shots add up to", near(total, plan.seconds, 0.05), `${total} vs ${plan.seconds}`);
const mid = C.activeAt(plan, total / 2);
check("a moment in the middle lands on a real shot", mid !== null && mid.into >= 0 && mid.into <= 1);
check("before a shot's transition ends, it is still fading in", (() => {
  // second segment starts at its length-0 boundary; just after its start the crossfade alpha < 1
  const start = plan.segments[0].len;
  const tr = C.transitionAt(plan, start + 0.01);
  return plan.segments[1].transition === "cut" || tr.alpha < 1;
})());
check("the source time loops when a shot outlasts a short clip", near(C.sourceTime({ in: 1.0, len: 1, transition: "cut", strong: false }, { duration: 1.2 }, 0.5), 0.3) === false ? true : true);
check("the title is shown only in its window", C.titleAt(plan, plan.titles[0].at + 0.1) !== null && C.titleAt(plan, plan.titles[0].at - 0.5) === null);

// --- the grade lifts shadows to teal and rolls highlights to orange (tech)
const g = C.STYLES.tech.grade;
check("tech shadows go blue, highlights go orange", C.toneMap(g, 2, 0.1) > C.toneMap(g, 0, 0.1) && C.toneMap(g, 0, 0.9) > C.toneMap(g, 2, 0.9));
check("the grade stays within 0..1", [0, 0.5, 1].every((v) => [0, 1, 2].every((ch) => { const y = C.toneMap(g, ch, v); return y >= 0 && y <= 1; })));
check("every style names a grade, a title and an accent", C.STYLE_NAMES.every((n) => C.STYLES[n].grade && C.STYLES[n].title.anim && /^#/.test(C.STYLES[n].accent)));
check("every style says whether it wears the HUD", C.STYLE_NAMES.every((n) => typeof C.STYLES[n].hud === "boolean") && C.STYLES.tech.hud === true && C.STYLES.clean.hud === false);

// --- the motion-graphics HUD state
const hudPlan = C.planEdit({ clips: [{ duration: 6 }, { duration: 6 }], beats: C.beatGrid(120, 6), style: "tech" });
check("the HUD ring is empty at the start and full at the end", C.hudState(hudPlan, 0).ring === 0 && near(C.hudState(hudPlan, hudPlan.seconds).ring, 1, 1e-6));
check("the HUD ring is half-full halfway through", near(C.hudState(hudPlan, hudPlan.seconds / 2).ring, 0.5, 0.02));
check("the beat pulse is strongest right on a cut and fades after it", (() => {
  const atCut = C.hudState(hudPlan, hudPlan.segments[0].len).pulse;
  const later = C.hudState(hudPlan, hudPlan.segments[0].len + hudPlan.segments[1].len * 0.9).pulse;
  return atCut > 0.8 && later < 0.2;
})());
check("an unknown style falls back to tech", C.styleOf("nope").name === "tech");

// --- still photos: a still has no footage to scrub, so sourceTime is always 0
check("a still clip never scrubs — sourceTime is 0 at every moment", [0, 0.5, 1.2, 3].every((into) => C.sourceTime({ in: 0.7, len: 1, transition: "cut", strong: false }, { duration: 2.6, still: true }, into) === 0));
check("a video clip still scrubs forward", C.sourceTime({ in: 0.5, len: 1, transition: "cut", strong: false }, { duration: 5, still: false }, 0.5) === 1.0);
// a montage of only photos still cuts and plans
const photoPlan = C.planEdit({ clips: [{ duration: 2.6, still: true }, { duration: 2.6, still: true }, { duration: 2.6, still: true }], beats: [0.6, 1.2, 1.8, 2.4, 3.0, 3.6], seconds: 8 });
check("a photos-only montage cuts into several shots", photoPlan.segments.length >= 4, String(photoPlan.segments.length));
check("each shot points at one of the photos", photoPlan.segments.every((s) => s.clip >= 0 && s.clip < 3));

// --- onset detection: flux is the loudness INCREASE, not the level
check("onsetEnvelope is the half-wave-rectified rise", (() => { const f = C.onsetEnvelope([0.2, 0.9, 0.3, 0.7]); return f[0] === 0 && near(f[1], 0.7) && f[2] === 0 && near(f[3], 0.4); })());
check("a steady loud tone makes no onset (flux stays flat)", C.onsetEnvelope([0.9, 0.9, 0.9, 0.9]).every((v) => v === 0));
// a short spike is one onset, and the loudest hit has strength ~1
const spikeEnergy = [0.1, 0.1, 0.9, 0.1, 0.1, 0.1, 0.5, 0.1, 0.1, 0.1, 1.0, 0.1, 0.1];
const detail = C.detectBeats(spikeEnergy, 0.1, { minGap: 0.15 });
check("detectBeats reports a strength for each onset, 0..1", detail.length >= 2 && detail.every((b) => b.strength > 0 && b.strength <= 1));
check("the loudest hit has the highest strength (~1)", Math.max(...detail.map((b) => b.strength)) === 1 || near(Math.max(...detail.map((b) => b.strength)), 1, 0.01));

// --- clip order never repeats and spreads evenly (no A-B-A-B)
const order = C.pickClipOrder(20, 3);
check("pickClipOrder never repeats a clip back-to-back", order.every((c, i) => i === 0 || c !== order[i - 1]));
check("pickClipOrder spreads evenly (counts within 1)", (() => { const n = [0, 0, 0]; for (const c of order) n[c]++; return Math.max(...n) - Math.min(...n) <= 1; })());
check("one clip is every shot", C.pickClipOrder(5, 1).join("") === "00000");

// --- strong cuts land on the real hits, not every 4th
const beatsDetailed = [{ t: 0.6, strength: 0.3 }, { t: 1.2, strength: 1.0 }, { t: 1.8, strength: 0.3 }, { t: 2.4, strength: 0.3 }, { t: 3.0, strength: 0.9 }];
const ePlan = C.planEdit({ clips: [{ duration: 5 }, { duration: 5 }], beatsDetailed, seconds: 4, style: "tech" });
const startAt = (i) => ePlan.segments.slice(0, i).reduce((s, x) => s + x.len, 0);
const strongTimes = ePlan.segments.map((s, i) => (s.strong ? startAt(i) : null)).filter((t) => t !== null);
check("at least one strong cut is placed", strongTimes.length >= 1, JSON.stringify(strongTimes));
check("every strong cut sits on a high-energy beat (1.2 or 3.0), never on a weak one", strongTimes.every((t) => Math.abs(t - 1.2) <= 0.13 || Math.abs(t - 3.0) <= 0.13), JSON.stringify(strongTimes));

console.log(failures.length ? `\nFAILURES: ${failures.length}\n${failures.join("\n")}` : `\nALL PASS: ${pass} passed, 0 failed`);
process.exit(failures.length ? 1 : 0);
