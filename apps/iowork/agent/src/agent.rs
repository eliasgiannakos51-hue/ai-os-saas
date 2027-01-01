//! What happens to a command on this computer.

use crate::wire::{parse, Parsed, WireCommand};
use iowork_core::apps::Launcher;
use iowork_core::guard::{Refusal, Roots};
use iowork_core::log::ActionLog;
use iowork_core::ops::{execute_read, execute_with, ApprovedPlan, Op, Output, Plan};
use iowork_core::screen::ScreenSession;
use serde_json::{json, Value};

/// What is sent back to POST /api/iowork/device/result.
#[derive(Debug, Clone, PartialEq)]
pub struct Report {
    pub id: String,
    pub status: &'static str,
    pub result: Value,
}

/// What is waiting: one change, or a task on the screen.
#[derive(Debug, Clone, PartialEq)]
enum Pending {
    Op(Op),
    Screen(String),
    Batch(Vec<Parsed>),
    /// A command that names usual folders the person has not allowed yet
    /// («Documents»): it waits for «Επίτρεψε και συνέχισε» in the app, which
    /// is the person adding those folders themselves (2026-12-06: the owner's
    /// first real list was refused whole as «outside the folders you allowed»).
    NeedsFolders { cmd: WireCommand, folders: Vec<String> },
}

/// The first part of every path a command names (batch steps included).
fn named_firsts(kind: &str, args: &serde_json::Map<String, Value>, out: &mut Vec<String>) {
    if kind == "batch" {
        for s in args.get("steps").and_then(Value::as_array).into_iter().flatten() {
            let k = s.get("kind").and_then(Value::as_str).unwrap_or("");
            if let Some(a) = s.get("args").and_then(Value::as_object) {
                named_firsts(k, a, out);
            }
        }
        return;
    }
    for key in ["path", "from", "to", "folder"] {
        if let Some(p) = args.get(key).and_then(Value::as_str) {
            let p = p.replace('\\', "/");
            if let Some(first) = p.trim_matches('/').split('/').next() {
                if !first.is_empty() {
                    out.push(first.to_string());
                }
            }
        }
    }
}

fn parsed_irreversible(p: &Parsed) -> bool {
    match p {
        Parsed::Op(op) => op.irreversible(),
        Parsed::Batch(steps) => steps.iter().any(parsed_irreversible),
        Parsed::Research { .. } | Parsed::Make { .. } | Parsed::Download { .. } | Parsed::EmailMany { .. } => false,
        _ => false,
    }
}

/// One thing a waiting change will do, as the window's list shows it: «Τιμολόγιο_0902.pdf →
/// Τιμολόγια 2026/Σεπτέμβριος/». Places are labels, as everywhere outside this computer.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Line {
    /// Which words the window uses for it (T.what in the window's own script).
    pub what: &'static str,
    pub from: String,
    pub to: String,
}

fn line_of(p: &Parsed, roots: &Roots) -> Line {
    let label = |path: &std::path::Path| roots.to_label(path).unwrap_or_else(|| path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    let line = |what: &'static str, from: String, to: String| Line { what, from, to };
    // A place a file goes to: its folder when it keeps its name, else the new name too.
    let place = |from: &std::path::Path, to: &std::path::Path| match (to.file_name() == from.file_name(), to.parent()) {
        (true, Some(folder)) => format!("{}/", label(folder)),
        _ => label(to),
    };
    match p {
        Parsed::Folders => line("list", String::new(), String::new()),
        Parsed::Screen(task) => line("screen", task.clone(), String::new()),
        Parsed::Research { task, label } => line("research", task.clone(), label.clone()),
        Parsed::Make { task, label, .. } => line("make", task.clone(), label.clone()),
        Parsed::Download { url, folder, .. } => line("download", url.clone(), format!("{folder}/")),
        Parsed::EmailMany { task, .. } => line("email", task.clone(), String::new()),
        Parsed::Batch(steps) => line("steps", steps.len().to_string(), String::new()),
        Parsed::Op(op) => match op {
            Op::Move { from, to } => line("move", label(from), place(from, to)),
            Op::Copy { from, to } => line("copy", label(from), place(from, to)),
            Op::Rename { path, new_name } => line("rename", label(path), new_name.clone()),
            Op::RenameMany { folder, rule } => line("rename_many", format!("{}/{}", label(folder), rule.matching), rule.template.clone()),
            Op::CreateDir { path } => line("create_dir", label(path), String::new()),
            Op::WriteFile { path, .. } => line("write_file", label(path), String::new()),
            Op::Trash { path } => line("trash", label(path), String::new()),
            Op::List { path } | Op::Read { path } => line("read", label(path), String::new()),
            Op::Search { query } => line("search", query.clone(), String::new()),
            Op::Undo { .. } => line("undo", String::new(), String::new()),
            Op::OpenApp { name } => line("open_app", name.clone(), String::new()),
            Op::QuitApp { name } => line("quit_app", name.clone(), String::new()),
            Op::Setting { .. } => line("setting", op.summary(), String::new()),
            Op::OpenSettings { page } => line("open_settings", page.clone(), String::new()),
            Op::Install { package } => line("install", package.clone(), String::new()),
            Op::Uninstall { package } => line("uninstall", package.clone(), String::new()),
            Op::OpenFolder { path } => line("open_folder", label(path), String::new()),
            Op::OpenUrl { url } => line("open_url", url.clone(), String::new()),
            Op::Email { to, subject, .. } => line("email", to.join(", "), subject.clone()),
            Op::Screenshot { folder } => line("screenshot", format!("{}/", label(folder)), String::new()),
            Op::Restart => line("restart", String::new(), String::new()),
        },
    }
}

/// A change waiting for the person's press. Shown in the app as `summary`.
#[derive(Debug, Clone, PartialEq)]
pub struct Waiting {
    pub id: String,
    pub summary: String,
    /// It was asked from this window's own field (api/iowork/device/ask): nobody
    /// has said yes to it anywhere, so it waits for the press whatever the trust switch says.
    pub press: bool,
    pending: Pending,
}

impl Waiting {
    /// True for a screen task: the app says IOWork will use the mouse and keyboard.
    pub fn is_screen(&self) -> bool {
        matches!(self.pending, Pending::Screen(_))
    }
    /// True when Undo cannot take it back: the app asks twice.
    pub fn is_irreversible(&self) -> bool {
        match &self.pending {
            Pending::Op(op) => op.irreversible(),
            Pending::Batch(steps) => steps.iter().any(parsed_irreversible),
            Pending::Screen(_) | Pending::NeedsFolders { .. } => false,
        }
    }
    /// The usual folders it waits for («Documents»), if that is what it waits for.
    pub fn needs_folders(&self) -> Option<&[String]> {
        match &self.pending {
            Pending::NeedsFolders { folders, .. } => Some(folders),
            _ => None,
        }
    }
    /// Everything it will do, a line for each, for the window's list.
    pub fn lines(&self, roots: &Roots) -> Vec<Line> {
        match &self.pending {
            Pending::Batch(steps) => steps.iter().map(|s| line_of(s, roots)).collect(),
            Pending::Op(op) => vec![line_of(&Parsed::Op(op.clone()), roots)],
            Pending::Screen(task) => vec![Line { what: "screen", from: task.clone(), to: String::new() }],
            Pending::NeedsFolders { .. } => Vec::new(),
        }
    }
    /// How many steps it carries (1 unless a batch).
    pub fn step_count(&self) -> usize {
        match &self.pending {
            Pending::Batch(steps) => steps.len(),
            _ => 1,
        }
    }
}

pub struct Agent {
    pub roots: Roots,
    waiting: Vec<Waiting>,
    stopped: bool,
    /// A screen task the person approved, not yet taken by the app's runner.
    screen: Option<(String, ScreenSession)>,
    /// A restart the person approved: the app counts down, then restarts.
    restart: Option<String>,
    /// A batch the person approved, for the app's runner (take_batch).
    batch: Option<(String, Vec<Parsed>)>,
    /// «Εμπιστεύομαι τις εντολές μου από το IONEXA» — set ONLY by the
    /// desktop app's own switch (no command can reach it). When on, a
    /// command needs no press here, except what Undo cannot take back.
    trust: bool,
    log: Option<ActionLog>,
}

/// A refusal in words the app and IONEXA both show.
pub fn refusal_text(r: &Refusal) -> String {
    match r {
        Refusal::OutsideAllowed => "outside the folders you allowed".into(),
        Refusal::Denied(what) => format!("never touched ({what})"),
        Refusal::BadName => "not a valid name".into(),
        Refusal::Missing => "not found".into(),
        Refusal::Exists => "already exists; nothing is overwritten".into(),
        Refusal::NotApproved => "not allowed".into(),
        Refusal::UndoStore => "the app's undo store".into(),
        Refusal::TooLarge => "too large".into(),
        Refusal::Io(e) => format!("the computer refused: {e}"),
    }
}

/// What the press started: a report at once, or one change to carry out.
pub enum Begun {
    Report(Report),
    Op(OpJob),
}

/// One approved change, carried out by `Worker::finish` — outside the
/// desktop app's lock, so a long install (winget, Homebrew: minutes) never
/// freezes the window or the polling (found in the 2026-12-06 review).
pub struct OpJob {
    pub id: String,
    summary: String,
    approved: ApprovedPlan,
}

/// The part of the agent that carries out approved work: the allowed
/// folders as they were at the press, and the action log.
#[derive(Clone)]
pub struct Worker {
    roots: Roots,
    log: Option<ActionLog>,
}

/// A result over this many characters is cut down before it is sent:
/// api/iowork/device/result refuses more than 200 000 (MAX_RESULT_CHARS),
/// and a refused final report would leave IONEXA waiting for ever.
pub const REPORT_BUDGET: usize = 150_000;

/// Long texts and lists shortened until `v` fits `budget` characters.
pub fn fit(v: &mut Value, budget: usize) {
    for (text, items) in [(4000usize, 100usize), (1000, 40), (200, 10), (60, 3)] {
        if v.to_string().len() <= budget {
            return;
        }
        shorten(v, text, items);
    }
}

fn shorten(v: &mut Value, text: usize, items: usize) {
    match v {
        Value::String(s) if s.chars().count() > text => {
            let cut: String = s.chars().take(text).collect();
            *s = format!("{cut}… (shortened)");
        }
        Value::Array(a) => {
            // A batch's own list of steps is never cut: only what is inside each.
            let is_steps = !a.is_empty() && a.iter().all(|x| x.get("status").is_some());
            if !is_steps && a.len() > items {
                a.truncate(items);
            }
            for x in a.iter_mut() {
                shorten(x, text, items);
            }
        }
        Value::Object(o) => {
            for (_, x) in o.iter_mut() {
                shorten(x, text, items);
            }
        }
        _ => {}
    }
}

impl Worker {
    fn note(&self, id: &str, summary: &str, outcome: &str) {
        if let Some(l) = &self.log {
            let _ = l.write(id, summary, outcome);
        }
    }

    fn output_json(&self, out: Output) -> Value {
        let mut v = match out {
            Output::Entries(e) => json!({ "entries": e }),
            Output::Text(t) => json!({ "text": t }),
            // Full paths never leave the computer: labels only.
            Output::Found(f) => json!({ "found": f.iter().filter_map(|p| self.roots.to_label(p)).collect::<Vec<_>>() }),
            Output::Done => json!({}),
        };
        fit(&mut v, REPORT_BUDGET);
        v
    }

    fn refused(&self, id: &str, summary: &str, r: &Refusal) -> Report {
        let why = refusal_text(r);
        self.note(id, summary, &format!("refused: {why}"));
        Report { id: id.into(), status: "refused", result: json!({ "reason": why }) }
    }

    /// Carry out one approved change.
    pub fn finish(&self, job: OpJob, launcher: &dyn Launcher) -> Report {
        let OpJob { id, summary, approved } = job;
        let out = execute_with(&self.roots, approved, launcher).into_iter().next().unwrap_or(Err(Refusal::NotApproved));
        match out {
            Ok(o) => {
                self.note(&id, &summary, "done");
                let result = self.output_json(o);
                Report { id, status: "done", result }
            }
            Err(Refusal::Io(e)) => {
                self.note(&id, &summary, &format!("failed: {e}"));
                Report { id, status: "failed", result: json!({ "reason": e }) }
            }
            Err(r) => self.refused(&id, &summary, &r),
        }
    }

    /// One step of an approved batch that is an operation (files, apps,
    /// settings, install, uninstall). The batch's one approval covers it;
    /// its changes share the batch's id, so "undo <batch id>" takes the
    /// whole list back. Screen tasks and a restart are run by the app.
    pub fn run_batch_op(&self, batch_id: &str, op: Op, launcher: &dyn Launcher) -> Result<Value, String> {
        let summary = op.summary();
        let out = if op.changes_something() {
            let plan = Plan { id: batch_id.to_string(), ops: vec![op] };
            let approved = ApprovedPlan::by_local_press(plan).map_err(|r| refusal_text(&r))?;
            execute_with(&self.roots, approved, launcher).into_iter().next().unwrap_or(Err(Refusal::NotApproved))
        } else {
            execute_read(&self.roots, &op)
        };
        match out {
            Ok(o) => {
                self.note(batch_id, &summary, "done");
                Ok(self.output_json(o))
            }
            Err(r) => {
                let why = refusal_text(&r);
                self.note(batch_id, &summary, &format!("refused: {why}"));
                Err(why)
            }
        }
    }
}

impl Worker {
    /// A screen task's findings as a NEW text file (screen_task::Step::Save):
    /// the label path resolved inside the allowed folders like any other,
    /// written through the same approved-plan path as write_file — so never
    /// overwriting: a name already taken becomes "name (2).txt", "(3)"… —
    /// and its change shares the task's id, so undo takes it back.
    pub fn save_text(&self, task_id: &str, label: &str, text: &str) -> Result<String, String> {
        self.save_bytes(task_id, label, text.as_bytes())
    }

    /// The same, for a file IONEXA made (a .docx, .xlsx, .pptx…): new, never
    /// over an existing one, inside the allowed folders, undoable.
    pub fn save_bytes(&self, task_id: &str, label: &str, bytes: &[u8]) -> Result<String, String> {
        let first = self.roots.from_label(label).map_err(|r| refusal_text(&r))?;
        // A drawing is a document a browser RUNS: checked again here, not
        // only by IONEXA (src/lib/iowork/svg.ts plainSvg).
        if first.extension().map(|e| e.eq_ignore_ascii_case("svg")).unwrap_or(false) && !svg_is_plain(bytes) {
            return Err("this drawing carries something that could run when opened — not saved".into());
        }
        // A folder the person named that is not there yet is made first
        // (2026-12-18: «φτιάξε στο φάκελο Προσφορές ένα Word» with no
        // «create folder» step ended as "not found"). Only inside the
        // allowed folders, one level at a time, each recorded for undo.
        if let Some(parent) = first.parent() {
            let mut missing = Vec::new();
            let mut at = parent.to_path_buf();
            while at.symlink_metadata().is_err() && self.roots.root_of(&at).is_some() {
                missing.push(at.clone());
                match at.parent() {
                    Some(up) => at = up.to_path_buf(),
                    None => break,
                }
            }
            for dir in missing.into_iter().rev() {
                self.run_batch_op(task_id, Op::CreateDir { path: dir }, &NoLauncher)?;
            }
        }
        let stem = first.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let ext = first.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
        for n in 1..=50 {
            let path = if n == 1 { first.clone() } else { first.with_file_name(format!("{stem} ({n}){ext}")) };
            // The name is chosen here so the report names the file it wrote
            // (core's WriteFile would also step aside, but silently).
            if path.symlink_metadata().is_ok() {
                continue;
            }
            let op = Op::WriteFile { path: path.clone(), contents: bytes.to_vec() };
            match self.run_batch_op(task_id, op, &NoLauncher) {
                Ok(_) => return Ok(self.roots.to_label(&path).unwrap_or_else(|| label.to_string())),
                Err(why) if why == refusal_text(&Refusal::Exists) => continue,
                Err(why) => return Err(why),
            }
        }
        Err(refusal_text(&Refusal::Exists))
    }
}

impl Worker {
    /// A file a made file is made FROM (wire.rs SOURCE_KINDS): inside the
    /// allowed folders, an existing document, at most MAX_SOURCE_BYTES.
    /// Only read — nothing on the computer changes.
    pub fn read_source(&self, label: &str) -> Result<Vec<u8>, String> {
        let named = self.roots.from_label(label).map_err(|r| refusal_text(&r))?;
        let real = match self.roots.existing(&named) {
            Ok(real) => real,
            // The person names a file, not always where it is («το
            // Προσφορά.docx μου»): the same name anywhere in the allowed
            // folders, the most recently changed one if there are several.
            Err(Refusal::Missing) => {
                let name = named.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
                iowork_core::ops::search(&self.roots, &name)
                    .into_iter()
                    .filter(|p| p.is_file() && p.file_name().map(|n| n.to_string_lossy().to_lowercase() == name).unwrap_or(false))
                    .max_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok())
                    .ok_or_else(|| refusal_text(&Refusal::Missing))?
            }
            Err(r) => return Err(refusal_text(&r)),
        };
        if !real.is_file() || !iowork_core::ops::is_document(&real) {
            return Err(refusal_text(&Refusal::BadName));
        }
        let size = std::fs::metadata(&real).map_err(|e| e.to_string())?.len();
        if size > MAX_SOURCE_BYTES {
            return Err(refusal_text(&Refusal::TooLarge));
        }
        std::fs::read(&real).map_err(|e| e.to_string())
    }
}

/// An SVG with nothing that runs or reaches out: the same markers
/// src/lib/iowork/svg.ts refuses (script, foreignObject, iframe, embed,
/// object, DOCTYPE/ENTITY, javascript:, event attributes, @import, and any
/// href or url() leaving the file).
pub fn svg_is_plain(bytes: &[u8]) -> bool {
    let Ok(text) = std::str::from_utf8(bytes) else { return false };
    let t = text.to_ascii_lowercase();
    for bad in ["<script", "<foreignobject", "<iframe", "<embed", "<object", "<!doctype", "<!entity", "javascript:", "vbscript:", "data:text/html", "@import"] {
        if t.contains(bad) {
            return false;
        }
    }
    // an event attribute: a separator, "on", letters, optional spaces, "="
    let b = t.as_bytes();
    for i in 0..b.len() {
        if (b[i].is_ascii_whitespace() || b[i] == b'"' || b[i] == b'\'' || b[i] == b'/') && t[i + 1..].starts_with("on") {
            let rest = &t[i + 3..];
            let letters = rest.bytes().take_while(|c| c.is_ascii_lowercase()).count();
            if letters > 0 && rest[letters..].trim_start().starts_with('=') {
                return false;
            }
        }
    }
    // links and url() only to #ids inside the file or an embedded picture
    let inside = |s: &str| {
        let s = s.trim_start_matches(|c: char| c == '"' || c == '\'' || c.is_whitespace());
        s.starts_with('#') || ["data:image/png;base64,", "data:image/jpeg;base64,", "data:image/gif;base64,", "data:image/webp;base64,"].iter().any(|p| s.starts_with(p))
    };
    for key in ["href", "url("] {
        let mut from = 0;
        while let Some(at) = t[from..].find(key) {
            let after = &t[from + at + key.len()..];
            let value = if key == "href" { after.trim_start().strip_prefix('=') } else { Some(after) };
            if let Some(v) = value {
                if !inside(v) {
                    return false;
                }
            }
            from += at + key.len();
        }
    }
    true
}

/// The files one made file is made from, together, at most 3 MB: they go to
/// IONEXA in one request as base64 (×4/3), and Vercel refuses a request
/// body over about 4.5 MB before the route runs (lib/files/file-types.ts
/// FILE_BUCKET says the same). src/lib/iowork/make.ts MAX_SOURCE_BYTES.
pub const MAX_SOURCE_BYTES: u64 = 3 * 1024 * 1024;

/// Writing a file needs no app launcher.
struct NoLauncher;
impl Launcher for NoLauncher {
    fn open(&self, _name: &str) -> Result<(), Refusal> {
        Err(Refusal::NotApproved)
    }
    fn quit(&self, _name: &str) -> Result<(), Refusal> {
        Err(Refusal::NotApproved)
    }
}

impl Agent {
    /// A snapshot for carrying out approved work without holding the agent.
    pub fn worker(&self) -> Worker {
        Worker { roots: self.roots.clone(), log: self.log.clone() }
    }

    pub fn new(roots: Roots, log: Option<ActionLog>) -> Self {
        Self { roots, waiting: Vec::new(), stopped: false, screen: None, restart: None, batch: None, trust: false, log }
    }

    pub fn waiting(&self) -> &[Waiting] {
        &self.waiting
    }
    pub fn is_stopped(&self) -> bool {
        self.stopped
    }

    fn note(&self, id: &str, summary: &str, outcome: &str) {
        if let Some(l) = &self.log {
            let _ = l.write(id, summary, outcome);
        }
    }

    fn output_json(&self, out: Output) -> Value {
        self.worker().output_json(out)
    }

    fn refused(&self, id: &str, summary: &str, r: &Refusal) -> Report {
        let why = refusal_text(r);
        self.note(id, summary, &format!("refused: {why}"));
        Report { id: id.into(), status: "refused", result: json!({ "reason": why }) }
    }

    /// A command from IONEXA. Reading runs now; a change waits for a press.
    pub fn receive(&mut self, cmd: WireCommand) -> Report {
        let summary = if cmd.summary.is_empty() { cmd.kind.clone() } else { cmd.summary.clone() };
        let press = cmd.args.get("press").and_then(Value::as_bool).unwrap_or(false);
        if self.stopped {
            return self.refused(&cmd.id, &summary, &Refusal::NotApproved);
        }
        let parsed = match parse(&cmd, &self.roots) {
            Ok(p) => p,
            Err(Refusal::OutsideAllowed) => {
                // Usual folders not allowed yet: ask, never assume.
                let mut firsts = Vec::new();
                named_firsts(&cmd.kind, &cmd.args, &mut firsts);
                let mut folders: Vec<String> = Vec::new();
                for f in firsts {
                    if self.roots.from_label(&f).is_err() {
                        if let Some(k) = iowork_core::guard::known_folder(&f) {
                            if !folders.iter().any(|x| x == k) {
                                folders.push(k.to_string());
                            }
                        }
                    }
                }
                if folders.is_empty() {
                    return self.refused(&cmd.id, &summary, &Refusal::OutsideAllowed);
                }
                self.note(&cmd.id, &summary, &format!("waiting for access to {}", folders.join(", ")));
                let id = cmd.id.clone();
                let result = json!({ "needsFolders": folders });
                self.waiting.push(Waiting { id: id.clone(), summary, press, pending: Pending::NeedsFolders { cmd, folders } });
                return Report { id, status: "awaiting_approval", result };
            }
            Err(r) => return self.refused(&cmd.id, &summary, &r),
        };
        // Research on its own runs as a list of one (the desktop's run_batch).
        let parsed = match parsed {
            r @ (Parsed::Research { .. } | Parsed::Make { .. } | Parsed::Download { .. } | Parsed::EmailMany { .. }) => Parsed::Batch(vec![r]),
            other => other,
        };
        match parsed {
            Parsed::Research { .. } | Parsed::Make { .. } | Parsed::Download { .. } | Parsed::EmailMany { .. } => unreachable!("wrapped as a list of one just above"),
            Parsed::Batch(steps) => {
                self.note(&cmd.id, &format!("{} steps", steps.len()), "waiting for approval");
                self.waiting.push(Waiting { id: cmd.id.clone(), summary: summary.clone(), press, pending: Pending::Batch(steps) });
                Report { id: cmd.id, status: "awaiting_approval", result: json!({}) }
            }
            Parsed::Screen(task) => {
                self.note(&cmd.id, &format!("screen task: {task}"), "waiting for approval");
                self.waiting.push(Waiting { id: cmd.id.clone(), summary: summary.clone(), press, pending: Pending::Screen(task) });
                Report { id: cmd.id, status: "awaiting_approval", result: json!({}) }
            }
            Parsed::Folders => {
                self.note(&cmd.id, &summary, "done");
                Report { id: cmd.id, status: "done", result: json!({ "folders": self.roots.labels() }) }
            }
            Parsed::Op(op) if !op.changes_something() => match execute_read(&self.roots, &op) {
                Ok(out) => {
                    self.note(&cmd.id, &op.summary(), "done");
                    let result = self.output_json(out);
                    Report { id: cmd.id, status: "done", result }
                }
                Err(r) => self.refused(&cmd.id, &op.summary(), &r),
            },
            Parsed::Op(op) => {
                self.note(&cmd.id, &op.summary(), "waiting for approval");
                self.waiting.push(Waiting { id: cmd.id.clone(), summary: summary.clone(), press, pending: Pending::Op(op) });
                Report { id: cmd.id, status: "awaiting_approval", result: json!({}) }
            }
        }
    }

    /// The person pressed Approve IN THE APP. The only caller is the
    /// desktop app's button handler; nothing from the network reaches it.
    pub fn approve(&mut self, id: &str, launcher: &dyn Launcher) -> Option<Report> {
        match self.begin(id)? {
            Begun::Report(r) => Some(r),
            Begun::Op(job) => Some(self.worker().finish(job, launcher)),
        }
    }

    /// The press, without carrying out the change: the desktop app calls
    /// this under its lock and `Worker::finish` after letting go of it.
    pub fn begin(&mut self, id: &str) -> Option<Begun> {
        let i = self.waiting.iter().position(|w| w.id == id)?;
        // What waits for folders is answered by allow_folders_and_retry, not here.
        if self.waiting[i].needs_folders().is_some() {
            return None;
        }
        let w = self.waiting.remove(i);
        let op = match w.pending {
            Pending::Op(op) => op,
            // Checked before the removal, so never reached.
            Pending::NeedsFolders { .. } => return None,
            Pending::Batch(steps) => {
                // ONE PRESS FOR THE WHOLE LIST: handed to the app's runner
                // (take_batch), which runs the steps in order.
                self.note(&w.id, &format!("{} steps", steps.len()), "approved — running");
                let n = steps.len();
                self.batch = Some((w.id.clone(), steps));
                return Some(Begun::Report(Report { id: w.id, status: "running", result: json!({ "done": 0, "of": n }) }));
            }
            Pending::Screen(task) => {
                // THE ONE PRESS FOR A WHOLE SCREEN TASK: the session is made
                // here and handed to the app's runner through take_screen().
                return Some(Begun::Report(match ScreenSession::by_local_press(&task) {
                    Ok(session) => {
                        self.note(&w.id, &format!("screen task: {task}"), "approved — running");
                        self.screen = Some((w.id.clone(), session));
                        Report { id: w.id, status: "running", result: json!({}) }
                    }
                    Err(r) => self.refused(&w.id, &task, &r),
                }));
            }
        };
        let summary = op.summary();
        if op == Op::Restart {
            // Never at once: handed to the app's 60-second countdown (take_restart).
            self.note(&w.id, &summary, "approved — counting down");
            self.restart = Some(w.id.clone());
            return Some(Begun::Report(Report { id: w.id, status: "running", result: json!({ "countdown": 60 }) }));
        }
        let plan = Plan { id: w.id.clone(), ops: vec![op] };
        Some(match ApprovedPlan::by_local_press(plan) {
            Ok(approved) => Begun::Op(OpJob { id: w.id, summary, approved }),
            Err(r) => Begun::Report(self.refused(&w.id, &summary, &r)),
        })
    }

    /// Stopped from IONEXA: a command still waiting here is dropped with
    /// no report (the server already closed it). True when one was.
    pub fn cancel(&mut self, id: &str) -> bool {
        let before = self.waiting.len();
        self.waiting.retain(|w| w.id != id);
        if self.waiting.len() < before {
            self.note(id, "stopped from IONEXA", "dropped");
            true
        } else {
            false
        }
    }

    /// The person pressed Refuse.
    pub fn refuse(&mut self, id: &str) -> Option<Report> {
        let i = self.waiting.iter().position(|w| w.id == id)?;
        let w = self.waiting.remove(i);
        self.note(&w.id, &w.summary, "refused by the person");
        Some(Report { id: w.id, status: "refused", result: json!({ "reason": "refused by the person" }) })
    }

    /// "Stop everything": every waiting change is refused, and new commands
    /// are refused until `resume`.
    pub fn stop_all(&mut self) -> Vec<Report> {
        self.stopped = true;
        let ids: Vec<String> = self.waiting.iter().map(|w| w.id.clone()).collect();
        ids.iter().filter_map(|id| self.refuse(id)).collect()
    }

    /// «Επίτρεψε και συνέχισε»: the person allows the folders it asked for
    /// (real paths the app found: ~/Documents…), and the command is read
    /// again. Returns its new report (normally awaiting approval, which the
    /// same press then approves).
    pub fn allow_folders_and_retry(&mut self, id: &str, folders: &[std::path::PathBuf]) -> Option<Report> {
        let i = self.waiting.iter().position(|w| w.id == id && w.needs_folders().is_some())?;
        // A folder that cannot be allowed (missing, or itself denied) ends
        // the command with that reason: retrying without it would only ask
        // for the same folder again, for ever (2026-12-07 review).
        let mut refusal = None;
        for f in folders {
            if let Err(r) = self.roots.allow(f) {
                refusal.get_or_insert(r);
            }
        }
        let w = self.waiting.remove(i);
        if let Some(r) = refusal {
            return Some(self.refused(&w.id, &w.summary, &r));
        }
        match w.pending {
            Pending::NeedsFolders { cmd, .. } => Some(self.receive(cmd)),
            _ => None,
        }
    }

    /// The batch just approved, for the app's runner.
    pub fn take_batch(&mut self) -> Option<(String, Vec<Parsed>)> {
        self.batch.take()
    }

    /// One step of an approved batch (Worker::run_batch_op, on this agent).
    pub fn run_batch_op(&self, batch_id: &str, op: Op, launcher: &dyn Launcher) -> Result<Value, String> {
        self.worker().run_batch_op(batch_id, op, launcher)
    }

    pub fn folders_json(&self) -> Value {
        json!({ "folders": self.roots.labels() })
    }

    /// A progress or final report for a batch.
    pub fn batch_report(&self, id: &str, status: &'static str, steps: &[Value], of: usize) -> Report {
        if status != "running" {
            self.note(id, &format!("{of} steps"), &format!("{status} after {} steps", steps.len()));
        }
        let mut result = json!({ "done": steps.len(), "of": of, "steps": steps });
        fit(&mut result, REPORT_BUDGET);
        Report { id: id.into(), status, result }
    }

    /// The desktop app's own switch — the only way trust is set.
    pub fn set_trust(&mut self, on: bool) {
        self.trust = on;
    }
    pub fn trust(&self) -> bool {
        self.trust
    }
    /// Run without a press here? Only with trust on, and never for what
    /// Undo cannot take back (uninstall, restart).
    pub fn auto_approves(&self, id: &str) -> bool {
        // Never a command waiting for folders: allowing a folder is the person's own press.
        // Nor one asked from this window: here is where it is said yes to.
        self.trust && !self.stopped && self.waiting.iter().any(|w| w.id == id && !w.press && !w.is_irreversible() && w.needs_folders().is_none())
    }

    /// The restart just approved, for the app's countdown.
    pub fn take_restart(&mut self) -> Option<String> {
        self.restart.take()
    }

    /// How a restart countdown ended.
    pub fn restart_ended(&self, id: &str, restarted: bool) -> Report {
        let (status, say) = if restarted { ("done", "restarting now") } else { ("refused", "restart cancelled") };
        self.note(id, "restart the computer", say);
        Report { id: id.into(), status, result: json!({ "say": say }) }
    }

    /// The screen task just approved, for the app's runner to carry out.
    pub fn take_screen(&mut self) -> Option<(String, ScreenSession)> {
        self.screen.take()
    }

    /// How a screen task ended, written down like every other command.
    pub fn screen_ended(&self, id: &str, task: &str, status: &'static str, say: &str, steps: u32) -> Report {
        self.note(id, &format!("screen task: {task}"), &format!("{status} after {steps} steps: {say}"));
        Report { id: id.into(), status, result: json!({ "say": say, "steps": steps }) }
    }

    pub fn resume(&mut self) {
        self.stopped = false;
    }
}
