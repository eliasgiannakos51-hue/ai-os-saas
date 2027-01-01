/**
 * A SITE LOOKED OVER BEFORE IT IS PUBLISHED (docs/QUEUE.md ST1, «αυτόματος έλεγχος πριν το
 * Publish»): the page is opened out of sight at the width of a phone and of a computer, in
 * the same sealed frame its address gives it, and measured there: what runs past the edge,
 * words that cannot be read on what they lie on, pictures that did not come, links to a part
 * that is not there, its own errors, and its weight. It says what it found; it stops nothing.
 */
export const CHECK_WIDTHS = [390, 1280] as const;
export const CHECK_LIMIT_MS = 15_000;
/** Past this a page is slow on a phone: the whole document, pictures written into it included. */
export const HEAVY_BYTES = 1_500_000;
export const SITE_FINDINGS = ["sideways", "contrast", "pictures", "links", "errors", "heavy"] as const;
export type SiteFinding = (typeof SITE_FINDINGS)[number];
export type Finding = { kind: SiteFinding; count: number; /** The first of them, as it reads on the page. */ sample: string; /** Seen on the phone, on the computer, or on both. */ where: "phone" | "computer" | "both" };
type Seen = { kind: SiteFinding; count: number; sample: string };

/** What one frame said, or null for anything that is not this check's answer. */
export function readCheck(data: unknown, token: string): Seen[] | null {
  const r = (data ?? null) as Record<string, unknown> | null;
  if (!r || r.ionexaCheck !== true || r.token !== token || !Array.isArray(r.seen)) return null;
  return r.seen.flatMap((v): Seen[] => {
    const s = (v ?? {}) as Record<string, unknown>, count = typeof s.count === "number" && Number.isFinite(s.count) ? Math.floor(s.count) : 0;
    return (SITE_FINDINGS as readonly string[]).includes(String(s.kind)) && count > 0 ? [{ kind: s.kind as SiteFinding, count, sample: (typeof s.sample === "string" ? s.sample : "").replace(/\s+/g, " ").trim().slice(0, 80) }] : [];
  });
}

/** The two widths as one list: the same thing seen on both is said once. */
export function together(phone: readonly Seen[], computer: readonly Seen[], bytes: number): Finding[] {
  return SITE_FINDINGS.flatMap((kind): Finding[] => {
    if (kind === "heavy") return bytes > HEAVY_BYTES ? [{ kind, count: Math.round(bytes / 100_000) / 10, sample: "", where: "both" }] : [];
    const a = phone.find((s) => s.kind === kind), b = computer.find((s) => s.kind === kind);
    if (!a && !b) return [];
    return [{ kind, count: Math.max(a?.count ?? 0, b?.count ?? 0), sample: (a ?? b)!.sample, where: a && b ? "both" : a ? "phone" : "computer" }];
  });
}

/** What is asked of the editor for the whole list, in words it can act on. */
export function repairWords(found: readonly Finding[]): string {
  const on = (f: Finding) => (f.where === "both" ? "" : f.where === "phone" ? " on a phone (390px wide)" : " on a computer");
  const ASK: Record<SiteFinding, (f: Finding) => string> = {
    sideways: (f) => `something is wider than the screen${on(f)}, near "${f.sample}": make everything fit inside the width, with no sideways scrolling`,
    contrast: (f) => `${f.count} text(s) cannot be read well on their background${on(f)}, like "${f.sample}": give them a contrast of at least 4.5 to 1`,
    pictures: (f) => `${f.count} picture(s) do not load, like "${f.sample}": remove them or leave a clear gap for the owner's own`,
    links: (f) => `${f.count} link(s) point to a part of the page that is not there, like "${f.sample}": point them to the right part`,
    errors: (f) => `the page's own script breaks: ${f.sample}`,
    heavy: () => "the page is too heavy: make its pictures smaller",
  };
  return `The page was looked over on a phone and on a computer. Put these right and change nothing else: ${found.map((f) => ASK[f.kind](f)).join("; ")}.`.slice(0, 1500);
}

/** The eye, as a script that stands before the page's own. Plain JavaScript in a string: inside the sealed frame there is nothing to import. */
export function checkScript(token: string): string {
  return `<script>(function(){
var errors=[],up=window.parent,later=window.setTimeout.bind(window);
addEventListener("error",function(e){if(e.target&&e.target!==window)return;errors.push(String(e.message||"error"))},true);
addEventListener("unhandledrejection",function(e){errors.push(String(e.reason&&e.reason.message||e.reason||"error"))});
function rgb(c){var m=/rgba?\\(([^)]+)\\)/.exec(c||"");if(!m)return null;var p=m[1].split(/[ ,\\/]+/).map(Number);return {r:p[0],g:p[1],b:p[2],a:p.length>3&&!isNaN(p[3])?p[3]:1}}
function lum(c){var f=function(v){v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(c.r)+.7152*f(c.g)+.0722*f(c.b)}
function over(t,u){return {r:t.r*t.a+u.r*(1-t.a),g:t.g*t.a+u.g*(1-t.a),b:t.b*t.a+u.b*(1-t.a),a:1}}
function ground(e){var stack=[];for(;e;e=e.parentElement){var s=getComputedStyle(e);if(s.backgroundImage!=="none"||s.mixBlendMode!=="normal")return null;if(e.querySelector&&e!==document.body&&e!==document.documentElement&&s.position!=="static"&&e.querySelector(":scope>img,:scope>video"))return null;var c=rgb(s.backgroundColor);if(c&&c.a>0){stack.push(c);if(c.a===1)break}if(s.position==="fixed"||s.position==="absolute"){if(!(c&&c.a===1))return null}}
var base={r:255,g:255,b:255,a:1};while(stack.length)base=over(stack.pop(),base);return base}
function words(e){return (e.innerText||e.textContent||"").replace(/\\s+/g," ").trim().slice(0,60)}
function look(){
var out=[],W=document.documentElement.clientWidth,all=[].slice.call(document.body?document.body.querySelectorAll("*"):[]);
if(document.documentElement.scrollWidth>W+2){var wide=all.filter(function(e){var b=e.getBoundingClientRect();return b.width>0&&b.right+scrollX>W+2&&getComputedStyle(e).position!=="fixed"});var last=wide.sort(function(a,b){return a.getBoundingClientRect().width-b.getBoundingClientRect().width})[0];out.push({kind:"sideways",count:1,sample:last?words(last)||last.tagName.toLowerCase():""})}
var bad=[],n=0;all.forEach(function(e){if(n>1200)return;if(![].some.call(e.childNodes,function(t){return t.nodeType===3&&t.data.trim().length>1}))return;n++;var s=getComputedStyle(e),b=e.getBoundingClientRect();if(b.width<2||b.height<2||s.visibility==="hidden"||Number(s.opacity)<1||s.webkitTextFillColor&&rgb(s.webkitTextFillColor)&&rgb(s.webkitTextFillColor).a===0)return;var ink=rgb(s.color),on=ground(e);if(!ink||!on)return;ink=over(ink,on);var x=lum(ink),y=lum(on),r=(Math.max(x,y)+.05)/(Math.min(x,y)+.05),size=parseFloat(s.fontSize),big=size>=24||size>=18.6&&Number(s.fontWeight)>=700;if(r<(big?3:4.5)-.05)bad.push(words(e))});
if(bad.length)out.push({kind:"contrast",count:bad.length,sample:bad[0]});
var gone=[].slice.call(document.images).filter(function(i){return i.complete&&i.naturalWidth===0&&(i.currentSrc||i.getAttribute("src"))});
if(gone.length)out.push({kind:"pictures",count:gone.length,sample:gone[0].alt||gone[0].getAttribute("src")||""});
var lost=[].slice.call(document.querySelectorAll('a[href^="#"]')).filter(function(a){var h=a.getAttribute("href").slice(1);if(!h||h==="top")return false;try{h=decodeURIComponent(h)}catch(x){}return !document.getElementById(h)&&!document.getElementsByName(h).length});
if(lost.length)out.push({kind:"links",count:lost.length,sample:words(lost[0])||lost[0].getAttribute("href")});
if(errors.length)out.push({kind:"errors",count:errors.length,sample:errors[0]});
up.postMessage({ionexaCheck:true,token:${JSON.stringify(token)},seen:out},"*")}
/* Brought all the way down and up again first: what comes in as it is scrolled to has come in. */
function wake(){var s=document.createElement("style");s.textContent="*,*::before,*::after{animation:none!important;transition:none!important}";document.documentElement.appendChild(s);var H=document.documentElement.scrollHeight,y=0;(function down(){if(y<H&&y<20000){y+=600;scrollTo(0,y);later(down,16)}else{scrollTo(0,0);later(look,250)}})()}
if(document.readyState==="complete")later(wake,200);else addEventListener("load",function(){later(wake,200)});
})();</script>`;
}

/** The page with the eye in it, as the first thing after the doctype: the place pickablePreview uses. */
export function watchedPage(html: string, token: string): string {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html), eye = checkScript(token);
  return doctype ? `${doctype[0]}${eye}${html.slice(doctype[0].length)}` : `${eye}${html}`;
}
/** The frame a published page lives in (lib/publishing/public-serving.ts): its scripts, and no door to this origin. */
export const CHECK_SANDBOX = "allow-scripts";
