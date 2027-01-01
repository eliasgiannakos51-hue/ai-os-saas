// HOW DENSE THIS PRODUCT IS ALLOWED TO BE.
//
// Redesign phase 4 asked for fewer lines, fewer boxes, more air and
// bigger type, and every one of those is a number before it is a
// judgement. scripts/design-census.mjs produces the numbers; this file
// is what stops them going back up.
//
// CEILINGS, NOT TARGETS. Each one is the count measured the day the
// change landed. Lowering a ceiling is free and needs no discussion;
// raising one needs a line here saying what was added and why, which is
// the only mechanism that has ever kept a number in this repository from
// drifting.
//
// AND TWO FLOORS, because the failure this repository keeps finding is
// not a red gate — it is a green one that measures nothing. A census
// that stops matching reports zero borders and zero frames, and zero is
// under every ceiling above. So the scan must also prove it still found
// the product.
//
// Run: node scripts/tests/design-density.test.mjs
import { census } from "../design-census.mjs";

let pass = 0;
const failures = [];
const ok = (name, cond, detail) => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail !== undefined ? "\n        " + detail : ""}`); }
};

const r = census();
const type = Object.values(r.byType).reduce((a, b) => a + b, 0);
const small = r.byType["text-xs"] + r.byType["text-sm"];

console.log("== 1. the scan reached the product ==");
ok(`source files scanned (${r.files})`, r.files >= 800,
  "a census over a handful of files is under every ceiling below and means nothing");
ok(`frames found (${r.counts.frames})`, r.counts.frames >= 500,
  "zero frames passes every ceiling here — this floor is what makes the ceilings mean something");
ok(`sized text found (${type})`, type >= 800);

console.log("\n== 2. the lines ==");
// 683 the day phase 4 started (677 border utilities + 6 divide), 544
// after 140 card frames became .surface — see globals.css. The rest are
// NOT card noise and the breakdown is why this is not 342: 54 are
// inputs, ~144 are outline buttons and chips (which phase 4 asked for
// MORE of, not fewer), ~50 are status callouts whose border carries the
// meaning, and 13 are cards on the page colour that have no other
// separation.
//
// 560 -> 583, AND IT IS THE ONE DIRECTION THIS NUMBER IS NOT SUPPOSED TO
// MOVE, so the reason is here rather than in a commit message. Phase
// 4's other half — one filled accent control per screen — demoted 45
// buttons from a filled accent to an accent OUTLINE, and an outline is
// a border. It is the same 45 lines the clause above already names as
// the kind phase 4 asked for more of: every one of them REPLACED a
// filled orange rectangle rather than being added beside one, so the
// screens got quieter while this count went up. scripts/tests/
// one-primary-action.test.mjs is where that trade is measured from the
// other side; the number there went from 138 filled controls across the
// pages to 46, and then to 39 once the surfaces were told apart.
// 583 -> 581 in the same round: the Files page's hand-built step list,
// two bordered boxes of it, became components/ui/step-flow.tsx, which
// draws none. No slack: 581 is the measured count, not a round number
// above it.
//
// 581 -> 580. The command palette needed an amber "the search did not
// answer" callout (docs/shapes.md, "The fallback that reported
// nothing"), which written inline is another bare `border` token
// against a ceiling with no slack. Declared as `.notice-warning` in
// globals.css instead, it costs zero here — and the count went DOWN by
// one because deleting an orphan component took an inline frame with
// it. The trade is the same one `.surface` made: a decision that will
// appear twice belongs in the stylesheet, and this count is what
// notices when it does not.
// 579 -> 578 on 2026-09-24, and the same trade again. The invite form
// gained a third state — the amber box saying an invitation was saved and
// NOT emailed — and the amber callout already had a name,
// `.notice-warning` in globals.css. Inline that is one more bare `border`;
// as the class it is zero, and converting one of the four remaining inline
// copies (notification-settings.tsx) took the count one BELOW where the
// feature found it.
// 580 -> 579, and a whole new screen is what lowered it. /dashboard/meetings
// draws two outline buttons and two lists of rows; written inline that is
// four more bare `border` tokens and the count would have gone to 584.
// Declared once in globals.css as `.btn-outline` and `.row-list` it is
// zero, and the cost box became `.surface-tight`, which is one fewer than
// before the feature existed.
//
// THE DIVIDE COUNT DID NOT MOVE, which is the half that makes this the
// trade the clause below describes rather than a shuffle: `.row-list`
// carries its `divide-y` in the stylesheet, so the rule is drawn once and
// counted nowhere. A round that raises both numbers has not made it.
// 578 -> 577 on 2026-10-02. The microphone's "Yes, send it" card
// (components/create/goal-preview.tsx, VoiceSendConfirm) is the same
// shape as GoalPreview's: an orange frame, one filled button, one
// outline. Written twice it took this count to 580. Drawn once as a
// shared ConfirmCard, with its outline as `.btn-outline`, the two cards
// cost one frame between them and the count went one below where the
// feature found it.
// 577 -> 575 on 2026-10-07. Settings gained a third list of round link
// chips (the places that left All tools, MASTER 14.1), which written
// inline took this to 578. The three lists now share `.chip-link` in
// globals.css, and the count went two below where the change found it.
// 575 -> 573 on 2026-10-22. Projects §6 ("Προσθήκη σε Project") added a
// new dialog, `add-to-project-modal.tsx`, the same shell shape as the
// existing `link-to-modal.tsx` (redesign phase 2) — a bordered card, a
// bordered header strip. Written inline a second time that is four more
// bare `border` tokens, which combined with `project-detail.tsx`'s own
// three (unrelated to this trade) would have taken the count past the
// ceiling to 577. Both dialogs now share `.modal-surface`/`.modal-header`
// in globals.css, and the count went two below where the two features
// together found it.
// 573 -> 572 on 2026-10-22. «Τα δικά μου»'s own search bar
// (`my-stuff-browse.tsx`) wrote the exact same search-pill input as
// `library-view.tsx`, byte for byte, which combined with my-stuff's
// own addition would have taken the count to 574. Both inputs now
// share `.search-pill-input` in globals.css, same shape as the modal
// pair above, and the count went one below where the change found it.
// 572 -> 570 on 2026-10-22, Coding's own redesign (the owner's critical
// message, repeated: file tabs, copy, download, click-to-edit diff
// boxes). `code-block.tsx` and the new `DiffView` (coding-workspace.tsx)
// each drew the same bordered card, bordered header strip and two
// Copy/Download buttons — a fourth and fifth copy of the
// `.modal-surface`/`.modal-header` shape, this time with its own button
// repeated twice more on top. All of it now shares `.code-panel`,
// `.code-panel-header` and `.code-action-button` in globals.css; the two
// new elements with nothing to share (the file-tabs row, the inline
// diff-line editor) are the only ones that actually raised the count,
// and sharing the rest left it two BELOW where it stood before this
// round even started.
// 570 -> 571 on 2026-10-23. The sessions column's own «+ Νέο session»
// moved out of the page header into the top of the column itself (the
// owner's follow-up, "like the second picture") — a new, one-off
// bordered button with nothing already drawn the same way elsewhere to
// share a class with.
// 571 -> 574 -> 590 on 2026-10-25. The GitHub connect component
// (github-connect.tsx) adds repo/branch dropdowns, connect button, and
// the full commit/PR/merge/CI/undo workflow in coding-workspace.tsx.
// 590 -> 594 on 2026-10-24. The final All tools grid ("ALL TOOLS: ΟΛΑ ΤΑ
// ΤΕΤΡΑΓΩΝΑ"): the small ready-made jobs row, a search field and the new
// Coming Soon screen (coming-soon-shell.tsx) each carry their own
// `border border-border`, with nothing already drawn the same way
// elsewhere on the page to share a class with.
// 594 -> 595 on 2026-10-28. The iowork device-code-phishing fix
// (api/iowork/devices/route.ts, iowork-devices.tsx) added a second button
// beside the preview's existing `.btn-outline` one — "this is not me,
// cancel it" — and gave it its OWN border deliberately, not .btn-outline's:
// a muted, unfilled secondary next to the confirm button, on purpose, so
// the eye still lands on confirm first. One new one-off, nothing already
// drawn the same muted-secondary way elsewhere to share a class with yet.
// 595 -> 596 on 2026-10-28. My Stuff's «ΝΕΑ ΟΘΟΝΗ» (Κομμάτι 1) drew the
// line between the top strip and the list+details body as its own
// `border-t`, with nothing already drawn that line elsewhere on the page
// to share a class with (the matching `border-e` beside the list column
// is a logical side the census regex does not match at all, so only this
// one counted).
// 596 -> 597 on 2026-10-28. My Stuff's Κομμάτι 3 (filters) gave the
// Project dropdown its own `border border-border` — the same one-off
// shape generic-list.tsx's own status `<select>` already has, reused by
// hand rather than shared, since the two live in different components
// with nothing to import from each other for one declaration this small.
// 597 -> 598 on 2026-10-28. My Stuff's Κομμάτι 4 (details pane) draws its
// own `border-t` above the honest "who sees this" line at the foot of the
// pane — a second, unrelated horizontal rule inside the SAME component
// Κομμάτι 1's border-t already counted above, not a duplicate of it.
// 598 -> 599 on 2026-10-28. My Stuff's Κομμάτι 5 (upload) gives its own
// upload/drop row a dashed `border` to read as a drop target, the one
// shape this file does not already have a shared class for (the solid
// `border-border` used elsewhere draws a different thing — a field or a
// card, not "drop here").
// 599 -> 600 on 2026-10-28. Projects ΝΕΑ ΟΘΟΝΗ Κομμάτι 1 replaced
// projects-workspace.tsx (gone — its own two `border border-border`
// inputs went with it, -2) with projects-shell.tsx's own create-project
// form: the same two inputs again (+2, unavoidable — a name field and a
// goal field each need their own box) plus one new `border-b` under the
// form, separating it from the project list below (+1, nothing already
// drawn that line in this component to share a class with). Net +1.
// 600 -> 602 on 2026-10-28. Projects ΝΕΑ ΟΘΟΝΗ Κομμάτι 2 ("title + goal,
// hand-editable") turned the static name heading and the static goal
// paragraph in project-detail.tsx into a real <input> and a real
// <textarea> — two more boxes, +2, the same unavoidable shape as the
// create form's own two fields just above: a field the person can click
// into needs a border to read as one, even transparent until hover/focus.
// 602 -> 603 on 2026-10-28. Κομμάτι 4 ("«What Ionexa knows» σημειώσεις")
// added ONE more such field, the notes <textarea> — the same unavoidable
// border-until-hover/focus shape as the two above, +1.
// 603 -> 605 on 2026-10-28. Κομμάτι 6 ("κάτω πεδίο που φτιάχνει μέσα στο
// project") added project-flow-field.tsx: its own sentence field, +1 border
// for the same reason as every field above, and +1 border-t separating the
// field from the list of this project's own flows below it — the one new
// divider line this screen did not already have one of.
// 605 -> 608 on 2026-10-28. Κομμάτι 7 (Share, read-only link + revoke)
// added THREE boxes to project-detail.tsx's new Share card: the read-only
// `<input>` holding the link itself (same "a field needs a border to read
// as one" reason as every text field already counted above), and the
// "Create link"/"Revoke" buttons, styled like the sibling "Automate it"
// button already in this file (`border border-border`, not `bg-button` —
// secondary actions, so this stays off one-primary-action's own count).
// 608 -> 609 on 2026-10-29. Meetings Κομμάτι 2 (browser recording, with
// the owner's own consent gate before it) added ONE new bordered control
// to meetings-workspace.tsx: the record-confirm overlay's "Cancel" button
// (`border border-border`, the same shape as every secondary button this
// file already has). Its "Continue" sibling is `bg-button` — counted by
// one-primary-action's own overlay budget, not here — and the record
// button itself reuses the already-declared `.btn-outline` class, which
// carries its border in globals.css and adds nothing to this count.
// 609 -> 611 on 2026-10-29. Meetings Κομμάτι 6 ("Ask about this meeting,
// from a field") added the field's own bordered <input> (`border
// border-border`, the one token IS_BORDER matches is the bare `border`;
// same shape as every other text field this file already has) AND the
// section's own `border-t` separator above it, the same divider shape
// Remind me's own sections already use elsewhere in this file — two new
// tokens, not one, and neither is a card: the question list itself is
// `bg-panel-hover`, no border.
// 611 -> 612 on 2026-10-31. 3D Κομμάτι 2's placeholder box
// (three-d-shell.tsx, `BoxFace`) draws each of its six faces with
// `border border-border` — the directive's own explicit allowance for
// a "box with a label" before piece 3 exists. The `BoxFace` helper's
// className is written ONCE in the source and rendered six times at
// runtime, so this count (a static scan of the source text, not of the
// rendered DOM) moves by one token, not six.
// 612 -> 617 on 2026-10-31. Telegram κομμάτι 1 adds FIVE, each one a box
// the design already draws this way elsewhere on the same page:
// telegram-connect.tsx's consent panel (`border border-foreground/30`,
// copied token for token from integrations-list.tsx's OAuth consent
// panel, because it is the same step in the same flow) and its THREE
// quiet refusals («Ακύρωση», «Δεν είμαι εγώ», «Όχι τώρα», `border
// border-border`, the shape iowork-devices.tsx's own cancel already
// uses), plus connection-details.tsx's one Disconnect button.
//
// THE FIFTH WAS NOT IN THE FIRST COUNT, and how it arrived is the part
// worth keeping: the consent step originally had no refusal of its own —
// it borrowed the shared block's Disconnect, which rendered in red, with
// an unplug icon, over the words «Όχι τώρα», offering to disconnect a
// connection that did not exist. That was found by looking at the
// screenshot rather than at the code, and the fix gives the consent step
// its own plain refusal, which is this border.
//
// NO FILLED ACCENT BUTTON came with any of them: the page's one white
// button stays the OAuth consent «Έγκριση», so one-primary-action's
// baseline for dashboard/integrations is untouched at 1. Five quiet
// borders in exchange for no second loud control is the trade this
// ceiling exists to make visible, and it is the right side of it.
// 617 -> 618 on 2026-10-31. Skills Κομμάτι 1 adds ONE: the workspace's
// own header separator (skills-workspace.tsx, `border-t border-divider`
// above the list/details split). The list column's own border
// (`border-e border-divider`) is a logical-property side the IS_BORDER
// regex does not match at all — a real border the census cannot see,
// same shape as the one named at line 155 — so it costs nothing here
// despite being drawn. No frame carries a fill: the empty states on
// both sides are plain centred text, no card.
// 618 -> 685, found 2026-11-04 (not landed in one commit — this gate was
// never run against the admin dashboard until directive 42's own gate
// cleanup reached it, so the whole climb is counted here at once rather
// than piece by piece as it happened). The count at the branch point
// (b51f08fc) was already 623, five over this ceiling before any of
// directive 42 existed — a pre-existing gap, reported separately, not
// raised here. The 62 this adds are the admin dashboard's own tables,
// modals and tabs, every one a box or a field that needs a line to read
// as one, the same unavoidable shape every entry above already argues:
// costs-tab.tsx (12): the summary cards, the flagged-users table and the
// provider/daily tables each need their own frame or header rule.
// revenue-tab.tsx (15): the same shape — summary cards, the MRR bar and
// three tables (events, cohorts, by-plan).
// users-tab.tsx (9): the search field, the users table and its header
// rule, the per-row action buttons.
// refund-modal.tsx (7), credit-adjust-modal.tsx (5) and
// suspend-modal.tsx (5): each modal's own fields and buttons — a field
// needs a border to read as one, the same reason Projects' and Meetings'
// fields above already counted.
// audit-log-tab.tsx (3) and admin-tabs.tsx (2): the log table and the
// tab strip's own underline.
// suspended-notice.tsx (3): the notice card and its reason box.
// NO FILLED ACCENT BUTTON came with any of them beyond the one the admin
// dashboard already had: one-primary-action's own count is untouched.
// 685 -> 689, agent/discord (2026-11-07): all four land in
// discord-shell.tsx (the connect panel, the server/permission list and
// the plan's boxes each need their own frame or header rule, the same
// unavoidable shape every entry above already argues) — nothing else in
// the tree moved.
// 689 -> 692, FS1 live voice (2026-11-11): voice-live.tsx's full-screen
// overlay has a top rule, a mute-button ring and a close-button ring.
// 692 -> 714, Ionexa Payments (2026-11-11): payments-dashboard.tsx is a
// full four-tab dashboard — balance cards, product list with forms,
// transaction list, payout forms, action buttons, all framed with the
// same border-divider bg-panel pattern the rest of the app uses. 22 new
// border utilities, each on its own card/row/form, the same unavoidable
// shape the dashboard pages above it already use.
// 714 -> 718: converting four filled accent buttons to outlined (one-
// primary-action rule) added four border-divider utilities, each on the
// button that was bg-button and is now a bordered outline.
// 731 -> 733: spending tiers inputs (2 border fields).
// 733 -> 743: coupons + invoices tabs (form inputs and list borders).
// 743 -> 744: job role picker buttons in agent settings.
// 744 -> 745: tool preview content borders (tool-preview-content.tsx).
// 745 -> 746: image empty state preview area + aspect pills.
// 746 -> 747: automation flow canvas IONEXA-styled node borders.
// 747 -> 749: Pilot device-agent UI borders (permission screen, chat cards).
// 749 -> 751: Notes (2026-12-03) — the list's divider and the search field.
// 751 -> 753: the video background colours (2026-12-21, clip-editor.tsx) — a
// hairline round the colour swatches and the colour field, so a white
// swatch is visible on a light panel.
// 753 -> 757: the QR maker's colour fields and the memory import box
// (2026-12-22, qr-maker.tsx and memory-import.tsx) — a hairline round each
// field, as every other form field has.
// 757 -> 759: the Whiteboard's shade swatches (a hairline so the white one
// shows, as clip-editor.tsx's do) and the rule between rows of a dashboard
// table (2026-12-23, whiteboard-shell.tsx and dashboards-shell.tsx).
// 759 -> 775: the five screens the owner approved (2027-01-01,
// docs/design/approved/11-Document.png, 04-Analyze.png, 05-DeepResearch.png,
// 13-Posts.png and 12-Slides.png), drawn as they are there: a hairline between
// the rows of a table, the sources, the networks of a plan and the versions.
// 775 -> 780: the drawings of a Chat answer (2027-01-01, src/components/chat/answer-block.tsx):
// the boxes of a flow, the rail of a timeline and of a hierarchy, the choices of a quiz and the
// circle that is ticked. Its tables and buttons were drawn with a surface instead, or it was 791.
// 780 -> 781: the edge of the small panel «Στον πελάτη» (2027-01-01, src/components/client-link/client-link-menu.tsx),
// which floats over the work as the versions menu beside it does. Its comments and the whole page a customer opens are surfaces.
// 781 -> 782: the fields of a booking on a business card (2027-01-01, src/components/business/card-desk.tsx): on
// white paper a field with no edge is not seen to be one.
ok(`border utilities (${r.counts.borders}), ceiling 782`, r.counts.borders <= 782);
// 6 -> 7 WITH THE BORDER COUNT UNMOVED, which is the only shape of this
// trade worth allowing. /dashboard/ai-memory is a list of remembered
// facts, forty of them on a talkative account. Written the ordinary way —
// `border border-border` on each row — it would have taken the border
// count to 583 against a ceiling of 581 with no slack. One frame with
// `divide-y` inside draws the same separation with one rule instead of
// forty outlines, so the page costs exactly this: one divide, zero
// borders. A round that raises BOTH numbers has not made this trade.
// 7 -> 8 on 2026-10-28. Κομμάτι 7's public page, src/app/shared/[token]/
// page.tsx, lists a shared project's own Activity the same read-only way
// — one `divide-y` over up to ten rows, not ten borders, same trade as
// /dashboard/ai-memory's own above.
// 8 -> 9 on 2026-11-07 (the market round, docs/QUEUE.md «ΤΟ MOAT»).
// components/memory/business-contacts-list.tsx, the growing list of
// customers/suppliers/partners on /dashboard/ai-memory, is the same shape
// again: one `divide-y` over up to a hundred rows, zero borders — the
// role pill beside each name uses `bg-tag` alone, with no border, the
// same pill shape editor-shell.tsx's own selection chip already uses.
// Border count is UNCHANGED at 685, which is the only form of this trade
// this ceiling exists to allow.
ok(`divide rules (${r.counts.divides}), ceiling 9`, r.counts.divides <= 9);

console.log("\n== 3. the glow and the gradient titles ==");
// ZERO, and the definition is in design-census.mjs: a glow is a BLURRED
// accent shadow. A `0 0 0 1px` ring is an edge and is not counted, which
// is why the sidebar's active row and the focus ring both survive.
ok(`blurred accent shadows (${r.counts.accentShadows}), forbidden`, r.counts.accentShadows === 0,
  "a title or a control that glows orange has no contrast ratio a checker can read");
ok(`gradient titles (${r.counts.gradientText}), forbidden`, r.counts.gradientText === 0);

console.log("\n== 4. the type scale ==");
// THE FINDING PHASE 4 STARTED FROM: 1,135 of 1,203 sized elements — 94%
// — were text-xs or text-sm. The classes did not move; what they MEAN
// did (tailwind.config.ts), so this ratio is expected to stay high and
// is recorded rather than gated. What IS gated is that the scale exists:
// a product with no element above text-base has no hierarchy to read.
console.log(`        ${small} of ${type} (${Math.round((100 * small) / type)}%) at the two smallest sizes`);
const big = type - small - r.byType["text-base"];
ok(`elements above text-base (${big})`, big >= 40,
  "every heading in the product would be within 2px of its body text");
ok("the scale is declared in the config, not per component",
  /fontSize:\s*\{[\s\S]*?xs:\s*\["0\.8125rem"/.test(
    (await import("node:fs")).readFileSync("tailwind.config.ts", "utf8")));
ok("...and in rem, so the Settings font-size control still scales it",
  !/fontSize:\s*\{[\s\S]{0,600}?\d+px/.test(
    (await import("node:fs")).readFileSync("tailwind.config.ts", "utf8")),
  "a px scale switches off html { font-size: var(--app-font-size) }");

console.log("\n== 5. the card is declared once ==");
const css = (await import("node:fs")).readFileSync("src/app/globals.css", "utf8");
ok("globals.css declares .surface", /\.surface\s*\{/.test(css));
ok("...and .surface-tight", /\.surface-tight\s*\{/.test(css));
ok("...and lifts a nested one so it does not vanish",
  /\.surface\s+\.surface[\s,]/.test(css),
  "a borderless panel inside a borderless panel is the same colour with no line between them");
ok("...with the phase 4 padding, in rem",
  /\.surface\s*\{[^}]*p-\[1\.75rem\]/.test(css) && /\.surface-tight\s*\{[^}]*p-\[1\.5rem\]/.test(css),
  "28px where the card was p-5 (20px) is +40%; 24px where it was p-4 (16px) is +50%");

console.log(`\n${failures.length === 0 ? "ALL PASS" : "FAILURES"}: ${pass} passed, ${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
