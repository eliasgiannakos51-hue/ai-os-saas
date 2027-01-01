//! RULES 2 AND 3 — NAMED OPERATIONS ONLY, AND EVERY CHANGE CAN BE TAKEN BACK.
//!
//! There is no "run this command" here and there never will be (plan §9,
//! rule 6): IONEXA can only ask for one of the `Op`s below. Reading ops run
//! at once. Every op that changes anything needs an `ApprovedPlan`, and the
//! only way to make one is `ApprovedPlan::by_local_press` — called by the
//! desktop app's own Approve button, never by the command channel, which
//! can only hand over a `Plan`. Nothing here is deserialisable, so no
//! message from the network can become an approval.
//!
//! Nothing is ever deleted: "delete" is `Trash`, which moves the item into
//! `<allowed folder>/.iowork-undo/<plan id>/`, and `undo` puts it back byte
//! for byte. Nothing is overwritten: a destination that exists is refused.

use crate::apps::{may_open, may_quit, Launcher, SystemLauncher};
use crate::guard::{plain_name, Refusal, Roots, UNDO_DIR};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const MAX_READ: u64 = 1_000_000;
/// A file IOWork writes: 50 MB — a download's limit (the agent crate's
/// download.rs, MAX_DOWNLOAD), and above IONEXA's MAX_MADE_BYTES
/// (src/lib/iowork/make.ts). Was 1 MB, which would have refused a made
/// PowerPoint or PDF over it after it had been paid for (2026-12-18 review).
pub const MAX_WRITE: usize = 50 * 1024 * 1024;
pub const MAX_RESULTS: usize = 200;
const MAX_DEPTH: usize = 12;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Op {
    List { path: PathBuf },
    Read { path: PathBuf },
    Search { query: String },
    CreateDir { path: PathBuf },
    WriteFile { path: PathBuf, contents: Vec<u8> },
    Copy { from: PathBuf, to: PathBuf },
    Move { from: PathBuf, to: PathBuf },
    Rename { path: PathBuf, new_name: String },
    /// Many files in one folder renamed by one rule (rename.rs), each
    /// recorded for undo. 2026-12-18, «Μαζική μετονομασία».
    RenameMany { folder: PathBuf, rule: crate::rename::RenameRule },
    Trash { path: PathBuf },
    /// Put back everything an earlier plan changed.
    Undo { plan_id: String },
    /// §9: an installed app, by name.
    OpenApp { name: String },
    /// §9: a polite close, never a kill, never a system process.
    QuitApp { name: String },
    /// §9: volume or dark mode (system.rs).
    Setting { setting: crate::system::Setting },
    /// §9: one of system::SETTINGS_PAGES, opened for the person.
    OpenSettings { page: String },
    /// §9: from the official catalogue only.
    Install { package: String },
    /// §9: never a part of the system.
    Uninstall { package: String },
    /// §9 «άνοιγμα φακέλων»: show an allowed folder in Finder / Explorer.
    OpenFolder { path: PathBuf },
    /// A web page in the computer's own browser (2026-12-11, «να κάνει τα
    /// πάντα στον υπολογιστή»). https:// only, checked by system::web_page.
    OpenUrl { url: String },
    /// An email WRITTEN, never sent (2026-12-18, the owner's list «Email και
    /// επικοινωνία»: «να γράφει / να απαντά / να στέλνει με άδεια»). Opens
    /// the computer's own mail app (Mail, Outlook) with the recipients,
    /// subject and text filled in; the person reads it and presses Send.
    /// Built by system::mail_link, which checks every address.
    Email { to: Vec<String>, subject: String, body: String },
    /// §9 «στιγμιότυπα»: the main screen, saved as a new PNG inside an
    /// allowed folder (never overwriting, undo puts it away).
    Screenshot { folder: PathBuf },
    /// §9: after the app's 60-second countdown, never at once. execute()
    /// refuses it; the desktop app runs the countdown and then restarts.
    Restart,
}

impl Op {
    /// True for every op that changes the disk. Those need approval.
    pub fn changes_something(&self) -> bool {
        !matches!(self, Op::List { .. } | Op::Read { .. } | Op::Search { .. })
    }

    /// True when Undo cannot take it back: the app asks twice for these.
    /// An uninstall (a Mac one goes to the Trash, a Windows one does not —
    /// asked twice everywhere, the stricter side) and a restart.
    pub fn irreversible(&self) -> bool {
        matches!(self, Op::Uninstall { .. } | Op::Restart)
    }

    /// One line for the approval screen and the action log.
    pub fn summary(&self) -> String {
        match self {
            Op::List { path } => format!("list {}", path.display()),
            Op::Read { path } => format!("read {}", path.display()),
            Op::Search { query } => format!("search {query:?}"),
            Op::CreateDir { path } => format!("create folder {}", path.display()),
            Op::WriteFile { path, contents } => format!("create file {} ({} bytes)", path.display(), contents.len()),
            Op::Copy { from, to } => format!("copy {} -> {}", from.display(), to.display()),
            Op::Move { from, to } => format!("move {} -> {}", from.display(), to.display()),
            Op::Rename { path, new_name } => format!("rename {} -> {new_name}", path.display()),
            Op::RenameMany { folder, rule } => format!("rename the files «{}» in {} to «{}»", rule.matching, folder.display(), rule.template),
            Op::Trash { path } => format!("move to trash {}", path.display()),
            Op::Undo { plan_id } => format!("undo {plan_id}"),
            Op::OpenApp { name } => format!("open app {name}"),
            Op::QuitApp { name } => format!("close app {name}"),
            Op::Setting { setting: crate::system::Setting::Volume(v) } => format!("set the volume to {v}%"),
            Op::Setting { setting: crate::system::Setting::DarkMode(on) } => format!("turn dark mode {}", if *on { "on" } else { "off" }),
            Op::OpenSettings { page } => format!("open the {page} settings"),
            Op::Install { package } => format!("install {package} from the official catalogue"),
            Op::Uninstall { package } => format!("uninstall {package}"),
            Op::OpenFolder { path } => format!("open the folder {}", path.display()),
            Op::OpenUrl { url } => format!("open the page {url}"),
            Op::Email { to, subject, .. } => format!("write an email to {} — «{subject}» (you press Send)", to.join(", ")),
            Op::Screenshot { folder } => format!("save a screenshot in {}", folder.display()),
            Op::Restart => "restart the computer (after a 60-second countdown)".into(),
        }
    }
}

/// What IONEXA asked for. It cannot run anything that changes the disk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub id: String,
    pub ops: Vec<Op>,
}

impl Plan {
    pub fn needs_approval(&self) -> bool {
        self.ops.iter().any(Op::changes_something)
    }
}

/// A plan the person approved on THIS computer. No Clone, no Default, no
/// way in but `by_local_press`, and it is consumed by `execute`: one press,
/// one run.
#[derive(Debug)]
pub struct ApprovedPlan {
    plan: Plan,
}

impl ApprovedPlan {
    /// Called only from the desktop app's own Approve button handler.
    pub fn by_local_press(plan: Plan) -> Result<Self, Refusal> {
        valid_plan_id(&plan.id)?;
        Ok(Self { plan })
    }
    pub fn plan(&self) -> &Plan {
        &self.plan
    }
}

fn valid_plan_id(id: &str) -> Result<(), Refusal> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(Refusal::BadName);
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Output {
    Entries(Vec<String>),
    Text(String),
    Found(Vec<PathBuf>),
    Done,
}

fn io(e: std::io::Error) -> Refusal {
    Refusal::Io(e.to_string())
}

/// A reading op. Anything that changes the disk is refused here.
pub fn execute_read(roots: &Roots, op: &Op) -> Result<Output, Refusal> {
    match op {
        Op::List { path } => {
            let real = roots.existing(path)?;
            let mut names = Vec::new();
            for e in fs::read_dir(&real).map_err(io)? {
                let e = e.map_err(io)?;
                let p = e.path();
                if e.file_name() == UNDO_DIR || crate::denylist::denied(&p).is_some() {
                    continue;
                }
                names.push(e.file_name().to_string_lossy().into_owned());
            }
            names.sort();
            Ok(Output::Entries(names))
        }
        Op::Read { path } => {
            let real = roots.existing(path)?;
            let meta = fs::metadata(&real).map_err(io)?;
            if !meta.is_file() {
                return Err(Refusal::Missing);
            }
            if meta.len() > MAX_READ {
                return Err(Refusal::TooLarge);
            }
            let bytes = fs::read(&real).map_err(io)?;
            Ok(Output::Text(String::from_utf8_lossy(&bytes).into_owned()))
        }
        Op::Search { query } => Ok(Output::Found(search(roots, query))),
        _ => Err(Refusal::NotApproved),
    }
}

/// Names containing `query` (letter case ignored) under every allowed
/// folder. Symlinks are never followed, denied paths and the undo store
/// never appear, and the walk stops at MAX_RESULTS.
pub fn search(roots: &Roots, query: &str) -> Vec<PathBuf> {
    let q = query.trim().to_lowercase();
    let mut found = Vec::new();
    if q.is_empty() {
        return found;
    }
    for root in roots.list() {
        walk(root, 0, &q, &mut found);
        if found.len() >= MAX_RESULTS {
            break;
        }
    }
    found.truncate(MAX_RESULTS);
    found
}

fn walk(dir: &Path, depth: usize, q: &str, found: &mut Vec<PathBuf>) {
    if depth > MAX_DEPTH || found.len() >= MAX_RESULTS {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if e.file_name() == UNDO_DIR || crate::denylist::denied(&p).is_some() {
            continue;
        }
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        if e.file_name().to_string_lossy().to_lowercase().contains(q) {
            found.push(p.clone());
            if found.len() >= MAX_RESULTS {
                return;
            }
        }
        if ft.is_dir() {
            walk(&p, depth + 1, q, found);
        }
    }
}

/// How many files one allowed folder holds, folders inside it included, for the window's list;
/// past `most` it stops counting and says `most`. The same walk as search(): nothing denied,
/// no link followed.
pub fn count_files(root: &Path, most: usize) -> usize {
    let mut found = Vec::new();
    list_files(root, 0, most, &mut found);
    found.len()
}

/// The names in every allowed folder, nearest first, at most `most` in all and shared out
/// between the folders — what goes with the person's words when they ask from this window
/// (client::ask). Names only, never contents; nothing denied is among them.
pub fn names(roots: &Roots, most: usize) -> Vec<PathBuf> {
    let share = most / roots.list().len().max(1);
    roots.list().iter().flat_map(|r| {
        let mut found = Vec::new();
        list_files(r, 0, share.max(1), &mut found);
        found
    }).take(most).collect()
}

fn list_files(dir: &Path, depth: usize, most: usize, found: &mut Vec<PathBuf>) {
    if depth > MAX_DEPTH || found.len() >= most {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut inside = Vec::new();
    for e in rd.flatten() {
        let p = e.path();
        let name = e.file_name();
        if name == UNDO_DIR || name.to_string_lossy().starts_with('.') || crate::denylist::denied(&p).is_some() {
            continue;
        }
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() {
            inside.push(p);
        } else if ft.is_file() {
            found.push(p);
            if found.len() >= most {
                return;
            }
        }
    }
    for d in inside {
        list_files(&d, depth + 1, most, found);
    }
}

/// One line of the undo manifest: how to put one change back.
#[derive(Debug, Clone, PartialEq, Eq)]
enum UndoStep {
    /// Move `stored` back to `original` (trash).
    Restore { stored: PathBuf, original: PathBuf },
    /// Move `now` back to `was` (move, rename).
    MoveBack { now: PathBuf, was: PathBuf },
    /// Something this plan created: put it away into the store (copy, new
    /// file, new folder). Even undo does not delete.
    PutAway { created: PathBuf },
}

fn undo_dir(root: &Path, plan_id: &str) -> PathBuf {
    root.join(UNDO_DIR).join(plan_id)
}

fn manifest_line(step: &UndoStep) -> String {
    let enc = |p: &Path| p.to_string_lossy().replace('\\', "\\\\").replace('\t', "\\t").replace('\n', "\\n");
    match step {
        UndoStep::Restore { stored, original } => format!("restore\t{}\t{}\n", enc(stored), enc(original)),
        UndoStep::MoveBack { now, was } => format!("moveback\t{}\t{}\n", enc(now), enc(was)),
        UndoStep::PutAway { created } => format!("putaway\t{}\t\n", enc(created)),
    }
}

fn parse_manifest(text: &str) -> Vec<UndoStep> {
    fn dec(s: &str) -> PathBuf {
        let mut out = String::new();
        let mut it = s.chars();
        while let Some(c) = it.next() {
            if c == '\\' {
                match it.next() {
                    Some('t') => out.push('\t'),
                    Some('n') => out.push('\n'),
                    Some(o) => out.push(o),
                    None => {}
                }
            } else {
                out.push(c);
            }
        }
        PathBuf::from(out)
    }
    text.lines()
        .filter_map(|l| {
            let mut f = l.split('\t');
            match (f.next()?, f.next()?, f.next().unwrap_or("")) {
                ("restore", a, b) => Some(UndoStep::Restore { stored: dec(a), original: dec(b) }),
                ("moveback", a, b) => Some(UndoStep::MoveBack { now: dec(a), was: dec(b) }),
                ("putaway", a, _) => Some(UndoStep::PutAway { created: dec(a) }),
                _ => None,
            }
        })
        .collect()
}

fn record(root: &Path, plan_id: &str, step: &UndoStep) -> Result<(), Refusal> {
    let dir = undo_dir(root, plan_id);
    fs::create_dir_all(&dir).map_err(io)?;
    let mut f = fs::OpenOptions::new().create(true).append(true).open(dir.join("manifest")).map_err(io)?;
    f.write_all(manifest_line(step).as_bytes()).map_err(io)
}

fn next_slot(root: &Path, plan_id: &str) -> Result<PathBuf, Refusal> {
    let dir = undo_dir(root, plan_id);
    fs::create_dir_all(&dir).map_err(io)?;
    for n in 0..100_000u32 {
        let p = dir.join(format!("item-{n}"));
        if p.symlink_metadata().is_err() {
            return Ok(p);
        }
    }
    Err(Refusal::Io("undo store full".into()))
}

/// A new path that never overwrites: the name asked for, or when it is
/// taken «name (2).txt», «(3)»… (2026-12-14: a file already at the place a
/// move or copy was going to turned the step orange; the agent's save_text
/// has always done this). Every other refusal stays as it was.
/// Kinds of file the closing message may open in their own app: text,
/// pictures, office documents, PDFs. Not a script, app, installer or link.
pub fn is_document(p: &Path) -> bool {
    const DOCS: &[&str] = &["txt", "md", "rtf", "csv", "json", "pdf", "png", "svg", "jpg", "jpeg", "gif", "heic", "webp", "docx", "doc", "xlsx", "xls", "pptx", "ppt", "pages", "numbers", "key", "odt", "ods", "odp", "epub", "mp3", "m4a", "wav", "mp4", "mov", "webm"];
    p.extension().and_then(|e| e.to_str()).map(|e| DOCS.contains(&e.to_ascii_lowercase().as_str())).unwrap_or(false)
}

fn free_new_path(roots: &crate::guard::Roots, path: &Path) -> Result<PathBuf, Refusal> {
    match roots.new_path(path) {
        Err(Refusal::Exists) => {
            let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let ext = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
            for n in 2..=100 {
                match roots.new_path(&path.with_file_name(format!("{stem} ({n}){ext}"))) {
                    Err(Refusal::Exists) => continue,
                    other => return other,
                }
            }
            Err(Refusal::Exists)
        }
        other => other,
    }
}

fn copy_tree(from: &Path, to: &Path) -> Result<(), Refusal> {
    let meta = fs::symlink_metadata(from).map_err(io)?;
    if meta.file_type().is_symlink() {
        return Ok(()); // never followed, never copied
    }
    if meta.is_dir() {
        fs::create_dir(to).map_err(io)?;
        for e in fs::read_dir(from).map_err(io)?.flatten() {
            let p = e.path();
            if crate::denylist::denied(&p).is_some() || e.file_name() == UNDO_DIR {
                continue;
            }
            copy_tree(&p, &to.join(e.file_name()))?;
        }
        Ok(())
    } else {
        fs::copy(from, to).map(|_| ()).map_err(io)
    }
}

fn root_for(roots: &Roots, real: &Path) -> Result<PathBuf, Refusal> {
    roots.root_of(real).cloned().ok_or(Refusal::OutsideAllowed)
}

fn run_one(roots: &Roots, plan_id: &str, op: &Op, launcher: &dyn Launcher) -> Result<Output, Refusal> {
    match op {
        Op::Undo { plan_id: target } => undo(roots, target).map(|_| Output::Done),
        Op::OpenApp { name } => launcher.open(&may_open(name)?).map(|_| Output::Done),
        Op::QuitApp { name } => launcher.quit(&may_quit(name)?).map(|_| Output::Done),
        Op::Setting { setting } => {
            if let crate::system::Setting::Volume(v) = setting {
                if *v > 100 {
                    return Err(Refusal::TooLarge);
                }
            }
            launcher.set(setting).map(|_| Output::Done)
        }
        Op::OpenSettings { page } => launcher.open_settings(crate::system::setting_page(page)?).map(|_| Output::Done),
        Op::Install { package } => launcher.install(&crate::system::package_id(package)?).map(|_| Output::Done),
        Op::Uninstall { package } => launcher.uninstall(&crate::system::may_uninstall(package)?).map(|_| Output::Done),
        Op::OpenUrl { url } => launcher.open_url(&crate::system::web_page(url)?).map(|_| Output::Done),
        Op::Email { to, subject, body } => launcher.open_url(&crate::system::mail_link(to, subject, body)?).map(|_| Output::Done),
        Op::OpenFolder { path } => {
            let real = roots.existing(path)?;
            // A folder, or a DOCUMENT the work made (2026-12-16: «σε πάει
            // στον υπολογιστή να δεις τη δουλειά» — the closing message's
            // «Άνοιξε «σύγκριση.txt»»). Never a program: anything that is
            // not on the document list stays closed, so no file can be RUN
            // by being «opened».
            if !real.is_dir() && !(real.is_file() && is_document(&real)) {
                return Err(Refusal::Missing);
            }
            launcher.open_folder(&real).map(|_| Output::Done)
        }
        Op::Screenshot { folder } => {
            let dir = roots.existing(folder)?;
            if !dir.is_dir() {
                return Err(Refusal::Missing);
            }
            let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            let real = roots.new_path(&dir.join(format!("Screenshot {secs}.png")))?;
            let png = launcher.screenshot_png()?;
            if png.len() > 50_000_000 {
                return Err(Refusal::TooLarge);
            }
            let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&real).map_err(|_| Refusal::Exists)?;
            f.write_all(&png).map_err(io)?;
            record(&root_for(roots, &real)?, plan_id, &UndoStep::PutAway { created: real.clone() })?;
            Ok(Output::Found(vec![real]))
        }
        // Only through the desktop app's countdown.
        Op::Restart => Err(Refusal::NotApproved),
        Op::List { .. } | Op::Read { .. } | Op::Search { .. } => execute_read(roots, op),
        Op::CreateDir { path } => {
            // A folder that is already there is what was asked for
            // (2026-12-14: a second run of the same paragraph turned six
            // «create folder» steps orange). Nothing is created or recorded.
            let real = match roots.new_path(path) {
                Err(Refusal::Exists) if roots.existing(path).map(|p| p.is_dir()).unwrap_or(false) => return Ok(Output::Done),
                other => other?,
            };
            fs::create_dir(&real).map_err(io)?;
            record(&root_for(roots, &real)?, plan_id, &UndoStep::PutAway { created: real })?;
            Ok(Output::Done)
        }
        Op::WriteFile { path, contents } => {
            if contents.len() > MAX_WRITE {
                return Err(Refusal::TooLarge);
            }
            let real = free_new_path(roots, path)?;
            // create_new: if something appeared since the check, refuse.
            let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&real).map_err(|_| Refusal::Exists)?;
            f.write_all(contents).map_err(io)?;
            record(&root_for(roots, &real)?, plan_id, &UndoStep::PutAway { created: real })?;
            Ok(Output::Done)
        }
        Op::Copy { from, to } => {
            let src = roots.existing(from)?;
            let dst = free_new_path(roots, to)?;
            if crate::guard::within(&dst, &src) {
                return Err(Refusal::BadName); // a folder into itself
            }
            copy_tree(&src, &dst)?;
            record(&root_for(roots, &dst)?, plan_id, &UndoStep::PutAway { created: dst })?;
            Ok(Output::Done)
        }
        Op::Move { from, to } => {
            let src = roots.existing(from)?;
            let dst = free_new_path(roots, to)?;
            if crate::guard::within(&dst, &src) {
                return Err(Refusal::BadName);
            }
            fs::rename(&src, &dst).map_err(io)?;
            record(&root_for(roots, &dst)?, plan_id, &UndoStep::MoveBack { now: dst, was: src })?;
            Ok(Output::Done)
        }
        Op::RenameMany { folder, rule } => {
            let dir = roots.existing(folder)?;
            if !dir.is_dir() {
                return Err(Refusal::Missing);
            }
            let moves = crate::rename::plan_renames(&dir, rule, |p| roots.existing(p).is_ok())?;
            let root = root_for(roots, &dir)?;
            // Two steps, so a file may take a name another one is leaving
            // («2.jpg»→«1.jpg» while «1.jpg»→«0.jpg»): first each to a name
            // of its own, then to its new name. Undo walks it back newest first.
            let mut parked = Vec::with_capacity(moves.len());
            for (i, (from, to)) in moves.iter().enumerate() {
                let tmp = dir.join(format!(".iowork-renaming-{plan_id}-{i}"));
                fs::rename(from, &tmp).map_err(io)?;
                record(&root, plan_id, &UndoStep::MoveBack { now: tmp.clone(), was: from.clone() })?;
                parked.push((tmp, to.clone()));
            }
            let mut said = Vec::with_capacity(moves.len());
            for ((tmp, to), (from, _)) in parked.iter().zip(moves.iter()) {
                fs::rename(tmp, to).map_err(io)?;
                record(&root, plan_id, &UndoStep::MoveBack { now: to.clone(), was: tmp.clone() })?;
                let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                said.push(format!("{} → {}", name(from), name(to)));
            }
            Ok(Output::Entries(said))
        }
        Op::Rename { path, new_name } => {
            plain_name(new_name)?;
            let src = roots.existing(path)?;
            let parent = src.parent().ok_or(Refusal::BadName)?;
            let dst = free_new_path(roots, &parent.join(new_name))?;
            fs::rename(&src, &dst).map_err(io)?;
            record(&root_for(roots, &dst)?, plan_id, &UndoStep::MoveBack { now: dst, was: src })?;
            Ok(Output::Done)
        }
        Op::Trash { path } => {
            let src = roots.existing(path)?;
            let root = root_for(roots, &src)?;
            if src == root {
                return Err(Refusal::BadName); // the allowed folder itself
            }
            let slot = next_slot(&root, plan_id)?;
            fs::rename(&src, &slot).map_err(io)?;
            record(&root, plan_id, &UndoStep::Restore { stored: slot, original: src })?;
            Ok(Output::Done)
        }
    }
}

/// Run an approved plan, op by op. A refused op is reported and the rest
/// still run — each is checked on its own; none can widen another.
pub fn execute(roots: &Roots, approved: ApprovedPlan) -> Vec<Result<Output, Refusal>> {
    execute_with(roots, approved, &SystemLauncher)
}

/// The same, with the thing that opens apps passed in (tests record it).
pub fn execute_with(roots: &Roots, approved: ApprovedPlan, launcher: &dyn Launcher) -> Vec<Result<Output, Refusal>> {
    let plan = approved.plan;
    plan.ops.iter().map(|op| run_one(roots, &plan.id, op, launcher)).collect()
}

/// Take back everything plan `plan_id` changed, newest first, in every
/// allowed folder. Returns how many changes were put back.
pub fn undo(roots: &Roots, plan_id: &str) -> Result<usize, Refusal> {
    valid_plan_id(plan_id)?;
    let mut done = 0;
    for root in roots.list() {
        let dir = undo_dir(root, plan_id);
        let Ok(text) = fs::read_to_string(dir.join("manifest")) else { continue };
        for step in parse_manifest(&text).into_iter().rev() {
            match step {
                UndoStep::Restore { stored, original } => {
                    if original.symlink_metadata().is_ok() {
                        return Err(Refusal::Exists);
                    }
                    fs::rename(&stored, &original).map_err(io)?;
                }
                UndoStep::MoveBack { now, was } => {
                    if was.symlink_metadata().is_ok() {
                        return Err(Refusal::Exists);
                    }
                    fs::rename(&now, &was).map_err(io)?;
                }
                UndoStep::PutAway { created } => {
                    let slot = next_slot(root, &format!("{plan_id}-undone"))?;
                    fs::rename(&created, &slot).map_err(io)?;
                }
            }
            done += 1;
        }
        fs::rename(dir.join("manifest"), dir.join("manifest.undone")).map_err(io)?;
    }
    Ok(done)
}
