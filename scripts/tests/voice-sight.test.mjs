/*
 * WHAT IS SHOWN TO A VOICE CONVERSATION (docs/QUEUE.md PAR-29; the switch "voice-sight").
 *
 * Run: node scripts/tests/voice-sight.test.mjs
 *
 * The whole of it in a browser, with a camera and a microphone that Chromium plays, is voice-sight.prodtest.mjs. Here: the size of
 * what goes, why it did not open, and that nothing goes but one picture with each question.
 */
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";
import { stripComments } from "../check-mutation-markers.mjs";
import { tally } from "./lib/tally.mjs";

const { ok: check, end } = tally();
const V = await loadTs("src/lib/voice/sight.ts"), code = (p) => stripComments(readFileSync(p, "utf8")), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sight = code("src/components/voice/use-sight.ts"), ui = code("src/components/voice/voice-sight.tsx"), talk = code("src/components/voice/voice-conversation.tsx"), chat = code("src/components/chat/chat-workspace.tsx"), page = code("src/app/dashboard/chat/page.tsx");

console.log("\n== 1. the picture ==");
check("the whole frame, made smaller and never larger", same(V.frameSize(1920, 1080, "camera"), { width: 1280, height: 720 }) && same(V.frameSize(640, 480, "camera"), { width: 640, height: 480 }) && same(V.frameSize(1080, 1920, "camera"), { width: 720, height: 1280 }));
check("a screen keeps more, so that its letters are read", V.frameSize(2560, 1440, "screen").width === 1568 && V.SIGHT_SIDE.screen > V.SIGHT_SIDE.camera);
check("nothing before something is drawn", V.frameSize(0, 0, "camera") === null && V.frameSize(NaN, 10, "screen") === null);
check("the device's own reason is said as what can be done about it", V.sightRefusal("NotAllowedError") === "denied" && V.sightRefusal("NotFoundError") === "none" && V.sightRefusal("NotReadableError") === "failed" && ["denied", "none", "failed"].every((k) => ["ar", "de", "el", "en", "es", "fr", "it", "ja", "pt", "zh"].every((l) => JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).voice.sight[k])));

console.log("\n== 2. when it goes ==");
check("taken when the person stops talking, before the words are read", talk.indexOf("await sight.frame()") > 0 && talk.indexOf("await sight.frame()") < talk.indexOf('fetch("/api/voice/transcribe"') && (talk.match(/sight\.frame\(\)/g) ?? []).length === 1);
check("it goes up only once there is a question", talk.indexOf("uploadChatImages([") > talk.indexOf("if (!question)") && talk.indexOf("uploadChatImages([") < talk.indexOf('fetch("/api/chat"'));
check("when it cannot go up the question goes without it, and that is said", /if \(shown && !picture\?\.ok\) addToast\(t\("sight\.notSent"\), "error"\);/.test(talk) && /uploadChatImages\([^;]*\.catch\(\(\) => null\)/.test(talk));
check("nothing of it leaves the page by itself: no recorder, no interval, no request", !/MediaRecorder|setInterval|requestAnimationFrame|fetch\(|sendBeacon/.test(sight + ui));
check("no sound is taken with it", (sight.match(/audio: false/g) ?? []).length === 2);
check("and it says so, for as long as it is open", /kind \? \([^]*voice-sight-what[^]*t\("what"\)/.test(ui));

console.log("\n== 3. open, and closed ==");
check("it opens at a press alone", !/useEffect\([^;]*open\(/.test(sight) && /onClick=\{\(\) => void sight\.open\("camera"\)\}/.test(ui));
check("it is let go when it is closed, when the conversation ends, when the browser's own button stops it, and when the page goes", /stream\.current\?\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\);\s*stream\.current = null;\s*shown\.current = null;/.test(sight) && /sight\.close\(\);\s*onClose\(\);/.test(talk) && /addEventListener\("ended", close\)/.test(sight) && /return \(\) => \{ gone\.current = true; stream\.current\?\.getTracks\(\)/.test(sight));
check("one that opens after the page is gone is let go at once", /if \(gone\.current\) \{ got\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\); return; \}/.test(sight));
check("only with its switch, and where a picture may be given to Chat", /sees=\{attachments && sees\}/.test(chat) && /sees=\{await isFeatureOn\("voice-sight", user\)\}/.test(page) && /\{sees && <VoiceSight/.test(talk) && /sees \? await sight\.frame\(\) : null/.test(talk));
process.exit(end() > 0 ? 1 : 0);
