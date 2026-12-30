/**
 * DRAWING ONE FRAME of the cinematic edit on a canvas (the plan is
 * lib/editing/cine.ts). The source clips all play at once, muted and
 * looping, and this picks which one shows at time t and paints it with the
 * style — grade, glow, vignette, grain — then the kinetic title over it.
 * No seeking, so the preview and the recording stay smooth.
 *
 * Canvas-only, so it runs in the browser; the geometry it leans on
 * (activeAt, transitionAt, titleAt) is the tested part in cine.ts.
 */
import { activeAt, hudState, titleAt, transitionAt, type EditPlan } from "@/lib/editing/cine";

export type Source = { el: CanvasImageSource; w: number; h: number; still?: boolean };

/** Cover-fit a source into w×h (fills the frame, centre-cropped), with an optional extra zoom and pan. */
function cover(ctx: CanvasRenderingContext2D, src: Source, w: number, h: number, dx = 0, zoom = 1, dy = 0) {
  if (!src.w || !src.h) return;
  const scale = Math.max(w / src.w, h / src.h) * zoom;
  const dw = src.w * scale, dh = src.h * scale;
  try { ctx.drawImage(src.el, (w - dw) / 2 + dx, (h - dh) / 2 + dy, dw, dh); } catch { /* a video not ready yet */ }
}

/**
 * A slow pan-and-zoom for a still photo (the «Ken Burns» move), so a
 * photograph is never frozen on screen. `into` is 0..1 through the shot;
 * `index` just turns the pan a different way shot to shot. The zoom stays
 * above 1 so the pan never shows an edge.
 */
export function kenBurns(index: number, into: number): { zoom: number; dx: number; dy: number } {
  const p = Math.min(1, Math.max(0, into));
  const zoom = 1.06 + 0.1 * p; // 1.06 → 1.16 across the shot
  const dir = index % 4;
  const travel = 0.04 * p; // up to 4% of the frame
  const dx = (dir === 0 ? 1 : dir === 2 ? -1 : 0) * travel;
  const dy = (dir === 1 ? 1 : dir === 3 ? -1 : 0) * travel;
  return { zoom, dx, dy };
}

let scratch: HTMLCanvasElement | null = null;
function scratchOf(w: number, h: number): CanvasRenderingContext2D {
  if (!scratch) scratch = document.createElement("canvas");
  if (scratch.width !== w || scratch.height !== h) { scratch.width = w; scratch.height = h; }
  return scratch.getContext("2d")!;
}

/**
 * The whole frame. `sources` are the clips in the plan's clip order; `t` is
 * seconds into the edit. `seed` varies the grain.
 */
export function drawCineFrame(ctx: CanvasRenderingContext2D, plan: EditPlan, t: number, sources: Source[], w: number, h: number, seed = 0) {
  const grade = plan.style.grade;
  const a = activeAt(plan, t);
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);

  // The active clip, with the one before it crossfading under it.
  if (a) {
    const tr = transitionAt(plan, t);
    const cur = sources[a.seg.clip % Math.max(1, sources.length)];
    const prevSeg = a.index > 0 ? plan.segments[a.index - 1] : null;
    if (prevSeg && tr.alpha < 1 && (tr.kind === "crossfade" || tr.kind === "flash")) {
      const prev = sources[prevSeg.clip % Math.max(1, sources.length)];
      if (prev) cover(ctx, prev, w, h);
      ctx.globalAlpha = tr.alpha;
    }
    // A whip smears the new shot in from the side.
    const dx = tr.kind === "whip" ? (1 - tr.alpha) * w * 0.4 : 0;
    if (cur) {
      // A still photo gets a slow Ken-Burns move so it is never frozen.
      const kb = cur.still ? kenBurns(a.index, a.into) : null;
      cover(ctx, cur, w, h, dx + (kb ? kb.dx * w : 0), kb ? kb.zoom : 1, kb ? kb.dy * h : 0);
    }
    ctx.globalAlpha = 1;
  }

  // GRADE: contrast and saturation on the frame, then a teal wash on the
  // darks (multiply) and an orange wash on the brights (screen) — the
  // tone split cine.ts.toneMap describes, fast enough every frame.
  const sctx = scratchOf(w, h);
  sctx.clearRect(0, 0, w, h);
  sctx.filter = `contrast(${grade.contrast}) saturate(${grade.saturate})`;
  sctx.drawImage(ctx.canvas, 0, 0);
  sctx.filter = "none";
  ctx.drawImage(sctx.canvas, 0, 0);
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = `rgba(${Math.round(grade.shadow[0] * 90)}, ${Math.round(grade.shadow[1] * 110)}, ${Math.round(grade.shadow[2] * 130)}, 0.22)`;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "screen";
  ctx.fillStyle = `rgba(${Math.round(grade.highlight[0] * 110)}, ${Math.round(grade.highlight[1] * 80)}, ${Math.round(grade.highlight[2] * 50)}, ${0.14})`;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // GLOW: blur a brightened copy and screen it back for the bloom.
  if (grade.glow > 0.01) {
    sctx.clearRect(0, 0, w, h);
    sctx.filter = `brightness(1.8) contrast(2.2) blur(${Math.round(h / 60)}px)`;
    sctx.drawImage(ctx.canvas, 0, 0);
    sctx.filter = "none";
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = grade.glow;
    ctx.drawImage(sctx.canvas, 0, 0);
    ctx.restore();
  }

  // VIGNETTE.
  if (grade.vignette > 0.01) {
    const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${grade.vignette})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  // A FLASH on a strong beat.
  const tr = transitionAt(plan, t);
  if (tr.kind === "flash" && tr.alpha < 1) {
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = (1 - tr.alpha) * plan.style.flash;
    ctx.fillStyle = plan.style.accent;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // GRAIN — fine specks, so it reads as film grain, not blocks.
  if (grade.grain > 0.01) {
    ctx.save();
    ctx.globalAlpha = grade.grain * 0.8;
    ctx.globalCompositeOperation = "overlay";
    const dot = Math.max(1.5, h / 360);
    for (let i = 0; i < 700; i++) {
      const x = ((Math.sin((i + seed) * 12.9898) * 43758.5453) % 1 + 1) % 1 * w;
      const y = ((Math.sin((i + seed) * 78.233) * 12543.1234) % 1 + 1) % 1 * h;
      ctx.fillStyle = i % 2 ? "#fff" : "#000";
      ctx.fillRect(x, y, dot, dot);
    }
    ctx.restore();
  }

  // THE MOTION GRAPHICS — the «Apple-Watch» HUD: a progress ring, corner
  // brackets and a beat pulse, kept thin so it frames the shot, not covers it.
  if (plan.style.hud) drawHud(ctx, plan, t, w, h);

  // THE KINETIC TITLE.
  const titled = titleAt(plan, t);
  if (titled) drawTitle(ctx, plan, titled.card.text, titled.progress, w, h);
  ctx.restore();
}

function drawHud(ctx: CanvasRenderingContext2D, plan: EditPlan, t: number, w: number, h: number) {
  const { ring, pulse } = hudState(plan, t);
  const accent = plan.style.accent;
  const m = Math.round(Math.min(w, h) * 0.05); // margin from the edge
  const unit = Math.min(w, h);
  ctx.save();
  ctx.globalAlpha = 0.9;

  // Corner brackets, top-left and bottom-right, that flick brighter on a beat.
  const arm = unit * 0.06;
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.5, unit * 0.004);
  ctx.globalAlpha = 0.5 + 0.5 * pulse;
  ctx.beginPath();
  ctx.moveTo(m, m + arm); ctx.lineTo(m, m); ctx.lineTo(m + arm, m);
  ctx.moveTo(w - m, h - m - arm); ctx.lineTo(w - m, h - m); ctx.lineTo(w - m - arm, h - m);
  ctx.stroke();

  // The progress ring, bottom-left — a track plus the filled arc of the edit.
  const r = unit * 0.05;
  const cx = m + r + unit * 0.02, cy = h - m - r - unit * 0.02;
  ctx.globalAlpha = 0.25;
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(2, unit * 0.008);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 0.95;
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + ring * Math.PI * 2); ctx.stroke();

  // A dot at the ring's head that swells on the beat.
  const hx = cx + r * Math.cos(-Math.PI / 2 + ring * Math.PI * 2);
  const hy = cy + r * Math.sin(-Math.PI / 2 + ring * Math.PI * 2);
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(hx, hy, Math.max(2, unit * 0.006) * (1 + pulse), 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawTitle(ctx: CanvasRenderingContext2D, plan: EditPlan, text: string, progress: number, w: number, h: number) {
  const st = plan.style.title;
  const shown = st.caps ? text.toUpperCase() : text;
  const size = Math.round(h * 0.12);
  // in for the first third, hold, out for the last fifth
  const inAmt = Math.min(1, progress / 0.33);
  const outAmt = progress > 0.8 ? 1 - (progress - 0.8) / 0.2 : 1;
  const alpha = Math.min(inAmt, outAmt);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `${st.weight} ${size}px ${st.font}`;
  ctx.textBaseline = "alphabetic";
  const spaced = st.track > 0 ? shown.split("").join("\u200a\u200a") : shown;
  const metrics = ctx.measureText(spaced);
  const tx = (w - metrics.width) / 2 + (st.anim === "whip" ? (1 - inAmt) * w * 0.3 : 0);
  const ty = h * 0.62 + (st.anim === "rise" ? (1 - inAmt) * h * 0.06 : 0);
  const scale = st.anim === "pop" ? 0.8 + inAmt * 0.2 : 1;
  ctx.translate(w / 2, ty);
  ctx.scale(scale, scale);
  ctx.translate(-w / 2, 0);
  // accent bar above the word
  ctx.fillStyle = plan.style.accent;
  ctx.fillRect(tx, ty - size - h * 0.02, Math.min(metrics.width, size * 1.2) * inAmt, h * 0.012);
  ctx.fillStyle = "#fff";
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = size * 0.1;
  const clip = st.anim === "type" ? spaced.slice(0, Math.ceil(spaced.length * inAmt)) : spaced;
  ctx.fillText(clip, tx, ty);
  ctx.restore();
}
