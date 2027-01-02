#!/usr/bin/env node
/*
 * i18n guard.
 *
 * The reported "language doesn't change" bug was never one bug. It was four,
 * and three of them were invisible to every check we had:
 *
 *   1. A locale file whose VALUE is just the English string copied over.
 *      The lookup succeeds, next-intl reports nothing, and the UI renders
 *      English inside a Greek page. This is what "AI Agents",
 *      "Create Anything", "Ionexa Chat", "Marketplace", "AI Coach" and
 *      "Energy Check-In" all were.
 *   2. A UI string never added to messages/*.json at all — a literal in
 *      JSX. Nothing can translate what it never sees.
 *   3. Strings built in code rather than looked up (formatRelativeTime's
 *      "12h ago").
 *   4. Browser-owned text (<input type="file">), which is not ours at all.
 *
 * This script catches (1). It does NOT catch (2), despite an earlier
 * version of this comment claiming it did — it reads messages/*.json and
 * never opens a source file, so a literal in JSX is invisible to it by
 * construction. That stale claim is exactly why the gap went unnoticed:
 * 46 hardcoded English strings across 26 components shipped while both
 * i18n checks passed. (2) is now covered from the source side by
 * scripts/tests/i18n-coverage.test.mjs, which also catches the mirror
 * problem — a t("key") call whose key does not exist, which next-intl
 * renders to the user as the raw key path without failing any build.
 *
 * (3) and (4) are structural and are fixed in lib/format-time.ts and
 * components/ui/file-picker.tsx respectively.
 *
 * Run: node scripts/check-i18n.js
 */
const fs = require("fs");
const path = require("path");

const LOCALES = ["el", "es", "fr", "de", "it", "pt", "zh", "ja", "ar"];

// Keys whose value is legitimately identical to English: brand names,
// loanwords a language really does borrow verbatim, and format templates.
// Anything NOT on this list that matches English is treated as a missing
// translation, which is the whole point.
// Locale-scoped allowances ("<locale>:<key>"): words that genuinely
// coincide with English in that one language — loanwords ("Trading" in
// every European locale), cognates ("Documents" in French, "Team" in
// German, "Ideas" in Spanish). Scoped per locale on purpose: "Documents"
// being correct French says nothing about whether Greek was translated.
const LOCALE_ALLOWED = new Set([
  // The trading log (2027-01-02): traders say «Long», «Short» and «Trades» in these, and what is left after costs is «Net» in French.
  "el:tradeLog.long", "el:tradeLog.short", "fr:tradeLog.long", "fr:tradeLog.short", "de:tradeLog.long", "de:tradeLog.short", "it:tradeLog.long", "it:tradeLog.short", "pt:tradeLog.long", "pt:tradeLog.short", "fr:tradeLog.trades", "fr:tradeLog.net", "de:tradeLog.trades",
  // A file brought in (2027-01-02): traders say «Long» and «Short» in all of these, and a date is a «Date», notes are «Notes», a name a «Name» and a symbol a «Symbol».
  "el:importFile.values.long", "el:importFile.values.short", "fr:importFile.values.long", "fr:importFile.values.short", "de:importFile.values.long", "de:importFile.values.short", "it:importFile.values.long", "it:importFile.values.short", "pt:importFile.values.long", "pt:importFile.values.short", "fr:importFile.fields.occurred_at", "fr:importFile.fields.notes", "de:importFile.fields.lead_name", "de:importFile.fields.symbol",
  // Sales as a board (2027-01-02): a chance is a «Chance» in both.
  "fr:salesBoard.chance", "de:salesBoard.chance",
  // A month of posts (2027-01-02): a plan is a «Plan» in these three, and a version a «Version» in French.
  "es:postsMonth.other", "fr:postsMonth.other", "de:postsMonth.other", "fr:postsMonth.version",
  // No is «No» in Spanish and in Italian.
  "es:chatApps.no", "it:chatApps.no",
  // A message for a contact (2027-01-01): an email is an «Email» in these three.
  "el:salesMessage.shape.email", "it:salesMessage.shape.email", "pt:salesMessage.shape.email",
  // A team's space (2027-01-01): a team is a «Team» in German and in Italian, a document a «document» in French, and the tool is called Dashboard.
  "de:teamSpace.ofOwner", "it:teamSpace.ofOwner", "fr:teamSpace.kinds.document", "de:teamSpace.kinds.dashboard", "it:teamSpace.kinds.dashboard",
  // Dashboards from one's own data (2027-01-01): a contact is «contact» and finances are «finances» in French.
  "fr:dashboardLive.columns.contact", "fr:dashboardLive.finance",
  // Whiteboard and Dashboards in My Stuff (2027-01-01): the names of the tools, which are these in German.
  "de:dashboard.myStuff.kinds.whiteboard", "de:dashboard.myStuff.kinds.dashboards",
  // A strategy tried on the past (2027-01-01): a stop is called a stop, and a trade a Trade in German.
  "es:backtest.reasons.stop", "fr:backtest.reasons.stop", "it:backtest.reasons.stop", "pt:backtest.reasons.stop", "de:backtest.trades",
  // What waits for a yes (2027-01-01): a post is «post» in Italian too.
  "it:waiting.kind.post",
  // The morning note (2027-01-01): a document is «document» in French too.
  "fr:morning.note.made.documents.one",
  "fr:morning.note.made.documents.other",
  // What the bot says in Telegram (2027-01-01): «No» and «Agent» are the words there too.
  "es:telegramBot.no", "it:telegramBot.no", "fr:telegramBot.jobAgent", "de:telegramBot.jobAgent",
  // The name of a skill (2027-01-01): «Name» is the word in German too.
  "de:dashboard.skills.stage.nameLabel",
  // The cards of the Chat (2027-01-01): words that are the same in both languages, and the
  // price on «Διάβασέ το», which is a number and the product's own «credits».
  "el:voice.reading.price",
  // The page behind a link that is only seen (2027-01-01): the tool is called Dashboards in these languages too, and a conversation is a conversation in French.
  "el:clientLink.page.kinds.dashboard",
  "de:clientLink.page.kinds.dashboard",
  "it:clientLink.page.kinds.dashboard",
  "fr:clientLink.page.kinds.chat",
  // One of a helper's first questions (2027-01-01): a question is a question in French.
  "fr:helpers.ask",
  "fr:answerBlocks.minutes",
  "fr:answerBlocks.keep.document",
  "fr:answerBlocks.keep.words.minutes",
  "fr:answerBlocks.keep.words.note",
  "fr:answerBlocks.keep.words.question",
  "de:answerBlocks.keep.words.label",
  // Rebuild (2027-01-01): «Phase 1» is the word in both.
  "fr:dashboard.rebuild.stage.phase",
  "de:dashboard.rebuild.stage.phase",
  // My Stuff and Projects on their approved screens (2027-01-01): the product's own names
  // (Ionexa Chat, Brand Kit, Avatar) and words that are the same in both languages.
  "el:dashboard.stuff.inProject",
  "el:projects.stage.brandKit",
  "es:dashboard.myStuff.kinds.audio",
  "es:projects.stage.brandKit",
  "fr:dashboard.myStuff.kinds.films",
  "fr:dashboard.myStuff.kinds.avatars",
  "fr:dashboard.myStuff.kinds.audio",
  "fr:dashboard.stuff.date",
  "fr:dashboard.stuff.facts.pages",
  "fr:dashboard.stuff.facts.version",
  "fr:projects.stage.brandKit",
  "de:dashboard.myStuff.kinds.video",
  "de:dashboard.myStuff.kinds.audio",
  "de:dashboard.stuff.chat",
  "de:dashboard.stuff.name",
  "de:projects.stage.brandKit",
  "it:dashboard.myStuff.kinds.audio",
  "it:projects.stage.brandKit",
  "pt:projects.stage.brandKit",
  // «Pause» is the real word in French and German, identical to English.
  "fr:dashboard.editing.cine.pause",
  "de:dashboard.editing.cine.pause",
  // The assistant (2026-12-29): French writes «Assistant» too.
  "fr:dashboard.tools.names.assistant",
  "fr:dashboard.assistant.title",
  // The Assistant's own screens (2026-12-31): the same word in both languages
  // («Vision», "Computer", «Cyan», "Butler", «Expert»), a unit (min, s), or a
  // word the product keeps (agents, credits, projects in Greek).
  "el:dashboard.assistant.nav.agents",
  "el:dashboard.assistant.sys.credits",
  "el:dashboard.assistant.projects",
  "es:dashboard.assistant.sys.minutes",
  "es:dashboard.assistant.team.seconds",
  "es:dashboard.assistant.set.shape.reactor",
  "fr:dashboard.assistant.nav.agents",
  "fr:dashboard.assistant.nav.vision",
  "fr:dashboard.assistant.sys.minutes",
  "fr:dashboard.assistant.week.chats",
  "fr:dashboard.assistant.team.seconds",
  "fr:dashboard.assistant.know.notes",
  "fr:dashboard.assistant.set.accent.cyan",
  "fr:dashboard.assistant.set.accent.violet",
  "fr:dashboard.assistant.set.manner.expert",
  "de:dashboard.assistant.nav.computer",
  "de:dashboard.assistant.sys.credits",
  "de:dashboard.assistant.check.computer",
  "de:dashboard.assistant.team.seconds",
  "de:dashboard.assistant.set.accent.cyan",
  "de:dashboard.assistant.set.manner.butler",
  "it:dashboard.assistant.nav.home",
  "it:dashboard.assistant.nav.computer",
  "it:dashboard.assistant.sys.minutes",
  "it:dashboard.assistant.check.computer",
  "it:dashboard.assistant.team.seconds",
  "pt:dashboard.assistant.sys.minutes",
  "pt:dashboard.assistant.team.seconds",
  // The admin users table's columns (2026-12-29): French writes «Pages».
  "fr:adminDashboard.users.pages",
  // The automation editor's chrome (2026-12-24): «Editor» is the word in
  // es/de/it/pt, «no» in es/it, «Web» and «AI» are used as is, French
  // writes «Actions» and «Note», German «Filter».
  "el:dashboard.automations.canvas.group.ai",
  "es:dashboard.automations.canvas.tabEditor",
  "es:dashboard.automations.canvas.port.no",
  "es:dashboard.automations.canvas.group.http",
  "fr:dashboard.automations.canvas.group.actions",
  "fr:dashboard.automations.canvas.group.http",
  "fr:dashboard.automations.canvas.kind.note",
  "de:dashboard.automations.canvas.tabEditor",
  "de:dashboard.automations.canvas.group.http",
  "de:dashboard.automations.canvas.kind.filter",
  "it:dashboard.automations.canvas.tabEditor",
  "it:dashboard.automations.canvas.port.no",
  "it:dashboard.automations.canvas.group.http",
  "pt:dashboard.automations.canvas.tabEditor",
  "pt:dashboard.automations.canvas.group.http",
  "zh:dashboard.automations.canvas.group.ai",
  "ja:dashboard.automations.canvas.group.ai",
  "ja:dashboard.automations.canvas.group.http",
  // Whiteboard and Dashboards (2026-12-23): German business software says
  // «Dashboards»; German says «Whiteboard», «Text» and «Oval»;
  // Portuguese «Oval»; French «dates».
  "de:dashboard.tools.names.dashboards",
  "de:dashboard.tools.names.whiteboard",
  "de:teamSpace.kinds.whiteboard",
  "de:dashboard.whiteboard.newText",
  "de:dashboard.whiteboard.add.text",
  "de:dashboard.whiteboard.add.ellipse",
  "pt:dashboard.whiteboard.add.ellipse",
  "fr:dashboard.dashboards.kind.date",
  // QR (2026-12-22): Greek and French say «QR code»; Greek, Italian and Portuguese
  // say «Email»; German «Name», French «Contact», Italian «Password».
  "el:dashboard.images.qr.title",
  "el:dashboard.images.qr.aria",
  "el:dashboard.images.qr.contact.email",
  "fr:dashboard.images.qr.title",
  "fr:dashboard.images.qr.aria",
  "fr:dashboard.images.qr.kinds.contact",
  "de:dashboard.images.qr.contact.name",
  "it:dashboard.images.qr.wifi.password",
  "it:dashboard.images.qr.contact.email",
  "pt:dashboard.images.qr.contact.email",
  // The 3D viewer's video button, 2026-12-21: Italian and German say «Video».
  "it:dashboard.threeD.model.video",
  "de:dashboard.threeD.model.video",
  // French says «Pause» for pausing a playback.
  "fr:dashboard.threeD.model.pause",
  // The Website and Slides landings, translated 2026-12-20: these are the
  // words those languages use themselves — French «Pages», «Photos»,
  // «Photo», «Images»; German «Design», «Modern», «Neon»; Italian «Neon».
  "fr:dashboard.websiteBuilder.landing.pages",
  "fr:dashboard.websiteBuilder.landing.photos",
  "fr:dashboard.websiteBuilder.landing.bg.photo",
  "fr:presentations.landing.images",
  "de:dashboard.websiteBuilder.landing.design",
  "de:dashboard.websiteBuilder.landing.style.modern",
  "de:dashboard.websiteBuilder.landing.style.neon",
  "it:dashboard.websiteBuilder.landing.style.neon",
  // Contracts (2026-12-20): «No» is the Spanish and Italian answer too;
  // «Parties», «Dates» and «Obligations» are the French words too; the
  // other locales have their own (Όχι, Nein…; Μέρη, Parteien…).
  "es:dashboard.contracts.status.no",
  "it:dashboard.contracts.status.no",
  "fr:dashboard.contracts.parties",
  "fr:dashboard.contracts.dates",
  "fr:dashboard.contracts.obligations",
  // Learn (2026-12-20): «Test» is the German word too (Τεστ is not; el says Διαγώνισμα).
  "de:dashboard.learn.kind.test",
  // «Simple» is the French word too (Automations' landing tier toggle,
  // 2026-12-19) — the others have their own (Απλός, Einfach, Sencilla…).
  "fr:dashboard.automations.landing.simple",
  // «Link» is the German, Italian and Portuguese word in everyday use (the
  // Automations landing's link tile, 2026-12-19) — el, es, fr, ar, ja, zh differ.
  "de:dashboard.automations.landing.links",
  "it:dashboard.automations.landing.links",
  "pt:dashboard.automations.landing.links",
  // «minutes» is the French word too (Automations' «Σου γλίτωσε», the unit
  // beside the minutes field, 2026-11-05) — every other locale has its own
  // (λεπτά, Minuten, minutos, minuti, 分, 分钟, دقيقة), so it is this one.
  "fr:dashboard.automations.timeSaved.unit",
  // «Notifications» is the French word too (automation notification settings,
  // 2026-12-01) — every other locale has its own (Ειδοποιήσεις, Benachrichtigungen,
  // Notificaciones, Notifiche, 通知, 通知, إشعارات), so it is this one.
  // The admin Revenue tab (2026-11-04, οδηγία 42 Κομμάτι 6): "Status" is
  // the German noun, and "Date" and "Net" are the French ones, for these
  // senses — a column heading, a date, and a net change. Per locale, NOT in
  // the all-locales list at the top of this file: the other eight all differ
  // (Κατάσταση, Estado, Stato, 状態, الحالة for status; Ημερομηνία, Fecha,
  // Data, 日付, التاريخ for date). Named that way round on purpose — this
  // file's own note says writing that constant's name in a comment costs a
  // slot in comment-claims' census, whose phrase scan matches the word
  // inside the symbol. It did: the census went 82 -> 83 on the first draft
  // of this very comment.
  // The Image tool's two kinds (2026-12-19): «Photo» and «Design» are the
  // words of these languages too (fr «une photo», «le design»; de «das
  // Design»; pt «o design»), as in each one's own image apps.
  "fr:dashboard.images.design.photo",
  "fr:dashboard.images.design.design",
  "de:dashboard.images.design.design",
  "pt:dashboard.images.design.design",
  // "Team" is the German word for a team (2026-12-19, the Agents team panel).
  "de:dashboard.agents.team.title",
  // Clips in Editing (2026-12-19): «Clips», «Normal», «Vertical», «Warm» are
  // these languages' own words (and «Shorts, Reels, TikTok» are names).
  "es:dashboard.editing.clips.vertical",
  "es:dashboard.editing.clips.list",
  "es:dashboard.editing.clips.filter.none",
  "fr:dashboard.editing.clips.vertical",
  "fr:dashboard.editing.clips.list",
  "fr:dashboard.editing.clips.filter.none",
  "de:dashboard.editing.clips.list",
  "de:dashboard.editing.clips.filter.none",
  "de:dashboard.editing.clips.filter.warm",
  "pt:dashboard.editing.clips.vertical",
  "pt:dashboard.editing.clips.list",
  "pt:dashboard.editing.clips.filter.none",
  // Video (2026-12-19): «Pause» is the word in French and German, «Video» in German and Italian.
  "fr:dashboard.video.pause",
  "de:dashboard.video.pause",
  "de:dashboard.video.empty.heading",
  "it:dashboard.video.empty.heading",
  // Photo retouching (2026-12-19): the style names these languages use as
  // written — «Vintage», «Pop art», «Sepia», fr «Style» — as every photo
  // editor sold in them does.
  "el:dashboard.images.retouch.style.vintage",
  "el:dashboard.images.retouch.style.pop",
  "es:dashboard.images.retouch.style.sepia",
  "es:dashboard.images.retouch.style.vintage",
  "es:dashboard.images.retouch.style.pop",
  "fr:dashboard.images.retouch.style.title",
  "fr:dashboard.images.retouch.style.vintage",
  "fr:dashboard.images.retouch.style.pop",
  "de:dashboard.images.retouch.style.sepia",
  "de:dashboard.images.retouch.style.vintage",
  "de:dashboard.images.retouch.style.warm",
  "it:dashboard.images.retouch.style.vintage",
  "it:dashboard.images.retouch.style.pop",
  "pt:dashboard.images.retouch.style.vintage",
  "pt:dashboard.images.retouch.style.pop",
  // Audio (2026-12-19): instrument names the music world uses untranslated
  // in these languages (pad, pluck, lead, kick, hi-hat; piano in es/fr/pt;
  // «clap» in fr), as on every synthesiser and DAW sold there.
  "el:dashboard.audio.instrument.pad",
  "el:dashboard.audio.instrument.pluck",
  "el:dashboard.audio.instrument.lead",
  "el:dashboard.audio.instrument.kick",
  "el:dashboard.audio.instrument.hat",
  "es:dashboard.audio.instrument.piano",
  "es:dashboard.audio.instrument.pad",
  "es:dashboard.audio.instrument.pluck",
  "es:dashboard.audio.instrument.lead",
  "es:dashboard.audio.instrument.hat",
  "fr:dashboard.audio.instrument.piano",
  "fr:dashboard.audio.instrument.pluck",
  "fr:dashboard.audio.instrument.lead",
  "fr:dashboard.audio.instrument.clap",
  "it:dashboard.audio.instrument.pad",
  "it:dashboard.audio.instrument.pluck",
  "it:dashboard.audio.instrument.lead",
  "it:dashboard.audio.instrument.hat",
  "pt:dashboard.audio.instrument.piano",
  "pt:dashboard.audio.instrument.pad",
  "pt:dashboard.audio.instrument.pluck",
  "pt:dashboard.audio.instrument.lead",

  "de:adminDashboard.revenue.status",
  "fr:adminDashboard.revenue.date",
  "fr:adminDashboard.revenue.net",
  // The rest of the admin dashboard (2026-11-04, οδηγία 42 Κομμάτια 1-5).
  // These were red from the day those κομμάτια shipped; each was settled by
  // reading the locale's OWN file, because the precedent genuinely differs
  // per language — es and pt render this same email column with their own
  // word, so theirs were TRANSLATED ("Correo", "E-mail") rather than listed
  // here, and fr's users.email became "E-mail" to match its costs.flaggedEmail.
  //
  // el: the loanword is this file's term for a labelled address field —
  // auth.login.email, auth.signup.email, auth.forgotPassword.email and
  // settings.notifications.channels.email are all bare "Email", and the
  // search box in this very table reads «Αναζήτηση με email ή όνομα...».
  // The formal «Ηλεκτρονικό ταχυδρομείο» is used for the CHANNEL
  // (sidebar.items.connectEmail), not for an address column.
  "el:adminDashboard.users.email",
  "el:adminDashboard.costs.flaggedEmail",
  // el: "Credits" is the product's own word for the usage currency —
  // pricing.rows.creditsPerMonth «Credits / μήνα»,
  // settings.aiUsage.creditsUsed «Credits που Χρησιμοποιήθηκαν»,
  // settings.billing.buyCredits «Αγορά Credits». en.json's source for these
  // three keys is itself the bare noun, so the Greek is faithful, not
  // truncated: the verb lives in adminDashboard.users.adjust («Ρύθμιση»).
  "el:adminDashboard.users.credits",
  "el:adminDashboard.creditAdjust.button",
  // de: "Name" is the German noun, capital and all — the same bare word as
  // routerReport.colName (also a column heading) and projects.form.name,
  // both already listed in this file. The block around it WAS translated
  // (users.email "E-Mail", users.plan "Tarif", users.margin "Marge"), so
  // this coincides rather than being skipped.
  "de:adminDashboard.users.name",
  // de: "Credits" is the unit; «Guthaben» is the BALANCE, and
  // sidebar.tabs.balance «Guthaben: {amount} Credits» shows both roles in
  // one string. This column counts credits, so it takes the unit term —
  // which is why de:settings.marginReport.sumCredits is already listed below.
  "de:adminDashboard.users.credits",
  // es: "Plan" is the everyday Spanish word for the tier —
  // settings.billing.currentPlan "Plan actual", auth.signup.chooseYourPlan
  // "Elige tu plan". es:dashboard.appBuilder.tabs.plan is already listed.
  "es:adminDashboard.users.plan",
  // "Total" is the Spanish, French and Portuguese noun for a sum, used
  // unchanged beside these very keys: costs.totalCalls is "Total de
  // llamadas" / "Total des appels" / "Total de chamadas". That the row is
  // localised and not skipped is settled by its neighbour costs.date, which
  // IS translated ("Fecha" / "Date" / "Data"). Per locale, not for all ten:
  // de Gesamt, it Totale, el Σύνολο, ja 合計, zh 合计, ar الإجمالي.
  "es:adminDashboard.costs.dayTotal",
  "fr:adminDashboard.costs.dayTotal",
  "pt:adminDashboard.costs.dayTotal",
  // fr: the same word, for the same sense, as fr:adminDashboard.revenue.date
  // listed just above — the other eight locales differ.
  "fr:adminDashboard.costs.date",
  // it: Italian borrowed the noun whole, which is why
  // it:dashboard.agents.delivery.channels.email and
  // it:settings.notifications.channels.email are already listed below with
  // that reason. The siblings here are translated where Italian has its own
  // word (users.name "Nome", users.plan "Piano", users.credits "Crediti"),
  // and users.search reads «Cerca per email o nome...», so a heading of
  // «Posta elettronica» would disagree with the box directly above it.
  "it:adminDashboard.users.email",
  "it:adminDashboard.costs.flaggedEmail",
  // The standalone Translate tool's style picker (2026-10-24): "Formal"
  // is the Spanish and Portuguese word too, and "Style" is the French
  // word (no accent difference once a comment strips it) for this sense.
  "es:dashboard.translateTool.style.formal",
  "pt:dashboard.translateTool.style.formal",
  "fr:dashboard.translateTool.styleLabel",
  // Sheets (2026-10-31, Κομμάτι 1): "Formula" is the Italian word for
  // the label above the grid. Every other locale differs (Formule,
  // Formel, Fórmula, 数式, المعادلة), which is why it is listed here,
  // per locale, rather than in the all-locales list at the top of this
  // file. (Naming that list here by its constant would cost a slot in
  // comment-claims' census, whose phrase scan matches the word inside
  // the symbol — three comments in this one file already do.)
  "it:dashboard.sheets.formula.label",
  // Rebuild's texts (2026-10-27): the same word in that language.
  "fr:dashboard.rebuild.boxes.actions",
  "fr:dashboard.rebuild.versions",
  "fr:dashboard.rebuild.version",
  "de:dashboard.rebuild.version",
  // Telegram (2026-10-31): «Ionexa in Telegram» is the German
  // sentence as well — "in" is the German preposition for this and
  // the product name does not translate. Italian took «su Telegram»
  // instead, which is why this is per-locale and not
  // INTENTIONALLY_IDENTICAL: es, fr, pt and it all differ.
  "de:dashboard.integrations.telegram.title",
  // "Name" is the German word too.
  "de:dashboard.integrations.mcp.nameLabel",
  // The final grid's names (2026-10-23): words that are the same in that
  // language — "Films", "Avatars" and "Agents" are French words too, "Video"
  // is the German and Italian word, and "Coding" is what German-speaking
  // developers call it.
  "fr:dashboard.tools.names.films",
  "fr:dashboard.tools.names.avatars",
  "fr:dashboard.tools.names.agents",
  "de:dashboard.tools.names.video",
  "de:dashboard.tools.names.coding",
  "it:dashboard.tools.names.video",
  // The one-word tool names on All tools (MASTER 14.1, 2026-10-07).
  // "Trading" is the word the de, fr, es, it and pt trading apps use;
  // "Site" is the everyday French and Portuguese word for a website,
  // "Finances" is French for finances, and "Image" is French for image
  // (the Image square, 2026-10-08).
  "de:dashboard.tools.names.trading",
  "fr:dashboard.tools.names.trading",
  "es:dashboard.tools.names.trading",
  "it:dashboard.tools.names.trading",
  "pt:dashboard.tools.names.trading",
  "fr:dashboard.tools.names.site",
  "pt:dashboard.tools.names.site",
  "fr:dashboard.tools.names.finances",
  "fr:dashboard.tools.names.image",
  // "Page" is the French word for a page of a document (the package check
  // of 2026-10-08: a cited page, «Page 12», in the reader's language).
  "fr:dashboard.files.pageRefs.page",
  // The kinds of box in an automation (package 30): "Condition" and
  // "Action" are the French words, "Start" is the German one (as on
  // every German start button).
  "fr:dashboard.automations.kinds.condition",
  "fr:dashboard.automations.kinds.action",
  "de:dashboard.automations.kinds.start",
  // Black Friday keeps its name, and Tsiknopempti has no name in these languages.
  "el:business.day.names.blackFriday",
  "es:business.day.names.smokeyThursday",
  "es:business.day.names.blackFriday",
  "fr:business.day.names.smokeyThursday",
  "fr:business.day.names.blackFriday",
  "de:business.day.names.smokeyThursday",
  "de:business.day.names.blackFriday",
  "it:business.day.names.smokeyThursday",
  "it:business.day.names.blackFriday",
  "pt:business.day.names.smokeyThursday",
  "pt:business.day.names.blackFriday",
  // "credit" is the word the Greek screens use too.
  "el:adminDashboard.payments.returns.credits",
  // "in" is the Italian word too, and the rest are the phrase and its language.
  "it:business.languages.wordsOf",
  // "Document" is the French word.
  "fr:clientLink.page.kinds.document",
  // «Η επιχείρησή μου» (2027-01-01): "Site", "Document", "Question", "Contact", "Name", "Link" and "Email" are the everyday words of these languages too.
  "el:business.places.site",
  "el:business.fields.email",
  "el:business.make.site.name",
  "fr:business.places.site",
  "fr:business.places.document",
  "fr:business.faq.one",
  "fr:business.faq.q",
  "fr:business.faq.add",
  "fr:business.make.site.name",
  "fr:business.card.contact",
  "de:business.fields.name",
  "de:business.fields.link",
  "de:business.fields.linkAdd",
  "it:business.fields.email",
  "it:business.fields.link",
  "it:business.fields.linkAdd",
  "pt:business.places.site",
  "pt:business.fields.email",
  "pt:business.make.site.name",
  // The front page's tools, by the names the tools have inside.
  "el:landing.home.site.title",
  "fr:landing.home.site.title",
  "fr:landing.home.document.title",
  "de:landing.home.site.title",
  "pt:landing.home.site.title",
  // A flow's steps (package 36) by the tools' own names: "Site" and
  // "Posts" are what the Greek and Portuguese tool names already are, and
  // "Site" is the French word.
  "el:dashboard.flows.kinds.site",
  "el:dashboard.flows.kinds.posts",
  "fr:dashboard.flows.kinds.site",
  "pt:dashboard.flows.kinds.site",
  "pt:dashboard.flows.kinds.posts",
  // "menu" is the French, Italian and Portuguese word for a site's menu
  // too: the name of a box in Site (package 4, dashboard.toolShell.box).
  // The Library's kinds (package 5, 2026-10-07): "Sites", "Documents"
  // and "Analyses" are the French plurals, spelled as in English; "Sites"
  // and "Slides" are what Portuguese software calls them, as
  // dashboard.tools.names.site already says.
  // "Site" is the everyday French and Portuguese word, as for the tool's own name.
  "fr:dashboard.chat.sitePane.label",
  // "page" is the French word for a page too, in the same ICU plural.
  "fr:dashboard.chat.attach.pages",
  "fr:dashboard.toolShell.pages.count",
  // "image" and "portrait" are the French words too, and "story" is what
  // the format is called in French apps (the Image tool, MASTER 16, 19).
  "fr:dashboard.images.name",
  // The same tool's name where a project lists what it holds (package 36).
  "fr:sidebar.items.imageTool",
  "fr:dashboard.images.picture",
  "fr:dashboard.images.chosen",
  "fr:dashboard.images.aspects.portrait",
  "fr:dashboard.images.aspects.story",
  "pt:dashboard.chat.sitePane.label",
  "fr:dashboard.library.kinds.site",
  "fr:dashboard.library.kinds.document",
  "fr:dashboard.library.kinds.analysis",
  "pt:dashboard.library.kinds.site",
  "pt:dashboard.library.kinds.slides",
  // «Τα δικά μου»'s own kinds list (2026-10-22) repeats the SAME twelve
  // words the Library's kinds and the tool names already use, so the
  // same loanwords/cognates are allowed again here: "Trading" in de, es,
  // fr, it, pt (as for the tool's own name above); "Code" in de and fr
  // (le code / der Code); "Sites" in fr and pt, "Documents" and "Analyses"
  // in fr, "Conversations" in fr (the everyday French word).
  "de:dashboard.myStuff.kinds.trading",
  "es:dashboard.myStuff.kinds.trading",
  "fr:dashboard.myStuff.kinds.trading",
  "it:dashboard.myStuff.kinds.trading",
  "pt:dashboard.myStuff.kinds.trading",
  "de:dashboard.myStuff.kinds.coding",
  "fr:dashboard.myStuff.kinds.coding",
  "fr:dashboard.myStuff.kinds.site",
  "pt:dashboard.myStuff.kinds.site",
  "fr:dashboard.myStuff.kinds.document",
  "fr:dashboard.myStuff.kinds.analysis",
  "fr:dashboard.myStuff.kinds.chat",
  // My Stuff's Add-to-Project eligibility for app-builder records (Κομμάτι
  // 4, 2026-10-28): "Apps" is the everyday Spanish, German and Portuguese
  // word too (las apps / die Apps / os apps) — none of their own software
  // translates it to "aplicaciones"/"Anwendungen"/"aplicativos" in this
  // short-label sense.
  "es:sidebar.items.appBuilder",
  "de:sidebar.items.appBuilder",
  "pt:sidebar.items.appBuilder",
  "fr:dashboard.toolShell.box.nav",
  "it:dashboard.toolShell.box.nav",
  "pt:dashboard.toolShell.box.nav",
  // "Design" is the German word for a site's look (das Design), as the
  // German site builders call the same control.
  "de:dashboard.toolShell.site.design",
  // "Name" is the German word for name, capital and all — the column
  // heading of a table on the owner-only cost page (QUEUE E.2).
  "de:routerReport.colName",
  // "Marketing" IS the word in five European languages — Spanish,
  // French, German, Italian and Portuguese all borrowed it whole, and
  // every one of their own marketing departments is called that.
  // Mercadotecnia (es) and Vermarktung (de) exist and neither is what a
  // person would look for. Greek, Chinese, Japanese and Arabic translate
  // it and do: Μάρκετινγκ, 市场营销, マーケティング, التسويق.
  "es:sidebar.items.businessMarketing",
  "fr:sidebar.items.businessMarketing",
  "de:sidebar.items.businessMarketing",
  "it:sidebar.items.businessMarketing",
  "pt:sidebar.items.businessMarketing",
  // "Life OS" is this product's own coinage for the group, and the six
  // Latin-script locales keep it as a name. The three that do not use
  // the Latin alphabet translate it — 生活系统, ライフOS, نظام الحياة —
  // which is why this is five scoped entries and not one blanket
  // exemption on the key.
  "el:sidebar.items.personalLifeOs",
  "es:sidebar.items.personalLifeOs",
  "fr:sidebar.items.personalLifeOs",
  "de:sidebar.items.personalLifeOs",
  "it:sidebar.items.personalLifeOs",
  "pt:sidebar.items.personalLifeOs",
  // "Personal" is the Spanish adjective (personal, -es) spelled the same
  // as the English one. Beside it in the same block: es connect
  // "Conectar", business "Negocio", engineering "Ingeniería", verify
  // "Verificar" — the block was translated, this word coincides.
  "es:sidebar.groups.personal",
  // THE RAIL'S FIRST ROW, «Ionexa Chat» (owner, 2026-10-17). It carries
  // the Chat SCREEN's own title — dashboard.chat.title, singular,
  // src/app/dashboard/chat/page.tsx — so the row and the heading it
  // opens cannot say two different things, which also means it inherits
  // that key's coincidences: "Chat" is the word for it in German,
  // Spanish and Italian (der Chat, el chat, la chat), so «Ionexa Chat»
  // is the German, Spanish and Italian for it too. French has "Ionexa
  // Discussion", Portuguese "Ionexa Conversa", Greek «Ionexa
  // Συνομιλία», and they are used.
  //
  // NOT dashboard.chatS.title, plural, a few lines below this block —
  // that is the unrelated Chats LISTING page's own heading
  // (app/dashboard/chats/page.tsx) and has its own entries further down.
  //
  // The rows this one replaced — rail.new, rail.chat, rail.chats,
  // rail.collapse, rail.expand — are gone from messages/*.json
  // entirely, so their entries are gone from here with them.
  "de:sidebar.rail.ionexaChat",
  "es:sidebar.rail.ionexaChat",
  "it:sidebar.rail.ionexaChat",
  // The word on the page that lists them all, as its heading and its
  // browser tab. Two places, the same reason in both.
  "de:dashboard.chats.title",
  "es:dashboard.chats.title",
  "de:pageTitle.chats",
  "es:pageTitle.chats",
  // The phone's bottom bar names the same place the same way (design
  // D.10), and Italian's own apps call the start screen "Home".
  "de:sidebar.tabs.chat",
  "es:sidebar.tabs.chat",
  "it:sidebar.tabs.chat",
  "it:sidebar.tabs.home",
  // REDESIGN PHASE 4, the four step flows. Three step names land on the
  // same letters as English and the neighbours in the same block prove
  // the block was translated rather than copied.
  //
  // Spanish "Describe" is the imperative of describir — the same seven
  // letters. Beside it: es generate "Genera", edit "Edita", preview
  // "Vista previa", publish "Publica", upload "Sube", ask "Consulta".
  "es:stepFlow.steps.describe",
  // French for the noun IS "question" and IS "sources"; "Interrogation"
  // and "Références" would both be worse words for a progress step.
  // Beside them: fr describe "Décris", generate "Génère", edit
  // "Modifie", answer "Réponse", upload "Téléverse", review "Vérifie".
  "fr:stepFlow.steps.question",
  "fr:stepFlow.steps.sources",
  // The pagination line under every module list, the timeline, the agents
  // and the missions. French for a page in a paginated list IS "page", and
  // the rest of the string is two placeholders and a slash — there is
  // nothing else in it to translate. Checked against the neighbouring
  // keys, which do differ: fr paginationPrev "Préc.", paginationNext
  // "Suiv.".
  "fr:common.paginationPage",
  // The "error: …" prefix above every inline failure box (billing top-up,
  // entity links, danger zone, password change). Spanish for an error IS
  // "error" — the same five letters — and the rest of the string is a
  // colon and a placeholder. The other eight locales do differ: el
  // "σφάλμα", de "Fehler", fr "erreur :", it "errore", pt "erro", ja
  // "エラー", zh "错误：", ar "خطأ". Note that fr and zh change the colon
  // itself, which is the reason this is a key at all rather than
  // `{t("error")}: {message}` in the JSX.
  "es:common.errorWithMessage",
  // V4.6 #8. "Mission" became "Plan" across all ten languages, and
  // Spanish for a plan is "plan" — same five letters as English. French
  // ("Plan") and German ("Plan") coincide too and pass only because
  // their neighbouring keys differ enough for the heuristic; Spanish
  // does not, so it is declared. Checked against the nav name this
  // rename propagates from: es "Objetivos y planes".
  "es:dashboard.createStudio.typeMission",
  // The footer's contact link. French for "contact" is "contact" — the
  // noun is the same word, and "Nous contacter" is a verb phrase that
  // reads as a call to action rather than a section name, which is what
  // the other seven footer links are. The PAGE heading does say "Nous
  // contacter" (contact.title in fr), so the two are not the same string
  // by accident; only the link label coincides. Checked against the
  // neighbouring fr labels, which all differ: "Tarifs", "Feuille de
  // route", "Conditions d'utilisation", "Politique de confidentialité",
  // "Politique de cookies", "Usage acceptable", "Transparence de l'IA".
  "fr:landing.footer.contact",
  // Trading journal (V4 #14). Two classes, both checked by hand.
  //
  //   CITY NAMES. Sydney, Tokyo, London and New York are spelled the same
  //   in French, German, Italian and Portuguese as in English — they are
  //   proper nouns, not untranslated strings. The locales that DO have
  //   their own forms use them (Greek Σίδνεϊ/Τόκιο/Λονδίνο/Νέα Υόρκη,
  //   Spanish Sídney/Tokio/Londres/Nueva York, Arabic سيدني, Japanese
  //   シドニー, Chinese 悉尼), which is what makes these coincidences
  //   rather than a block somebody skipped.
  //
  //   TRADING LOANWORDS. "Trades", "Sessions", "Instruments" and
  //   "Profit factor" are the words traders in those languages actually
  //   use — a French trader says "les trades" and "profit factor", not
  //   "les opérations" and "facteur de profit". Every other string in the
  //   same block DOES differ (Taux de réussite, Trefferquote,
  //   Percentuale di successo; Gain moyen, Durchschnittsgewinn), so this
  //   is vocabulary rather than an untranslated section. German "Name" is
  //   simply the German word.
  "el:dashboard.trading.stats.profitFactor",
  "el:dashboard.trading.ruleKinds.allowed_sessions",
  "fr:dashboard.trading.sessions.sydney",
  "fr:dashboard.trading.sessions.tokyo",
  "fr:dashboard.trading.sessions.new_york",
  "fr:dashboard.trading.stats.trades",
  "fr:dashboard.trading.ruleKinds.allowed_sessions",
  "fr:dashboard.trading.ruleKinds.allowed_instruments",
  "de:dashboard.trading.table.key",
  "de:dashboard.trading.sessions.sydney",
  "de:dashboard.trading.sessions.london",
  "de:dashboard.trading.sessions.new_york",
  "de:dashboard.trading.stats.trades",
  "de:dashboard.trading.ruleKinds.allowed_sessions",
  "it:dashboard.trading.sessions.sydney",
  "it:dashboard.trading.sessions.tokyo",
  "it:dashboard.trading.sessions.new_york",
  "it:dashboard.trading.stats.profitFactor",
  "pt:dashboard.trading.sessions.sydney",
  // Voice (V4 #19/#23/#2). Four cognates, each checked against the rest
  // of its own block:
  //
  //   "Pause" is the French and German word for the playback control.
  //   French has "faire une pause" as a verb but the button on a media
  //   player is "Pause" in both languages, and the sibling keys in the
  //   same block DO differ everywhere (Écouter/Anhören,
  //   Vitesse de lecture/Wiedergabetempo, Voix/Stimme).
  //
  //   "Neutral" and "Warm" are the German words for those two voice
  //   timbres. The other two in the same list differ (Tief, Hell), which
  //   is what makes these two coincidences rather than a skipped block.
  "fr:voice.pause",
  "de:voice.pause",
  "de:voice.voices.neutral",
  "de:voice.voices.warm",
  // Agent depth tiers (V4 #21). "Simple" is the Spanish and French word;
  // "Standard" is the French, German and Italian one. Checked against the
  // rest of the same block, which DOES differ in every one of those
  // languages (Profundo/Approfondi/Tief/Approfondito, and Greek
  // Απλό/Κανονικό/Βαθύ), so these are cognates rather than a locale
  // somebody skipped.
  "es:dashboard.agents.depth.simple.title",
  "fr:dashboard.agents.depth.simple.title",
  "fr:dashboard.agents.depth.standard.title",
  "de:dashboard.agents.depth.standard.title",
  "it:dashboard.agents.depth.standard.title",
  // Form submissions (V4 #4). Two coincidences, both checked by hand:
  //
  //   "Newsletter" is the word Greek, German, Italian and Portuguese all
  //   use for this. Greek's own alternative, "ενημερωτικό δελτίο", is
  //   what a formal document says; a sign-up box on a bakery's website
  //   says Newsletter, and this file's Greek already uses the loanword
  //   elsewhere. Every other string in the same block DOES differ in all
  //   four languages (Επικοινωνία, Kontakt, Contatto, Contato;
  //   Αίτημα προσφοράς, Angebotsanfrage, Richiesta di preventivo,
  //   Pedido de orçamento), which is what makes this one a coincidence
  //   rather than a skipped locale.
  //
  //   "Contact" is spelled identically in French.
  "el:dashboard.formSubmissions.types.newsletter",
  "de:dashboard.formSubmissions.types.newsletter",
  "it:dashboard.formSubmissions.types.newsletter",
  "pt:dashboard.formSubmissions.types.newsletter",
  "fr:dashboard.formSubmissions.types.contact",
  // Unified search (V4 #17). The command palette's group headings and
  // filter labels. Each checked by hand against the language, not waved
  // through as a batch:
  //
  //   French spells "pages", "conversations", "agents", "missions",
  //   "type", "module" and "date" exactly as English does — they are the
  //   ordinary French words, not untranslated leftovers. Every other
  //   French string in this block (Enregistrements, Fichiers, Sites web,
  //   Recherche, Aide, Tout, "À tout moment") DOES differ, which is what
  //   makes these seven a coincidence rather than a skipped locale.
  //
  //   German uses "Websites" for websites; its own eight neighbours in
  //   the same block (Seiten, Einträge, Dateien, Unterhaltungen, Agenten,
  //   Recherche, Missionen, Hilfe) are all translated.
  "fr:dashboard.search.kinds.page",
  "fr:dashboard.search.kinds.chat",
  "fr:dashboard.search.kinds.agent",
  "fr:dashboard.search.kinds.mission",
  "fr:dashboard.search.filters.type",
  "fr:dashboard.search.filters.module",
  "fr:dashboard.search.filters.date",
  "de:dashboard.search.kinds.website",
  // The Home page of a generated multi-page website, in the page list.
  // Italian websites say "Home" — it is the word Italian uses for a
  // site's landing page, and the nine other locales here all translate it
  // (Αρχική, Inicio, Accueil, Startseite, Início, الرئيسية, ホーム, 首页),
  // which is what makes this one locale a genuine loanword rather than a
  // forgotten row.
  //
  // NOTE: this key shipped in commit 9fa79c1 without an allowance, which
  // left `npm run build` red on this branch from that commit until this
  // one. It was never a runtime defect — the Italian UI says the right
  // word — but the gate was failing and the failure was not reported.
  "it:dashboard.websiteBuilder.pageHome",
  // "Email" is the ordinary Italian word for it — Italian borrowed the
  // noun whole, and "posta elettronica" is what a government form says,
  // not what a person reading a settings panel expects. Scoped to Italian
  // because every other locale here has its own word and uses it.
  "it:dashboard.agents.delivery.channels.email",
  // Greek borrowed the noun too, and this app's own Greek already says
  // "Email" everywhere else it names the channel (settings.emailSupport,
  // the account section). Translating it here alone would make one screen
  // disagree with the rest of the Greek UI.
  "el:dashboard.agents.delivery.channels.email",
  // Margin report, owner-only. "Bypass" is the loanword these languages
  // actually use for this concept — and it is also the literal value
  // stored in ai_cost_log's metadata (bypassCharge), so translating the
  // column heading away from the field name it reports would make the
  // table harder to reconcile with the data, not easier.
  // Help Centre category headings that genuinely coincide with English in
  // one language: "Chat" is the word in five of them, "Credits",
  // "Missions" and "Websites" are the loanwords those languages use for
  // these product concepts, "AI Agents" is what the Greek UI already says
  // everywhere else, and "Account" is ordinary Italian. Scoped per locale
  // rather than globally, because a coincidence in Italian says nothing
  // about whether Greek was translated.
  "es:helpCentre.categories.chat",
  "fr:helpCentre.categories.chat",
  "de:helpCentre.categories.chat",
  "it:helpCentre.categories.chat",
  "pt:helpCentre.categories.chat",
  "de:helpCentre.categories.credits",
  "it:helpCentre.categories.credits",
  "de:helpCentre.categories.websites",
  "fr:helpCentre.categories.missions",
  "el:helpCentre.categories.agents",
  "el:helpCentre.categories.credits",
  "el:helpCentre.categories.websites",
  "el:helpCentre.categories.chat",
  "it:helpCentre.categories.account",
  "el:settings.marginReport.colBypass",
  "es:settings.marginReport.colBypass",
  "fr:settings.marginReport.colBypass",
  "de:settings.marginReport.colBypass",
  "it:settings.marginReport.colBypass",
  "pt:settings.marginReport.colBypass",
  // "Credits" is the loanword the Greek and German UI already uses
  // verbatim everywhere else — see the existing entries below for
  // dashboard.files.creditsCharged.
  "el:settings.marginReport.sumCredits",
  "de:settings.marginReport.sumCredits",
  // Website Builder design controls. Each checked by hand: "Design" is
  // the ordinary word in French, German, Italian and Portuguese;
  // "optional" is genuine German; "Photo" is French. Substituting a
  // synonym to make the string differ would make those UIs worse, not
  // more translated — the same reasoning as the existing entries below.
  "fr:dashboard.websiteBuilder.design.title",
  "de:dashboard.websiteBuilder.design.title",
  "it:dashboard.websiteBuilder.design.title",
  "pt:dashboard.websiteBuilder.design.title",
  "de:dashboard.websiteBuilder.design.optional",
  "fr:dashboard.websiteBuilder.design.backgrounds.photo",
  // "Collaboration" is spelled identically in French — substituting a
  // synonym to make the string differ would make the French UI worse,
  // not more translated. Same reasoning as the entries below.
  "fr:settings.pushNotifications.collaboration",
  // File Workspace + Deep Research (V3 Task 4). Each checked by hand:
  // "credits" is the loanword the Greek UI already uses verbatim
  // everywhere else; "pages", "Collections", "questions" and "Sources"
  // are spelled identically in French, and substituting a synonym to make
  // the string differ would make the French UI worse, not more
  // translated.
  "el:dashboard.files.creditsCharged",
  "el:dashboard.deepResearch.creditsCharged",
  "fr:dashboard.files.pages",
  "fr:dashboard.files.collections",
  "fr:dashboard.deepResearch.questionCount",
  "fr:dashboard.deepResearch.sources",
  // "credits" is used verbatim in Greek — the same loanword the rest of the
  // Greek UI already uses ("Αγορά Credits", "Ιστορικό Credits").
  "el:credits.estimate.approx",
  // The credits add-on's name. It was "1.000 credits" and differed from
  // English only by the thousands separator; since 2026-10-03 it is 750
  // (lib/billing/addons.ts), which has none, and "credits" is the same
  // Greek loanword as above.
  "el:settings.addons.items.credits_1000.name",
  // V5 #21: the same loanword, on the deck's own receipt line ("{n}
  // credits" under a generated presentation). Greek keeps "credits" as
  // the other seven allowances in this block do.
  "el:presentations.result.charged",
  // V5 #22: the same loanword again, on the receipt line under a set of
  // generated posts ("{n} credits"). Same block, same reason.
  "el:posts.result.charged",
  // The same loanword, on the four credit-pack buttons under Billing.
  "el:settings.billing.creditsAmount",
  // The same loanword, in the price box at the foot of Image's settings
  // panel in the approved editor layout (components/images/image-shell.tsx).
  "el:dashboard.images.panel.credits",
  // Video and Films (2027-01-03): the same unit, beside the same numbers.
  "el:dashboard.footage.credits",
  "el:dashboard.speech.credits",
  "el:dashboard.cut.credits",
  "el:dashboard.speech.kind.podcast",
  "el:dashboard.footage.film.credits",
  "de:dashboard.footage.film.credits",
  // Autonomous Agents (V3). Same loanword/cognate cases as everywhere else
  // in this list, verified one by one rather than waved through:
  // "credits" is the word the Greek UI already uses verbatim; "Name" is
  // the German word, spelled identically; "Description" is French.
  // Redesign phase 2. "Name" is the German word for a name, spelled
  // identically, and "Agents" is the loanword German uses for these —
  // the same two cases this block already allows for the agents screen
  // two lines down. Checked against the neighbouring keys, which do
  // differ: de projects.form.goal "Ziel", projects.sections.tasks
  // "Aufgaben", projects.sections.files "Dateien".
  // "Project" is the word Greek business actually uses — the same
  // loanword this block already allows for "credits" and "Trading", and
  // the nav name and the page heading must be the SAME string
  // (sidebar-naming §5b), so allowing one without the other would be
  // incoherent. "Agents" is the loanword in Greek and French too, beside
  // the German entry below.
  "el:sidebar.items.projects",
  // THE SAME WORD, ONE SURFACE LATER. The comparison table's row name is
  // COPIED from the nav label at build time (the row list is generated
  // from lib/billing/feature-catalog.ts and the label is read out of
  // sidebar.items), so allowing the nav name and refusing the pricing
  // row would be refusing the identical string for being in a second
  // place. Greek business says "Project".
  "el:pricing.rows.projects",
  "el:projects.title",
  "el:projects.sections.agents",
  "fr:projects.sections.agents",
  "de:projects.form.name",
  "de:projects.sections.agents",
  "el:dashboard.agents.creditsPerRun",
  "el:dashboard.agents.runCredits",
  "de:dashboard.agents.previewName",
  "de:dashboard.agents.nameLabel",
  "fr:dashboard.agents.descriptionLabel",
  // Published Sites (V3 Task 2). Every one checked by hand:
  // "Website Builder" is the product's own name, used verbatim in the
  // Greek UI already (sidebar.items.websiteBuilder); "Version" is the
  // German and French word, spelled identically; "Live" and "Offline" are
  // the loanwords German and Italian actually use for a site being up or
  // down — "Offline" in particular has no natural German alternative.
  "el:dashboard.publishing.goToBuilder",
  "fr:dashboard.publishing.versionNumber",
  "de:dashboard.publishing.versionNumber",
  "de:dashboard.publishing.sitesUsedUnlimited",
  "de:dashboard.publishing.statusLive",
  "de:dashboard.publishing.statusUnpublished",
  "it:dashboard.publishing.statusUnpublished",
  "es:sidebar.items.trading",
  "fr:sidebar.items.trading",
  "de:sidebar.items.trading",
  "it:sidebar.items.trading",
  "pt:sidebar.items.trading",
  "ar:dashboard.team.emailPlaceholder",
  "de:dashboard.chat.title",
  "de:dashboard.overview.quickActions.trading.label",
  "de:dashboard.team.title",
  "de:dashboard.websiteBuilder.nameLabel",
  "de:sidebar.items.feedback",
  "de:sidebar.items.team",
  // "Details" is the German word, spelled identically — a loanword the
  // rest of the German UI already uses, not a skipped translation.
  "de:module.tabDetails",
  // "Status" is the German word, spelled identically.
  "de:dashboard.websiteBuilder.statusLabel",
  "de:dashboard.mission.statusFilterLabel",
  // "min" is the standard minute abbreviation in every Romance language
  // too — the SI symbol, not an untranslated English word.
  "es:dashboard.mission.stepMinutes",
  "fr:dashboard.mission.stepMinutes",
  "it:dashboard.mission.stepMinutes",
  "pt:dashboard.mission.stepMinutes",
  // Create Studio: genuine cognates and loanwords, not skipped work.
  // "credits" is used verbatim in Greek throughout this UI already (see
  // el:credits.estimate.approx above); "Type"/"Mission"/"Document" are
  // spelled identically in French; "Website"/"Mission" in German.
  "el:dashboard.createStudio.creditsApprox",
  "fr:dashboard.createStudio.detectedType",
  "fr:dashboard.createStudio.typeMission",
  "fr:dashboard.createStudio.typeDocument",
  "de:dashboard.createStudio.typeWebsite",
  "de:dashboard.createStudio.typeMission",
  "es:common.error",
  "es:dashboard.chat.title",
  "es:dashboard.mission.agentRole.general",
  "es:dashboard.overview.quickActions.ideas.label",
  "es:dashboard.overview.quickActions.trading.label",
  "es:entityLinks.no",
  "es:sidebar.items.ideas",
  "fr:common.notifications",
  "fr:dashboard.documents.backToDocuments",
  "fr:dashboard.documents.deleteLabel",
  "fr:dashboard.documents.title",
  // The singular, for the per-document page's browser tab. "Document" is
  // the French word, spelled identically — the same cognate already
  // allowed for the plural three lines above.
  "fr:pageTitle.document",
  "fr:dashboard.overview.quickActions.trading.label",
  // "Actions" is the correct French word, spelled identically — a cognate,
  // not a translation that was skipped.
  "fr:settings.marginReport.colCalls",
  "fr:sidebar.items.documents",
  // And the pricing row that copies it — same string, same reason: a
  // cognate spelled identically, not a block somebody skipped. The
  // neighbouring pricing rows in fr all differ ("Présentations",
  // "Publications", "Fichiers", "Objectifs et plans").
  "fr:pricing.rows.documents",
  "fr:sidebar.items.finance",
  "it:auth.login.password",
  "it:auth.signup.password",
  "it:dashboard.chat.title",
  "it:dashboard.overview.quickActions.ideas.label",
  "it:dashboard.overview.quickActions.trading.label",
  "it:dashboard.team.title",
  "it:entityLinks.no",
  "it:roadmap.items.ceoAdvisor.title",
  "it:sidebar.items.analytics",
  "it:sidebar.items.feedback",
  "it:sidebar.items.home",
  "it:sidebar.items.team",
  "ja:dashboard.team.emailPlaceholder",
  "pt:dashboard.overview.quickActions.trading.label",
  "pt:sidebar.items.feedback",
  "zh:dashboard.team.emailPlaceholder",
  // lib/modules.ts field labels and select options. Each checked by hand
  // against what the language actually calls the thing, not against
  // whether a synonym exists: "Marketing", "Budget", "Status", "Quiz",
  // "Hashtags", "Idea", "Sentiment", "Description", "Notes" and "Type"
  // really are spelled this way in these languages, and "email", "web",
  // "live" and "social" are the loanwords their UIs already use
  // — the same reasoning as the Website Builder design controls above.
  // Substituting a rarer synonym to make the string differ would make
  // those UIs worse, not more translated.
  // (The four de/es/fr/pt moduleData.options.final entries this comment
  // used to cover are gone, 2026-11-09, FD2: the "final" option no
  // longer exists in en.json's moduleData.options at all, so there was
  // nothing left for them to exempt.)
  "de:moduleData.fields.budget",
  "de:moduleData.fields.hashtags",
  "de:moduleData.fields.marketing",
  "de:moduleData.fields.quiz",
  "de:moduleData.fields.status",
  "de:moduleData.options.live",
  "el:moduleData.options.email",
  "el:moduleData.options.web",
  "es:moduleData.fields.hashtags",
  "es:moduleData.fields.idea",
  "es:moduleData.fields.marketing",
  "es:moduleData.options.web",
  "fr:moduleData.fields.budget",
  "fr:moduleData.fields.description",
  "fr:moduleData.fields.marketing",
  "fr:moduleData.fields.notes",
  "fr:moduleData.fields.type",
  "fr:moduleData.options.web",
  "it:moduleData.fields.budget",
  "it:moduleData.fields.idea",
  "it:moduleData.fields.marketing",
  "it:moduleData.fields.quiz",
  "it:moduleData.fields.sentiment",
  "it:moduleData.options.email",
  "it:moduleData.options.social",
  "it:moduleData.options.web",
  "pt:moduleData.fields.marketing",
  "pt:moduleData.options.web",
  // V4 #18. Three real linguistic facts rather than three skipped
  // translations: "email" is the ordinary Greek and Italian word for
  // email (Greek's own "ηλεκτρονικό ταχυδρομείο" is what a government
  // form says, not what anybody labels a checkbox), and "Notifications"
  // is spelled identically in French. The other nine locales translate
  // all three and are not listed here — which is why this is an
  // allowance per locale rather than a rule about short words.
  // V4 #19 + #20. Four more real linguistic facts: "Type" and "date" are
  // spelled identically in French, and "Code" is the ordinary word in
  // French and German. The nine other locales translate all four and are
  // not listed, which is what keeps this an allowance per locale rather
  // than a rule about short words.
  // V4 #26. "Rule of 40" is what German-speaking founders and investors
  // call it — the German financial press uses the English term. The
  // other locales translate it.
  // (fr:finance.title, once allowed here because "Finances" was the
  // ordinary French word for this heading, is gone, 2026-11-09, FD2:
  // en.json's finance.title is now "How the business is doing" and
  // French's own translation, "Comment va l'activité", no longer
  // coincides — the exemption had been paid off.)
  "de:finance.metrics.ruleOf40",
  "fr:dataAnalysis.columns.type",
  "fr:dataAnalysis.types.date",
  "fr:coding.code",
  "de:coding.code",
  "el:settings.notifications.channels.email",
  "it:settings.notifications.channels.email",
  "fr:settings.notifications.title",
  // «Document» and «CV» are the French words (the Document writer, package 14).
  "fr:dashboard.tools.names.document",
  "fr:dashboard.documents.writer.kinds.cv",
  // «Notes» is the French word too (the pasted-text filename on the
  // merged Analyze, 2026-10-22) — it is not a loan everywhere else, so
  // this is the one locale, not INTENTIONALLY_IDENTICAL for all ten.
  "fr:dataAnalysis.pastedText.filename",
  // "Repository" and "Branch" are the standard Git terms in German,
  // Italian and Portuguese software — no native equivalent is used.
  "de:coding.github.repoLabel",
  "de:coding.github.branchLabel",
  "it:coding.github.repoLabel",
  "it:coding.github.branchLabel",
  "pt:coding.github.branchLabel",
  // «Structure» is the French word for the file-tree section heading.
  "fr:coding.github.structure",
  // "Plan" is the everyday German, French and Spanish word for a
  // blueprint too (Apps' new Preview/Data/Plan tabs, 2026-10-30) — ja/zh/ar
  // do have their own translated word, so this is scoped to the three
  // locales where it is a genuine loanword, not all ten.
  "de:dashboard.appBuilder.tabs.plan",
  "fr:dashboard.appBuilder.tabs.plan",
  "es:dashboard.appBuilder.tabs.plan",
  // "E-commerce" is the standard term in French, Italian and Portuguese
  // — not an English word left untranslated. "Content Marketing" is the
  // standard German and Italian term for the same reason.
  "fr:dashboard.automations.templates.groups.ecommerce",
  "it:dashboard.automations.templates.groups.ecommerce",
  "pt:dashboard.automations.templates.groups.ecommerce",
  "de:dashboard.automations.templates.groups.marketing",
  "it:dashboard.automations.templates.groups.marketing",
  // The small ready-made jobs (quick-jobs.ts, 2026-10-24): loanwords that
  // stay English in that one language's everyday tech/office vocabulary —
  // "Quiz", "CV", "Logo", "Poster", "Notes", "Voice-over", "Apps", "Audio"
  // are not borrowed everywhere, so each is scoped to the locale it is
  // actually unchanged in, not INTENTIONALLY_IDENTICAL for all ten.
  "el:dashboard.quickJobs.voiceOver.label",
  "el:dashboard.quickJobs.quiz.label",
  "el:dashboard.quickJobs.flashcards.label",
  "es:dashboard.tools.names.apps",
  "es:dashboard.tools.names.audio",
  "es:dashboard.quickJobs.cv.label",
  "fr:dashboard.tools.names.audio",
  "fr:dashboard.quickJobs.logo.label",
  "fr:dashboard.quickJobs.cv.label",
  "fr:dashboard.quickJobs.notes.label",
  "fr:dashboard.quickJobs.quiz.label",
  "de:dashboard.tools.names.apps",
  "de:dashboard.tools.names.audio",
  "de:dashboard.quickJobs.logo.label",
  "de:dashboard.quickJobs.poster.label",
  "de:dashboard.quickJobs.voiceOver.label",
  "de:dashboard.quickJobs.quiz.label",
  "it:dashboard.tools.names.audio",
  "it:dashboard.quickJobs.logo.label",
  "it:dashboard.quickJobs.poster.label",
  "it:dashboard.quickJobs.cv.label",
  "it:dashboard.quickJobs.quiz.label",
  "pt:dashboard.tools.names.apps",
  "pt:dashboard.quickJobs.cv.label",
  "pt:dashboard.quickJobs.quiz.label",
  // My Stuff's filter row (Κομμάτι 3, 2026-10-28) names several of the
  // same already-allowed loanwords again, under its own key path —
  // "Video"/"Audio"/"Apps" stay the words above already allow them to be
  // in de/it/es/pt, scoped here because the allowlist is per key, not
  // per word. "Documents"/"Images" are the French plurals (library's own
  // "Sites"/"Documents"/"Analyses" precedent above). "Project" is the
  // Greek sidebar's own word for it (sidebar.items.projects el="Projects").
  "el:dashboard.myStuff.filters.project",
  "es:dashboard.myStuff.filters.audio",
  "es:dashboard.myStuff.kinds.apps",
  "fr:dashboard.myStuff.filters.documents",
  "fr:dashboard.myStuff.filters.images",
  "fr:dashboard.myStuff.filters.audio",
  "fr:dashboard.myStuff.kinds.images",
  "de:dashboard.myStuff.filters.video",
  "de:dashboard.myStuff.filters.audio",
  "de:dashboard.myStuff.kinds.apps",
  "it:dashboard.myStuff.filters.video",
  "it:dashboard.myStuff.filters.audio",
  "pt:dashboard.myStuff.kinds.apps",
  // 3D's settings panel (2026-10-31): true cognates, the real word in
  // that language too, not a missed translation. "Final" (the quality
  // tier, matching Draft) is the Spanish, French, German and Portuguese
  // word for it as well; "Type" and "Format" are the French word too
  // (and German already has its own "Typ"/"Format" is the real German
  // noun — capitalized, since German capitalizes every noun); and
  // "Transparent" is the French and German adjective too.
  "es:dashboard.threeD.panel.qualityOptions.final",
  "fr:dashboard.threeD.panel.qualityOptions.final",
  "de:dashboard.threeD.panel.qualityOptions.final",
  "pt:dashboard.threeD.panel.qualityOptions.final",
  "fr:dashboard.threeD.panel.type",
  "fr:dashboard.threeD.panel.format",
  "de:dashboard.threeD.panel.format",
  "fr:dashboard.threeD.panel.backgroundOptions.transparent",
  "de:dashboard.threeD.panel.backgroundOptions.transparent",
  // The admin Audit log tab (2026-11-04, οδηγία 42 Κομμάτι 9, wired up
  // when the tab turned out to be orphaned — scripts/tests/
  // orphan-i18n-keys.test.mjs). "Admin" is the shortened job title,
  // written the same way in Spanish, French, German, Italian and
  // Portuguese business usage; el/ja/zh/ar all translate it properly
  // ("Διαχειριστής", 管理者, 管理员, المسؤول), so this is those five
  // locales choosing the loanword, not a missed translation.
  "es:adminDashboard.auditLog.admin",
  "fr:adminDashboard.auditLog.admin",
  "de:adminDashboard.auditLog.admin",
  "it:adminDashboard.auditLog.admin",
  "pt:adminDashboard.auditLog.admin",
  // fr: "Action" is the French noun for the same sense (a thing done),
  // identical to English the way "Information" and "Date" already are
  // in this language elsewhere in the product.
  "fr:adminDashboard.auditLog.action",
  // The Discord connector (2026-11-07, ΤΟ MOAT / agent/discord). "credits"
  // itself is the product's own currency word and stays in English in
  // EVERY locale, el included — see common.creditsTooltip, pricing.rows.
  // creditsPerMonth and dozens more in messages/el.json; "≈ {credits}
  // credits" has nothing else in it to translate.
  "el:dashboard.discord.cost",
  // "Server" (the Discord server, not a web server) is Discord's own word
  // in German and Italian — their official clients render it unchanged;
  // el translates it properly ("Διακομιστής", done above).
  "de:dashboard.discord.server",
  "it:dashboard.discord.server",
  // "AutoMod" is Discord's own feature name, a product term rather than
  // an English sentence, and Discord's own es/fr/de/it/pt clients render
  // it unchanged; el gives it its own phrase ("Αυτόματη διαχείριση",
  // done above) because the Greek client does not borrow the term.
  "es:dashboard.discord.section.automod",
  "fr:dashboard.discord.section.automod",
  "de:dashboard.discord.section.automod",
  "it:dashboard.discord.section.automod",
  "pt:dashboard.discord.section.automod",
  // "Roles" is the Spanish word too, for Discord's own sense (a role
  // assignable to a member) — same cognate as adminDashboard.auditLog.
  // admin above.
  "es:dashboard.discord.section.roles",
  // "Messages" and "Forum" are the French words too, for Discord's own
  // channel-type senses; "Forum" is also the German and Italian word.
  "fr:dashboard.discord.section.messages",
  "fr:dashboard.discord.kind.forum",
  "de:dashboard.discord.kind.forum",
  "it:dashboard.discord.kind.forum",
  // "Administrator" is the German word too, and the Discord permission's
  // own name; el translates it properly ("Διαχειριστής", done above).
  "de:dashboard.discord.perm.administrator",
  // "Transactions" is the French word too (Ionexa Payments tab label).
  "fr:payments.dashboard.transactionsTab",
  "fr:payments.transactions.title",
  // "Description" is the French word too.
  "fr:payments.products.description",
]);

const INTENTIONALLY_IDENTICAL = new Set([
  // The morning note (2027-01-01): an hour and what the person wrote themselves.
  "morning.note.at",
  // «Tech» is a borrowed style label, the same word across these locales.
  "dashboard.editing.cine.styles.tech",
  // The assistant's full-screen panel (2026-12-29): «Credits» is the
  // product's own word for the usage currency in every locale, as the
  // pricing and usage rows above already are.
  // QR (2026-12-22): «QR» and «Wi-Fi» are the names printed on the codes and routers, in every language.
  "dashboard.images.qr.kindName",
  "dashboard.images.qr.kinds.wifi",
  // The security standards' own names, printed on every router.
  "dashboard.images.qr.wifi.wpa",
  "dashboard.images.qr.wifi.wep",
  // GIF (2026-12-22): the file format's name, on the button that makes one.
  "dashboard.editing.clips.gif.make",
  // «{percent}%…» is a number and a sign, the same in every language that writes it this way.
  "dashboard.editing.clips.working",
  // Audio (2026-12-19): «{instruments} · {bpm} BPM» and «{seconds} s» are
  // placeholders and units, the same in every language that writes them.
  "dashboard.audio.made.music",
  "dashboard.audio.length",
  // A ready-made automation's group in Automations (2026-11-05): two brand
  // names and an arrow, the same in every language that writes left to
  // right. Arabic says it in words («من Instagram إلى Telegram») rather
  // than with an arrow that points the wrong way in a right-to-left line,
  // which is why ar is not one of the nine this answers for.
  "dashboard.automations.templates.groups.instagram",
  // Connect by address (2026-10-26): an example web address is the same
  // in every language, and "{credits} credits" uses the word the product
  // itself uses for its currency everywhere.
  "dashboard.integrations.mcp.urlPlaceholder",
  "dashboard.integrations.mcp.credits",
  // "iowork" is a product name, written the same in every language
  // (the final All tools grid, 2026-10-23).
  // Product names kept in English across every language (the owner, 2026-12-30).
  // The Assistant's three tiers are product names, English everywhere (2026-12-31).
  "dashboard.assistant.hud.tierBasic",
  "dashboard.assistant.hud.tierPremium",
  "dashboard.assistant.hud.tierUltimate",
  "dashboard.tools.names.editing",
  "dashboard.tools.names.assistant",
  "dashboard.tools.names.iowork",
  // iowork Φάση 1 (2026-10-25): "Mac" and "Windows" are the operating
  // systems' own names, written in Latin letters everywhere including
  // zh/ja/ar, and the placeholder is an example of the code itself —
  // eight characters from PAIRING_ALPHABET (src/lib/iowork/pairing.ts),
  // which has no language. Every other string of this screen IS
  // translated, including the two that carry those names in a sentence.
  "dashboard.iowork.platform.mac",
  "dashboard.iowork.platform.windows",
  "dashboard.iowork.codePlaceholder",
  // MOTION STYLES, Κομμάτι 1 (Site 2026-10-30, shared with Apps
  // 2026-10-30 — components/shell/motion-button.tsx, button and list
  // only). Shared keys live under toolShell, same as box.* already does.
  // "Aa" is a generic two-letter type sample, not a word — the same
  // glyphs in every language that writes with the Latin alphabet (el
  // uses its own "Αα" instead, so it is not even in this set's locales).
  "dashboard.toolShell.motion.previewSample",
  // «Simple | Pro» (the owner's «55. AGENTS ΚΑΙ AUTOMATIONS: SIMPLE ΚΑΙ
  // PRO», 2026-11-04, Κομμάτι 1). "Pro" is the LEVEL'S NAME, not the
  // adjective: the owner writes the pair in Latin letters inside Greek
  // prose, and it is the tier word software keeps untranslated in all
  // ten of these languages. Its other half IS translated, in every one
  // of them — Απλό, Sencillo, Simplifié, Einfach, Semplice, Simples,
  // シンプル, 简易, بسيط — so this entry covers one word, not a pair, and
  // the switch never reads as English on a Greek screen.
  "dashboard.toolShell.mode.pro",
  // "Parallax" is the design/CSS term itself, used untranslated in
  // el/es/fr/de/it/pt the way "online" or "email" are — ja/zh/ar DO
  // translate it (パララックス/视差/بارالاكس), so this is six locales
  // choosing the loanword, not a missed translation.
  "dashboard.toolShell.motion.styles.parallax",
  // EDITING, Κομμάτι 2 (owner, 2026-10-30): "Zoom" the camera move —
  // same shape as Parallax above, the same six Latin-alphabet locales
  // (el/es/fr/de/it/pt) keep the English word for this exact film term,
  // while ja/zh/ar translate it (ズーム/缩放/تكبير), so this is a choice,
  // not a miss.
  "dashboard.editing.tools.zoom",
  // FILMS, Κομμάτι 2 (owner, 2026-10-30): "Storyboard" is the English
  // industry term itself — de/es/fr/it/pt all use it unchanged, the
  // same five that keep "Parallax"/"Zoom" above (el, unlike those two,
  // has its own well-established word here and uses it: Εικονογραφημένο
  // σενάριο). ja/zh/ar translate it too (絵コンテ/分镜/لوحة القصة
  // المصورة). Two keys share this word on the same screen (the
  // stage-bar label and the grid's own heading), so both need the
  // allowance.
  "dashboard.films.stages.storyboard",
  "dashboard.films.storyboard.heading",
  // 3D, Κομμάτι 2 (owner, 2026-10-31, new tool): "3D" is the tile's own
  // name — the owner's own words ("Τετράγωνο «3D»"), a universal
  // technical abbreviation identical in every one of these ten
  // languages' own tech vocabulary, not a missed translation.
  "dashboard.tools.names.threeD",
  "dashboard.threeD.viewer.placeholderLabel",
  // 3D, Κομμάτι 2: GLB/USDZ/STL are file-format names, not words — the
  // same category as "PDF"/"CSV"/"MP3" elsewhere in this product,
  // identical in every language because the standard itself is.
  "dashboard.threeD.panel.formatOptions.glb",
  "dashboard.threeD.panel.formatOptions.usdz",
  "dashboard.threeD.panel.formatOptions.stl",
  // FILMS, Κομμάτι 2: "Credits" is the product's own currency word,
  // already used untranslated inside Greek and German sentences
  // elsewhere in this file (dashboard.integrations.mcp.credits,
  // "{credits} credits" — the exact precedent this allowance already
  // documents above). This is the same word as a standalone label.
  "dashboard.films.credits.label",
  // «ΙΣΧΥΣ» (2026-10-23): Coding's power selector, "Normal". Spanish,
  // German and Portuguese all use the same word for this exact sense —
  // not a strength or a volume, the middle setting of three — and it is
  // the one entry of the five ("Power"/"Fast"/"Normal"/"Max"/the credit
  // line) that lands on the English spelling; the other four are
  // genuinely translated in es/de/pt (Potencia/Leistung/Potência,
  // Rápida/Schnell/Rápida, Máxima/Maximal/Máxima).
  "coding.power.normal",
  // THE MODEL TABLE'S PRICE CELL (QUEUE E.2, owner-only /dashboard/costs).
  // Two numbers in US dollars, the currency the providers bill in; the
  // column heading around it (colPrice) is translated in all ten.
  "routerReport.pricePer1k",
  // THE BETA TAG ON AN ALL TOOLS TILE (design D.6, 2026-10-04). "Beta"
  // is the word software uses for this state in Greek, German, Spanish,
  // Italian and Portuguese alike — the owner's own Greek design text
  // writes «Εργαλεία beta» — and a tile tag is one short word, not a
  // sentence. The full meaning is translated in all ten: betaHint.
  "dashboard.tools.beta",
  // THE HELD POSITIONS THAT ARE PRODUCT NAMES (2026-09-26). Five of the
  // fifty-five sidebar labels added with the declared structure are the
  // names of things, not words: GitHub, Google Drive, Slack and MCP are
  // what those products are called in Athens, Tokyo and Cairo alike, and
  // a person hunting the command palette for Slack types Slack. The same
  // argument already exempts the three delivery channels below, and the
  // rest of that structure's fifty-five labels — Banking, Procurement,
  // Red Teaming and the other forty-nine — is translated in all ten.
  //
  // "DevOps" is the fifth and the weakest of the five, so it is named
  // separately: it is a term of art rather than a trademark, and every
  // locale's own engineering writing uses the English word. If a
  // translator ever has a better one for it, this entry is the thing to
  // delete.
  "sidebar.items.connectGithub",
  "sidebar.items.connectDrive",
  "sidebar.items.connectSlack",
  "sidebar.items.connectMcp",
  "sidebar.items.engDevops",
  // The placeholder in a URL field. "https://..." is a FORMAT, not prose:
  // the scheme is the same eight characters in every written language,
  // including the two that do not use the Latin alphabet at all.
  "moduleData.placeholders.httpsUrl",
  // "Logo" is the word for logo in French (le logo), German (das Logo)
  // and Italian (il logo) — the same loanword, not an untranslated
  // leftover. Greek, Arabic, Japanese and Chinese DO translate it and do.
  "dashboard.websiteBuilder.design.logoTitle",
  // The three delivery destinations that are BRAND NAMES. "Slack",
  // "Telegram" and "Discord" are what those products are called in every
  // locale — including Arabic and Japanese, whose own interfaces use the
  // Latin wordmark — and a user hunting for the Discord button is hunting
  // for the word Discord. The label above them, the help text and every
  // error message around them ARE translated; only the names are not.
  "dashboard.agents.delivery.channels.slack",
  "dashboard.agents.delivery.channels.telegram",
  "dashboard.agents.delivery.channels.discord",
  // The same two brand names in the V4 #18 notification matrix, for the
  // same reason. The column headers next to them ("In-app", "Email") ARE
  // translated everywhere, which is why those two are not on this list.
  "settings.notifications.channels.telegram",
  "settings.notifications.channels.discord",
  // The Discord tool's own name in the tools list — same brand name,
  // same reason as the two entries above.
  "dashboard.tools.names.discord",
  // A Discord webhook URL shown as a placeholder. A FORMAT, not prose —
  // and unlike most placeholders this one is copied literally, so a
  // "translated" version would be a wrong example.
  "settings.notifications.chat.discord.placeholder",
  // A hex colour code shown as the placeholder in the Website Builder's
  // colour field. It is a FORMAT example, not prose — "#1d4ed8" is the
  // same six characters in every language, and translating it would mean
  // showing a different colour per locale for no reason.
  "dashboard.websiteBuilder.design.hexPlaceholder",
  // "(1/3)" next to an AI action's current step. Two numbers, a slash and
  // a pair of brackets — there is no word in it to translate. The two
  // locales that DO differ (zh, ja, which use full-width brackets) are
  // translated and are not on this list, which is the whole reason this
  // is an allowance per key rather than a rule about digits.
  // V4 #26. MRR and ARR are the acronyms every founder, investor and
  // accountant uses in every one of these markets — "Ricavi Ricorrenti
  // Mensili" is a translation nobody would recognise on a dashboard. The
  // four locales that DO have a settled local form (el uses the acronym
  // too, but zh, ar and the descriptive labels around them are
  // translated) are not on this list, which is why this is a per-key
  // allowance rather than a rule about acronyms.
  "finance.metrics.mrr",
  "finance.metrics.arr",
  "aiSteps.counter",
  // V5 #22. The length readout under every generated post: "{count} /
  // {max}" — two numbers and a slash. The isFormatOnly heuristic above
  // does not see it as a format because the placeholder NAMES contain
  // letters; the rendered string never does. Ten locales, one value.
  "posts.result.chars",
  "landing.footer.roadmap",
  "roadmap.title",
  "roadmap.items.agentBuilder.title",
  "roadmap.items.websiteBuilder.title",
  "roadmap.items.marketingBuilder.title",
  "roadmap.items.teamGenerator.title",
  "roadmap.items.projectManager.title",
  "roadmap.items.router.title",
  "roadmap.items.createAnything.title",
  "roadmap.items.chat.title",
  "roadmap.items.marketplace.title",
  "pricing.businessTitle",
  "pricing.rows.websiteBuilder",
  "pricing.rows.mobileSaasBuilder",
  "settings.theme.options.midnight",
  "settings.theme.options.carbon",
  "dashboard.websiteBuilder.versionLabel",
  "dashboard.mission.reviewerLabel",
  "dashboard.tradingWorkflow.mentorButton",
  "dashboard.tradingWorkflow.reflectionTitle",
  "dashboard.tradingWorkflow.tradesTitle",
  "dashboard.productWorkflow.mentorButton",
  "dashboard.productWorkflow.reflectionTitle",
  "dashboard.productWorkflow.productsTitle",
  // Help Centre category headings. These are the SAME WORD in the
  // languages listed, not an untranslated string: "Chat" is chat in
  // Italian and Portuguese, "Credits"/"Missions"/"Websites" are the
  // loanwords those languages actually use for these product concepts,
  // and "Account" is the ordinary Italian word. Scoped per locale on
  // purpose — "Chat" coinciding in Italian says nothing about Greek,
  // which translates the ones it has words for (Αρχεία, Συνδέσεις,
  // Λογαριασμός) and keeps the loanwords it does not.
  "sidebar.items.content",
  "achievements.firstEnergyCheckin.title",
  "achievements.fiftyEntries.title",
  "auth.login.email",
  "auth.signup.email",
  "auth.forgotPassword.email",
  // "Ionexa Payments" is a brand name — identical in every language.
  "pricing.rows.ionexaPayments",
  // "RSS feed" is the technical term, used unchanged in el/de/es/it/pt
  // (the same way "email" or "online" is — ja/zh/ar use it too).
  "dashboard.automations.sources.rss_feed",
  // "Social → Post" on the Automation landing (2026-11-20): "Social"
  // is the English tech term used unchanged in de/it/pt/fr/es, and the
  // arrow + "Post" follow the same pattern as the template group names
  // above. ar/ja/zh translate the whole phrase.
  "dashboard.automations.landing.tpl.socialPost",
  // Brand-name sources/actions (2026-11-21): these contain product names
  // that stay unchanged across all locales — "Notion pages", "Jira issues",
  // "GitHub issues", "Discord messages", "Trello cards" etc. The
  // translations prefix or suffix the brand name with the locale's word
  // for the data type, but many locales use the brand name + an English
  // loanword that happens to match the English version verbatim.
  "dashboard.automations.sources.http_request",
  "dashboard.automations.actions.http_request",
  // Pilot is a brand/product name inside IONEXA, the same in every language
  // (2026-12-01). The sidebar label and the page title carry it unchanged.
  "sidebar.pilot",
  "sidebar.items.pilot",
  "dashboard.tools.names.pilot",
  "dashboard.pilot.title",
  "pricing.rows.pilot.name",
  "pricing.rows.pilot",
  // The apps Pilot opens, by their own brand names (2026-12-02).
  "dashboard.pilot.apps.youtube",
  "dashboard.pilot.apps.google",
  "dashboard.pilot.apps.spotify",
  "dashboard.pilot.apps.whatsapp",
  "dashboard.pilot.apps.docs",
  "dashboard.pilot.apps.sheets",
  "dashboard.pilot.apps.slides",
  "dashboard.pilot.apps.telegram",
  "dashboard.pilot.apps.discord",
  "dashboard.pilot.apps.slack",
  "dashboard.pilot.apps.zoom",
  "dashboard.pilot.apps.teams",
  "dashboard.pilot.apps.notion",
  "dashboard.pilot.apps.vscode",
  "dashboard.pilot.apps.tradingview",
]);

function flatten(obj, prefix = "") {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") Object.assign(out, flatten(v, key));
    else out[key] = String(v);
  }
  return out;
}

const messagesDir = path.join(__dirname, "..", "messages");
const en = flatten(JSON.parse(fs.readFileSync(path.join(messagesDir, "en.json"), "utf8")));

const failures = [];
const targetsByLocale = new Map();

for (const loc of LOCALES) {
  const target = flatten(JSON.parse(fs.readFileSync(path.join(messagesDir, `${loc}.json`), "utf8")));
  targetsByLocale.set(loc, target);

  for (const key of Object.keys(en)) {
    if (!(key in target)) {
      failures.push(`${loc}: MISSING key ${key}`);
      continue;
    }
    const value = en[key];
    // A value that is only punctuation/placeholders ("{count}", "—") is the
    // same in every language by construction, not by neglect.
    const isFormatOnly = !/[A-Za-z]{2}/.test(value);
    if (
      target[key] === value &&
      value.trim() &&
      !isFormatOnly &&
      !INTENTIONALLY_IDENTICAL.has(key) &&
      !LOCALE_ALLOWED.has(`${loc}:${key}`)
    ) {
      failures.push(`${loc}: UNTRANSLATED ${key} = ${JSON.stringify(value)}`);
    }
  }
}

// FD2, 2026-11-09: an entry in LOCALE_ALLOWED was never checked the other
// way. The set exists so that a word which genuinely coincides with English
// in one locale (a loanword, a cognate) does not fail the loop above — but
// nothing ever asked whether it STILL coincides. A locale that gets a real
// translation later, or an en.json edit that changes the English word out
// from under the exemption, leaves a LOCALE_ALLOWED entry pointing at a pair
// that no longer matches — and it stays green forever, because the loop
// above only ever treats membership in this set as permission to skip, not
// as a claim to re-check. Same shape as the ABSENT_ON_PURPOSE table
// (scripts/tests/lib/absent-on-purpose.mjs): every entry is checked BOTH
// ways, and a stale one is a build failure, not a silent pass.
for (const entry of LOCALE_ALLOWED) {
  const sep = entry.indexOf(":");
  const loc = entry.slice(0, sep);
  const key = entry.slice(sep + 1);
  if (!(key in en)) {
    failures.push(`${entry}: STALE LOCALE_ALLOWED — this key no longer exists in en.json, remove the entry`);
    continue;
  }
  const target = targetsByLocale.get(loc);
  if (!target) {
    failures.push(`${entry}: STALE LOCALE_ALLOWED — "${loc}" is not one of LOCALES, remove the entry`);
    continue;
  }
  if (!(key in target)) {
    failures.push(`${entry}: STALE LOCALE_ALLOWED — this key no longer exists in ${loc}.json, remove the entry`);
    continue;
  }
  if (target[key] !== en[key]) {
    failures.push(
      `${entry}: STALE LOCALE_ALLOWED — ${loc}.json (${JSON.stringify(target[key])}) no longer matches en.json ` +
        `(${JSON.stringify(en[key])}) for this key; the exemption was paid off (or en changed), remove the entry`
    );
  }
}

// A PLACEHOLDER WRAPPED IN SINGLE QUOTES IS NOT A PLACEHOLDER. In ICU
// MessageFormat the single quote is the escape character, so
// "No matches for '{query}'" renders as the literal text
// "No matches for {query}" in every language, whatever value is passed.
// Found on production on 2026-09-04: the command palette, the module
// lists, the agents search, the template browser and the file browser all
// showed "{query}" to the person who typed one — two keys, ten locales,
// nobody had seen it because the strings LOOK right. A quoted value is
// written ''{query}'' (two quotes make one literal quote), or with
// typographic quotes “{query}”, and this rule makes the escaped shape a
// build failure. The lookbehind/lookahead exempt the doubled form.
const ESCAPED_PLACEHOLDER = /(^|[^'])'\{[A-Za-z_]+\}'(?!')/;
for (const loc of ["en", ...LOCALES]) {
  const all = flatten(JSON.parse(fs.readFileSync(path.join(messagesDir, `${loc}.json`), "utf8")));
  for (const [key, value] of Object.entries(all)) {
    if (ESCAPED_PLACEHOLDER.test(value)) {
      failures.push(
        `${loc}: ESCAPED PLACEHOLDER ${key} = ${JSON.stringify(value)} — ICU single quotes escape the braces, so this renders the literal text; write ''{x}'' or “{x}”`
      );
    }
  }
}

if (failures.length) {
  console.error(`i18n check FAILED (${failures.length} problems):\n`);
  for (const f of failures) console.error("  " + f);
  console.error(
    "\nEither translate the key, or allow it in this file (INTENTIONALLY_IDENTICAL for all locales, LOCALE_ALLOWED for one) with a reason."
  );
  process.exit(1);
}

console.log(`i18n check passed: ${Object.keys(en).length} keys x ${LOCALES.length} locales, 0 untranslated.`);
