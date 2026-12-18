/**
 * THE NAMED OPERATIONS PILOT MAY ASK A COMPUTER FOR — and nothing else.
 *
 * Run: node scripts/tests/iowork-commands.test.mjs
 * Used by: src/app/api/iowork/commands/route.ts (creates them),
 *          src/app/api/iowork/device/poll/route.ts (hands them out)
 * The other half: wire.rs in apps/iowork/agent reads the same shapes on the
 *          computer and checks them AGAIN against apps/iowork/core — this
 *          file is the early "no", that one is the one that counts (plan §3:
 *          a compromised server must not move the app past its limits).
 *
 * The list is §9 of docs/IOWORK-SECURITY-PLAN.md as built so far: files in
 * the allowed folders, apps by name, a screen task (look, click, type),
 * named settings (volume, dark mode, a settings page), install from the
 * official catalogue, uninstall, and a restart after a countdown. A kind
 * that is not in IOWORK_COMMAND_KINDS cannot be stored.
 *
 * Paths are folder LABELS ("Documents/report.pdf"): the computer turns a
 * label into the folder the person picked. A full path never leaves it.
 */
import { MAKE_SOURCES, makeKindOf, sourceKindOf } from "@/lib/iowork/make";

export const IOWORK_COMMAND_KINDS = [
  "list", "read", "search",
  "create_dir", "write_file", "copy", "move", "rename", "trash", "undo",
  "open_app", "quit_app",
  // §9 «άνοιγμα φακέλων», «στιγμιότυπα» (2026-12-04): show an allowed folder
  // in Finder / Explorer; save the screen as a new PNG in an allowed folder.
  "open_folder", "screenshot",
  // A web page in the computer's own browser (2026-12-11): https:// only,
  // checked again on the computer (system::web_page in apps/iowork/core).
  "open_url",
  // An email WRITTEN in the computer's own mail app, never sent (2026-12-18,
  // the owner's list «Email και επικοινωνία»): the person reads it and
  // presses Send. Built and checked again by system::mail_link (apps/iowork/core).
  "email",
  // Many files in one folder renamed by ONE RULE (2026-12-18, «Μαζική
  // μετονομασία»): applied by the computer itself (apps/iowork/core,
  // rename.rs) — no model sees the folder, one Undo takes it all back.
  "rename_many",
  // A file from the web saved in a folder (2026-12-18, «Κατέβασμα
  // αρχείων»): fetched by the computer itself, https only, documents and
  // media only (download.rs in the IOWork agent crate, DOWNLOAD_KINDS).
  "download",
  // PERSONAL EMAILS TO A LIST (2026-12-18, «Να στέλνει μαζικά email — με
  // κατάλληλο εργαλείο»): IONEXA writes one email per person in the
  // person's own file (api/iowork/device/make, email_many), the computer
  // opens each in its mail app — and the person presses Send on each.
  "email_many",
  // §9's screen, mouse and keyboard: one task in words, approved once on
  // the computer, then carried out look-by-look through
  // api/iowork/device/step (lib/iowork/screen-step.ts) and checked
  // action-by-action by apps/iowork/core (screen.rs).
  "screen_task",
  // A file MADE for the person — Word, Excel with formulas, PowerPoint,
  // CSV, PDF, a report (2026-12-17, the owner's «Αρχεία, έγγραφα και
  // Office»): IONEXA writes it (api/iowork/device/make, lib/iowork/make.ts)
  // and the computer saves the bytes as a new file.
  "make_file",
  // Finding something out on the web, saved as a new text file
  // (2026-12-15): IONEXA searches and writes (api/iowork/device/research),
  // the computer only saves it — no screen, so no Screen Recording.
  "research",
  // §9's settings, install, uninstall, restart (apps/iowork/core, system.rs):
  // named values only; security pages and system packages refused there.
  "setting", "open_settings", "install", "uninstall", "restart",
  // Several of the above in order, under ONE approval (the owner,
  // 2026-12-04: «μία έγκριση στην αρχή, πολλά πράγματα μαζί, χωρίς όριο»).
  // Read by wire.rs in apps/iowork/agent the same way: no batch in a batch.
  "batch",
] as const;
export type IoworkCommandKind = (typeof IOWORK_COMMAND_KINDS)[number];

/** One plain address (name@domain.tld) — the check system.rs email_address makes on the computer. */
export function plainAddress(x: string): boolean {
  return x.length <= 254 && /^[\p{L}\p{N}._+-]+@[\p{L}\p{N}._+-]+$/u.test(x) && /@[^.-][^@]*\.[^@]*[^.-]$/.test(x);
}

/** What may be downloaded: the agent crate's download.rs DOWNLOAD_KINDS, the same list. */
export const DOWNLOAD_KINDS = ["pdf", "txt", "md", "rtf", "csv", "json", "docx", "doc", "xlsx", "xls", "pptx", "ppt", "odt", "ods", "odp", "epub", "png", "jpg", "jpeg", "gif", "webp", "heic", "svg", "mp3", "m4a", "wav", "mp4", "mov", "webm"];

/** Settings pages that may be opened — the same list as SETTINGS_PAGES in apps/iowork/core (system.rs). */
export const SETTINGS_PAGES = ["display", "sound", "network", "bluetooth", "notifications", "wallpaper", "battery", "keyboard", "mouse", "apps"] as const;

/** A catalogue id or app name: never an option, never a URL or a path (package_id in system.rs). */
export function packageId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const id = raw.trim();
  if (!id || [...id].length > 100 || id.startsWith("-") || id.startsWith(".") || id.includes("..")) return null;
  return /^[\p{L}\p{N} ._+-]+$/u.test(id) ? id : null;
}

/** Kinds that run without a press on the computer (plan §2: reading only). */
export const READ_ONLY_KINDS: ReadonlySet<IoworkCommandKind> = new Set(["list", "read", "search"]);

export const IOWORK_LIMITS = { path: 1000, query: 200, name: 255, appName: 80, text: 1_000_000, task: 4000 } as const;

/** One step of a batch, as stored inside its args. */
export type IoworkStep = { kind: Exclude<IoworkCommandKind, "batch">; args: Record<string, string | string[]> };
export type IoworkCommand = { kind: IoworkCommandKind; args: Record<string, string | string[]> | { steps: IoworkStep[] }; summary: string };

/** Steps one batch may carry: past any real paragraph, only a bound on size (MAX_BATCH in wire.rs). */
export const MAX_BATCH = 1000;

const isKind = (k: unknown): k is IoworkCommandKind =>
  typeof k === "string" && (IOWORK_COMMAND_KINDS as readonly string[]).includes(k);

/** A label path: relative, no `..`, no NUL, no drive letter. "" names the allowed folders themselves. */
export function labelPath(raw: unknown, allowEmpty = false): string | null {
  if (typeof raw !== "string") return null;
  const p = raw.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!p) return allowEmpty ? "" : null;
  if (p.length > IOWORK_LIMITS.path || p.includes("\0")) return null;
  if (/^[a-z]:/i.test(p) || raw.trim().startsWith("/") || raw.trim().startsWith("\\") || raw.trim().startsWith("~")) return null;
  if (p.split("/").some((s) => s === ".." || s === ".")) return null;
  return p;
}

/** One plain name: no separator, not `.` or `..`. */
export function plainName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.trim();
  if (!n || n.length > IOWORK_LIMITS.name || /[\\/\0]/.test(n) || n === "." || n === "..") return null;
  return n;
}

/** The app alphabet of app_name in apps/iowork/core (apps.rs), checked early. */
export function appName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const n = raw.trim();
  if (!n || [...n].length > IOWORK_LIMITS.appName) return null;
  if (!/^[\p{L}\p{N} ._+()-]+$/u.test(n) || n.startsWith(".") || n.startsWith("-") || n.includes("..")) return null;
  return n;
}

/** The command as it may be stored, or null with nothing stored. */
export function readCommand(kind: unknown, rawArgs: unknown): IoworkCommand | null {
  if (!isKind(kind)) return null;
  const a = (rawArgs && typeof rawArgs === "object" ? rawArgs : {}) as Record<string, unknown>;
  const ok = (args: Record<string, string | string[]>, summary: string): IoworkCommand => ({ kind, args, summary: summary.slice(0, 500) });
  switch (kind) {
    case "batch": {
      const raw = Array.isArray(a.steps) ? a.steps : [];
      if (raw.length === 0 || raw.length > MAX_BATCH) return null;
      const steps: IoworkStep[] = [];
      const summaries: string[] = [];
      for (const s of raw) {
        const o = (s && typeof s === "object" ? s : {}) as { kind?: unknown; args?: unknown };
        if (o.kind === "batch") return null; // no batch inside a batch
        const one = readCommand(o.kind, o.args);
        if (!one || one.kind === "batch") return null; // one bad step refuses the whole list
        steps.push({ kind: one.kind, args: one.args as Record<string, string> });
        summaries.push(one.summary);
      }
      if (steps.length === 1) return { kind: steps[0].kind, args: steps[0].args, summary: summaries[0] };
      return { kind, args: { steps }, summary: `${steps.length} steps: ${summaries.join("; ")}`.slice(0, 500) };
    }
    case "list": {
      const path = labelPath(a.path, true);
      return path === null ? null : ok({ path }, path ? `list ${path}` : "list the allowed folders");
    }
    case "read":
    case "trash":
    case "create_dir": {
      const path = labelPath(a.path);
      return path ? ok({ path }, `${kind.replace("_", " ")} ${path}`) : null;
    }
    case "search": {
      const q = typeof a.query === "string" ? a.query.trim() : "";
      return q && q.length <= IOWORK_LIMITS.query && !q.includes("\0") ? ok({ query: q }, `search "${q}"`) : null;
    }
    case "make_file": {
      const path = labelPath(a.path);
      const whole = typeof a.task === "string" ? a.task.trim() : "";
      const task = [...whole].slice(0, IOWORK_LIMITS.task).join("");
      if (!path || !task || !makeKindOf(path) || task.includes("\0")) return null;
      // The files it is made from (2026-12-18): named when confirmed, read by
      // the computer, at most MAKE_SOURCES of the kinds IONEXA reads.
      if (a.sources === undefined) return ok({ task, path }, `make ${path}: ${task}`);
      if (!Array.isArray(a.sources) || a.sources.length === 0 || a.sources.length > MAKE_SOURCES) return null;
      const from = a.sources.map((f) => labelPath(f));
      if (from.some((f) => !f || !sourceKindOf(f))) return null;
      // narrowed by the check above
      return ok({ task, path, sources: from as string[] }, `make ${path} from ${from.join(", ")}: ${task}`);
    }
    case "research": {
      const path = labelPath(a.path);
      const whole = typeof a.task === "string" ? a.task.trim() : "";
      const task = [...whole].slice(0, IOWORK_LIMITS.task).join("");
      return path && task && !task.includes("\0") ? ok({ task, path }, `research: ${task} → ${path}`) : null;
    }
    case "write_file": {
      const path = labelPath(a.path);
      // «content» is the name a model reaches for as often as «text».
      const text = typeof a.text === "string" ? a.text : typeof a.content === "string" ? a.content : null;
      if (!path || text === null || new TextEncoder().encode(text).length > IOWORK_LIMITS.text) return null;
      return ok({ path, text }, `create file ${path}`);
    }
    case "copy":
    case "move": {
      const from = labelPath(a.from), to = labelPath(a.to);
      return from && to ? ok({ from, to }, `${kind} ${from} → ${to}`) : null;
    }
    case "rename": {
      const path = labelPath(a.path), name = plainName(a.new_name);
      return path && name ? ok({ path, new_name: name }, `rename ${path} → ${name}`) : null;
    }
    case "undo": {
      const id = typeof a.plan_id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(a.plan_id) ? a.plan_id : null;
      return id ? ok({ plan_id: id }, `undo ${id}`) : null;
    }
    case "open_url": {
      // A model writes «skroutz.gr» or «http://…» as often as «https://…»
      // (2026-12-14): said as the https page it means, never dropped.
      const url = sitePage(a.url);
      return url ? ok({ url }, `open the page ${url}`) : null;
    }
    case "download": {
      const url = sitePage(a.url);
      const folder = labelPath(a.folder);
      const name = typeof a.name === "string" && a.name.trim() ? a.name.trim() : undefined;
      if (!url || !folder) return null;
      if (name !== undefined && (!/^[^/\\\0]{1,180}$/.test(name) || !DOWNLOAD_KINDS.includes((/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? "").toLowerCase()))) return null;
      return ok(name ? { url, folder, name } : { url, folder }, `download ${url} → ${folder}${name ? `/${name}` : ""}`);
    }
    case "rename_many": {
      const folder = labelPath(a.folder);
      const text = (k: string, max: number): string | null | undefined => {
        const v = a[k];
        if (v === undefined || v === null) return undefined;
        return typeof v === "string" && [...v].length <= max && !/[/\\\0]/.test(v) ? v : null;
      };
      // null is «refused», undefined is «not given»: kept apart, not ??-merged.
      const templateGiven = text("template", 120);
      const matchGiven = text("match", 120);
      if (templateGiven === null || matchGiven === null) return null;
      const template = templateGiven ?? "{name}";
      const match = matchGiven ?? "*";
      const find = text("find", 120);
      const replaceWith = text("replace_with", 120);
      const caseKind = text("case", 10);
      const order = text("order", 10);
      const start = a.start === undefined ? undefined : Number(a.start);
      if (!folder || find === null || replaceWith === null || caseKind === null || order === null || !template.trim()) return null;
      if (caseKind !== undefined && !["keep", "lower", "upper", "title"].includes(caseKind)) return null;
      if (order !== undefined && !["name", "date"].includes(order)) return null;
      if (start !== undefined && !(Number.isInteger(start) && start >= 0 && start <= 1_000_000)) return null;
      const args: Record<string, string> = { folder, match, template };
      if (find) Object.assign(args, { find, replace_with: replaceWith ?? "" });
      if (caseKind) args.case = caseKind;
      if (order) args.order = order;
      if (start !== undefined) args.start = String(start);
      return ok(args, `rename the files «${match}» in ${folder} → «${template}»`);
    }
    case "email_many": {
      const whole = typeof a.task === "string" ? a.task.trim() : "";
      const task = [...whole].slice(0, IOWORK_LIMITS.task).join("");
      if (!task || task.includes("\0") || !Array.isArray(a.sources) || a.sources.length === 0 || a.sources.length > MAKE_SOURCES) return null;
      const from = a.sources.map((f) => labelPath(f));
      if (from.some((f) => !f || !sourceKindOf(f) || /\.(png|jpe?g|webp)$/i.test(f))) return null;
      return ok({ task, sources: from as string[] }, `write personal emails to the people in ${from.join(", ")}: ${task}`);
    }
    case "email": {
      // One to twenty plain addresses; only a subject and a text, never
      // cc/bcc or an attachment — what the mail link carries (system.rs).
      const raw = Array.isArray(a.to) ? a.to : typeof a.to === "string" ? a.to.split(/[,;]/) : [];
      const to = raw.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean);
      const plain = plainAddress;
      const subject = typeof a.subject === "string" ? [...a.subject.trim()].slice(0, 300).join("") : "";
      const body = typeof a.body === "string" ? a.body.trim() : "";
      if (to.length === 0 || to.length > 20 || !to.every(plain) || !body || [...body].length > 20_000 || body.includes("\0")) return null;
      return ok({ to, subject, body }, `write an email to ${to.join(", ")}: ${subject || body.slice(0, 80)}`);
    }
    case "open_folder": {
      const path = labelPath(a.path);
      return path ? ok({ path }, `open the folder ${path}`) : null;
    }
    case "screenshot": {
      const folder = labelPath(a.folder);
      return folder ? ok({ folder }, `save a screenshot in ${folder}`) : null;
    }
    case "screen_task": {
      // Kept to the limit rather than refused: one long sentence of a
      // paragraph should not drop the whole part (2026-12-14).
      const whole = typeof a.task === "string" ? a.task.trim() : "";
      const task = [...whole].slice(0, IOWORK_LIMITS.task).join("");
      return task && !task.includes("\0") ? ok({ task }, `on the screen: ${task}`) : null;
    }
    case "setting": {
      if (a.name === "volume") {
        const v = typeof a.value === "number" ? a.value : typeof a.value === "string" ? Number(a.value) : NaN;
        return Number.isInteger(v) && v >= 0 && v <= 100 ? ok({ name: "volume", value: String(v) }, `set the volume to ${v}%`) : null;
      }
      if (a.name === "dark_mode") {
        const on = a.value === true || a.value === "on" || a.value === "true" ? "on" : a.value === false || a.value === "off" || a.value === "false" ? "off" : null;
        return on ? ok({ name: "dark_mode", value: on }, `turn dark mode ${on}`) : null;
      }
      return null;
    }
    case "open_settings": {
      // An exact match on a fixed ASCII list, not a search: the name is
      // looked up, never compared loosely.
      const asked = typeof a.page === "string" ? a.page.trim().replace(/[A-Z]/g, (ch: string) => ch.toLowerCase()) : "";
      const found = SETTINGS_PAGES.find((p) => p === asked);
      return found ? ok({ page: found }, `open the ${found} settings`) : null;
    }
    case "install":
    case "uninstall": {
      const pkg = packageId(a.package);
      return pkg ? ok({ package: pkg }, `${kind} ${pkg}`) : null;
    }
    case "restart":
      return ok({}, "restart the computer (after a 60-second countdown)");
    case "open_app":
    case "quit_app": {
      const name = appName(a.name);
      return name ? ok({ name }, `${kind === "open_app" ? "open" : "close"} ${name}`) : null;
    }
  }
}

/** Statuses only the computer may write (the server never says "done"). */
export const DEVICE_STATUSES = ["delivered", "awaiting_approval", "running", "done", "refused", "failed"] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];
export const FINAL_STATUSES: ReadonlySet<string> = new Set(["done", "refused", "failed", "cancelled", "expired"]);

/** Commands not collected within this long are expired, not run late. */
export const COMMAND_TTL_MINUTES = 10;
/** History kept, then removed by the poll route. */
export const COMMAND_RETENTION_DAYS = 7;
/** At most this many handed out per poll. */
export const POLL_BATCH = 10;

export function isCommandStale(createdAt: string, now: number = Date.now()): boolean {
  const t = Date.parse(createdAt);
  return !Number.isFinite(t) || now - t > COMMAND_TTL_MINUTES * 60 * 1000;
}

/** "Bearer <token>" → token, or null. */
export function bearerToken(header: string | null): string | null {
  const m = header?.match(/^Bearer ([A-Za-z0-9_-]{20,200})$/);
  return m ? m[1] : null;
}

/**
 * A web page IOWork may open on the computer: https:// only, one line, no
 * spaces or quotes, a host, at most 2000 characters. The same rule as
 * system::web_page on the computer, which checks it again.
 */
/**
 * An https page from what a model writes — «skroutz.gr» or «http://…» as
 * often as «https://…» (2026-12-14): said as the https page it means. Only
 * something shaped like a site («name.tld…») is completed; «javascript:…»
 * and other schemes stay what they are, and are refused by webPage.
 */
export function sitePage(value: unknown): string | null {
  const raw = typeof value === "string" ? value.trim() : value;
  const site = typeof raw === "string" && /^(http:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#]|$)/i.test(raw);
  return webPage(site ? `https://${(raw as string).replace(/^http:\/\//i, "")}` : raw);
}

export function webPage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const u = raw.trim();
  if (u.length > 2000 || !u.startsWith("https://") || /[\s"'`\\\u0000-\u001f]/.test(u)) return null;
  const host = u.slice(8).split(/[/?#]/)[0];
  return host && !host.startsWith("-") ? u : null;
}
