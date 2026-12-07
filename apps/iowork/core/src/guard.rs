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

/// The usual folders under their names in the languages IONEXA speaks: the
/// name on disk (English on macOS and Windows) and the names people use.
const FOLDER_NAMES: &[&[&str]] = &[
    &["Documents", "Έγγραφα", "Εγγραφα", "Documentos", "Dokumente", "Documenti", "ドキュメント", "文档", "المستندات"],
    &["Pictures", "Εικόνες", "Εικονες", "Imágenes", "Imagens", "Images", "Bilder", "Immagini", "ピクチャ", "图片", "الصور"],
    &["Downloads", "Λήψεις", "Ληψεις", "Descargas", "Téléchargements", "Download", "ダウンロード", "下载", "التنزيلات"],
    &["Desktop", "Επιφάνεια εργασίας", "Επιφάνεια Εργασίας", "Escritorio", "Área de Trabalho", "Bureau", "Schreibtisch", "デスクトップ", "桌面", "سطح المكتب"],
    &["Music", "Μουσική", "Μουσικη", "Música", "Musique", "Musik", "Musica", "ミュージック", "音乐", "الموسيقى"],
    &["Videos", "Movies", "Βίντεο", "Ταινίες", "Vídeos", "Vidéos", "Video", "Filme", "ビデオ", "视频", "مقاطع الفيديو"],
];

/// The folder's name on disk (the first of its group) when `name` is one of
/// the usual folders by any of its names: «Έγγραφα» → "Documents".
pub fn known_folder(name: &str) -> Option<&'static str> {
    let f = name.trim().to_lowercase();
    FOLDER_NAMES.iter().find(|g| g.iter().any(|n| n.to_lowercase() == f)).map(|g| g[0])
}

/// Where a usual folder lives for this person: ~/Documents, ~/Pictures…;
/// on a Mac videos are ~/Movies; on Windows a folder OneDrive moved is
/// found there. None when it does not exist.
pub fn known_folder_path(home: &Path, canonical: &str) -> Option<PathBuf> {
    let mut names = vec![canonical.to_string()];
    if canonical == "Videos" {
        names.push("Movies".into());
    }
    for n in &names {
        for p in [home.join(n), home.join("OneDrive").join(n)] {
            if p.is_dir() {
                return Some(p);
            }
        }
    }
    None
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
        let real = folder.canonicalize().map_err(not_found_or_not_let_in)?;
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

    /// The name each allowed folder is known by outside this computer: its
    /// own folder name, with " (2)", " (3)" for repeats. IONEXA never sees a
    /// full path (plan §4); it names `Documents/report.pdf`, and this file
    /// turns that back into a real path.
    pub fn labels(&self) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for r in &self.roots {
            let base = r.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| r.to_string_lossy().into_owned());
            let mut label = base.clone();
            let mut n = 2;
            while out.contains(&label) {
                label = format!("{base} ({n})");
                n += 1;
            }
            out.push(label);
        }
        out
    }

    /// A real path → `"<label>/<relative>"`, the only form that leaves this
    /// computer (plan §4). None for anything outside the allowed folders.
    pub fn to_label(&self, real: &Path) -> Option<String> {
        let labels = self.labels();
        for (i, r) in self.roots.iter().enumerate() {
            if let Ok(rest) = real.strip_prefix(r) {
                let mut out = labels[i].clone();
                for c in rest.components() {
                    out.push('/');
                    out.push_str(&c.as_os_str().to_string_lossy());
                }
                return Some(out);
            }
        }
        None
    }

    /// The label a path's first part names: exactly, then without letter
    /// case, then by the folder's other name («Έγγραφα» is ~/Documents on a
    /// Greek Mac or PC: the screen shows one name, the disk holds the other,
    /// and the model writes whichever the person said — found 2026-12-05,
    /// before the first real paragraph ran).
    fn label_for(&self, first: &str) -> Option<usize> {
        let labels = self.labels();
        if let Some(i) = labels.iter().position(|l| l == first) {
            return Some(i);
        }
        let f = first.to_lowercase();
        if let Some(i) = labels.iter().position(|l| l.to_lowercase() == f) {
            return Some(i);
        }
        let group = FOLDER_NAMES.iter().find(|g| g.iter().any(|n| n.to_lowercase() == f))?;
        labels.iter().position(|l| group.iter().any(|n| n.to_lowercase() == l.to_lowercase()))
    }

    /// `"<label>/<relative path>"` → the path on this computer. The guard
    /// still checks the result: this only finds the folder.
    pub fn from_label(&self, named: &str) -> Result<PathBuf, Refusal> {
        let named = named.replace('\\', "/");
        let named = named.trim_matches('/');
        let labels = self.labels();
        // The longest label that the path starts with, so "A (2)/x" is not read as "A".
        let mut best: Option<(usize, usize)> = None;
        for (i, l) in labels.iter().enumerate() {
            if named == l || named.starts_with(&format!("{l}/")) {
                if best.map(|(_, len)| l.len() > len).unwrap_or(true) {
                    best = Some((i, l.len()));
                }
            }
        }
        let (i, rest) = match best {
            Some((i, len)) => (i, named[len..].trim_start_matches('/')),
            None => {
                let (first, rest) = named.split_once('/').unwrap_or((named, ""));
                (self.label_for(first).ok_or(Refusal::OutsideAllowed)?, rest)
            }
        };
        let mut p = self.roots[i].clone();
        for part in rest.split('/').filter(|s| !s.is_empty()) {
            p.push(part);
        }
        Ok(p)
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
        let real = path.canonicalize().map_err(not_found_or_not_let_in)?;
        self.check(real)
    }

    /// A path that must NOT exist yet (a new folder, a copy's destination):
    /// its folder is resolved, and its last part must be one plain name.
    pub fn new_path(&self, path: &Path) -> Result<PathBuf, Refusal> {
        let name = path.file_name().ok_or(Refusal::BadName)?;
        plain_name(&name.to_string_lossy())?;
        let parent = path.parent().ok_or(Refusal::BadName)?;
        let real_parent = parent.canonicalize().map_err(not_found_or_not_let_in)?;
        let real = real_parent.join(name);
        if real.symlink_metadata().is_ok() {
            return Err(Refusal::Exists);
        }
        self.check(real)
    }
}

/// A path that could not be resolved: missing, or — on a Mac — a folder
/// the system has not let IOWork into yet (Documents, Desktop, Downloads
/// ask once; a "Don't Allow" stays until it is switched on in Settings).
/// The second used to read as "not found" (2026-12-07 review).
fn not_found_or_not_let_in(e: std::io::Error) -> Refusal {
    if e.kind() == std::io::ErrorKind::PermissionDenied {
        Refusal::Io(if cfg!(target_os = "macos") {
            "the Mac did not let IOWork into this folder: System Settings → Privacy & Security → Files and Folders → IOWork, switch it on".into()
        } else {
            "the system did not let IOWork into this folder".into()
        })
    } else {
        Refusal::Missing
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
