//! A command as it arrives, and the one `Op` it may become.

use iowork_core::guard::{Refusal, Roots};
use iowork_core::ops::Op;
use serde::Deserialize;
use serde_json::{Map, Value};

/// As handed out by POST /api/iowork/device/poll.
#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct WireCommand {
    pub id: String,
    pub kind: String,
    #[serde(default)]
    pub args: Map<String, Value>,
    #[serde(default)]
    pub summary: String,
}

/// What a make_file step may be (lib/iowork/make.ts, MAKE_KINDS, plus .txt).
pub const MAKE_KINDS: &[&str] = &["docx", "pdf", "md", "txt", "xlsx", "csv", "pptx", "svg", "png"];

/// Files a made file may be made FROM (2026-12-18: «άλλαξε / μετάφρασε /
/// σύγκρινε το αρχείο μου», an Excel from what research found): the kinds
/// IONEXA reads (lib/files/extract.ts; a photo or a scan saved as a picture
/// is read by the model's eyes), at most MAX_SOURCES of them.
pub const SOURCE_KINDS: &[&str] = &["docx", "xlsx", "pdf", "csv", "md", "txt", "png", "jpg", "jpeg", "webp"];
pub const MAX_SOURCES: usize = 3;

/// What a command became.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Parsed {
    /// "list" with no path: the names of the allowed folders.
    Folders,
    /// A task on the screen, in words (approved once, then run by `screen_task`).
    Screen(String),
    /// Finding something out on the web, kept as a new text file (2026-12-15).
    /// IONEXA searches and writes (POST /api/iowork/device/research); the
    /// computer only saves — no screen, so no Screen Recording needed.
    /// `label` is the file's place as the person said it, checked here.
    Research { task: String, label: String },
    /// A file MADE for the person (2026-12-17): Word, Excel with formulas,
    /// PowerPoint, CSV, PDF or a text report — IONEXA writes it
    /// (POST /api/iowork/device/make) and the computer saves the bytes.
    /// `from`: files on the computer it is made from (read here, sent with
    /// the request), each a label inside the allowed folders.
    Make { task: String, label: String, from: Vec<String> },
    /// A file from the web saved in a folder (2026-12-18, download.rs):
    /// `url` checked https, `folder` a label inside the allowed folders,
    /// `name` the file name the person gave, if any.
    Download { url: String, folder: String, name: Option<String> },
    /// Personal emails to the people in the person's own list (2026-12-18):
    /// IONEXA writes them from `from` (read here, sent with the request),
    /// the computer opens each in its mail app; the person presses Send.
    EmailMany { task: String, from: Vec<String> },
    /// Several of the above in order, under ONE approval (the owner,
    /// 2026-12-04: «μία έγκριση στην αρχή, πολλά πράγματα μαζί»).
    Batch(Vec<Parsed>),
    Op(Op),
}

fn s<'a>(args: &'a Map<String, Value>, k: &str) -> Result<&'a str, Refusal> {
    args.get(k).and_then(Value::as_str).ok_or(Refusal::BadName)
}

/// Steps one batch may carry: past any real paragraph, only a bound on size.
pub const MAX_BATCH: usize = 1000;

pub fn parse(cmd: &WireCommand, roots: &Roots) -> Result<Parsed, Refusal> {
    let a = &cmd.args;
    if cmd.kind == "batch" {
        let steps = a.get("steps").and_then(Value::as_array).ok_or(Refusal::BadName)?;
        if steps.is_empty() || steps.len() > MAX_BATCH {
            return Err(Refusal::TooLarge);
        }
        let mut out = Vec::with_capacity(steps.len());
        for (i, s) in steps.iter().enumerate() {
            let kind = s.get("kind").and_then(Value::as_str).ok_or(Refusal::BadName)?;
            if kind == "batch" {
                return Err(Refusal::BadName); // no batch inside a batch
            }
            let args = s.get("args").and_then(Value::as_object).cloned().unwrap_or_default();
            let step = WireCommand { id: format!("{}-{i}", cmd.id), kind: kind.to_string(), args, summary: String::new() };
            out.push(parse(&step, roots)?);
        }
        return Ok(Parsed::Batch(out));
    }
    let path = |k: &str| -> Result<std::path::PathBuf, Refusal> { roots.from_label(s(a, k)?) };
    let op = match cmd.kind.as_str() {
        "list" => {
            let p = a.get("path").and_then(Value::as_str).unwrap_or("");
            if p.trim_matches('/').is_empty() {
                return Ok(Parsed::Folders);
            }
            Op::List { path: roots.from_label(p)? }
        }
        "read" => Op::Read { path: path("path")? },
        "search" => Op::Search { query: s(a, "query")?.to_string() },
        "create_dir" => Op::CreateDir { path: path("path")? },
        "write_file" => Op::WriteFile { path: path("path")?, contents: s(a, "text")?.as_bytes().to_vec() },
        "copy" => Op::Copy { from: path("from")?, to: path("to")? },
        "move" => Op::Move { from: path("from")?, to: path("to")? },
        "rename" => Op::Rename { path: path("path")?, new_name: s(a, "new_name")?.to_string() },
        "trash" => Op::Trash { path: path("path")? },
        "rename_many" => {
            use iowork_core::rename::{Case, Order, RenameRule};
            let text = |k: &str, max: usize| -> Result<Option<String>, Refusal> {
                match a.get(k) {
                    None | Some(Value::Null) => Ok(None),
                    Some(Value::String(v)) if v.chars().count() <= max && !v.contains(['/', '\\', '\0']) => Ok(Some(v.clone())),
                    _ => Err(Refusal::BadName),
                }
            };
            let template = text("template", 120)?.unwrap_or_else(|| "{name}".into());
            if template.trim().is_empty() {
                return Err(Refusal::BadName);
            }
            let find = match text("find", 120)? {
                Some(f) if !f.is_empty() => Some((f, text("replace_with", 120)?.unwrap_or_default())),
                _ => None,
            };
            let case = match text("case", 10)?.as_deref() {
                None | Some("keep") => Case::Keep,
                Some("lower") => Case::Lower,
                Some("upper") => Case::Upper,
                Some("title") => Case::Title,
                _ => return Err(Refusal::BadName),
            };
            let order = match text("order", 10)?.as_deref() {
                None | Some("name") => Order::Name,
                Some("date") => Order::Date,
                _ => return Err(Refusal::BadName),
            };
            let start = match a.get("start") {
                None => 1,
                Some(v) => v.as_u64().or_else(|| v.as_str().and_then(|x| x.parse().ok())).filter(|n| *n <= 1_000_000).ok_or(Refusal::BadName)? as u32,
            };
            let rule = RenameRule { matching: text("match", 120)?.unwrap_or_else(|| "*".into()), template, find, case, start, order };
            Op::RenameMany { folder: path("folder")?, rule }
        }
        "undo" => Op::Undo { plan_id: s(a, "plan_id")?.to_string() },
        "make_file" => {
            let task = s(a, "task")?.trim();
            if task.is_empty() || task.chars().count() > 4000 {
                return Err(Refusal::BadName);
            }
            let label = s(a, "path")?.to_string();
            // Only the kinds IONEXA makes: never a script or a program.
            let ext = label.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
            if !MAKE_KINDS.contains(&ext.as_str()) {
                return Err(Refusal::BadName);
            }
            path("path")?; // inside the allowed folders, or asks for them
            let mut from = Vec::new();
            if let Some(list) = a.get("sources") {
                let list = list.as_array().ok_or(Refusal::BadName)?;
                if list.len() > MAX_SOURCES {
                    return Err(Refusal::TooLarge);
                }
                for f in list {
                    let f = f.as_str().ok_or(Refusal::BadName)?.to_string();
                    let ext = f.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
                    if !SOURCE_KINDS.contains(&ext.as_str()) {
                        return Err(Refusal::BadName);
                    }
                    roots.from_label(&f)?; // inside the allowed folders
                    from.push(f);
                }
            }
            return Ok(Parsed::Make { task: task.to_string(), label, from });
        }
        "email_many" => {
            let task = s(a, "task")?.trim();
            if task.is_empty() || task.chars().count() > 4000 {
                return Err(Refusal::BadName);
            }
            let list = a.get("sources").and_then(Value::as_array).ok_or(Refusal::BadName)?;
            if list.is_empty() || list.len() > MAX_SOURCES {
                return Err(Refusal::BadName);
            }
            let mut from = Vec::new();
            for f in list {
                let f = f.as_str().ok_or(Refusal::BadName)?.to_string();
                let ext = f.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
                // A list is text: a spreadsheet, a table, a document — not a picture.
                if !["docx", "xlsx", "pdf", "csv", "md", "txt"].contains(&ext.as_str()) {
                    return Err(Refusal::BadName);
                }
                roots.from_label(&f)?;
                from.push(f);
            }
            return Ok(Parsed::EmailMany { task: task.to_string(), from });
        }
        "download" => {
            let url = iowork_core::system::web_page(s(a, "url")?)?;
            let folder = s(a, "folder")?.to_string();
            let named = roots.from_label(&folder)?; // inside the allowed folders, or asks for them
            let _ = named;
            let name = match a.get("name").and_then(Value::as_str).map(str::trim).filter(|n| !n.is_empty()) {
                Some(n) => {
                    iowork_core::guard::plain_name(n)?;
                    let ext = n.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
                    if !crate::download::DOWNLOAD_KINDS.contains(&ext.as_str()) {
                        return Err(Refusal::BadName);
                    }
                    Some(n.to_string())
                }
                None => None,
            };
            return Ok(Parsed::Download { url, folder, name });
        }
        "research" => {
            let task = s(a, "task")?.trim();
            if task.is_empty() || task.chars().count() > 4000 {
                return Err(Refusal::BadName);
            }
            let label = s(a, "path")?.to_string();
            path("path")?; // inside the allowed folders, or asks for them
            return Ok(Parsed::Research { task: task.to_string(), label });
        }
        "screen_task" => {
            let task = s(a, "task")?.trim();
            if task.is_empty() || task.chars().count() > 4000 {
                return Err(Refusal::BadName);
            }
            return Ok(Parsed::Screen(task.to_string()));
        }
        "setting" => {
            let setting = match (s(a, "name")?, a.get("value")) {
                ("volume", Some(v)) => {
                    let n = v.as_u64().or_else(|| v.as_str().and_then(|t| t.trim().parse().ok())).ok_or(Refusal::BadName)?;
                    if n > 100 {
                        return Err(Refusal::TooLarge);
                    }
                    iowork_core::system::Setting::Volume(n as u8)
                }
                ("dark_mode", Some(v)) => iowork_core::system::Setting::DarkMode(match v {
                    Value::Bool(b) => *b,
                    Value::String(t) if t == "on" || t == "true" => true,
                    Value::String(t) if t == "off" || t == "false" => false,
                    _ => return Err(Refusal::BadName),
                }),
                _ => return Err(Refusal::BadName),
            };
            Op::Setting { setting }
        }
        "open_settings" => Op::OpenSettings { page: s(a, "page")?.to_string() },
        "install" => Op::Install { package: s(a, "package")?.to_string() },
        "uninstall" => Op::Uninstall { package: s(a, "package")?.to_string() },
        "restart" => Op::Restart,
        "open_folder" => Op::OpenFolder { path: path("path")? },
        "open_url" => Op::OpenUrl { url: iowork_core::system::web_page(s(a, "url")?)? },
        "email" => {
            let to: Vec<String> = match a.get("to") {
                Some(Value::String(one)) => one.split([',', ';']).map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect(),
                Some(Value::Array(list)) => list.iter().filter_map(Value::as_str).map(|x| x.trim().to_string()).collect(),
                _ => return Err(Refusal::BadName),
            };
            let subject = a.get("subject").and_then(Value::as_str).unwrap_or("").to_string();
            let body = s(a, "body")?.to_string();
            iowork_core::system::mail_link(&to, &subject, &body)?; // checked now, refused before the press
            Op::Email { to, subject, body }
        }
        "screenshot" => Op::Screenshot { folder: path("folder")? },
        "open_app" => Op::OpenApp { name: s(a, "name")?.to_string() },
        "quit_app" => Op::QuitApp { name: s(a, "name")?.to_string() },
        // Anything else — "shell", "run", a kind from a newer server — is refused.
        _ => return Err(Refusal::NotApproved),
    };
    Ok(Parsed::Op(op))
}
