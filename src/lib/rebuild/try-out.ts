/**
 * THE APP IS TRIED BEFORE ANYBODY SEES IT (docs/design/approved/07-Rebuild.png: «Ionexa
 * presses every button and fills every form before showing you»), behind the switch
 * "rebuild-stage".
 *
 * NO MODEL AND NO SERVER: the app's own sealed file is opened in a hidden frame with a hand
 * in front of it. The hand fills every field it can see with something that fits it, presses
 * every button once, goes on with whatever that brought to the screen, and says back how
 * many there were and what went wrong: an error, or a promise nobody caught. A hand that
 * never answers is an app that hangs.
 *
 * WHAT IT CANNOT SEE is whether the app does what was wanted. The screen says what was
 * tried, in those words.
 *
 * Pure: scripts/tests/rebuild-stage.test.mjs runs the verdicts; the hand itself works in a
 * browser, in scripts/tests/rebuild-stage.prodtest.mjs.
 */
export const TRY_LIMIT_MS = 30_000;
export const MOST_PRESSES = 160;
/** How long it may go on walking back and forth; well inside TRY_LIMIT_MS. */
export const WALK_MS = 12_000;
export type TryReport = { buttons: number; forms: number; fields: number; errors: string[]; blank: boolean };
export type TryVerdict = TryReport & { ok: boolean; hung: boolean };

const whole = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
/** What the frame said, or null for anything that is not this trial's answer. */
export function readTry(data: unknown, token: string): TryReport | null {
  const r = (data ?? null) as Record<string, unknown> | null;
  if (!r || r.ionexaTry !== true || r.token !== token) return null;
  const errors = (Array.isArray(r.errors) ? r.errors : []).filter((e): e is string => typeof e === "string").map((e) => e.replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean);
  return { buttons: whole(r.buttons), forms: whole(r.forms), fields: whole(r.fields), errors: [...new Set(errors)].slice(0, 5), blank: r.blank === true };
}
/** Null is a trial that never answered. */
export function tryVerdict(report: TryReport | null): TryVerdict {
  if (!report) return { buttons: 0, forms: 0, fields: 0, errors: [], blank: false, hung: true, ok: false };
  return { ...report, hung: false, ok: report.errors.length === 0 && !report.blank };
}
/** What the model is asked to put right: what happened, never a guess at why. */
export function fixWords(v: TryVerdict): string {
  const said = [
    ...(v.errors.length > 0 ? [`errors: ${v.errors.join(" | ").slice(0, 320)}`] : []),
    ...(v.hung ? ["the page stopped answering (a loop that never ends)"] : []),
    ...(v.blank ? ["nothing was ever written or drawn on the page"] : []),
  ];
  return `The app was tried by itself: every field was filled and every button pressed, and this happened: ${said.join("; ")}. Find the cause and fix it. Change nothing else.`.slice(0, 650);
}

/** The hand, as the script that stands before the app's own: plain JavaScript in a string, for inside the sealed frame there is nothing to import. */
export function tryScript(token: string, most = MOST_PRESSES): string {
  return `<script>(function(){
var TOKEN=${JSON.stringify(token)},MOST=${Math.floor(most)},errors=[],pressed=new Set(),filled=new Set(),forms=new Set(),parentWindow=window.parent,later=window.setTimeout.bind(window);
function bad(e){if(errors.length<5)errors.push(String(e&&e.message||e||"error"))}
addEventListener("error",function(e){bad(e.error||e.message)});
addEventListener("unhandledrejection",function(e){bad(e.reason)});
window.confirm=function(){return true};window.alert=function(){};window.prompt=function(){return "Ionexa"};window.print=function(){};window.open=function(){return null};
function seen(e){var b=e.getBoundingClientRect();return b.width>0&&b.height>0&&getComputedStyle(e).visibility!=="hidden"}
function all(q){return [].slice.call(document.querySelectorAll(q)).filter(seen)}
function name(e){var p=e.closest("section,form,dialog,main,nav,header,footer,[id]");return [e.tagName,e.type||"",e.id||"",e.name||"",(e.getAttribute("aria-label")||e.innerText||e.placeholder||e.value||"").replace(/\\d+/g,"#").trim().slice(0,40),p&&p!==e?p.id||p.className||p.tagName:""].join("|")}
var DAY=new Date(Date.now()+864e5).toISOString();
function value(e){var t=(e.type||"").toLowerCase();return t==="email"?"maria@example.com":t==="tel"?"2101234567":t==="url"?"https://example.com":t==="number"||t==="range"?String(Math.max(Number(e.min)||1,Math.min(Number(e.max)||2,2))):t==="date"?DAY.slice(0,10):t==="time"?"10:30":t==="datetime-local"?DAY.slice(0,16):t==="month"?DAY.slice(0,7):t==="color"?"#336699":"Ionexa"}
function set(e,v){var P=e.tagName==="TEXTAREA"?HTMLTextAreaElement:e.tagName==="SELECT"?HTMLSelectElement:HTMLInputElement,d=Object.getOwnPropertyDescriptor(P.prototype,"value");d.set.call(e,v)}
function fill(){all("input,textarea,select").forEach(function(e){var k=name(e),t=(e.type||"").toLowerCase();if(e.disabled||e.readOnly||filled.has(k)&&e.value||["submit","button","reset","file","hidden","image"].indexOf(t)>=0)return;filled.add(k);var box=e.closest("form,dialog,section,[class]");if(box)forms.add(box.id||box.className||box.tagName);
try{if(t==="checkbox"||t==="radio"){if(!e.checked)e.click();return}if(e.tagName==="SELECT"){var o=[].slice.call(e.options).filter(function(x){return x.value&&!x.disabled});if(o.length&&!e.value)set(e,o[0].value)}else if(!e.value)set(e,value(e));["input","change"].forEach(function(n){e.dispatchEvent(new Event(n,{bubbles:true}))})}catch(x){bad(x)}})}
var visits=new Map(),stale=0,t0=performance.now();
function next(){var on=all("button,[role=button],summary,[onclick],input[type=submit],input[type=button],a[href='#'],a[href^='#']").filter(function(e){return !e.disabled}),fresh=on.filter(function(e){return !pressed.has(name(e))})[0];
if(fresh){stale=0;return fresh}
/* Nothing new here: back through the doors already opened, the least used first, for what stands behind them. */
if(++stale>on.length*3+6||performance.now()-t0>${WALK_MS})return null;
return on.map(function(e){return [visits.get(name(e))||0,e]}).filter(function(x){return x[0]<12}).sort(function(a,b){return a[0]-b[0]}).map(function(x){return x[1]})[0]}
function end(){parentWindow.postMessage({ionexaTry:true,token:TOKEN,buttons:pressed.size,forms:forms.size,fields:filled.size,errors:errors,blank:!document.body||!(document.body.innerText.trim()||document.querySelector("canvas,svg,img"))},"*")}
function step(){try{fill()}catch(x){bad(x)}var e=pressed.size<MOST&&errors.length<5?next():null;if(!e){later(end,120);return}pressed.add(name(e));visits.set(name(e),(visits.get(name(e))||0)+1);try{e.click()}catch(x){bad(x)}later(step,18)}
addEventListener("load",function(){later(step,60)});
})();</script>`;
}
