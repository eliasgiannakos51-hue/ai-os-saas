import type { Box } from "@/lib/automations/boxes";

/**
 * THE BOX KINDS THAT DO NOT RUN YET (2026-12-24). Each is accepted by the
 * editor and saved, and the runner (lib/automations/runner.ts) passes the
 * text through it unchanged. Until this list, those steps were reported
 * as done ("ok", transform_done or ai_done) and the canvas drew them as
 * ready, under the comment "No SOON badges — all nodes are presented as
 * production-ready": an SMTP box that sends nothing, an SSH box that
 * connects nowhere, a Sort that sorts nothing, each reporting success.
 *
 * One list, read by both halves: the runner records these steps as
 * skipped with the note not_built, and the canvas
 * (components/automations/flow-canvas.tsx) leaves them out of the add
 * menu and marks any already in a flow «Σύντομα». `code` is here because
 * running a person's code needs a sandbox this runner does not have.
 * NOT here: switch, limit, sort, remove_duplicates and set, which really
 * route or change the text behind the switch "automation-real-logic"
 * (lib/automations/transforms.ts REAL_TRANSFORM_KINDS).
 * scripts/tests/automations-honest.test.mjs holds it against the runner.
 */
export const NOT_BUILT_KINDS: ReadonlySet<Box["kind"]> = new Set<Box["kind"]>([
  "code",
  "summarize", "compare", "date_time", "html_extract", "text_classifier", "sentiment", "extract_info",
  "respond_webhook", "execute_command",
  "aggregate", "split_out", "rename_keys",
  "xml", "markdown", "crypto",
  "spreadsheet_parse", "no_op", "stop_error",
  "read_file", "write_file",
  "smtp_send", "ftp", "ssh",
  "graphql", "http_response",
]);
