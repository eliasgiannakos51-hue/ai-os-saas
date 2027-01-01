"use client";

import { forwardRef, type ReactNode } from "react";
import { ArrowLeft, FileText, PanelLeft, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { ChatComposer, type ChatComposerHandle } from "@/components/chat/chat-composer";
import { Earth } from "@/components/brand/earth";
import { Tooltip } from "@/components/ui/tooltip";
import { ACTION, OPTION } from "@/components/shell/tool-shell-styles";
import { EditorShell } from "@/components/shell/editor-shell";
import { useEditorShell, useFieldSelection } from "@/components/shell/editor-shell-context";

/**
 * ONE SHELL FOR EVERY TOOL (docs/CONTEXT.md, ΣΥΣΤΗΜΑ DESIGN §5, «ΕΝΑ
 * ΚΕΛΥΦΟΣ ΓΙΑ ΟΛΑ»; docs/MASTER.md Μέρος 14.3 and package 3 of Μέρος 16),
 * for everybody — the switch "tool-shell" was removed 2026-10-23.
 *
 * The conversation on the left, the work on the right; one field, the
 * same as Chat's (components/chat/chat-composer.tsx), with the tool's own
 * placeholder; at most four options under it, as labels; one button,
 * which is the field's send. No steps on top, no boxes of warnings, no
 * tabs that are not needed. On a phone the work is the whole screen, with
 * a button back to the conversation.
 *
 * Each tool keeps its own routes and its own state and hands this its
 * turns, its options and its work. scripts/tests/tool-shell.test.mjs holds
 * every tool that uses it to four options and one field.
 *
 * THE EMPTY LANDING AND THE [◧] HISTORY COLUMN (MASTER Μέρος 20 Δ,
 * 2026-10-21): the same shapes Chat already has
 * (components/chat/chat-workspace.tsx, components/chat/conversation-column.tsx),
 * inside this shell rather than copied with a textarea of its own — the
 * "Coding, as a conversation" redesign (Βήμα 3) draws the same two
 * shapes too, but in its own bespoke component, outside `ToolShell`,
 * since Coding never used this shell to begin with. With no turns yet
 * and no work open, `empty` draws the small globe, one heading and up to
 * three examples that send at once — still through the one field, the
 * `ChatComposer` above stays the only place a key is typed. `history`
 * draws the same sliding [◧] slot, over the whole shell, that Chat's own
 * column sits in; the column itself is each tool's content. Both are
 * opt-in, so a tool that has not moved to them yet keeps its blank
 * thread and its own "Recent" option exactly as before.
 */
export type ShellTurn = {
  id: string;
  role: "user" | "tool";
  text: string;
  /** A small card under a tool turn that opens the work again. */
  card?: { title: string; open: boolean; onOpen: () => void };
  /** What a tool turn shows under its words: a plan to approve, with its
   *  price and the press that starts it (Research). */
  extra?: ReactNode;
};

export const MAX_SHELL_OPTIONS = 4;
export const MAX_SHELL_EXAMPLES = 3;

/** One example on the empty landing: the text it sends, at once, on a press. */
export type ShellExample = { key: string; label: string };

type Props = {
  /** The tool's one-word name (MASTER 14.1), on top of the conversation. */
  name: string;
  /** The "?" for this tool, beside its name. */
  help?: ReactNode;
  turns: ShellTurn[];
  /** A turn being worked on: shown under the last one while it runs. */
  working?: ReactNode;
  placeholder: string;
  sending: boolean;
  onSend: (text: string) => void;
  onStop?: () => void;
  initialText?: string;
  onLengthChange?: (length: number) => void;
  /** The tool's options, drawn under the field. At most four. */
  options?: ReactNode[];
  /** Lines under the field: the price before sending, one plain limit. */
  footer?: ReactNode;
  /** What the tool made, beside the conversation.
   *
   *  `mode` DRAWS THE «Simple | Pro» SWITCH IN THIS BAR, and it lives
   *  here rather than in each tool's own `actions` on purpose
   *  (docs/TOOL-RULES.md, «κάθε εργαλείο πάνω στο κοινό κέλυφος, κανένα
   *  δεν φτιάχνει δική του μπάρα»): one control, one pair of words, one
   *  place, so Automations and Agents cannot drift into two switches
   *  that look different. The tool owns only what each level SHOWS.
   *  Omitted by every tool that has one level, which is all of them bar
   *  the ones directive 55 names. */
  work?: ShellWork | null;
  onCloseWork?: () => void;
  /** THE SELECTED PIECE, said as a chip inside the editor layout's field
   *  (the switch "editor-shell", components/shell/editor-shell.tsx). A
   *  tool that already draws a `ChosenBox` under the field gets the chip
   *  without passing this; it is for a selection said some other way.
   *  The old shell ignores it. */
  selection?: { label: string; onClear: () => void } | null;
  /** The price before sending, as the editor layout's field says it
   *  («≈ 2 credits», muted, before send). A `CostEstimateHint` or a
   *  `FieldCost` under the field fills it on its own; the old shell
   *  ignores it and draws `footer` as it always did. */
  cost?: string | null;
  /** Files given to the field — the «+», a paste, a drop — and what they
   *  are, drawn above the text; the same as Chat's (package 9). Slides
   *  passes them for a spreadsheet to chart (package 13). */
  attach?: { accept: string; label: string; onFiles: (files: File[]) => void };
  tray?: ReactNode;
  /** Send waits while a file is still being read. */
  holdSend?: boolean;
  /** The empty landing: one question, optionally one sentence under it,
   *  and up to three examples, drawn with the small globe while there are
   *  no turns and no work open. Omit for a blank thread (the old
   *  behaviour).
   *
   *  `why` EXISTS BECAUSE A LIST SURFACE MOVING IN WOULD OTHERWISE LOSE
   *  IT (2026-10-31, Agents Κομμάτι 1). lib/list-empty-states.ts requires
   *  every non-module list screen to render a `.title` AND a `.why` — the
   *  heading says what to do, the sentence says what the tool is for, and
   *  Agents' was the one sentence explaining what a scheduled agent is.
   *  A landing with only a heading had nowhere to put it. Optional, so
   *  every tool already on this landing draws exactly what it drew. */
  /** `below` sits under the default globe, heading and examples (a list of
   *  saved work, say); `extra` replaces all three. */
  empty?: { heading: string; why?: string; examples?: ShellExample[]; extra?: ReactNode; below?: ReactNode };
  /** The [◧] history column: its open state, what toggles and opens it,
   *  and its own content (a `ShellHistoryColumn`, typically). Omit to
   *  keep the tool's own history UI (an option under the field). */
  history?: { open: boolean; onToggle: () => void; onNew: () => void; newLabel: string; column: ReactNode };
};

/**
 * THE TWO LEVELS OF ONE TOOL (the owner's «55. AGENTS ΚΑΙ AUTOMATIONS:
 * SIMPLE ΚΑΙ PRO», 2026-11-04, Κομμάτι 1).
 *
 * Simple is the steps in a list, in plain words; Pro is the whole
 * mechanism, boxes and lines, with every box configurable. The SAME
 * thing either way — «ό,τι φτιάχνεις στο Simple ανοίγει και στο Pro, και
 * αντίστροφα» — so this is a view of one artefact, never two copies of
 * it, and nothing a tool stores depends on which level is showing.
 */
export type ShellMode = "simple" | "pro";

/**
 * THE SCREEN'S ONE WHITE BUTTON, in the editor layout's bar (and
 * full-width above the field on a phone). The tool says what it is and
 * what it does; components/shell/editor-shell.tsx draws it, so no tool can
 * draw a second one. The old shell has no bar for it and ignores it.
 */
export type ShellPrimary = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  icon?: ReactNode;
};

/** What a tool made, and what the bar above it carries. */
export type ShellWork = {
  title: string;
  /** The bar's own buttons — the editor layout draws them outlined, after
   *  the spacer; the old shell, beside the title. */
  actions?: ReactNode;
  body: ReactNode;
  /** `proLabel`: the second level's own name where the owner gave it one (Coding's «Workshop»). */
  mode?: { value: ShellMode; onChange: (next: ShellMode) => void; proLabel?: string };
  /** The editor layout only: a tool's own control beside the title
   *  (Site's computer | phone). */
  controls?: ReactNode;
  /** The editor layout only: ONE status tag beside the title
   *  («Version 3 · not published», «4 drafts»). */
  status?: string | null;
  /** The editor layout only: the one white button. */
  primary?: ShellPrimary | null;
  /** The editor layout only, on a computer: the conversation and the field stay
   *  beside the work, on its left, instead of floating over it. Coding's
   *  approved screen is this one (20-Coding.png). */
  beside?: boolean;
  /** The editor layout only: the 288px settings panel on the right. While
   *  it is there the tool's `options` are not drawn in the field — the
   *  panel carries them (14-Image.png). Omit for no panel. */
  panel?: ReactNode;
  /** A strip under everything, the field too, as wide as the work: Editing's
   *  timeline (17-Editing.png). */
  dock?: ReactNode;
};

export type ToolShellProps = Props;

export const ToolShell = forwardRef<ChatComposerHandle, Props>(function ToolShell(props, ref) {
  const { name, help, turns, working, placeholder, sending, onSend, onStop, initialText, onLengthChange, options = [], footer, work, onCloseWork, attach, tray, holdSend, empty, history } = props;
  const editor = useEditorShell();
  const t = useTranslations("dashboard.toolShell");
  // THE APPROVED EDITOR LAYOUT, for whoever the switch "editor-shell" is
  // open to (read once in app/dashboard/layout.tsx). Everything below this
  // line is the shell every other reader has, untouched.
  if (editor) {
    return <EditorShell ref={ref} {...props} modeSwitch={work?.mode ? <ShellModeSwitch {...work.mode} /> : null} />;
  }
  const showEmpty = Boolean(empty) && turns.length === 0 && !work;
  return (
    <div data-testid="tool-shell" className="relative flex h-full overflow-hidden">
      {/* THE [◧] SLOT, the same sliding shape as Chat's own
          (components/chat/chat-workspace.tsx, components/chat/conversation-column.tsx):
          over the whole shell, so it covers the work area too. */}
      {history && (
        <>
          <div
            data-testid="tool-shell-history"
            data-open={history.open}
            // ONE `md:w-*` PER STATE, NOT TWO FIGHTING. The base classes
            // used to carry `md:w-[280px]` unconditionally alongside the
            // closed branch's `md:w-0` — both targeting the same property
            // at the same breakpoint, and Tailwind's generated stylesheet
            // orders arbitrary-value utilities after the named scale, so
            // `w-[280px]` always won: a "closed" column still measured
            // 280px wide on desktop, silently eating that width from the
            // conversation column next to it (found 2026-10-30, Image
            // Κομμάτι 2 — the first screen with `history` wired AND `work`
            // open at a desktop width, which is what made it visible: its
            // own h1 wrapped to one letter per line in the 200px left
            // over). Each branch now owns its own width end to end.
            className={`absolute inset-y-0 start-0 z-30 w-[85%] max-w-[320px] border-e border-divider bg-background transition-[width,transform] duration-200 ease-out md:relative md:z-auto md:max-w-none ${
              history.open
                ? "translate-x-0 md:w-[280px]"
                : "-translate-x-full rtl:translate-x-full md:w-0 md:translate-x-0 md:overflow-hidden md:border-e-0"
            }`}
          >
            {history.open && history.column}
          </div>
          {history.open && (
            <button
              type="button"
              aria-label={t("hideHistory")}
              data-testid="tool-shell-history-scrim"
              onClick={history.onToggle}
              className="absolute inset-0 z-20 bg-background/50 md:hidden"
            />
          )}
        </>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 px-4 py-2">
          {history && (
            <>
              <Tooltip content={t(history.open ? "hideHistory" : "showHistory")} side="right">
                <button
                  type="button"
                  onClick={history.onToggle}
                  aria-expanded={history.open}
                  aria-label={t(history.open ? "hideHistory" : "showHistory")}
                  data-testid="tool-shell-history-toggle"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-item text-muted hover:bg-panel-hover hover:text-foreground"
                >
                  <PanelLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
              <button
                type="button"
                onClick={history.onNew}
                aria-label={history.newLabel}
                data-testid="tool-shell-new"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-item px-2 text-sm text-muted hover:bg-panel-hover hover:text-foreground"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden whitespace-nowrap sm:inline">{history.newLabel}</span>
              </button>
            </>
          )}
          <h1 className="min-w-0 break-words text-sm font-semibold text-foreground">{name}</h1>
          {help}
        </div>
        <div data-testid="tool-shell-thread" className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {showEmpty ? (
            empty!.extra ? (
              /* A tool that provides its own empty screen replaces the
                 default globe + heading + examples entirely. */
              <div data-testid="tool-shell-empty" className="mx-auto flex min-h-full max-w-lg flex-col items-center justify-center gap-5 px-2 text-center">
                {empty!.extra}
              </div>
            ) : (
            <div data-testid="tool-shell-empty" className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center gap-5 text-center">
              <Earth variant="small" px={96} />
              <h2 className="text-2xl font-semibold tracking-tight text-foreground">{empty!.heading}</h2>
              {empty!.why && <p className="max-w-sm text-sm leading-relaxed text-muted">{empty!.why}</p>}
              {empty!.examples && empty!.examples.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {empty!.examples.map((ex) => (
                    <button
                      key={ex.key}
                      type="button"
                      onClick={() => onSend(ex.label)}
                      data-testid="tool-shell-example"
                      className="min-h-[44px] rounded-full bg-panel px-4 text-xs text-muted transition-colors duration-150 hover:bg-panel-hover hover:text-foreground"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              )}
              {empty!.below}
            </div>
            )
          ) : (
          <ol className="chat-measure space-y-4">
            {turns.map((turn) => (
              <li key={turn.id} data-role={turn.role} className={turn.role === "user" ? "flex justify-end" : ""}>
                {turn.text && (
                  <p
                    className={
                      turn.role === "user"
                        ? "max-w-[85%] whitespace-pre-wrap break-words rounded-card bg-panel px-3 py-2 text-sm text-foreground"
                        : "whitespace-pre-wrap break-words text-sm leading-relaxed text-body"
                    }
                  >
                    {turn.text}
                  </p>
                )}
                {turn.extra}
                {turn.card && (
                  <button
                    type="button"
                    onClick={turn.card.onOpen}
                    aria-pressed={turn.card.open}
                    data-testid="tool-shell-card"
                    className={`btn-outline mt-2 w-full max-w-sm gap-3 px-3 py-2 text-start ${turn.card.open ? "bg-panel-hover" : ""}`}
                  >
                    <FileText className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm text-foreground">{turn.card.title}</span>
                      <span className="block text-xs text-muted">{t(turn.card.open ? "isOpen" : "open")}</span>
                    </span>
                  </button>
                )}
              </li>
            ))}
            {working && <li aria-live="polite">{working}</li>}
          </ol>
          )}
        </div>
        <div className="p-4 sm:p-6">
          <div className="chat-measure">
            <ChatComposer
              ref={ref}
              sending={sending}
              onSend={onSend}
              onStop={onStop}
              initialText={initialText}
              placeholder={placeholder}
              onLengthChange={onLengthChange}
              attach={attach}
              tray={tray}
              holdSend={holdSend}
            >
              {options.length > 0 && (
                <div data-testid="tool-shell-options" className="mt-2 flex flex-wrap gap-2">
                  {options}
                </div>
              )}
              {footer}
            </ChatComposer>
          </div>
        </div>
      </div>

      {/* ON A PHONE THE WORK IS THE WHOLE SCREEN, ABOVE THE TAB BAR'S 64px.
          Its z-[60] is counted inside the dashboard's z-10 layer
          (app/dashboard/layout.tsx), and the tab bar
          (components/dashboard/mobile-tab-bar.tsx, z-40, md:hidden) sits
          outside it, so the bar is drawn over the work's last 64px: a
          game's versions, a Site's last section and an automation's
          history were under it, unreachable (measured 2026-10-08, the last
          by scripts/tests/connections-automations-edges.prodtest.mjs). The
          same room main keeps, and the scrolling area ends above the bar. */}
      {work && (
        <section
          aria-label={work.title}
          data-testid="tool-shell-work"
          className="fixed inset-0 z-[60] flex flex-col bg-workspace pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 lg:static lg:z-auto lg:w-[60%] lg:shrink-0"
        >
          {/* On a phone the title keeps room for words, and the actions go to a second row: with five of them it was one letter to a line. */}
          <div className="flex flex-wrap items-center justify-end gap-1 px-2 py-1.5 lg:flex-nowrap">
            <button type="button" onClick={onCloseWork} aria-label={t("back")} data-testid="tool-shell-back" className={`${ACTION} lg:hidden`}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <p className="line-clamp-2 min-w-[60%] flex-1 break-words px-1 text-sm font-medium text-foreground lg:min-w-0">{work.title}</p>
            {work.mode && <ShellModeSwitch {...work.mode} />}
            {work.actions}
            <button type="button" onClick={onCloseWork} aria-label={t("close")} data-testid="tool-shell-close" className={`${ACTION} hidden lg:inline-flex`}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">{work.body}</div>
          {work.dock && <div className="editor-under">{work.dock}</div>}
        </section>
      )}
    </div>
  );
});

/** A 44px icon action in the work area's top row; one option under the
 *  field that is pressed, or that opens a choice — both pure style
 *  tokens, kept in tool-shell-styles.ts for the same reason explained
 *  there, imported above for this file's own use and re-exported here
 *  so existing callers see no difference. */
export { ACTION, OPTION };

/**
 * ONE BOX CHOSEN (package 4): under the field, what the next change will
 * touch, and the press that goes back to the whole thing. Slides and Site
 * draw it while a slide or a part of the page is chosen.
 */
export function ChosenBox({ label, onClear }: { label: string; onClear: () => void }) {
  const t = useTranslations("dashboard.toolShell");
  // In the editor layout the same fact is the chip inside the field
  // (components/shell/editor-shell-context.tsx); nothing is drawn here.
  const inField = useFieldSelection(label, onClear);
  if (inField) return null;
  return (
    <p data-testid="box-chosen" className="mt-1 flex items-center gap-1 text-xs text-foreground">
      <span className="min-w-0 break-words">{t("box.only", { name: label })}</span>
      <button type="button" onClick={onClear} aria-label={t("box.whole")} title={t("box.whole")} data-testid="box-clear" className={ACTION}>
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </p>
  );
}

/** Whether the work sits beside the conversation (a computer) or covers it (a phone). */
export function workIsBeside(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
}

/**
 * THE «Simple | Pro» SWITCH, drawn in the work bar whenever a tool passes
 * `work.mode` (the owner's «55. AGENTS ΚΑΙ AUTOMATIONS: SIMPLE ΚΑΙ PRO»,
 * Κομμάτι 1).
 *
 * The same segmented shape the product already uses for a pair of
 * exclusive choices (components/sort-toggle.tsx): both words always
 * visible, so nobody has to press to learn what the other level is
 * called, and neither is ever shortened — on a 320px phone this row is
 * the back arrow, a title that WRAPS rather than overflows, this switch
 * and the tool's own icons.
 *
 * It is not the screen's one white button (ΣΥΣΤΗΜΑ DESIGN, «ένα λευκό
 * κουμπί ανά οθόνη»): the chosen half is `bg-foreground`, the ink the
 * background, which is the product's "selected" pair everywhere, and the
 * field's send stays the only filled button.
 */
export function ShellModeSwitch({ value, onChange, proLabel }: { value: ShellMode; onChange: (next: ShellMode) => void; proLabel?: string }) {
  const t = useTranslations("dashboard.toolShell");
  // BOTH KEYS WRITTEN OUT, not t(`mode.${mode}`). A template-literal key
  // is a key lib/i18n/message-slices.ts cannot see, which is what makes a
  // component "unbounded" there and a whole group untrimmable — the same
  // rule flow-boxes.tsx keeps («every word is a literal key here, so the
  // message slicer sees them all»). Two levels, two literals.
  const modes: { mode: ShellMode; label: string }[] = [
    { mode: "simple", label: t("mode.simple") },
    { mode: "pro", label: proLabel ?? t("mode.pro") },
  ];
  return (
    <div
      data-testid="shell-mode"
      data-mode={value}
      role="group"
      aria-label={t("mode.label")}
      // A `bg-panel` TRACK, NOT A HAIRLINE BORDER. The recessed-panel
      // treatment this product already uses for a row inside the work
      // area (components/automations/flow-boxes.tsx's ROW) separates the
      // two halves from the bar on its own, and the border it replaces
      // would have been the 686th border utility in the build against
      // design-density.test.mjs's ceiling of 685 — a ceiling that exists
      // to stop exactly this, one hairline at a time.
      className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-panel p-0.5"
    >
      {modes.map(({ mode, label }) => (
        <button
          key={mode}
          type="button"
          onClick={() => onChange(mode)}
          aria-pressed={value === mode}
          data-testid={`shell-mode-${mode}`}
          className={`min-h-[44px] whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors duration-150 ${
            value === mode ? "bg-foreground text-background" : "text-muted hover:text-foreground"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
