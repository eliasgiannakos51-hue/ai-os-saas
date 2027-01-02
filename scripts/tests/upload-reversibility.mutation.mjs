#!/usr/bin/env node
/*
 * CAN upload-reversibility.test.mjs SEE AN ORPHAN COME BACK?
 *
 * Each mutant removes one compensating delete — which is not a
 * hypothetical defect here: three of the four upload paths in this product
 * were written without one, and the fourth (lib/files/ingest.ts) is the
 * only reason the rule was ever stated.
 *
 *   1-3. the undo goes from each of the three paths fixed on 2026-09-16
 *   4.   the undo in ingest.ts goes, which is the one that has always
 *        been there and whose comment is where the rule is written down
 *   5.   the sweeper a declared entry names stops removing anything, so
 *        the excuse "a cron collects it" stops being true
 *   6.   the cron stops running that sweeper, which is the same excuse
 *        failing one step later (the sweeper is a library since
 *        2026-11-05, so storage-cleanup.test.mjs can execute it)
 *
 * Run: node scripts/tests/upload-reversibility.mutation.mjs
 */
import { runMutations } from "./lib/mutation-runner.mjs";

const GATE = "scripts/tests/upload-reversibility.test.mjs";
const FILES_UI = "src/components/files/files-workspace.tsx";
const CREATE_UI = "src/components/create/create-chat.tsx";
const DECK_UI = "src/components/presentations/presentations-workspace.tsx";
const INGEST = "src/lib/files/ingest.ts";
const SWEEPER = "src/lib/websites/storage-cleanup.ts";
const SWEEP_CRON = "src/app/api/cron/website-storage-cleanup/route.ts";
const DOC_ROUTE = "src/app/api/documents/[id]/route.ts", DOC_UI = "src/components/documents/documents-shell.tsx";

const MUTANTS = [
  {
    name: "the browser fast path stops deleting an object it could not register",
    file: FILES_UI,
    from: "        await createBrowserSupabase().storage.from(FILE_BUCKET).remove([path]);",
    to: "        void path;",
    expect: "every upload is undone",
  },
  {
    name: "a failed Create request leaves its photographs behind",
    file: CREATE_UI,
    from: "        await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).remove(imagePaths);",
    to: "        void imagePaths;",
    expect: "every upload is undone",
  },
  {
    name: "a refused deck leaves its photographs behind",
    file: DECK_UI,
    from: "        await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).remove(paths);",
    to: "        void paths;",
    expect: "every upload is undone",
  },
  {
    name: "the ingest path stops removing the object whose row failed",
    file: INGEST,
    from: "    await supabase.storage.from(FILE_BUCKET).remove([storagePath]);",
    to: "    void storagePath;",
    expect: "every upload is undone",
  },
  {
    name: "the sweeper that excuses two uploaders stops removing anything",
    file: SWEEPER,
    from: "      const { error } = await bucket.remove(orphans.slice(i, i + REMOVE_BATCH));",
    to: "      const { error } = await bucket.list(orphans.slice(i, i + REMOVE_BATCH));",
    expect: "declared sweeper exists, removes",
  },
  {
    name: "the cron stops running the sweeper, so nothing collects the orphans",
    file: SWEEP_CRON,
    from: 'import { runStorageCleanup } from "@/lib/websites/storage-cleanup";',
    to: 'const runStorageCleanup = async (..._: unknown[]) => ({ ok: true as const });',
    expect: "declared sweeper exists, removes",
  },
  {
    name: "a deleted document leaves its pictures behind",
    file: DOC_ROUTE,
    from: "await supabase.storage.from(CREATE_ATTACHMENT_BUCKET).remove(pictures);",
    to: "{ error: null as Error | null };",
    expect: "every upload that goes with its thing",
  },
  {
    name: "the page deletes the row by itself, and the route is never asked",
    file: DOC_UI,
    from: 'await fetch(`/api/documents/${id}`, { method: "DELETE" }).then((r) => r.ok).catch(() => false);',
    to: 'await createClient().from("user_documents").delete().eq("id", id).then((r) => !r.error);',
    expect: "every upload that goes with its thing",
  },
];

runMutations({
  name: "upload-reversibility",
  gate: GATE,
  targets: [FILES_UI, CREATE_UI, DECK_UI, INGEST, SWEEPER, SWEEP_CRON, DOC_ROUTE, DOC_UI],
  mutants: MUTANTS,
});
