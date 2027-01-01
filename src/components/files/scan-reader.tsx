"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ThinkingIndicator } from "@/components/ui/thinking-indicator";
import { CostEstimateHint } from "@/components/credits/cost-estimate";
import { useCostEstimate } from "@/components/credits/use-cost-estimate";
import { WorkController } from "@/lib/work/client";
import { AT_ONCE, MOST_BYTES, MOST_PAGES, PAGE_SIDE, nextPages } from "@/lib/files/scan";
import { loadPdfJs } from "@/lib/translate/pdf-open";
import type { WorkspaceFile } from "@/lib/files/answer";

type Doc = { numPages: number; getPage: (n: number) => Promise<{ getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: { canvas: HTMLCanvasElement; viewport: unknown }) => { promise: Promise<void> } }> };
/** One page as a JPEG small enough to be sent, in base64 without its head. */
async function pageOf(doc: Doc, n: number): Promise<string> {
  const page = await doc.getPage(n), size = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(4, PAGE_SIDE / Math.max(size.width, size.height)) }), canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  for (const quality of [0.85, 0.7, 0.5]) { const data = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? ""; if (data.length < MOST_BYTES) return data; }
  throw new Error("page");
}

/** A PDF THAT IS PHOTOGRAPHS OF PAGES (docs/QUEUE.md 3.3; lib/files/scan.ts): opened in this browser, counted and priced before anything is charged, and read three pages at a time. What was read before a stop is kept. */
export function ScanReader({ file, onRead }: { file: WorkspaceFile; onRead: (file: WorkspaceFile) => void }) {
  const t = useTranslations("readScan"), doc = useRef<Doc | null>(null), abortRef = useRef<WorkController | null>(null);
  const [total, setTotal] = useState<number | null>(null), [busy, setBusy] = useState<"open" | "read" | null>(null), [now, setNow] = useState<number[]>([]), [read, setRead] = useState<number[]>([]), [unclear, setUnclear] = useState(0), [said, setSaid] = useState<string | null>(null);
  const pages = Math.min(total ?? 0, MOST_PAGES), left = pages - read.length, calls = Math.ceil(left / AT_ONCE);
  const one = useCostEstimate("readScan", { inputChars: 1_100 + AT_ONCE * 6_400, model: "claude-sonnet-4-6" }).credits;

  async function open() {
    setBusy("open"); setSaid(null);
    try {
      const link = await fetch(`/api/files/${file.id}/download`).then((r) => r.json()), got = await fetch(String(link.url));
      if (!got.ok) throw new Error("file");
      const bytes = new Uint8Array(await got.arrayBuffer()), pdfjs = await loadPdfJs(), opened = (await pdfjs.getDocument({ data: bytes, isEvalSupported: false, verbosity: 0 }).promise) as unknown as Doc;
      doc.current = opened;
      setTotal(opened.numPages);
    } catch { setSaid(t("notOpened")); }
    setBusy(null);
  }
  async function start() {
    if (!doc.current || !total) return;
    const controller = new WorkController();
    abortRef.current = controller;
    setBusy("read"); setSaid(null);
    let done = [...read], last: WorkspaceFile | null = null;
    for (let next = nextPages(done, total); next.length > 0 && !controller.signal.aborted; next = nextPages(done, total)) {
      setNow(next);
      const sent = await Promise.all(next.map(async (page) => ({ page, data: await pageOf(doc.current!, page) }))).catch(() => null);
      if (!sent) { setSaid(t("notOpened")); break; }
      const d = await fetch(`/api/files/${file.id}/scan`, { method: "POST", headers: controller.headers({ "Content-Type": "application/json" }), signal: controller.signal, body: JSON.stringify({ total, pages: sent }) }).then((r) => r.json()).catch(() => null);
      if (!d?.ok) { if (!controller.signal.aborted) setSaid(d?.code === "insufficient_credits" ? t("noCredits") : d?.code === "rate_limited" ? t("tooMany") : t("failed")); break; }
      done = [...new Set([...done, ...(d.read as number[])])]; last = d.file as WorkspaceFile;
      setRead(done); setUnclear((n) => n + Number(d.unclear ?? 0));
    }
    setNow([]); setBusy(null);
    if (last && last.processing_status === "ready" && nextPages(done, total).length === 0) onRead(last);
  }
  return (
    <div data-testid="scan-reader" className="mb-2 rounded-item bg-panel-hover p-3">
      <p className="text-sm text-body">{t("is")}</p>
      {total === null ? (
        <button type="button" disabled={busy !== null} onClick={() => void open()} data-testid="scan-open" className="btn-outline mt-2">{busy === "open" && <ThinkingIndicator size="sm" />}{t("open")}</button>
      ) : (
        <>
          <p data-testid="scan-pages" className="mt-2 text-sm text-foreground">{read.length ? t("readOf", { read: read.length, total: pages }) : t("pages", { count: total })}{total > MOST_PAGES && ` ${t("most", { most: MOST_PAGES })}`}</p>
          {busy === "read" ? (
            <div className="mt-2 flex flex-wrap items-center gap-2"><span data-testid="scan-now" className="inline-flex items-center gap-2 text-sm text-muted"><ThinkingIndicator size="sm" />{t("now", { from: now[0] ?? 0, to: now.at(-1) ?? 0 })}</span><button type="button" onClick={() => abortRef.current?.stop()} data-testid="scan-stop" className="btn-quiet">{t("stop")}</button></div>
          ) : left > 0 && (
            <><button type="button" onClick={() => void start()} data-testid="scan-read" className="btn-outline mt-2">{read.length ? t("goOn") : t("read")}</button><CostEstimateHint credits={one * calls} /></>
          )}
        </>
      )}
      {unclear > 0 && <p data-testid="scan-unclear" className="mt-2 text-[13px] text-warning">{t("unclear", { count: unclear })}</p>}
      {said && <p role="alert" data-testid="scan-said" className="mt-2 text-sm text-warning">{said}</p>}
    </div>
  );
}
