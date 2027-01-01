import { isSkippedPath } from "@/lib/coding/folder-upload";
import { MAX_STORED_CHARS, MAX_STORED_FILES } from "@/lib/coding/stage";
import type { GitHubFileContent, GitHubFileEntry } from "@/lib/github/types";
import type { SourceFile } from "@/lib/coding/project";

/** Each file of a repository is a request of its own to GitHub, so a large one is opened in part. */
export const MAX_REPO_FILES = Math.min(150, MAX_STORED_FILES);
const AT_ONCE = 6;

/** Which files of a repository are opened: code and text, the shallow and the small first. */
export function repoPaths(tree: readonly GitHubFileEntry[]): string[] {
  let chars = 0;
  return tree
    .filter((f) => f.type === "file" && f.size > 0 && f.size <= 60_000 && !isSkippedPath(f.path) && !/(^|\/)(package-lock|pnpm-lock|yarn)\b/.test(f.path))
    .sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.size - b.size || a.path.localeCompare(b.path))
    .filter((f, i) => i < MAX_REPO_FILES && (chars += f.size) <= MAX_STORED_CHARS / 2)
    .map((f) => f.path);
}

/** A branch of a repository as files of a task. Null when GitHub does not answer. */
export async function openRepo(repo: string, branch: string, onProgress: (done: number, of: number) => void): Promise<{ files: SourceFile[]; left: number } | null> {
  const ask = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/github/files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repo, branch, ...body }) }).catch(() => null);
    return (await res?.json().catch(() => null)) as { ok?: boolean; tree?: GitHubFileEntry[]; file?: GitHubFileContent } | null;
  };
  const answer = await ask({ mode: "tree" });
  if (!answer?.ok || !answer.tree?.length) return null;
  const paths = repoPaths(answer.tree);
  const files: (SourceFile | null)[] = new Array(paths.length).fill(null);
  let next = 0;
  let done = 0;
  const lane = async () => {
    while (next < paths.length) {
      const i = next++;
      const one = await ask({ mode: "read", path: paths[i] });
      if (one?.ok && one.file && !one.file.content.includes("\u0000")) files[i] = { path: paths[i], content: one.file.content };
      onProgress(++done, paths.length);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, lane));
  const read = files.filter((f): f is SourceFile => f !== null);
  return { files: read, left: answer.tree.filter((f) => f.type === "file").length - read.length };
}
