// Run: node scripts/tests/pilot-intent.test.mjs
// What a Pilot command opens (src/lib/pilot/intent.ts), and that the
// screen (src/components/pilot/pilot-shell.tsx) opens it only after a
// confirm and never says "done" for something that did not open.
import { readFileSync } from "node:fs";
import { loadTs } from "./load-ts.mjs";

let pass = 0, fail = 0;
function check(name, ok, detail = "") { if (ok) { pass++; console.log(`  PASS  ${name}`); } else { fail++; console.log(`  FAIL  ${name}${detail ? `\n        ${detail}` : ""}`); } }

const p = await loadTs("src/lib/pilot/intent.ts");
const shell = readFileSync("src/components/pilot/pilot-shell.tsx", "utf8").replace(/\/\/.*$/gm, "");
const url = (cmd) => { const r = p.planCommand(cmd); return r.kind === "open" ? r.url : `(${r.kind})`; };

console.log("\n== 1. time ==");
check("2:30 is 150s", p.readSeconds("πήγαινε στο 2:30") === 150);
check("1:02:03 is 3723s", p.readSeconds("at 1:02:03") === 3723);
check("«5ο λεπτό» is 300s", p.readSeconds("στο 5ο λεπτό") === 300);
check("«minute 7» is 420s", p.readSeconds("go to minute 7") === 420);
check("«3 min» is 180s", p.readSeconds("3 min") === 180);
check("no time is null", p.readSeconds("lofi music") === null);

console.log("\n== 2. YouTube ==");
check("a link + minute opens that video at that second",
  url("Άνοιξε https://www.youtube.com/watch?v=dQw4w9WgXcQ στο 2:30") === "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=150s");
check("a youtu.be link works too", url("youtu.be/dQw4w9WgXcQ minute 1") === "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=60s");
check("a link with no time has no &t=", url("https://youtu.be/dQw4w9WgXcQ") === "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
check("a link + time carries the seek step", p.planCommand("youtu.be/dQw4w9WgXcQ 2:00").steps?.includes("seek"));
check("no link: the search, with the words that are left",
  url("Άνοιξε το YouTube και ψάξε lofi music") === "https://www.youtube.com/results?search_query=lofi%20music");
check("…and an English one", url("Open YouTube and search for minecraft speedrun") === "https://www.youtube.com/results?search_query=minecraft%20speedrun");
check("…and no seek step, since there is no video to seek", !p.planCommand("youtube minecraft στο 5ο λεπτό").steps.includes("seek"));
check("…but the minute is handed back so the screen can say it could not reach it", p.planCommand("youtube minecraft στο 5ο λεπτό").seconds === 300);
check("bare «άνοιξε youtube» opens YouTube itself", url("άνοιξε youtube") === "https://www.youtube.com/");

console.log("\n== 3. the other apps ==");
check("maps", url("Οδηγίες για Σύνταγμα") === "https://www.google.com/maps/search/?api=1&query=%CE%A3%CF%8D%CE%BD%CF%84%CE%B1%CE%B3%CE%BC%CE%B1");
check("docs", url("Άνοιξε Google Docs και φτιάξε νέο έγγραφο") === "https://docs.new");
check("sheets", url("new spreadsheet") === "https://sheets.new");
check("email with an address", url("στείλε email στο a@b.gr γεια σου").startsWith("mailto:a@b.gr?body="));
check("spotify", url("Βάλε μουσική Drake") === "https://open.spotify.com/search/Drake");
check("google search", url("ψάξε καιρός Αθήνα") .startsWith("https://www.google.com/search?q="));
check("a bare link opens", url("https://ionexa.app") === "https://ionexa.app");
check("something no address can do is unsupported, not faked", url("κλείσε τον υπολογιστή") === "(unsupported)");
check("empty is unsupported", url("   ") === "(unsupported)");

console.log("\n== 3b. the owner's own way of typing, and the apps ==");
const tg = p.planCommand("uelv na anoijeis to telegram na pas sto group grwm kai na pas sht. hmerominia 17 noembrioy");
check("his Telegram message: the group grwm, in the app, with the web as the other way", tg.app === "telegram" && tg.appUrl === "tg://resolve?domain=grwm" && tg.url === "https://t.me/grwm");
check("…and the date he named is handed back, since no Telegram link reaches a date", tg.date === "17 νοεμβριου");
check("«anoije to youtube kai caje lofi music» searches lofi music", url("anoije to youtube kai caje lofi music") === "https://www.youtube.com/results?search_query=lofi%20music");
check("«bale moysikh Drake» opens Drake in the Spotify app", p.planCommand("bale moysikh Drake").appUrl === "spotify:search:Drake");
check("«odhgies gia syntagma» is a route to syntagma", url("odhgies gia syntagma") === "https://www.google.com/maps/search/?api=1&query=syntagma");
check("Discord opens in the app", p.planCommand("anoije to discord").appUrl === "discord://");
check("an @name opens that Telegram chat", p.planCommand("Open Telegram @durov").appUrl === "tg://resolve?domain=durov");

console.log("\n== 3c. a follow-up stays in Telegram; a shown name is not a link ==");
const prevTg = { app: "telegram", chat: "grwm" };
check("his follow-up without «telegram», naming the group by the name it shows, is told to paste the link",
  p.planCommand("uel. na ps sto chat tcommunity tradibg titans gold kai na pas sot prot mhnhma ayths ths omadikhs", prevTg).kind === "needsLink");
check("«first message» of the chat just opened is message 1", p.planCommand("pas sto prvto mhnyma", prevTg).appUrl === "tg://resolve?domain=grwm&post=1");
check("a t.me link + «πρώτο μήνυμα» opens message 1", p.planCommand("https://t.me/tradingtitans kai pas sto prvto mhnyma").url === "https://t.me/tradingtitans/1");
check("a t.me link to a message keeps that message", p.planCommand("https://t.me/grwm/42").appUrl === "tg://resolve?domain=grwm&post=42");
check("one word after «group» is a username", p.planCommand("anoije to telegram sto group grwm kai pas sto prvto mhnyma").url === "https://t.me/grwm/1");
check("the screen hands planCommand what was opened last", /planCommand\(text, previous\)/.test(shell));

console.log("\n== 3d. TradingView ==");
check("his command: BTC on the 1-minute chart", url("uekv na anoijeis to trading view na me balkeis na blepv to btc se 1m chart") === "https://www.tradingview.com/chart/?symbol=BINANCE%3ABTCUSDT&interval=1");
check("ETH on 4h", url("open tradingview eth 4h") === "https://www.tradingview.com/chart/?symbol=BINANCE%3AETHUSDT&interval=240");
check("a stock ticker, daily", url("tradingview TSLA 1d") === "https://www.tradingview.com/chart/?symbol=TSLA&interval=D");
check("no coin, no interval: the chart itself", url("άνοιξε το tradingview") === "https://www.tradingview.com/chart/");

console.log("\n== 3e. the sites known by heart ==");
const site = (cmd) => p.planCommand(cmd);
check("Instagram search, as he types it", site("anoije to instagram tou cristiano").url === "https://www.instagram.com/explore/search/keyword/?q=cristiano");
check("…and with nothing to search, the Instagram app", site("άνοιξε το instagram").appUrl === "instagram://app");
check("Binance at a coin", site("anoije to binance sto btc").url === "https://www.binance.com/en/trade/BTC_USDT");
check("Netflix search", site("netflix squid game").url === "https://www.netflix.com/search?q=squid%20game");
check("eBay in Greek", site("ψάξε στο ebay ρολόι").url.startsWith("https://www.ebay.com/sch/i.html?_nkw="));
check("Wikipedia in Greek", site("βικιπαίδεια Αλέξανδρος").url.startsWith("https://el.wikipedia.org/w/index.php?search="));
check("the site's own name is what the screen says", site("anoije to binance").appLabel === "Binance");
check("gmail is not taken for email", site("anoije to gmail").appLabel === "Gmail");
check("still unknown goes to the model, not to a guess", site("anoije to blahblahapp").kind === "unsupported");

console.log("\n== 3f. a command that asks for work is not an address ==");
check("his «see all the videos and write them in notes» goes to the model, not to a YouTube search of the sentence",
  p.planCommand("uelv na anojesis to yutube na deis ola ta binteo toy panagivth moyroydel panos moyroy kaina pareis hn gosh ka na thn graceis sths simeioseis h se kapoia farmogh simiosev ston ypologisth").kind === "unsupported");
check("…and in English", p.planCommand("open youtube, watch all videos of MrBeast and take notes").kind === "unsupported");
// 2026-12-10: a paragraph of computer work became a Google search for the
// whole paragraph, because its "ψάξε" read as a search.
check("computer work goes to the model, not to Google", p.planCommand("Φτιάξε στην Επιφάνεια εργασίας έναν φάκελο «Δοκιμή IOWork». Μέσα φτιάξε ένα αρχείο «σημείωμα.txt». Μετά ψάξε για αρχεία που έχουν στο όνομα τη λέξη «σημείωμα». Στο τέλος άνοιξε τον φάκελο.").kind === "unsupported");
check("…a folder alone too", p.planCommand("άνοιξε τον φάκελο Λήψεις").kind === "unsupported");
check("…a list of steps with no computer word", p.planCommand("Άνοιξε το Spotify. Μετά βάλε μουσική. Μετά άνοιξε το YouTube.").kind === "unsupported");
check("a plain search is still a search", p.planCommand("ψάξε για συνταγές μουσακά").kind === "open");
check("…and YouTube still opens YouTube", p.planCommand("άνοιξε το youtube").kind === "open");
check("a plain search still opens at once", url("Open YouTube and search for lofi music") === "https://www.youtube.com/results?search_query=lofi%20music");

console.log("\n== 4. the screen ==");
check("it plans with planCommand, not a simulation", /planCommand\(/.test(shell) && !/simulateSteps|Math\.random/.test(shell));
check("it opens only from the confirm press (or its «Στο web» twin)", /onClick=\{\(\) => confirm\(/.test(shell) && /const confirm = [\s\S]{0,400}openApp\(|openWeb\(/.test(shell) && (shell.match(/window\.open\(/g) ?? []).length === 1 && (shell.match(/window\.location\.href = /g) ?? []).length === 3); // app scheme, mailto, and the phone's https link (2026-12-04)
check("an app is called opened only when the page saw it leave; otherwise it is said as unsure, with the web link", /setStatus\(id, left \|\| !document\.hasFocus\(\) \? "openedApp" : "appUnsure"\)/.test(shell));
check("a blocked tab is said, with a link to open it by hand", /if \(!win\)/.test(shell) && /t\("blocked"\)/.test(shell));
// The one timer is the poll of a real request on a connected computer
// (2026-12-03): it waits between two questions to api/iowork/commands, and
// what the screen says comes from the answer, never from the clock.
// The phone (2026-12-04, «όπως το Claude»): open the app through its https
// link in this tab; never control the phone.
check("on a phone, the https link opens in this tab from the tap", /if \(onPhone && plan\.url\.startsWith\("https:[\s\S]{0,40}window\.location\.href = plan\.url;/.test(shell));
check("…and the phone is read from the browser after mount, never assumed", /setOnPhone\(\/Android\|iPhone\|iPad\|iPod\/i\.test\(ua\)/.test(shell));
check("it never waits on a timer to pretend", (shell.match(/setTimeout\(resolve,/g) ?? []).length === 1 && /await pauseBeforeAsking\(\);\s*const poll = await fetch\(`\/api\/iowork\/commands\?id=/.test(shell) && !/setTimeout\(r,/.test(shell));
check("the permission is remembered, and a storage failure does not break the page", /localStorage/.test(shell) && /try \{[\s\S]{0,120}localStorage/.test(shell));

// «Άνοιξε το Computers», next to a button that says «Υπολογιστές»: nine languages sent a person to a word that is not on the screen (found 2027-01-02).
const ELSEWHERE = ["ar", "de", "el", "es", "fr", "it", "ja", "pt", "zh"].flatMap((l) => {
  const words = JSON.parse(readFileSync(`messages/${l}.json`, "utf8")).dashboard.pilot;
  return ["computerExpired", "computerAsleep", "computerNone", "computerNotPicked"].filter((k) => !words[k].includes(words.computers) || /Computers/.test(words[k])).map((k) => `${l}.${k}`);
});
check("a sentence that sends you to the computers names the button as the button names itself", ELSEWHERE.length === 0 || console.log(ELSEWHERE.join(", ")));

console.log(`\n${fail === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
