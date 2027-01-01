import type { Cut, Media } from "@/lib/editing/cut-plan";

/**
 * WHERE A MONTAGE IS KEPT: on the person's device (IndexedDB), with the files it was made
 * of. Nothing of it is uploaded, so there is no limit of ours on how large a video may be,
 * and nobody else can open it. What that means is said on the screen: on another device it
 * is not there, and clearing the browser's data clears it.
 *
 * `versions`: how it was before, newest first, each a list and not a copy of the files.
 */
export type CutVersion = { at: string; why: string; cut: Cut };
export type CutProject = { id: string; updatedAt: string; cut: Cut; media: Media[]; versions: CutVersion[] };
export const MAX_VERSIONS = 30;

const NAME = "ionexa-editing";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const ask = indexedDB.open(NAME, 1);
    ask.onupgradeneeded = () => { ask.result.createObjectStore("projects", { keyPath: "id" }); ask.result.createObjectStore("files"); };
    ask.onsuccess = () => resolve(ask.result);
    ask.onerror = () => reject(ask.error ?? new Error("storage"));
  });
}
async function run<T>(mode: IDBTransactionMode, stores: ("projects" | "files")[], work: (tx: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const ask = work(tx);
      tx.oncomplete = () => resolve(ask ? ask.result : undefined);
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("storage"));
    });
  } finally {
    db.close();
  }
}
/** A file belongs to one project, by the name it has in it. */
const at = (project: string, media: string) => `${project}/${media}`;

/** Asked once, when something is kept: whether the browser may leave it there until it is deleted. */
let asked = false;
export async function keepProject(p: CutProject): Promise<void> {
  if (!asked) { asked = true; void navigator.storage?.persist?.().catch(() => false); }
  await run("readwrite", ["projects"], (tx) => tx.objectStore("projects").put(p));
}
export const keepFile = (project: string, media: string, file: Blob) => run("readwrite", ["files"], (tx) => tx.objectStore("files").put(file, at(project, media)));
export const fileOf = async (project: string, media: string): Promise<Blob | null> => ((await run<unknown>("readonly", ["files"], (tx) => tx.objectStore("files").get(at(project, media)))) as Blob | undefined) ?? null;
export async function projects(): Promise<CutProject[]> {
  const all = (await run<CutProject[]>("readonly", ["projects"], (tx) => tx.objectStore("projects").getAll() as IDBRequest<CutProject[]>)) ?? [];
  return all.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}
export const deleteProject = (id: string) => run("readwrite", ["projects", "files"], (tx) => { tx.objectStore("projects").delete(id); tx.objectStore("files").delete(IDBKeyRange.bound(`${id}/`, `${id}/\uffff`)); });
