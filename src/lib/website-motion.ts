/**
 * SCROLL MOTION FOR GENERATED SITES — our runtime, the model's attributes.
 *
 * The owner, 2026-12-09: «να έχει το IONEXA στα sites που φτιάχνει τα
 * καλύτερα scroll animations». Until now the model copied a ten-line
 * reveal script into every page that wanted motion, and that script hid
 * every revealed section with CSS before any JavaScript ran — so a page
 * whose script did not run (the sandboxed preview, a reader app, a
 * blocked script) showed empty sections, and nothing respected a
 * visitor's "reduce motion" setting.
 *
 * Now the model writes NO JavaScript for motion. It marks elements with
 * data attributes (the vocabulary is in ANIMATIONS_SECTION of
 * lib/website-builder.ts) and `injectMotionRuntime` adds one tested
 * runtime to every document that uses them, after generation and after
 * every edit:
 *
 *   data-reveal="up|down|start|end|fade|scale|blur|clip|zoom|words"
 *   data-reveal-stagger="up|…"   children arrive one after another
 *   data-parallax="0.15"         moves slower than the page (-0.5 … 0.5)
 *   data-scroll-progress         a thin reading-progress bar
 *   data-header-shrink           the header tightens once the page scrolls
 *   data-count-up                a plain number already on the page counts up
 *
 * What the runtime guarantees, whatever the model wrote:
 *   - Nothing is hidden unless motion will run. The hiding CSS applies only
 *     under html.ix-motion, which a head script sets when the browser can
 *     animate and the visitor has not asked for reduced motion — and takes
 *     away again after 3 s if the runtime never started.
 *   - prefers-reduced-motion: no movement at all, everything in place.
 *   - Logical directions: "start"/"end" mirror under dir="rtl".
 *   - Timing from the site's own MOTION TIMING: the page sets --ix-dur,
 *     --ix-dist, --ix-ease and --ix-stagger; ours are defaults under
 *     :where(:root), so the page's values always win.
 *   - A number only counts up to the number already written there: it
 *     never invents one (DO NOT INVENT CRITICAL FACTS).
 *   - Idempotent: the blocks carry ids and a second pass replaces them.
 *
 * Inline, not a `<script src>`: a downloaded or exported site keeps
 * working, and the published-site CSP already allows inline scripts
 * (lib/publishing/public-serving.ts).
 */

export const MOTION_ATTRIBUTES = [
  "data-reveal",
  "data-reveal-stagger",
  "data-parallax",
  "data-scroll-progress",
  "data-header-shrink",
  "data-count-up",
] as const;

export const REVEAL_KINDS = ["up", "down", "start", "end", "fade", "scale", "blur", "clip", "zoom", "words"] as const;

const MOTION_CSS = `
:where(:root){--ix-dur:.7s;--ix-dist:24px;--ix-ease:cubic-bezier(.16,1,.3,1);--ix-stagger:.08s}
@media (prefers-reduced-motion:no-preference){
.ix-motion [data-reveal]{opacity:0;transition:opacity var(--ix-dur) var(--ix-ease),transform var(--ix-dur) var(--ix-ease),filter var(--ix-dur) var(--ix-ease),clip-path calc(var(--ix-dur)*1.4) var(--ix-ease);transition-delay:calc(var(--ix-i,0)*var(--ix-stagger))}
.ix-motion [data-reveal=""],.ix-motion [data-reveal="up"]{transform:translate3d(0,var(--ix-dist),0)}
.ix-motion [data-reveal="down"]{transform:translate3d(0,calc(-1*var(--ix-dist)),0)}
.ix-motion [data-reveal="start"]{transform:translate3d(calc(-1.5*var(--ix-dist)),0,0)}
.ix-motion [data-reveal="end"]{transform:translate3d(calc(1.5*var(--ix-dist)),0,0)}
.ix-motion [dir="rtl"] [data-reveal="start"],.ix-motion[dir="rtl"] [data-reveal="start"]{transform:translate3d(calc(1.5*var(--ix-dist)),0,0)}
.ix-motion [dir="rtl"] [data-reveal="end"],.ix-motion[dir="rtl"] [data-reveal="end"]{transform:translate3d(calc(-1.5*var(--ix-dist)),0,0)}
.ix-motion [data-reveal="scale"]{transform:scale(.94)}
.ix-motion [data-reveal="blur"]{filter:blur(12px);transform:translate3d(0,calc(var(--ix-dist)/2),0)}
.ix-motion [data-reveal="clip"]{opacity:1;clip-path:inset(0 0 100% 0)}
.ix-motion [data-reveal="zoom"]{transform:scale(1.12)}
.ix-motion [data-reveal="words"]{opacity:1}
.ix-motion [data-reveal="words"] .ix-w{display:inline-block;opacity:0;transform:translate3d(0,.6em,0);transition:opacity var(--ix-dur) var(--ix-ease),transform var(--ix-dur) var(--ix-ease);transition-delay:calc(var(--ix-w,0)*var(--ix-stagger)*.6)}
.ix-motion [data-reveal].ix-in{opacity:1;transform:none;filter:none;clip-path:inset(0 0 0 0)}
.ix-motion [data-reveal="words"].ix-in .ix-w{opacity:1;transform:none}
[data-parallax]{will-change:transform}
[data-header-shrink]{transition:padding var(--ix-dur) var(--ix-ease),box-shadow var(--ix-dur) var(--ix-ease),background-color var(--ix-dur) var(--ix-ease)}
}
[data-scroll-progress]{position:fixed;top:0;left:0;right:0;height:3px;transform-origin:0 50%;transform:scaleX(0);z-index:9999;pointer-events:none;background:var(--ix-progress,currentColor)}
[dir="rtl"] [data-scroll-progress],[dir="rtl"][data-scroll-progress]{transform-origin:100% 50%}
@media (prefers-reduced-motion:reduce){[data-scroll-progress]{display:none}}
@media print{.ix-motion [data-reveal],.ix-motion [data-reveal] .ix-w{opacity:1!important;transform:none!important;filter:none!important;clip-path:none!important}}
`.trim();

/** In <head>: decides, before the first paint, whether anything may start hidden. */
const MOTION_HEAD_SCRIPT = `(function(){var h=document.documentElement,w=window;if(!('IntersectionObserver' in w)||(w.matchMedia&&w.matchMedia('(prefers-reduced-motion: reduce)').matches))return;h.classList.add('ix-motion');setTimeout(function(){if(!w.__ixMotion)h.classList.remove('ix-motion')},3000)})();`;

/** Before </body>: the runtime. ES5, no globals but the one flag above. */
const MOTION_BODY_SCRIPT = `(function(){
var d=document,w=window,h=d.documentElement;w.__ixMotion=1;
var reduce=w.matchMedia&&w.matchMedia('(prefers-reduced-motion: reduce)').matches;
var q=function(s){return Array.prototype.slice.call(d.querySelectorAll(s))};
q('[data-reveal-stagger]').forEach(function(g){var k=g.getAttribute('data-reveal-stagger')||'up';Array.prototype.slice.call(g.children).forEach(function(c,i){if(!c.hasAttribute('data-reveal'))c.setAttribute('data-reveal',k);c.style.setProperty('--ix-i',Math.min(i,12))})});
q('[data-reveal="words"]').forEach(function(el){if(el.children.length)return;var t=el.textContent;el.setAttribute('aria-label',t.replace(/\\s+/g,' ').trim());el.textContent='';t.split(/(\\s+)/).forEach(function(p,i){if(/^\\s+$/.test(p)||!p){el.appendChild(d.createTextNode(p));return}var s=d.createElement('span');s.className='ix-w';s.setAttribute('aria-hidden','true');s.style.setProperty('--ix-w',Math.min(Math.floor(i/2),24));s.textContent=p;el.appendChild(s)})});
var counters=q('[data-count-up]').filter(function(el){return !el.children.length&&/^(\\D*?)(\\d{1,7})(\\D*)$/.test(el.textContent.trim())});
function count(el){var m=el.textContent.trim().match(/^(\\D*?)(\\d{1,7})(\\D*)$/);if(!m)return;var to=+m[2],t0=0,dur=1200;function f(t){if(!t0)t0=t;var p=Math.min(1,(t-t0)/dur);p=1-Math.pow(1-p,3);el.textContent=m[1]+Math.round(to*p)+m[3];if(p<1)requestAnimationFrame(f)}el.textContent=m[1]+'0'+m[3];requestAnimationFrame(f)}
if(h.classList.contains('ix-motion')&&!reduce){
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(!e.isIntersecting)return;var el=e.target;io.unobserve(el);if(el.hasAttribute('data-count-up'))count(el);else el.classList.add('ix-in')})},{threshold:0.12,rootMargin:'0px 0px -8% 0px'});
q('[data-reveal]').forEach(function(el){io.observe(el)});counters.forEach(function(el){io.observe(el)});
w.addEventListener('beforeprint',function(){q('[data-reveal]').forEach(function(el){el.classList.add('ix-in')})});
}
var par=reduce?[]:q('[data-parallax]'),bar=q('[data-scroll-progress]'),heads=q('[data-header-shrink]'),ticking=false;
function frame(){ticking=false;var y=w.pageYOffset||h.scrollTop,vh=w.innerHeight,max=Math.max(1,h.scrollHeight-vh);
bar.forEach(function(b){b.style.transform='scaleX('+Math.min(1,y/max)+')'});
heads.forEach(function(el){el.classList.toggle('ix-scrolled',y>24)});
par.forEach(function(el){var s=parseFloat(el.getAttribute('data-parallax'));if(!(s>=-0.5&&s<=0.5))s=0.15;var r=el.getBoundingClientRect();if(r.bottom<-vh||r.top>2*vh)return;var c=r.top+r.height/2-vh/2;el.style.transform='translate3d(0,'+(-c*s).toFixed(1)+'px,0)'})}
function onScroll(){if(!ticking){ticking=true;requestAnimationFrame(frame)}}
if(par.length||bar.length||heads.length){w.addEventListener('scroll',onScroll,{passive:true});w.addEventListener('resize',onScroll);frame()}
})();`;

const MARK_CSS = "ix-motion-css";
const MARK_HEAD = "ix-motion-head";
const MARK_BODY = "ix-motion-js";

/** Does this document ask for any of the runtime's effects? */
export function usesMotion(html: string): boolean {
  // Inside a tag only: a page that merely mentions "data-reveal" in its text asks for nothing.
  return MOTION_ATTRIBUTES.some((a) => new RegExp(`<[a-z][^<>]*\\s${a}(?:\\s*=|[\\s>/])`, "i").test(html));
}

/** The document without our motion blocks (what the content review reads: ours, not the model's). */
export function withoutMotionRuntime(html: string): string {
  return stripOurBlocks(html);
}

function stripOurBlocks(html: string): string {
  return html
    .replace(new RegExp(`<style id="${MARK_CSS}">[\\s\\S]*?</style>\\s*`, "g"), "")
    .replace(new RegExp(`<script id="${MARK_HEAD}">[\\s\\S]*?</script>\\s*`, "g"), "")
    .replace(new RegExp(`<script id="${MARK_BODY}">[\\s\\S]*?</script>\\s*`, "g"), "");
}

/**
 * Add (or refresh) the motion runtime in a document that uses the motion
 * attributes; a document that uses none is returned without our blocks.
 */
export function injectMotionRuntime(html: string): string {
  const clean = stripOurBlocks(html);
  if (!usesMotion(clean)) return clean;
  const head = `<style id="${MARK_CSS}">${MOTION_CSS}</style>\n<script id="${MARK_HEAD}">${MOTION_HEAD_SCRIPT}</script>\n`;
  const body = `<script id="${MARK_BODY}">${MOTION_BODY_SCRIPT}</script>\n`;
  let out = clean;
  // In <head> before the page's own end of head, so the class is set before the first paint.
  out = /<\/head>/i.test(out) ? out.replace(/<\/head>/i, `${head}</head>`) : head + out;
  const lastBody = out.toLowerCase().lastIndexOf("</body>");
  out = lastBody >= 0 ? `${out.slice(0, lastBody)}${body}${out.slice(lastBody)}` : out + body;
  return out;
}
