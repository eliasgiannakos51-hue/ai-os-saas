"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, GitPullRequest, ListTree, Trash2, Upload } from "lucide-react";
import { useOpenRecord } from "@/lib/use-open-record";
import { useLocale, useTranslations } from "next-intl";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { useCredits } from "@/components/credits/credits-context";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { HelpTip } from "@/components/ui/help-tip";
import { useToast } from "@/components/toast/toast-context";
import { ToolShell, OPTION, ACTION, type ShellMode, type ShellTurn } from "@/components/shell/tool-shell";
import { useEditorShell } from "@/components/shell/editor-shell-context";
import { ShellHistoryColumn } from "@/components/shell/shell-history-column";
import type { ChatComposerHandle } from "@/components/chat/chat-composer";
import { GitHubConnect, type GitHubSelection } from "@/components/coding/github-connect";
import { ChangesList, RestorePoints, TestsCard } from "@/components/coding/changes-panel";
import { Workshop } from "@/components/coding/workshop";
import { PullRequestCard, PullRequestDialog, type OpenPull } from "@/components/coding/pull-request";
import { useCodeTests } from "@/components/coding/use-code-tests";
import { JobPanel, ReviewCard } from "@/components/coding/helpers-panel";
import { useHelpers, type HelperWork } from "@/components/coding/use-helpers";
import { findingAsk } from "@/lib/coding/job";
import type { CodeSession } from "@/lib/coding/session";
import { downloadTextFile, downloadZip, suggestedFileName } from "@/lib/coding/download";
import { FOLDER_UPLOAD_MAX_FILE_BYTES, isSkippedPath, readUploadedFolder, type UploadedFile } from "@/lib/coding/folder-upload";
import { OPERATION_SPECS, type CodeOperation } from "@/lib/coding/operations";
import { POWER_LEVELS, modelForPower, type PowerLevel } from "@/lib/coding/power";
import { MAX_ASK_CHARS, pickFiles, projectChars } from "@/lib/coding/project";
import { openRepo } from "@/lib/coding/repo-files";
import { failureWords } from "@/lib/coding/run-tests";
import { accept, addFiles, asSource, branchName, byHand, changedFiles, delivered, discard, readStored, reject, sourceFile, stateOf, toStored, withoutRoot, type Step, type Talk, type WorkFile } from "@/lib/coding/stage";
import { useFormatRelativeTime } from "@/lib/use-relative-time";
import { WorkController, stopWork } from "@/lib/work/client";
import { readZip } from "@/lib/zip/web-zip";

/**
 * CODING ON THE APPROVED SCREEN (docs/design/approved/20-Coding.png), behind the
 * switch "coding-stage": the request and its steps on the left, what changed on the
 * right, file by file; the project's own tests under it; a restore point before
 * every change; and Workshop, where the files stand beside the code and it is typed
 * over by hand.
 *
 * The files live here while the page is open and in the session's own row between
 * visits (api/coding/change, api/coding/sessions/[id]). Nothing leaves for GitHub
 * without a press, and never to the branch that was opened.
 */
type Saved = { id: string | null; title: string };
const TEXT_FILES = ".zip,.ts,.tsx,.js,.jsx,.mjs,.cjs,.json,.py,.go,.rs,.php,.rb,.java,.kt,.cs,.c,.h,.cpp,.swift,.sql,.sh,.html,.css,.scss,.vue,.svelte,.md,.txt,.yml,.yaml,.toml,.xml,.graphql,.prisma,text/*";

/** A project sent as one .zip: the files a folder would have given, read by the same rules. */
async function readZipped(file: File): Promise<UploadedFile[]> {
  const inside = await readZip(new Uint8Array(await file.arrayBuffer()), { want: (name, size) => !isSkippedPath(name) && size <= FOLDER_UPLOAD_MAX_FILE_BYTES, maxFile: FOLDER_UPLOAD_MAX_FILE_BYTES, maxTotal: 40_000_000 });
  return inside.map((f) => ({ path: f.name, text: new TextDecoder().decode(f.bytes) })).filter((f) => !f.text.includes("\u0000"));
}

export function CodingStage({ sessions, initialTask, isAdmin, githubConfigured, systemChars, openId, helpers = false }: { sessions: CodeSession[]; initialTask?: string; isAdmin: boolean; githubConfigured: boolean; systemChars: number; /** One of them, opened as the page arrives. */ openId?: string | null; /** A big job in pieces, and a second look at the changes: the switch "coding-helpers". */ helpers?: boolean }) {
  const t = useTranslations("coding.stage");
  const tHelp = useTranslations("coding.helpers");
  const tCoding = useTranslations("coding");
  const tNames = useTranslations("dashboard.tools.names");
  const tPrice = useTranslations("credits.estimate");
  const locale = useLocale();
  const editor = useEditorShell();
  const { addToast } = useToast();
  const { refresh: refreshCredits } = useCredits();
  const relative = useFormatRelativeTime();
  const composer = useRef<ChatComposerHandle>(null);
  const folder = useRef<HTMLInputElement>(null);
  const loose = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const [rows, setRows] = useState(sessions);
  const [saved, setSaved] = useState<Saved>({ id: null, title: "" });
  const [files, setFiles] = useState<WorkFile[]>([]);
  const [talk, setTalk] = useState<Talk[]>([]);
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [pane, setPane] = useState(false);
  const [mode, setMode] = useState<ShellMode>("simple");
  const [busy, setBusy] = useState<null | "change" | "open" | "read" | Exclude<HelperWork, null>>(null);
  const [inPieces, setInPieces] = useState(false);
  const [reading, setReading] = useState<{ done: number; of: number } | null>(null);
  const [notKept, setNotKept] = useState(false);
  const [length, setLength] = useState(0);
  const [power, setPower] = useState<PowerLevel>("normal");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [github, setGitHub] = useState<GitHubSelection>({ repo: null, branch: null });
  const [branch, setBranch] = useState<string | null>(null);
  const [pulling, setPulling] = useState<null | { paths: string[] | null; title: string; branch: string }>(null);
  const [pull, setPull] = useState<OpenPull | null>(null);
  const [stamp, setStamp] = useState(0);

  // A model and the tests read these after they have waited: what is on the screen then, not when they began.
  const now = useRef({ files, talk, saved });
  now.current = { files, talk, saved };

  const source = useMemo(() => asSource(files), [files]);
  const tests = useCodeTests(source);
  const changed = changedFiles(files);
  const waiting = changed.filter((f) => stateOf(f) === "waiting").length;
  const model = modelForPower(power);
  const picked = useMemo(() => projectChars(pickFiles(source, "", openPath).sent, 0), [source, openPath]);
  const price = useCostEstimate("codeChange", { inputChars: systemChars + picked + length, model });
  const broken = tests.run.state === "done" && (tests.run.report.failed > 0 || tests.run.report.broken.some((b) => !b.needs)) ? failureWords(tests.run.report) : "";
  const repairPrice = useCostEstimate("codeChange", { inputChars: broken ? systemChars + picked + broken.length : 0, model });

  // -- keeping what the person did --
  const line = useRef<Promise<void>>(Promise.resolve());
  const typed = useRef<number | undefined>(undefined);
  function keep(more: { keep?: string; hand?: boolean } = {}) {
    const { saved: s } = now.current;
    if (!s.id || notKept) return;
    line.current = line.current.then(async () => {
      const at = now.current;
      if (at.saved.id !== s.id) return;
      const res = await fetch(`/api/coding/sessions/${s.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ files: toStored(at.files), talk: at.talk, ...more }) }).catch(() => null);
      if (!res?.ok) addToast(t("notSaved"), "error");
      else if (more.keep || more.hand) setStamp((v) => v + 1);
    });
  }
  function put(next: WorkFile[], more: { keep?: string; hand?: boolean } = {}) {
    setFiles(next);
    now.current = { ...now.current, files: next };
    window.clearTimeout(typed.current);
    if (more.hand) typed.current = window.setTimeout(() => keep(more), 900);
    else keep(more);
  }
  useEffect(() => () => window.clearTimeout(typed.current), []);

  function fresh() {
    window.clearTimeout(typed.current);
    setSaved({ id: null, title: "" });
    setFiles([]);
    setTalk([]);
    setOpenPath(null);
    setPane(false);
    setBranch(null);
    setPull(null);
    setNotKept(false);
  }

  const errorText = (code: string) =>
    code === "insufficient_credits" ? t("errors.insufficient") : code === "ai_unavailable" || code === "not_configured" ? t("errors.unavailable") : code === "too_long" ? tCoding("errors.tooLong", { limit: MAX_ASK_CHARS }) : code === "unusable" ? t("errors.unusable") : code === "rate_limited" ? t("errors.rateLimited") : code === "stopped" ? t("errors.stopped") : t("errors.failed");

  async function testAndSay(next: WorkFile[]) {
    const run = await tests.start(asSource(next));
    const at = now.current;
    const last = at.talk.length - 1;
    if (run.state !== "done" || at.talk[last]?.role !== "tool") return;
    const step: Step = { kind: "tests", passed: run.report.passed, failed: run.report.failed, broken: run.report.broken.length };
    const said = at.talk.map((turn, i) => (i === last ? { ...turn, steps: [...(turn.steps ?? []).filter((s) => s.kind !== "tests"), step] } : turn));
    setTalk(said);
    now.current = { ...at, talk: said };
    keep();
  }

  /** `label`: what the conversation and the restore point say was asked, when the words sent are long and not the person's. */
  async function send(ask: string, label?: string) {
    if (busy) return;
    window.clearTimeout(typed.current);
    const before = now.current;
    const asked: Talk[] = [...before.talk, { role: "user", text: label ?? ask }];
    setTalk(asked);
    setBusy("change");
    const controller = new WorkController();
    abort.current = controller;
    const fail = (code: string) => setTalk([...asked, { role: "tool", text: errorText(code) }]);
    try {
      const res = await fetch("/api/coding/change", {
        method: "POST",
        headers: controller.headers({ "Content-Type": "application/json" }),
        signal: controller.signal,
        body: JSON.stringify({ id: before.saved.id, title: before.saved.title || undefined, ask, label, files: toStored(before.files), talk: before.talk, open: openPath, power, language: locale }),
      });
      const data = await res.json().catch(() => null);
      refreshCredits();
      const next = readStored(data?.files);
      if (!res.ok || !data?.ok || !next) return fail(String(data?.code ?? ""));
      const at: Saved = { id: data.id ?? null, title: String(data.title ?? "") };
      setSaved(at);
      setNotKept(at.id === null);
      setFiles(next);
      setTalk(data.talk as Talk[]);
      now.current = { files: next, talk: data.talk as Talk[], saved: at };
      if (at.id) {
        const row: CodeSession = { id: at.id, operation: "generate", title: at.title, input: "", language: null, targetLanguage: null, output: null, status: "done", source: "run", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
        setRows((prev) => [row, ...prev.filter((r) => r.id !== at.id)]);
      }
      setStamp((v) => v + 1);
      const paths = data.changed as string[];
      if (paths.length > 0) {
        setPane(true);
        // What waits for a yes is shown, wherever the person was.
        setMode("simple");
        setOpenPath(paths[0]);
        if (!branch) setBranch(branchName(at.title, new Date()));
        void testAndSay(next);
      }
    } catch {
      fail(controller.signal.aborted ? "stopped" : "failed");
    } finally {
      abort.current = null;
      setBusy(null);
    }
  }

  const pieces = useHelpers({
    now, talk, files, power, locale, systemChars, abort, setTalk, setWork: setBusy, put: (next, more) => put(next, more), keep, refreshCredits, errorText,
    onSaved: (id, title) => {
      const at: Saved = { id, title };
      setSaved(at);
      setNotKept(id === null);
      now.current = { ...now.current, saved: at };
      setPane(true);
      setMode("simple");
      if (!id) return;
      const row: CodeSession = { id, operation: "generate", title, input: "", language: null, targetLanguage: null, output: null, status: "done", source: "run", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      setRows((prev) => [row, ...prev.filter((r) => r.id !== id)]);
    },
    onBrought: (next, first) => {
      setStamp((v) => v + 1);
      if (first) setOpenPath(first);
      if (!branch) setBranch(branchName(now.current.saved.title, new Date()));
    },
  });
  async function startHelpers() {
    const whole = await pieces.start();
    if (whole && changedFiles(now.current.files).length > 0) void testAndSay(now.current.files);
  }

  function take(more: readonly { path: string; content: string }[], name: string | null) {
    const { files: next, added, left } = addFiles(now.current.files, more);
    if (added === 0) return addToast(more.length > 0 ? t("tooMuch") : tCoding("errors.folderEmpty"), "error");
    put(next);
    if (name && !now.current.saved.title) setSaved((s) => ({ ...s, title: s.title || name }));
    setTalk((prev) => [...prev, { role: "tool", text: left > 0 ? t("opened", { count: added }) + " " + t("openedLeft", { count: left }) : t("opened", { count: added }) }]);
    setOpenPath((p) => p ?? next[0]?.path ?? null);
    setPane(true);
    setMode("pro");
  }
  async function addFolder(list: FileList | File[] | null) {
    if (!list || list.length === 0) return;
    setBusy("open");
    try {
      const given = Array.from(list as ArrayLike<File>);
      const zips = given.filter((f) => /\.zip$/i.test(f.name));
      const read = [...(await readUploadedFolder(given.filter((f) => !zips.includes(f)) as unknown as FileList)), ...(await Promise.all(zips.map((f) => readZipped(f).catch(() => [])))).flat()];
      const { name, files: more } = withoutRoot(read);
      take(more, name);
    } finally {
      setBusy(null);
      for (const input of [folder.current, loose.current]) if (input) input.value = "";
      composer.current?.focus();
    }
  }
  async function addRepo() {
    if (!github.repo || !github.branch || busy) return;
    setBusy("read");
    setReading({ done: 0, of: 0 });
    const got = await openRepo(github.repo, github.branch, (done, of) => setReading({ done, of }));
    setBusy(null);
    setReading(null);
    if (!got || got.files.length === 0) return addToast(t("repoFailed"), "error");
    take(got.files, github.repo.split("/")[1] ?? github.repo);
  }

  useOpenRecord(openId, (id) => openRow(id));
  async function openRow(id: string) {
    const row = rows.find((r) => r.id === id);
    if (!row || busy) return;
    fresh();
    setBusy("open");
    try {
      const res = await fetch(`/api/coding/sessions/${id}`);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) return addToast(t("errors.failed"), "error");
      const mine = readStored(data.session.files);
      if (mine) {
        setSaved({ id, title: row.title });
        setFiles(mine);
        setTalk(data.session.talk as Talk[]);
        const first = changedFiles(mine)[0] ?? mine[0];
        setOpenPath(first?.path ?? null);
        setBranch(branchName(row.title, new Date()));
        setPane(mine.length > 0);
        if (changedFiles(mine).length === 0) setMode("pro");
        return;
      }
      // A session of before this screen: one exchange, its code as one file. The next request makes a task of its own.
      const isCode = (OPERATION_SPECS[row.operation as CodeOperation] ?? OPERATION_SPECS.generate).outputKind === "code" && Boolean(row.output);
      setTalk([{ role: "user", text: row.input }, { role: "tool", text: row.status === "failed" ? tCoding("errors.failed") : isCode ? tCoding("made") : row.output ?? "" }]);
      if (isCode) {
        const path = suggestedFileName(null, row.targetLanguage ?? row.language);
        setFiles([sourceFile(path, row.output!)]);
        setOpenPath(path);
        setMode("pro");
        setPane(true);
      }
    } finally {
      setBusy(null);
    }
  }
  async function removeRow(id: string) {
    const res = await fetch(`/api/coding/sessions/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return addToast(t("errors.failed"), "error");
    setRows((prev) => prev.filter((r) => r.id !== id));
    if (saved.id === id) fresh();
  }
  async function renameRow(id: string, title: string) {
    const res = await fetch(`/api/coding/sessions/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => null);
    if (!res?.ok) return addToast(t("errors.failed"), "error");
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, title } : r)));
    if (saved.id === id) setSaved((s) => ({ ...s, title }));
  }

  function download() {
    if (files.length === 1) downloadTextFile(files[0].now, suggestedFileName(files[0].path, null));
    else downloadZip(asSource(files), `${(saved.title || "code").replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "code"}.zip`);
  }

  const onGitHub = Boolean(githubConfigured && github.repo && github.branch);
  const primary = onGitHub && changed.length > 0
    ? { label: t("openPull"), icon: <GitPullRequest className="h-4 w-4" aria-hidden="true" />, onClick: () => setPulling({ paths: null, title: saved.title, branch: branch ?? branchName(saved.title, new Date()) }), disabled: busy !== null }
    : { label: t("download"), icon: <Download className="h-4 w-4" aria-hidden="true" />, onClick: download, disabled: busy !== null || files.length === 0 };
  const where = onGitHub && branch ? `${github.repo!.split("/")[1] ?? github.repo!} · ${branch}` : null;

  const testsCard = (
    <TestsCard run={tests.run} can={tests.can} elsewhere={tests.elsewhere} onRun={() => void testAndSay(files)} onRepair={() => void send(broken, t("tests.repair"))} repairPrice={<CostEstimateHint credits={repairPrice.credits} />} disabled={busy !== null} />
  );
  const points = (
    <RestorePoints
      sessionId={saved.id}
      stamp={`${saved.id}:${stamp}`}
      disabled={busy !== null}
      onRestored={(raw) => {
        const back = readStored(raw);
        if (!back) return;
        setFiles(back);
        now.current = { ...now.current, files: back };
        setStamp((v) => v + 1);
      }}
    />
  );

  const work = pane
    ? {
        title: changed.length > 0 ? t("changes", { count: changed.length }) : saved.title || t("files", { count: files.length }),
        status: where ?? (changed.length > 0 ? t("nothingLeaves") : null),
        primary,
        beside: true,
        mode: { value: mode, onChange: setMode, proLabel: t("workshop.name") },
        actions: (
          <>
            {changed.length > 0 && (
              <button type="button" disabled={busy !== null} onClick={() => put(discard(files), { keep: t("points.discard") })} data-testid="coding-discard" className={OPTION}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {t("discard")}
              </button>
            )}
            {onGitHub && (
              <button type="button" onClick={download} aria-label={t("download")} title={t("download")} className={ACTION}>
                <Download className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            {!editor && (
              <button type="button" disabled={primary.disabled} onClick={primary.onClick} className={OPTION} data-testid="coding-primary">
                {primary.icon}
                {primary.label}
              </button>
            )}
          </>
        ),
        body: (
          <div className="mx-auto w-full max-w-4xl space-y-4" data-testid="coding-stage">
            {notKept && <p role="status" className="text-xs text-warning" data-testid="coding-not-kept">{t("notKept")}</p>}
            {pull && <PullRequestCard pull={pull} onMerged={() => addToast(t("pull.merged"), "success")} />}
            {helpers && pieces.job && (
              <JobPanel
                job={pieces.job}
                working={busy === "helpers"}
                disabled={busy !== null}
                price={pieces.price}
                onStart={() => void startHelpers()}
                onStop={() => stopWork(abort.current)}
                onLimit={pieces.limit}
                onDrop={pieces.drop}
                onLeave={pieces.leave}
                onPull={onGitHub ? (at) => { const p = pieces.job!.pieces[at]; setPulling({ paths: p.files, title: p.title, branch: `${branch ?? branchName(saved.title, new Date())}-${at + 1}` }); } : null}
              />
            )}
            {mode === "simple" ? (
              <>
                <ChangesList files={files} disabled={busy !== null} onAccept={(path) => put(accept(files, path))} onReject={(path) => put(reject(files, path))} onLine={(path, content) => put(byHand(files, path, content), { hand: true })} />
                {waiting > 1 && (
                  <button type="button" disabled={busy !== null} onClick={() => put(accept(files))} className={OPTION} data-testid="coding-accept-all">
                    {t("acceptAll", { count: waiting })}
                  </button>
                )}
              </>
            ) : (
              <Workshop files={files} open={openPath} onOpen={setOpenPath} disabled={busy !== null} onType={(path, content) => put(byHand(files, path, content), { hand: true })} onNew={(path) => { put([...files, { path, start: null, kept: "", now: "", note: "" }]); setOpenPath(path); }} />
            )}
            {testsCard}
            {helpers && changed.length > 0 && <ReviewCard review={pieces.review} fresh={pieces.fresh} price={pieces.reviewPrice} disabled={busy !== null} onLook={() => void pieces.look()} onFix={(f) => { pieces.sent(f); void send(findingAsk(f), tHelp("fixing", { path: f.path })); }} />}
            {points}
          </div>
        ),
      }
    : null;

  // The last answer carries the way back to the files: on a phone they cover the conversation.
  const lastSaid = files.length > 0 ? talk.findLastIndex((turn) => turn.role === "tool") : -1;
  const shellTurns: ShellTurn[] = talk.flatMap((turn, i) => [
    ...(turn.steps && turn.steps.length > 0 ? [{ id: `s${i}`, role: "tool" as const, text: "", extra: <Steps steps={turn.steps} /> }] : []),
    {
      id: `t${i}`,
      role: turn.role,
      text: turn.text,
      ...(i === lastSaid ? { card: { title: changed.length > 0 ? t("changes", { count: changed.length }) : t("files", { count: files.length }), open: pane, onOpen: () => setPane(true) } } : {}),
    },
  ]);
  const connect = <GitHubConnect selection={github} onSelectionChange={setGitHub} isAdmin={isAdmin} githubConfigured={githubConfigured} />;

  return (
    <>
      <input ref={folder} type="file" multiple hidden {...{ webkitdirectory: "" }} onChange={(e) => void addFolder(e.target.files)} data-testid="coding-folder-input" />
      {/* A phone has no folder to give: there the same button takes the project as a .zip, or its files. */}
      <input ref={loose} type="file" multiple hidden accept={TEXT_FILES} onChange={(e) => void addFolder(e.target.files)} data-testid="coding-files-input" />
      <ToolShell
        ref={composer}
        name={tNames("coding")}
        help={<HelpTip helpKey="help.coding" />}
        turns={shellTurns}
        initialText={initialTask}
        working={
          busy === "plan" || busy === "helpers" || busy === "review" ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted" data-testid="coding-helpers-working">
              <ThinkingIndicator size="sm" />
              {busy === "plan" ? tHelp("planning") : busy === "review" ? tHelp("reviewing") : tHelp("helping", { count: Math.max(1, pieces.job?.pieces.filter((p) => p.state === "working").length ?? 1) })}
            </span>
          ) : busy === "change" ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted">
              <ThinkingIndicator size="sm" />
              {files.length > 0 ? t("looking", { count: files.length }) : t("writing")}
            </span>
          ) : busy === "read" && reading ? (
            <span className="inline-flex items-center gap-2 text-sm text-muted">
              <ThinkingIndicator size="sm" />
              {t("readingRepo", { done: reading.done, of: reading.of })}
            </span>
          ) : null
        }
        placeholder={tCoding("placeholder")}
        sending={busy === "change" || busy === "plan" || busy === "helpers" || busy === "review"}
        holdSend={busy === "open" || busy === "read"}
        onSend={(text) => { if (!helpers || !inPieces) return void send(text); setInPieces(false); void pieces.plan(text); }}
        onStop={() => stopWork(abort.current)}
        onLengthChange={setLength}
        attach={{ accept: TEXT_FILES, label: t("addFiles"), onFiles: (list) => void addFolder([...list]) }}
        empty={{
          heading: tCoding("empty.heading"),
          why: t("why"),
          examples: [
            { key: "function", label: tCoding("example.function") },
            { key: "button", label: t("exampleFix") },
            { key: "tests", label: t("exampleTests") },
          ],
          below: <div className="flex flex-wrap items-center justify-center gap-2">{connect}</div>,
        }}
        options={[
          // With a project open, «+» adds to it; the folder's own button is for the beginning.
          ...(files.length > 0 ? [] : [<button key="folder" type="button" disabled={busy !== null} onClick={() => (window.matchMedia("(hover: none) and (pointer: coarse)").matches ? loose : folder).current?.click()} data-testid="coding-upload-folder" className={OPTION}>
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {t("folder")}
          </button>]),
          ...(onGitHub && files.length === 0
            ? [
                <button key="repo" type="button" disabled={busy !== null} onClick={() => void addRepo()} data-testid="coding-open-repo" className={OPTION}>
                  <GitPullRequest className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("openRepo", { repo: github.repo!.split("/")[1] ?? github.repo! })}
                </button>,
              ]
            : []),
          ...(helpers ? [<button key="pieces" type="button" aria-pressed={inPieces} disabled={busy !== null} onClick={() => setInPieces((v) => !v)} aria-label={tHelp("inPieces")} title={tHelp("inPiecesWhy")} data-testid="coding-in-pieces" className={`${OPTION} ${inPieces ? "bg-panel-hover text-foreground" : ""}`}><ListTree className="h-3.5 w-3.5" aria-hidden="true" /><span className={inPieces ? "" : "hidden sm:inline"}>{tHelp("inPieces")}</span></button>] : []),
          <select key="power" value={power} onChange={(e) => setPower(e.target.value as PowerLevel)} disabled={busy !== null} aria-label={tCoding("power.label")} data-testid="coding-power" className={`${OPTION} bg-transparent outline-none`}>
            {POWER_LEVELS.map((level) => (
              <option key={level} value={level}>{tCoding(`power.${level}`)}</option>
            ))}
          </select>,
        ]}
        // The field stands in a narrow column here: the price alone, as the approved picture says it.
        cost={busy === null && (length > 0 || files.length > 0) && price.credits > 0 ? tPrice("approx", { count: price.credits }) : null}
        footer={!editor && busy === null && (length > 0 || files.length > 0) ? <CostEstimateHint credits={price.credits} /> : null}
        history={{
          open: historyOpen,
          onToggle: () => setHistoryOpen((v) => !v),
          onNew: () => {
            fresh();
            composer.current?.focus();
          },
          newLabel: tCoding("new"),
          column: (
            <ShellHistoryColumn
              rows={rows.map((r) => ({ id: r.id, title: r.title, status: r.status === "failed" ? tCoding("history.failed") : relative(r.updatedAt || r.createdAt) }))}
              activeId={saved.id}
              onOpen={(id) => void openRow(id)}
              onRename={renameRow}
              onDelete={removeRow}
              linkTable="code_sessions"
              onNavigate={() => {
                if (window.innerWidth < 768) setHistoryOpen(false);
              }}
            />
          ),
        }}
        work={work}
        onCloseWork={() => setPane(false)}
      />
      {pulling && onGitHub && (
        <PullRequestDialog
          repo={github.repo!}
          base={github.branch!}
          branch={pulling.branch}
          title={pulling.title}
          body={[...talk].reverse().find((turn) => turn.role === "tool" && turn.steps?.length)?.text ?? ""}
          files={changed.filter((f) => pulling.paths === null || pulling.paths.includes(f.path)).map((f) => ({ path: f.path, content: f.now }))}
          onClose={() => setPulling(null)}
          onDone={(opened, used) => {
            const sent = new Set(changed.filter((f) => pulling.paths === null || pulling.paths.includes(f.path)).map((f) => f.path));
            setPulling(null);
            setPull(opened);
            put(delivered(files, sent));
            // One piece has a branch of its own: the rest of the work keeps the one it had.
            if (pulling.paths === null) setBranch(used);
            setTalk((prev) => [...prev, { role: "tool", text: t("pull.opened", { number: opened.number }) }]);
          }}
        />
      )}
    </>
  );
}

/** What was done, a line each with its tick, in the reader's own language. */
function Steps({ steps }: { steps: readonly Step[] }) {
  const tDone = useTranslations("coding.stage.steps");
  return (
    <ul className="space-y-2" data-testid="coding-steps">
      {steps.map((s, i) => {
        const wrong = s.kind === "refused" || (s.kind === "tests" && (s.failed > 0 || s.passed === 0));
        return (
          <li key={i} className="flex items-start gap-2.5 text-[13px] text-muted">
            <span className={`w-4 shrink-0 text-center ${wrong ? "text-warning" : "text-success"}`} aria-hidden="true">{wrong ? "!" : "✓"}</span>
            <span className="min-w-0 break-words">
              {s.kind === "read" ? tDone("read", { count: s.count }) : s.kind === "found" ? tDone("found", { path: s.path }) : s.kind === "changed" ? tDone("changed", { count: s.count }) : s.kind === "tests" ? (s.failed > 0 ? tDone("testsFailed", { passed: s.passed, failed: s.failed }) : s.passed > 0 ? tDone("testsPassed", { count: s.passed }) : tDone("testsNone")) : s.why === "secret" ? tDone("refusedSecret", { path: s.path }) : tDone("refused", { path: s.path })}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
