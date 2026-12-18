//! MANY FILES RENAMED BY ONE RULE (2026-12-18, the owner's list «Μαζική
//! μετονομασία»). The rule is structured — what to match, a pattern for the
//! new name, a find/replace, letter case, numbering, an order — and applied
//! HERE, by the computer, to the names it finds: no model sees the folder,
//! nothing is charged, and the same rule always gives the same names.
//!
//! Safe by construction: only plain files directly in one allowed folder
//! (no folders, no hidden files, nothing the denylist holds), every new name
//! one plain name with the file's own extension, never two files on one
//! name and never over a file that is there (" (2)"), and every rename
//! recorded so one Undo takes the whole list back (ops.rs, RenameMany).

use crate::guard::{plain_name, Refusal};
use std::path::{Path, PathBuf};

/// Files one rule may rename.
pub const MAX_RENAMED: usize = 2000;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum Case {
    #[default]
    Keep,
    Lower,
    Upper,
    Title,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum Order {
    #[default]
    Name,
    /// Oldest change first (photos in the order they were taken, roughly).
    Date,
}

/// A rule. `template` is the new name WITHOUT the extension, with
/// {name} (the old name, after find/replace and case), {n} or {n:3}
/// (a counter, zero-padded), {date} (the file's last change, YYYY-MM-DD).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenameRule {
    pub matching: String,
    pub template: String,
    pub find: Option<(String, String)>,
    pub case: Case,
    pub start: u32,
    pub order: Order,
}

impl Default for RenameRule {
    fn default() -> Self {
        Self { matching: "*".into(), template: "{name}".into(), find: None, case: Case::Keep, start: 1, order: Order::Name }
    }
}

/// `*` any run, `?` one character, letter case ignored.
pub fn glob_match(pattern: &str, name: &str) -> bool {
    let p: Vec<char> = pattern.to_lowercase().chars().collect();
    let n: Vec<char> = name.to_lowercase().chars().collect();
    let (mut pi, mut ni, mut star, mut mark) = (0usize, 0usize, None::<usize>, 0usize);
    while ni < n.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == n[ni]) {
            pi += 1;
            ni += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star = Some(pi);
            pi += 1;
            mark = ni;
        } else if let Some(s) = star {
            pi = s + 1;
            mark += 1;
            ni = mark;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

fn title(s: &str) -> String {
    let mut out = String::new();
    let mut start = true;
    for c in s.chars() {
        if start && c.is_alphabetic() {
            out.extend(c.to_uppercase());
            start = false;
        } else {
            out.extend(c.to_lowercase());
        }
        if c.is_whitespace() || c == '-' || c == '_' {
            start = true;
        }
    }
    out
}

/// One file's new stem by the rule; `n` is its place in the order, from 0.
pub fn new_stem(rule: &RenameRule, stem: &str, n: usize, date: &str) -> String {
    let mut name = stem.to_string();
    if let Some((from, to)) = &rule.find {
        if !from.is_empty() {
            name = name.replace(from.as_str(), to);
        }
    }
    name = match rule.case {
        Case::Keep => name,
        Case::Lower => name.to_lowercase(),
        Case::Upper => name.to_uppercase(),
        Case::Title => title(&name),
    };
    let counter = rule.start as usize + n;
    let mut out = String::new();
    let t = &rule.template;
    let mut i = 0;
    while i < t.len() {
        let rest = &t[i..];
        if let Some(close) = rest.strip_prefix('{').and_then(|r| r.find('}')) {
            let token = &rest[1..1 + close];
            let width = token.strip_prefix("n:").and_then(|w| w.parse::<usize>().ok()).map(|w| w.min(6));
            let piece = match token {
                "name" => Some(name.clone()),
                "date" => Some(date.to_string()),
                "n" => Some(counter.to_string()),
                _ => width.map(|w| format!("{counter:0w$}")),
            };
            if let Some(p) = piece {
                out.push_str(&p);
                i += close + 2;
                continue;
            }
        }
        let c = rest.chars().next().unwrap();
        out.push(c);
        i += c.len_utf8();
    }
    out.trim().to_string()
}

/// The renames the rule makes in `dir`: (from, to), names unchanged left
/// out, every `to` free and distinct. Nothing is touched here.
pub fn plan_renames(dir: &Path, rule: &RenameRule, allowed: impl Fn(&Path) -> bool) -> Result<Vec<(PathBuf, PathBuf)>, Refusal> {
    if rule.template.trim().is_empty() || rule.template.contains(['/', '\\']) {
        return Err(Refusal::BadName);
    }
    let mut files: Vec<(PathBuf, String, std::time::SystemTime)> = Vec::new();
    for e in std::fs::read_dir(dir).map_err(|e| Refusal::Io(e.to_string()))?.flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().into_owned();
        let Ok(meta) = std::fs::symlink_metadata(&p) else { continue };
        if !meta.is_file() || name.starts_with('.') || !allowed(&p) || !glob_match(&rule.matching, &name) {
            continue;
        }
        files.push((p, name, meta.modified().unwrap_or(std::time::UNIX_EPOCH)));
    }
    if files.len() > MAX_RENAMED {
        return Err(Refusal::TooLarge);
    }
    match rule.order {
        Order::Name => files.sort_by(|a, b| a.1.to_lowercase().cmp(&b.1.to_lowercase())),
        Order::Date => files.sort_by(|a, b| a.2.cmp(&b.2).then(a.1.cmp(&b.1))),
    }
    let moving: std::collections::HashSet<String> = files.iter().map(|f| f.1.to_lowercase()).collect();
    let mut taken: std::collections::HashSet<String> = std::fs::read_dir(dir)
        .map_err(|e| Refusal::Io(e.to_string()))?
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_lowercase())
        .filter(|n| !moving.contains(n))
        .collect();
    let mut out = Vec::new();
    for (i, (path, name, modified)) in files.iter().enumerate() {
        let p = Path::new(name);
        let stem = p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
        let date = date_of(*modified);
        let base = new_stem(rule, &stem, i, &date);
        if base.is_empty() {
            return Err(Refusal::BadName);
        }
        let mut candidate = format!("{base}{ext}");
        let mut k = 2;
        while taken.contains(&candidate.to_lowercase()) {
            candidate = format!("{base} ({k}){ext}");
            k += 1;
        }
        plain_name(&candidate)?;
        taken.insert(candidate.to_lowercase());
        if candidate != *name {
            out.push((path.clone(), dir.join(&candidate)));
        }
    }
    Ok(out)
}

/// YYYY-MM-DD of a time, in UTC (no clock library: days since 1970).
fn date_of(t: std::time::SystemTime) -> String {
    let days = t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() / 86_400).unwrap_or(0) as i64;
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", if m <= 2 { y + 1 } else { y }, m, d)
}
