"use client";

import { useMemo, useState } from "react";
import { FilePlus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { OPTION } from "@/components/shell/tool-shell-styles";
import { highlight, languageFromPath } from "@/lib/coding/highlight";
import { safePath } from "@/lib/coding/project";
import { stateOf, type WorkFile } from "@/lib/coding/stage";
import { matchesSearch } from "@/lib/text/search-match";
import { TOKEN_CLASSES } from "@/components/coding/code-block";

/**
 * «WORKSHOP»: the same task with all its files beside it and the code typed over
 * by hand. What is typed is the person's own and is accepted as it is typed, unless a
 * change of Ionexa's still waits in that file (lib/coding/stage.ts byHand).
 */
export function Workshop({ files, open, onOpen, onType, onNew, disabled }: { files: readonly WorkFile[]; open: string | null; onOpen: (path: string) => void; onType: (path: string, content: string) => void; onNew: (path: string) => void; disabled: boolean }) {
  const t = useTranslations("coding.stage.workshop");
  const [query, setQuery] = useState("");
  const [naming, setNaming] = useState<string | null>(null);
  const shown = files.filter((f) => !query.trim() || matchesSearch(f.path, query) || f.now.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => a.path.localeCompare(b.path));
  const file = files.find((f) => f.path === open) ?? null;
  const name = naming?.trim() ?? "";
  const bad = name !== "" && (!safePath(name) || files.some((f) => f.path === name));
  return (
    <div className="grid gap-4 xl:grid-cols-[13rem_minmax(0,1fr)]" data-testid="coding-workshop">
      <div className="min-w-0 space-y-2">
        <label className="field-box flex min-h-[44px] items-center gap-2 px-3">
          <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          <span className="sr-only">{t("search")}</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} data-testid="coding-file-search" className="min-w-0 flex-1 bg-transparent outline-none" />
        </label>
        <ul className="max-h-52 overflow-y-auto xl:max-h-[60vh]" data-testid="coding-files">
          {shown.map((f) => {
            const state = stateOf(f);
            return (
              <li key={f.path}>
                <button type="button" onClick={() => onOpen(f.path)} aria-current={f.path === open || undefined} data-testid="coding-file" className={`flex min-h-[44px] w-full items-center gap-2 rounded-item px-2 text-start font-mono text-xs ${f.path === open ? "bg-panel-hover text-foreground" : "text-body hover:bg-panel-hover"}`}>
                  <span className="min-w-0 flex-1 break-all" dir="ltr">{f.path}</span>
                  {state !== "same" && <span className={`h-2 w-2 shrink-0 rounded-full ${state === "waiting" ? "bg-warning" : "bg-success"}`} role="img" aria-label={state === "waiting" ? t("waiting") : t("accepted")} />}
                </button>
              </li>
            );
          })}
          {shown.length === 0 && <li className="px-2 py-3 text-xs text-muted">{t("none")}</li>}
        </ul>
        {naming === null ? (
          <button type="button" disabled={disabled} onClick={() => setNaming("")} className={OPTION} data-testid="coding-new-file">
            <FilePlus className="h-3.5 w-3.5" aria-hidden="true" />
            {t("newFile")}
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name || bad) return;
              onNew(name);
              setNaming(null);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setNaming(null); }} aria-label={t("fileName")} placeholder="src/new.ts" data-testid="coding-new-file-name" className="field-box min-h-[44px] w-full px-3 font-mono" />
            {bad && <p role="alert" className="text-xs text-danger">{t("badName")}</p>}
            <button type="submit" disabled={!name || bad} className={OPTION}>{t("make")}</button>
            <button type="button" onClick={() => setNaming(null)} className={OPTION}>{t("cancel")}</button>
          </form>
        )}
      </div>
      {file ? <CodeEditor key={file.path} file={file} onType={onType} disabled={disabled} /> : <p className="text-sm text-muted">{t("pick")}</p>}
    </div>
  );
}

/**
 * The code, coloured under a field one can type in: the same letters in the same
 * places, the field's own made transparent. A very long file is typed without colour
 * (MAX_HIGHLIGHT_CHARS).
 */
function CodeEditor({ file, onType, disabled }: { file: WorkFile; onType: (path: string, content: string) => void; disabled: boolean }) {
  const t = useTranslations("coding.stage.workshop");
  const tokens = useMemo(() => (file.now.length <= 40_000 ? highlight(file.now, languageFromPath(file.path, file.now)) : null), [file.now, file.path]);
  const count = file.now.split("\n").length;
  return (
    <div className="code-panel min-w-0">
      <div className="code-panel-header">
        <span className="break-all font-mono text-[13px] text-foreground" dir="ltr">{file.path}</span>
        <span className="shrink-0 text-xs text-muted">{t("saves")}</span>
      </div>
      <div className="max-h-[65vh] overflow-auto" dir="ltr">
        <div className="flex w-max min-w-full font-mono text-[13px] leading-6">
          <pre aria-hidden="true" className="sticky start-0 z-10 select-none bg-workspace py-3 pe-3 ps-4 text-end text-muted">{Array.from({ length: count }, (_, i) => i + 1).join("\n")}</pre>
          <div className="relative flex-1 py-3 pe-4">
            <pre aria-hidden="true" className={`min-h-[16rem] whitespace-pre ${tokens ? "" : "invisible"}`}>
              {tokens ? tokens.map((token, i) => <span key={i} className={TOKEN_CLASSES[token.kind]}>{token.text}</span>) : file.now}
              {"\n"}
            </pre>
            <textarea
              value={file.now}
              readOnly={disabled}
              onChange={(e) => onType(file.path, e.target.value)}
              onKeyDown={(e) => {
                // Tab writes an indent; Escape, then Tab, leaves the code.
                if (e.key === "Escape") e.currentTarget.blur();
                if (e.key !== "Tab" || e.shiftKey || disabled) return;
                e.preventDefault();
                document.execCommand("insertText", false, "  ");
              }}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              aria-label={t("code", { file: file.path })}
              data-testid="coding-editor"
              className={`absolute inset-0 h-full w-full resize-none overflow-hidden whitespace-pre bg-transparent py-3 pe-4 caret-foreground outline-none ${tokens ? "text-transparent" : "text-foreground"}`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
