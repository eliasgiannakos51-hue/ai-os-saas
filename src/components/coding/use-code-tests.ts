"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TEST_LIMIT_MS, aliasesOf, harnessSource, isCodeFile, otherTests, readReport, sealedRunner, testFilesOf, type TestReport } from "@/lib/coding/run-tests";
import type { SourceFile } from "@/lib/coding/project";

/**
 * THE TESTS OF A PROJECT, RUN IN A SEALED FRAME OF THIS PAGE
 * (src/lib/coding/run-tests.ts says what that is and what it will not do).
 *
 * TypeScript and JSX become JavaScript here, by a library that is fetched the
 * first time a project with tests is open and never before. A run that does not
 * answer in time is ended with its frame, and is said to have hung.
 */
export type TestRun = { state: "idle" } | { state: "running" } | { state: "hung" } | { state: "done"; report: TestReport };

/** Files of a project large enough to hold the page while they are made ready are not worth running here. */
const MAX_RUN_CHARS = 2_000_000;

async function compile(files: readonly SourceFile[]): Promise<Record<string, string>> {
  const { transform } = await import("sucrase");
  const modules: Record<string, string> = {};
  for (const f of files) {
    if (!isCodeFile(f.path)) continue;
    if (f.path.endsWith(".json")) { modules[f.path] = f.content; continue; }
    try {
      modules[f.path] = transform(f.content, { transforms: [...(/\.[cm]?tsx?$/.test(f.path) ? (["typescript"] as const) : []), "jsx", "imports"], production: true, filePath: f.path }).code;
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      // Read as an error of that file when a test asks for it, as anywhere else.
      modules[f.path] = `throw new SyntaxError(${JSON.stringify(message)})`;
    }
  }
  return modules;
}

export async function runTests(files: readonly SourceFile[]): Promise<TestRun> {
  const tests = testFilesOf(files).map((f) => f.path);
  if (tests.length === 0) return { state: "idle" };
  const modules = await compile(files);
  const token = crypto.randomUUID();
  const source = harnessSource({ token, modules, tests, aliases: aliasesOf(files) });
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.display = "none";
    const finish = (run: TestRun) => {
      window.removeEventListener("message", hear);
      window.clearTimeout(limit);
      frame.remove();
      resolve(run);
    };
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const report = readReport(e.data, token);
      if (report) finish({ state: "done", report });
    };
    const limit = window.setTimeout(() => finish({ state: "hung" }), TEST_LIMIT_MS);
    window.addEventListener("message", hear);
    frame.srcdoc = sealedRunner(token, source);
    document.body.appendChild(frame);
  });
}

export function useCodeTests(files: readonly SourceFile[]): { run: TestRun; can: boolean; elsewhere: string[]; start: (on?: readonly SourceFile[]) => Promise<TestRun> } {
  const [run, setRun] = useState<TestRun>({ state: "idle" });
  const turn = useRef(0);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const size = files.reduce((n, f) => n + f.content.length, 0);
  const can = size <= MAX_RUN_CHARS && testFilesOf(files).length > 0;
  const start = useCallback(async (on?: readonly SourceFile[]) => {
    const mine = ++turn.current;
    setRun({ state: "running" });
    const result = await runTests(on ?? files).catch((): TestRun => ({ state: "hung" }));
    if (live.current && turn.current === mine) setRun(result);
    return result;
  }, [files]);
  return { run, can, elsewhere: otherTests(files.map((f) => f.path)), start };
}
