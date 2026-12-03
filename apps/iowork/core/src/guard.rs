//! RULE 1 — ONLY THE FOLDERS THE PERSON ALLOWED. A folder is added from the
//! app's own folder picker (never a typed path, plan §2), stored here in its
//! real form, and every path any operation names is resolved again, on
//! every operation: `canonicalize` follows `..` and every symlink and
//! junction to where the path REALLY is, and that real place must sit inside
//! an allowed folder. Rule 4's denylist is checked on the same real path.

use crate::denylist;
use std::path::{Component, Path, PathBuf};

/// Why an operation was refused. Shown to the person; never a silent skip.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    /// The path, once resolved, is outside every allowed folder.
    OutsideAllowed,
    /// The path is on the permanent denylist (the entry that matched).
    Denied(&'static str),
    /// A new name that is not one plain name ("..", "a/b", empty).
    BadName,
    /// The path does not exist, or its folder does not.
    Missing,
    /// What the operation needs already exists (it never overwrites).
    Exists,
    /// A change asked for without an approved plan.
    NotApproved,
    /// The app's own undo store, which no operation may touch.
    UndoStore,
    /// Too large to read or write in one go.
    TooLarge,
    /// The operating system refused.
    Io(String),
}

/// The folder every allowed folder keeps its undo copies in (rule 3).
pub const UNDO_DIR: &str = ".iowork-undo";

#[derive(Debug, Default, Clone)]
pub struct Roots {
    roots: Vec<PathBuf>,
}

/// `inner` lies inside `outer` (or is it). Component by component, so
/// `/home/a-b` is not inside `/home/a`; without letter case on Windows,
/// where `C:\Users\X` and `c:\users\x` are the same folder.
pub fn within(inner: &Path, outer: &Path) -> bool {
    #[cfg(windows)]
    {
        let a: Vec<String> = inner.components().map(|c| c.as_os_str().to_string_lossy().to_lowercase()).collect();
        let b: Vec<String> = outer.components().map(|c| c.as_os_str().to_string_lossy().to_lowercase()).collect();
        return a.len() >= b.len() && a[..b.len()] == b[..];
    }
    #[cfg(not(windows))]
    {
        inner.starts_with(outer)
    }
}

impl Roots {
    pub fn new() -> Self {
        Self::default()
    }

    /// Add a folder the person picked. Refused when it is itself denied
    /// (allowing `~/.ssh` is not possible) or does not exist.
    pub fn allow(&mut self, folder: &Path) -> Result<PathBuf, Refusal> {
        let real = folder.canonicalize().map_err(|_| Refusal::Missing)?;
        if !real.is_dir() {
            return Err(Refusal::Missing);
        }
        if let Some(d) = denylist::denied(&real) {
            return Err(Refusal::Denied(d));
        }
        if !self.roots.iter().any(|r| r == &real) {
            self.roots.push(real.clone());
        }
        Ok(real)
    }

    pub fn remove(&mut self, folder: &Path) {
        self.roots.retain(|r| r != folder);
    }

    pub fn list(&self) -> &[PathBuf] {
        &self.roots
    }

    /// The allowed folder a resolved path lies in.
    pub fn root_of(&self, real: &Path) -> Option<&PathBuf> {
        self.roots.iter().find(|r| within(real, r))
    }

    fn check(&self, real: PathBuf) -> Result<PathBuf, Refusal> {
        let root = self.root_of(&real).ok_or(Refusal::OutsideAllowed)?;
        // The undo store is the app's, not the person's: no operation lists,
        // reads, moves or deletes inside it except undo itself.
        if real.strip_prefix(root).ok().and_then(|rest| rest.components().next()).map(|c| c.as_os_str() == UNDO_DIR).unwrap_or(false) {
            return Err(Refusal::UndoStore);
        }
        if let Some(d) = denylist::denied(&real) {
            return Err(Refusal::Denied(d));
        }
        Ok(real)
    }

    /// A path that must exist: resolved to where it really is, then checked.
    pub fn existing(&self, path: &Path) -> Result<PathBuf, Refusal> {
        let real = path.canonicalize().map_err(|_| Refusal::Missing)?;
        self.check(real)
    }

    /// A path that must NOT exist yet (a new folder, a copy's destination):
    /// its folder is resolved, and its last part must be one plain name.
    pub fn new_path(&self, path: &Path) -> Result<PathBuf, Refusal> {
        let name = path.file_name().ok_or(Refusal::BadName)?;
        plain_name(&name.to_string_lossy())?;
        let parent = path.parent().ok_or(Refusal::BadName)?;
        let real_parent = parent.canonicalize().map_err(|_| Refusal::Missing)?;
        let real = real_parent.join(name);
        if real.symlink_metadata().is_ok() {
            return Err(Refusal::Exists);
        }
        self.check(real)
    }
}

/// One plain file or folder name: not empty, not `.` or `..`, no separator.
pub fn plain_name(name: &str) -> Result<(), Refusal> {
    let p = Path::new(name);
    let mut comps = p.components();
    match (comps.next(), comps.next()) {
        (Some(Component::Normal(_)), None) if !name.contains('/') && !name.contains('\\') && !name.contains('\0') => Ok(()),
        _ => Err(Refusal::BadName),
    }
}
