/**
 * THE GAME PLAYS BY ITSELF BEFORE ANYBODY DOES (the owner's «11. GAMES»: «το
 * Ionexa παίζει 20 φορές πριν το δείξει και διορθώνει ό,τι κολλάει»).
 *
 * NO MODEL AND NO SERVER: the game's own sealed file is opened in a hidden
 * frame with a hand in front of it. The hand keeps its own clock, so ten
 * seconds of play pass in the time the computer needs to draw them; it presses
 * the keys and the buttons of the page by a different throw each round, and says back what
 * went wrong: an error, a promise nobody caught, a screen on which nothing was ever
 * drawn or written. A round that does not answer at all is a game that hangs.
 *
 * WHAT IT CANNOT SEE is whether the game is fun, or whether it can be won.
 * The screen says what was tried, in those words.
 *
 * Pure: scripts/tests/games-stage.test.mjs runs the verdicts; the hand itself
 * is played in a browser by scripts/tests/games-stage.prodtest.mjs.
 */
export const PLAY_ROUNDS = 20;
/** Frames of one round: ten seconds of play. */
export const PLAY_FRAMES = 600;
/** How long one round may take on the real clock before the game counts as hung. */
export const ROUND_LIMIT_MS = 15_000;

export type RoundReport = { errors: string[]; drawn: boolean; frameMs: number };
export type PlayVerdict = { ok: boolean; rounds: number; hung: number; blank: boolean; errors: string[]; frameMs: number };

/** What a frame said, or null for anything that is not a round of this test. */
export function readRound(data: unknown, token: string): RoundReport | null {
  const r = (data as { ionexaPlay?: unknown; token?: unknown; errors?: unknown; drawn?: unknown; frameMs?: unknown } | null) ?? null;
  if (!r || r.ionexaPlay !== true || r.token !== token) return null;
  const errors = (Array.isArray(r.errors) ? r.errors : []).filter((e): e is string => typeof e === "string").map((e) => e.replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean);
  return { errors: [...new Set(errors)].slice(0, 5), drawn: r.drawn === true, frameMs: typeof r.frameMs === "number" && r.frameMs >= 0 ? r.frameMs : 0 };
}

/** All the rounds together; a null is a round that never answered. */
export function verdictOf(rounds: readonly (RoundReport | null)[]): PlayVerdict {
  const answered = rounds.filter((r): r is RoundReport => r !== null);
  const errors = [...new Set(answered.flatMap((r) => r.errors))].slice(0, 5);
  const hung = rounds.length - answered.length;
  // Nothing drawn in ANY round: one that ended on a still screen is not a blank game.
  const blank = answered.length > 0 && answered.every((r) => !r.drawn);
  const frameMs = answered.length > 0 ? answered.reduce((n, r) => n + r.frameMs, 0) / answered.length : 0;
  return { ok: errors.length === 0 && hung === 0 && !blank && rounds.length > 0, rounds: rounds.length, hung, blank, errors, frameMs };
}

/** What the model is asked to put right, in its own language of code: what happened, never a guess at why. */
export function repairWords(v: PlayVerdict): string {
  const said = [
    ...(v.errors.length > 0 ? [`errors: ${v.errors.join(" | ").slice(0, 260)}`] : []),
    ...(v.hung > 0 ? [`in ${v.hung} of ${v.rounds} plays the page stopped answering (a loop that never ends)`] : []),
    ...(v.blank ? ["nothing was ever drawn on the canvas or written on the page"] : []),
  ];
  return `The game was played by itself ${v.rounds} times with random keys and presses, and this happened: ${said.join("; ")}. Find the cause and fix it. Change nothing else.`.slice(0, 600);
}

/**
 * The hand, as the script that stands before the game's own. Plain old
 * JavaScript in a string: it runs inside the sealed frame, where there is
 * nothing to import.
 */
export function playScript(token: string, seed: number, frames = PLAY_FRAMES): string {
  return `<script>(function(){
var TOKEN=${JSON.stringify(token)},SEED=${Math.floor(seed)},FRAMES=${Math.floor(frames)};
var errors=[],drawn=false,now=0,ids=1,rafs=new Map(),timers=new Map(),realNow=performance.now.bind(performance),base=Date.now(),RealDate=Date,parentWindow=window.parent;
function bad(e){if(errors.length<5)errors.push(String(e&&e.message||e||"error"))}
addEventListener("error",function(e){bad(e.error||e.message)});
addEventListener("unhandledrejection",function(e){bad(e.reason)});
window.requestAnimationFrame=function(f){rafs.set(ids,f);return ids++};
window.cancelAnimationFrame=function(i){rafs.delete(i)};
performance.now=function(){return now};
window.Date=new Proxy(RealDate,{construct:function(T,a){return a.length?new T(...a):new T(base+now)},apply:function(){return new RealDate(base+now).toString()},get:function(T,k){return k==="now"?function(){return base+now}:T[k]}});
function timer(f,ms,again,args){timers.set(ids,{f:f,at:now+Math.max(1,Number(ms)||0),every:again?Math.max(4,Number(ms)||0):0,args:args});return ids++}
window.setTimeout=function(f,ms){return timer(f,ms,false,[].slice.call(arguments,2))};
window.setInterval=function(f,ms){return timer(f,ms,true,[].slice.call(arguments,2))};
window.clearTimeout=window.clearInterval=function(i){timers.delete(i)};
["fillRect","strokeRect","fill","stroke","fillText","strokeText","drawImage","putImageData"].forEach(function(k){var P=window.CanvasRenderingContext2D&&CanvasRenderingContext2D.prototype,f=P&&P[k];if(f)P[k]=function(){drawn=true;return f.apply(this,arguments)}});
function rnd(){SEED=(SEED*1103515245+12345)%2147483648;return SEED/2147483648}
var KEYS=[["ArrowLeft","ArrowLeft",37],["ArrowRight","ArrowRight",39],["ArrowUp","ArrowUp",38],["ArrowDown","ArrowDown",40],[" ","Space",32],["Enter","Enter",13],["a","KeyA",65],["d","KeyD",68],["w","KeyW",87],["s","KeyS",83],["1","Digit1",49],["2","Digit2",50]],held=null;
function key(type,k){var e=new KeyboardEvent(type,{key:k[0],code:k[1],keyCode:k[2],which:k[2],bubbles:true,cancelable:true});(document.activeElement||document.body||document).dispatchEvent(e)}
function press(){var all=[].slice.call(document.querySelectorAll("button,[role=button],canvas,input,select,summary,[onclick]")).filter(function(e){return e.getClientRects().length});if(!all.length)return;
var e=all[Math.floor(rnd()*all.length)],b=e.getBoundingClientRect(),o={clientX:b.left+rnd()*b.width,clientY:b.top+rnd()*b.height,bubbles:true,cancelable:true,pointerId:1,isPrimary:true,button:0};
["pointerdown","mousedown","pointerup","mouseup","click"].forEach(function(t){e.dispatchEvent(t.indexOf("pointer")===0&&window.PointerEvent?new PointerEvent(t,o):new MouseEvent(t,o))})}
function step(){now+=1000/60;
[].concat(Array.from(timers.entries())).forEach(function(p){var t=p[1];if(t.at>now||!timers.has(p[0]))return;if(t.every)t.at=now+t.every;else timers.delete(p[0]);try{typeof t.f==="function"?t.f.apply(window,t.args):(0,eval)(String(t.f))}catch(e){bad(e)}});
var due=Array.from(rafs.values());rafs.clear();due.forEach(function(f){try{f(now)}catch(e){bad(e)}})}
function play(){var done=0,spent=0,pipe=new MessageChannel(),text=document.body?document.body.innerText:"";
function end(){if(held)key("keyup",held);if(document.body&&(document.body.innerText.trim()||document.querySelector("svg,img")))drawn=drawn||document.body.innerText!==text||!document.querySelector("canvas");parentWindow.postMessage({ionexaPlay:true,token:TOKEN,errors:errors,drawn:drawn,frameMs:spent/Math.max(1,done)},"*")}
pipe.port1.onmessage=function(){var t=realNow();for(var i=0;i<60&&done<FRAMES;i++,done++){if(done%9===0){if(held)key("keyup",held);held=rnd()<0.85?KEYS[Math.floor(rnd()*KEYS.length)]:null;if(held)key("keydown",held)}if(done%23===0)press();step()}spent+=realNow()-t;done<FRAMES&&errors.length<5?pipe.port2.postMessage(0):end()};
pipe.port2.postMessage(0)}
addEventListener("load",function(){play()});
})();</script>`;
}
