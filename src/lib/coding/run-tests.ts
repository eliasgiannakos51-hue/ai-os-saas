/**
 * THE PERSON'S OWN TESTS, RUN WHERE THEY ARE LOOKING (the approved screen's
 * terminal, docs/design/approved/20-Coding.png).
 *
 * NO MACHINE OF OURS RUNS ANYBODY'S CODE. A JavaScript or TypeScript project's
 * tests run in the person's own browser, in a worker inside a frame that has no
 * address, no account, no storage and no network (`sealedRunner`): the worst a
 * test can do is use up its time, and then the worker is ended. What needs a
 * package, a server, a disk or another language is not run, and is said so by
 * name — never counted as passed.
 *
 * It speaks the words of Jest, Vitest and node:test: describe, it, expect, mocks
 * of functions, assert.
 *
 * Pure: scripts/tests/coding-stage.test.mjs runs the harness in Node, and
 * scripts/tests/coding-stage.prodtest.mjs in a browser.
 */
export const TEST_LIMIT_MS = 20_000;

export type TestReport = {
  passed: number;
  failed: number;
  skipped: number;
  ms: number;
  failures: { file: string; name: string; message: string }[];
  /** A file that could not run at all, and what it lacked. */
  broken: { file: string; needs: string | null; message: string }[];
  log: string[];
};

const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
export const isTestFile = (path: string) => /(?:\.(?:test|spec)\.|(?:^|\/)__tests__\/|(?:^|\/)tests?\/)/.test(path) && CODE.test(path) && !/\.d\.ts$/.test(path);
/** A file that only stands in a tests folder is one when there is a test in it. */
export const testFilesOf = <T extends { path: string; content: string }>(files: readonly T[]): T[] => files.filter((f) => isTestFile(f.path) && (/\.(?:test|spec)\./.test(f.path) || /(?:^|[^\w.$])(?:test|it|describe)(?:\.\w+)*\s*\(/.test(f.content)));
export const isCodeFile = (path: string) => (CODE.test(path) && !/\.d\.ts$/.test(path)) || /\.json$/.test(path);
/** Tests there are, in a language that does not run here. */
export const otherTests = (paths: readonly string[]) => paths.filter((p) => /(?:^|\/)(?:test_[^/]+|[^/]+_test)\.(?:py|go|rb)$|Tests?\.(?:java|cs|kt|php|swift)$|_spec\.rb$/.test(p));

/** «@/*» and the like, as the project's own tsconfig says them. */
export function aliasesOf(files: readonly { path: string; content: string }[]): [string, string][] {
  const config = files.find((f) => f.path === "tsconfig.json" || f.path === "jsconfig.json");
  if (!config) return [];
  try {
    const clean = config.content.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? "").replace(/,(\s*[}\]])/g, "$1");
    const options = (JSON.parse(clean) as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } }).compilerOptions ?? {};
    const base = (options.baseUrl ?? ".").replace(/^\.\/?/, "").replace(/\/$/, "");
    return Object.entries(options.paths ?? {}).flatMap(([from, to]) => (from.endsWith("*") && to[0]?.endsWith("*") ? [[from.slice(0, -1), [base, to[0].slice(0, -1).replace(/^\.\//, "")].filter(Boolean).join("/")] as [string, string]] : []));
  } catch {
    return [];
  }
}

/** What the worker said, or null for anything else. */
export function readReport(data: unknown, token: string): TestReport | null {
  const d = data as { ionexaTests?: unknown; token?: unknown; report?: TestReport } | null;
  if (!d || d.ionexaTests !== true || d.token !== token || !d.report) return null;
  const r = d.report;
  const n = (v: unknown) => (typeof v === "number" && v >= 0 ? Math.round(v) : 0);
  const s = (v: unknown, most: number) => String(v ?? "").slice(0, most);
  return {
    passed: n(r.passed), failed: n(r.failed), skipped: n(r.skipped), ms: n(r.ms),
    failures: (Array.isArray(r.failures) ? r.failures : []).slice(0, 20).map((f) => ({ file: s(f?.file, 200), name: s(f?.name, 300), message: s(f?.message, 600) })),
    broken: (Array.isArray(r.broken) ? r.broken : []).slice(0, 20).map((f) => ({ file: s(f?.file, 200), needs: f?.needs ? s(f.needs, 100) : null, message: s(f?.message, 300) })),
    log: (Array.isArray(r.log) ? r.log : []).slice(0, 40).map((l) => s(l, 300)),
  };
}

/** What the model is given when a test fails: what was said, never a guess at why. */
export function failureWords(r: TestReport): string {
  const said = [
    ...r.failures.slice(0, 6).map((f) => `- ${f.file} › ${f.name}: ${f.message.slice(0, 300)}`),
    ...r.broken.filter((b) => !b.needs).slice(0, 3).map((b) => `- ${b.file} did not load: ${b.message}`),
  ];
  return `The tests were run and these did not pass:\n${said.join("\n")}\nFind the cause in the code and fix it. Change a test only if the test itself is wrong, and say so. Change nothing else.`;
}

/**
 * The harness, as the source of a worker. Plain old JavaScript in a string:
 * inside the sealed frame there is nothing to import. `modules` are the
 * project's files already made into CommonJS.
 */
export function harnessSource(p: { token: string; modules: Record<string, string>; tests: string[]; aliases: [string, string][] }): string {
  const given = JSON.stringify(p).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `(function(){"use strict";
var G=${given},began=Date.now(),post=self.postMessage.bind(self),later=self.setTimeout.bind(self),stopLater=self.clearTimeout.bind(self),now=function(){return Date.now()};
var R={passed:0,failed:0,skipped:0,ms:0,failures:[],broken:[],log:[]},file="";
function show(v,d){d=d||0;if(typeof v==="string")return d?JSON.stringify(v):v;if(typeof v==="function")return "[Function "+(v.name||"")+"]";if(typeof v==="bigint")return v+"n";if(v===null||typeof v!=="object")return Object.is(v,-0)?"-0":String(v);if(v instanceof Error)return v.name+": "+v.message;if(v instanceof Date)return isNaN(v)?"Invalid Date":v.toISOString();if(v instanceof RegExp)return String(v);if(d>3)return "...";if(Array.isArray(v))return "["+v.slice(0,20).map(function(x){return show(x,d+1)}).join(", ")+(v.length>20?", ...":"")+"]";if(v instanceof Map)return "Map "+show([].concat(Array.from(v)),d+1);if(v instanceof Set)return "Set "+show(Array.from(v),d+1);if(v.__any)return v.__any;return "{"+Object.keys(v).slice(0,20).map(function(k){return k+": "+show(v[k],d+1)}).join(", ")+"}"}
["log","info","warn","error","debug"].forEach(function(k){console[k]=function(){if(R.log.length<40)R.log.push([].map.call(arguments,function(a){return show(a)}).join(" ").slice(0,300))}});
function same(a,b,strict,seen){if(b&&b.__match)return b.__match(a);if(a&&a.__match)return a.__match(b);if(Object.is(a,b))return true;if(typeof a!=="object"||typeof b!=="object"||!a||!b)return false;
if(a instanceof Date&&b instanceof Date)return a.getTime()===b.getTime();if(a instanceof RegExp&&b instanceof RegExp)return String(a)===String(b);if(a instanceof Error&&b instanceof Error)return a.message===b.message&&a.name===b.name;
if(Array.isArray(a)!==Array.isArray(b))return false;if(strict&&Object.getPrototypeOf(a)!==Object.getPrototypeOf(b))return false;
seen=seen||[];for(var i=0;i<seen.length;i++)if(seen[i][0]===a&&seen[i][1]===b)return true;seen.push([a,b]);
if(a instanceof Map&&b instanceof Map)return a.size===b.size&&Array.from(a).every(function(e){return b.has(e[0])&&same(e[1],b.get(e[0]),strict,seen)});
if(a instanceof Set&&b instanceof Set)return a.size===b.size&&Array.from(a).every(function(e){return b.has(e)||Array.from(b).some(function(o){return same(e,o,strict,seen)})});
if(Array.isArray(a)&&a.length!==b.length)return false;
var ka=Object.keys(a),kb=Object.keys(b);if(!strict){ka=ka.filter(function(k){return a[k]!==undefined});kb=kb.filter(function(k){return b[k]!==undefined})}
return ka.length===kb.length&&ka.every(function(k){return Object.prototype.hasOwnProperty.call(b,k)&&same(a[k],b[k],strict,seen)})}
function part(a,b){if(b&&b.__match)return b.__match(a);if(Array.isArray(b))return Array.isArray(a)&&a.length===b.length&&b.every(function(x,i){return part(a[i],x)});if(b&&typeof b==="object"&&!(b instanceof Date)&&!(b instanceof RegExp))return !!a&&typeof a==="object"&&Object.keys(b).every(function(k){return k in a&&part(a[k],b[k])});return same(a,b)}
function at(o,path){var ks=Array.isArray(path)?path:String(path).replace(/\\[(\\w+)\\]/g,".$1").split(".");for(var i=0;i<ks.length;i++){if(o===null||o===undefined||!(ks[i] in Object(o)))return {has:false};o=o[ks[i]]}return {has:true,v:o}}
function fail(m){var e=new Error(m);e.name="AssertionError";e.ours=true;return e}
function thrown(f,want){var e,did=false;try{f()}catch(x){did=true;e=x}return {did:did,e:e,ok:did&&fits(e,want)}}
function fits(e,want){if(want===undefined)return true;var m=String(e&&e.message!==undefined?e.message:e);if(typeof want==="string")return m.indexOf(want)>=0;if(want instanceof RegExp)return want.test(m);if(typeof want==="function")return e instanceof want;if(want instanceof Error)return m===want.message;if(want&&want.__match)return want.__match(e);return part(e,want)}
var M={
toBe:function(a,b){return Object.is(a,b)},toEqual:function(a,b){return same(a,b)},toStrictEqual:function(a,b){return same(a,b,true)},
toBeCloseTo:function(a,b,d){d=d===undefined?2:d;return a===b||Math.abs(a-b)<Math.pow(10,-d)/2},
toBeTruthy:function(a){return !!a},toBeFalsy:function(a){return !a},toBeNull:function(a){return a===null},toBeUndefined:function(a){return a===undefined},toBeDefined:function(a){return a!==undefined},toBeNaN:function(a){return typeof a==="number"&&isNaN(a)},
toBeGreaterThan:function(a,b){return a>b},toBeGreaterThanOrEqual:function(a,b){return a>=b},toBeLessThan:function(a,b){return a<b},toBeLessThanOrEqual:function(a,b){return a<=b},
toBeInstanceOf:function(a,b){return a instanceof b},toBeTypeOf:function(a,b){return typeof a===b},
toContain:function(a,b){return typeof a==="string"?a.indexOf(b)>=0:Array.from(a||[]).indexOf(b)>=0},toContainEqual:function(a,b){return Array.from(a||[]).some(function(x){return same(x,b)})},
toHaveLength:function(a,b){return !!a&&a.length===b},toMatch:function(a,b){return typeof b==="string"?String(a).indexOf(b)>=0:b.test(String(a))},toMatchObject:function(a,b){return part(a,b)},
toHaveProperty:function(a,k,v){var r=at(a,k);return r.has&&(arguments.length<3||same(r.v,v))},
toThrow:function(a,w){return typeof a==="function"?thrown(a,w).ok:fits(a,w)},
toHaveBeenCalled:function(a){return calls(a).length>0},toHaveBeenCalledTimes:function(a,n){return calls(a).length===n},toHaveBeenCalledOnce:function(a){return calls(a).length===1},
toHaveBeenCalledWith:function(a){var w=[].slice.call(arguments,1);return calls(a).some(function(c){return same(c,w)})},toHaveBeenLastCalledWith:function(a){var w=[].slice.call(arguments,1),c=calls(a);return c.length>0&&same(c[c.length-1],w)},toHaveBeenNthCalledWith:function(a,n){var w=[].slice.call(arguments,2),c=calls(a);return !!c[n-1]&&same(c[n-1],w)},toHaveReturnedWith:function(a,v){calls(a);return a.mock.results.some(function(r){return r.type==="return"&&same(r.value,v)})}};
M.toThrowError=M.toThrow;M.toBeCalled=M.toHaveBeenCalled;M.toBeCalledWith=M.toHaveBeenCalledWith;M.toBeCalledTimes=M.toHaveBeenCalledTimes;
function calls(f){if(!f||!f.mock)throw fail("this is not a mock function");return f.mock.calls}
function said(name,a,args,not){var w=args.map(function(x){return show(x,1)}).join(", ");if(/^toThrow/.test(name)&&typeof a==="function"){var t=thrown(a);return "expected the call "+(not?"not ":"")+"to throw"+(w?" "+w:"")+", and it "+(t.did?"threw "+show(t.e):"did not")}if(/Called/.test(name)&&a&&a.mock)return "expected "+(not?"not ":"")+name+"("+w+"), calls: "+show(a.mock.calls,1);return "expected "+show(a,1)+" "+(not?"not ":"")+name+(w?" "+w:"")}
function expect(a){function make(not,how){var o={};Object.keys(M).forEach(function(k){o[k]=function(){var args=[].slice.call(arguments);function judge(v){var ok=M[k].apply(null,[v].concat(args));if(!!ok===!!not)throw fail(said(k,v,args,not))}
if(!how)return judge(a);return Promise.resolve(typeof a==="function"&&how==="rejects"?a():a).then(function(v){if(how==="rejects")throw fail("expected the promise to reject, and it gave "+show(v,1));return judge(v)},function(e){if(e&&e.ours)throw e;if(how==="resolves")throw fail("expected the promise to resolve, and it rejected with "+show(e));return judge(e)})}});return o}
var e=make(false);e.not=make(true);e.resolves=make(false,"resolves");e.resolves.not=make(true,"resolves");e.rejects=make(false,"rejects");e.rejects.not=make(true,"rejects");return e}
function matcher(name,f){return {__any:name,__match:f}}
expect.anything=function(){return matcher("anything",function(v){return v!==null&&v!==undefined})};
expect.any=function(T){return matcher("any "+T.name,function(v){return T===Number?typeof v==="number":T===String?typeof v==="string":T===Boolean?typeof v==="boolean":T===Function?typeof v==="function":T===Object?typeof v==="object"&&v!==null:v instanceof T})};
expect.objectContaining=function(o){return matcher("object with "+show(o,1),function(v){return part(v,o)})};
expect.arrayContaining=function(o){return matcher("array with "+show(o,1),function(v){return Array.isArray(v)&&o.every(function(x){return v.some(function(y){return same(y,x)})})})};
expect.stringContaining=function(s){return matcher("text with "+s,function(v){return typeof v==="string"&&v.indexOf(s)>=0})};
expect.stringMatching=function(r){return matcher("text like "+r,function(v){return typeof v==="string"&&new RegExp(r).test(v)})};
expect.closeTo=function(n,d){return matcher("close to "+n,function(v){return M.toBeCloseTo(v,n,d)})};
expect.fail=function(m){throw fail(m||"failed")};expect.extend=function(more){Object.keys(more).forEach(function(k){M[k]=function(a){var r=more[k].apply({equals:same},arguments);return r.pass}})};expect.assertions=expect.hasAssertions=function(){};
function fn(impl){var once=[];function f(){var args=[].slice.call(arguments);f.mock.calls.push(args);f.mock.instances.push(this);var run=once.length?once.shift():impl;try{var v=run?run.apply(this,args):undefined;f.mock.results.push({type:"return",value:v});return v}catch(e){f.mock.results.push({type:"throw",value:e});throw e}}
function clear(){f.mock={calls:[],results:[],instances:[]};return f}clear();
f.mockClear=clear;f.mockReset=function(){impl=undefined;once=[];return clear()};f.mockRestore=function(){if(f.back)f.back();return clear()};f.mockImplementation=function(i){impl=i;return f};f.mockImplementationOnce=function(i){once.push(i);return f};f.mockReturnValue=function(v){impl=function(){return v};return f};f.mockReturnValueOnce=function(v){once.push(function(){return v});return f};f.mockResolvedValue=function(v){impl=function(){return Promise.resolve(v)};return f};f.mockResolvedValueOnce=function(v){once.push(function(){return Promise.resolve(v)});return f};f.mockRejectedValue=function(v){impl=function(){return Promise.reject(v)};return f};f.mockRejectedValueOnce=function(v){once.push(function(){return Promise.reject(v)});return f};f.mockName=function(){return f};f.getMockName=function(){return "fn"};mocks.push(f);return f}
var mocks=[];function spyOn(o,k){var was=o[k],own=Object.prototype.hasOwnProperty.call(o,k),f=fn(function(){return was.apply(this,arguments)});f.back=function(){if(own)o[k]=was;else delete o[k]};o[k]=f;return f}
function notHere(what){return function(){throw fail(what+" is not available where these tests run")}}
var mocker={fn:fn,spyOn:spyOn,clearAllMocks:function(){mocks.forEach(function(f){f.mockClear()})},resetAllMocks:function(){mocks.forEach(function(f){f.mockReset()})},restoreAllMocks:function(){mocks.forEach(function(f){f.mockRestore()})},mocked:function(f){return f},isMockFunction:function(f){return !!(f&&f.mock)},useFakeTimers:notHere("useFakeTimers"),useRealTimers:function(){},mock:notHere("mock(module)"),setTimeout:function(){},stubGlobal:function(k,v){self[k]=v}};
var root=suite("",null),here=root;function suite(name,up){return {name:name,up:up,items:[],ba:[],aa:[],be:[],ae:[],skip:false,only:false}}
function put(s,name,body,flags){var was=here;s.skip=!!(flags&&flags.skip);s.only=!!(flags&&flags.only);was.items.push(s);here=s;try{var r=body&&body();if(r&&typeof r.then==="function")pending.push(r)}finally{here=was}}
var pending=[];
function args(list){var name=String(typeof list[0]==="function"?list[0].name||"test":list[0]),body=null,o={};for(var i=0;i<list.length;i++){if(typeof list[i]==="function")body=list[i];else if(list[i]&&typeof list[i]==="object")o=list[i]}return {name:name,body:body,o:o}}
function named(name,row,i){var k=0,list=Array.isArray(row)?row:[row];return name.replace(/%[sdifjop#]/g,function(m){return m==="%#"?String(i):show(list[k++])}).replace(/\\$([\\w.]+)/g,function(m,p){var r=row&&typeof row==="object"?at(row,p):{has:false};return r.has?show(r.v):m})}
function rows(a){var t=a[0];if(t&&t.raw){var heads=t[0].split("|").map(function(h){return h.trim()}).filter(Boolean),vals=[].slice.call(a,1),out=[];for(var i=0;i<vals.length;i+=heads.length){var r={};heads.forEach(function(h,j){r[h]=vals[i+j]});out.push(r)}return out}return t}
function maker(add){var f=function(){add(args(arguments),{})};f.skip=function(){add(args(arguments),{skip:true})};f.only=function(){add(args(arguments),{only:true})};f.todo=function(n){add({name:String(n),body:null,o:{}},{skip:true})};f.skipIf=function(c){return c?f.skip:f};f.runIf=function(c){return c?f:f.skip};f.concurrent=f;
function each(flags){return function(){var table=rows(arguments);return function(name,body){table.forEach(function(row,i){add({name:named(String(name),row,i),body:function(){return Array.isArray(row)?body.apply(null,row):body(row)},o:{}},flags)})}}}f.each=each({});f.only.each=each({only:true});f.skip.each=each({skip:true});return f}
var describe=maker(function(a,fl){put(suite(a.name,here),a.name,a.body,{skip:fl.skip||a.o.skip,only:fl.only||a.o.only})});
var it=maker(function(a,fl){here.items.push({test:true,name:a.name,body:a.body,skip:fl.skip||!!a.o.skip||!a.body,only:fl.only||!!a.o.only,file:file})});
it.describe=describe;it.it=it;it.test=it;
function hook(k){return function(f){here[k].push(typeof f==="function"?f:arguments[1])}}
var H={describe:describe,suite:describe,it:it,test:it,expect:expect,beforeAll:hook("ba"),afterAll:hook("aa"),beforeEach:hook("be"),afterEach:hook("ae"),before:hook("ba"),after:hook("aa"),jest:mocker,vi:mocker,mock:{fn:fn,method:spyOn}};
it.before=H.before;it.after=H.after;it.beforeEach=H.beforeEach;it.afterEach=H.afterEach;it.mock=H.mock;
function assert(v,m){if(!v)throw m instanceof Error?m:fail(m||"expected "+show(v,1)+" to be true")}
function need(c,m,say){if(!c)throw m instanceof Error?m:fail(m||say)}
Object.assign(assert,{ok:assert,AssertionError:Error,equal:function(a,b,m){need(a==b||(a!==a&&b!==b),m,"expected "+show(a,1)+" == "+show(b,1))},notEqual:function(a,b,m){need(a!=b,m,"expected "+show(a,1)+" != "+show(b,1))},strictEqual:function(a,b,m){need(Object.is(a,b),m,"expected "+show(a,1)+" to be "+show(b,1))},notStrictEqual:function(a,b,m){need(!Object.is(a,b),m,"expected "+show(a,1)+" not to be "+show(b,1))},deepEqual:function(a,b,m){need(same(a,b),m,"expected "+show(a,1)+" to equal "+show(b,1))},deepStrictEqual:function(a,b,m){need(same(a,b,true),m,"expected "+show(a,1)+" to equal "+show(b,1))},notDeepEqual:function(a,b,m){need(!same(a,b),m,"expected a difference from "+show(b,1))},notDeepStrictEqual:function(a,b,m){need(!same(a,b,true),m,"expected a difference from "+show(b,1))},match:function(a,r,m){need(r.test(a),m,"expected "+show(a,1)+" to match "+r)},doesNotMatch:function(a,r,m){need(!r.test(a),m,"expected "+show(a,1)+" not to match "+r)},throws:function(f,w,m){var t=thrown(f,typeof w==="string"?undefined:w);need(t.ok,m||(typeof w==="string"?w:0),"expected the call to throw, and it "+(t.did?"threw "+show(t.e):"did not"))},doesNotThrow:function(f,m){var t=thrown(f);need(!t.did,m,"expected no error, and it threw "+show(t.e))},rejects:function(p,w,m){return Promise.resolve(typeof p==="function"?p():p).then(function(v){throw fail(m||"expected a rejection, and it gave "+show(v,1))},function(e){if(e&&e.ours)throw e;need(fits(e,w),m,"rejected with "+show(e))})},doesNotReject:function(p){return Promise.resolve(typeof p==="function"?p():p)},fail:function(m){throw m instanceof Error?m:fail(m||"failed")},ifError:function(v){if(v!==null&&v!==undefined)throw v}});assert.strict=assert;
function esm(o,d){var r=Object.assign({},o);Object.defineProperty(r,"__esModule",{value:true});r.default=d;return r}
var BUILT={"vitest":esm(H,H),"@jest/globals":esm(H,H),"bun:test":esm(H,H),"node:test":Object.assign(it,esm(H,it)),"test":it,"assert":assert,"node:assert":assert,"assert/strict":assert,"node:assert/strict":assert,"chai":esm({expect:expect,assert:assert},{expect:expect,assert:assert})};
try{Object.defineProperty(it,"default",{value:it})}catch(e){}assert.default=assert;
Object.keys(H).forEach(function(k){if(!(k in self)||k==="expect")self[k]=H[k]});self.global=self;self.process={env:{NODE_ENV:"test"},argv:[],cwd:function(){return "/"},platform:"browser",nextTick:function(f){Promise.resolve().then(f)},on:function(){},exit:function(){throw fail("process.exit was called")}};
var loaded={},EXT=["",".ts",".tsx",".js",".jsx",".mjs",".cjs",".mts",".cts",".json","/index.ts","/index.tsx","/index.js","/index.jsx"];
function join(dir,rel){var out=dir?dir.split("/"):[];rel.split("/").forEach(function(p){if(p==="..")out.pop();else if(p&&p!==".")out.push(p)});return out.join("/")}
function find(base){for(var i=0;i<EXT.length;i++)if(Object.prototype.hasOwnProperty.call(G.modules,base+EXT[i]))return base+EXT[i];var swap=base.replace(/\\.([cm]?)js(x?)$/,".$1ts$2");return swap!==base&&Object.prototype.hasOwnProperty.call(G.modules,swap)?swap:null}
function resolve(from,spec){if(/^\\.{1,2}(\\/|$)/.test(spec))return find(join(from.split("/").slice(0,-1).join("/"),spec));for(var i=0;i<G.aliases.length;i++)if(spec.indexOf(G.aliases[i][0])===0){var r=find(join("",G.aliases[i][1]+spec.slice(G.aliases[i][0].length)));if(r)return r}return find(spec)}
function needs(spec){var e=new Error("needs "+spec);e.needs=spec;return e}
function requirer(from){return function(spec){if(Object.prototype.hasOwnProperty.call(BUILT,spec))return BUILT[spec];var p=resolve(from,spec);if(!p)throw needs(spec);return load(p).exports}}
function code(path,async){var src=G.modules[path];var F=async?Object.getPrototypeOf(async function(){}).constructor:Function;return new F("require","module","exports","__filename","__dirname",src+"\\n//# sourceURL=ionexa:///"+path)}
function load(path){if(loaded[path])return loaded[path];var m=loaded[path]={exports:{}};if(/\\.json$/.test(path)){m.exports=JSON.parse(G.modules[path]);return m}try{code(path)(requirer(path),m,m.exports,"/"+path,"/"+path.split("/").slice(0,-1).join("/"))}catch(e){delete loaded[path];throw e}return m}
function timed(f,ms,ctx){return new Promise(function(ok,no){var t=later(function(){no(fail("took longer than "+ms/1000+" seconds"))},ms);Promise.resolve().then(function(){if(f.length>0&&!ctx){return new Promise(function(a,b){var d=function(e){e?b(e):a()};d.fail=b;var r=f(d);if(r&&r.then)r.then(a,b)})}return f(ctx)}).then(function(v){stopLater(t);ok(v)},function(e){stopLater(t);no(e)})})}
function up(s,k){var l=[];for(;s;s=s.up)l.unshift(s[k]);return k==="ae"?l.reverse():l}
function anyOnly(s){return s.items.some(function(i){return i.only||(!i.test&&anyOnly(i))})}
function ctx(){var extra=[];return {mock:H.mock,skip:function(){throw SKIP},todo:function(){throw SKIP},diagnostic:function(){},after:function(f){extra.push(f)},extra:extra,expect:expect,test:function(n,o,f){return timed(typeof o==="function"?o:f,5000,ctx())}}}var SKIP={skip:true};
async function play(s,names,only,skipped){var picked=only&&!s.only&&anyOnly(s);var skip=skipped||s.skip,live=false;
try{if(!skip&&s.items.length)for(var f of s.ba)await timed(f,5000,{})}catch(e){R.failed++;R.failures.push({file:fileOf(s),name:names.concat("beforeAll").join(" › "),message:text(e)});return}
for(var i of s.items){if(!i.test){await play(i,names.concat(i.name),only&&!i.only,skip||(only&&!i.only&&!anyOnly(i)));continue}
if(skip||i.skip||(only&&!i.only)){R.skipped++;continue}var c=ctx();
try{for(var b of up(s,"be"))for(var h of b)await timed(h,5000,{});await timed(i.body,5000,i.body.length>0&&/^[\\s(]*(?:async\\s*)?(?:function[^(]*)?\\(?\\s*(?:t|ctx|context|\\{)/.test(String(i.body))?c:undefined);for(var x of c.extra)await x();for(var a of up(s,"ae"))for(var g of a)await timed(g,5000,{});R.passed++}
catch(e){if(e===SKIP)R.skipped++;else{R.failed++;if(R.failures.length<20)R.failures.push({file:i.file,name:names.concat(i.name).join(" › "),message:text(e)})}}}
try{if(!skip&&s.items.length)for(var z of s.aa)await timed(z,5000,{})}catch(e){R.failed++;R.failures.push({file:fileOf(s),name:names.concat("afterAll").join(" › "),message:text(e)})}}
function fileOf(s){for(var i of s.items)return i.test?i.file:fileOf(i);return ""}
function text(e){return e&&e.ours?e.message:e&&e.needs?"needs "+e.needs:show(e)}
self.onunhandledrejection=function(e){if(e.preventDefault)e.preventDefault()};
(async function(){for(var path of G.tests){file=path;root=here=suite("",null);pending=[];loaded={};
try{var m=loaded[path]={exports:{}};await code(path,true)(requirer(path),m,m.exports,"/"+path,"");await Promise.all(pending)}catch(e){R.broken.push({file:path,needs:e&&e.needs||null,message:text(e)});continue}
if(!root.items.length){R.broken.push({file:path,needs:null,message:"there is no test in it"});continue}
await play(root,[],anyOnly(root),false)}
R.ms=Math.round(now()-began);post({ionexaTests:true,token:G.token,report:R})})();
})();`;
}

/** The frame the worker lives in: scripts of its own, and not one way out. */
export function sealedRunner(token: string, source: string): string {
  const safe = JSON.stringify(source).replace(/</g, "\\u003c");
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:"><script>(function(){var w=new Worker(URL.createObjectURL(new Blob([${safe}],{type:"text/javascript"})));w.onmessage=function(e){parent.postMessage(e.data,"*");w.terminate()};w.onerror=function(e){parent.postMessage({ionexaTests:true,token:${JSON.stringify(token)},report:{passed:0,failed:0,skipped:0,ms:0,failures:[],broken:[{file:"",needs:null,message:String(e.message||"error")}],log:[]}},"*")}})()</script>`;
}
