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

/// What a command became.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Parsed {
    /// "list" with no path: the names of the allowed folders.
    Folders,
    /// A task on the screen, in words (approved once, then run by `screen_task`).
    Screen(String),
    Op(Op),
}

fn s<'a>(args: &'a Map<String, Value>, k: &str) -> Result<&'a str, Refusal> {
    args.get(k).and_then(Value::as_str).ok_or(Refusal::BadName)
}

pub fn parse(cmd: &WireCommand, roots: &Roots) -> Result<Parsed, Refusal> {
    let a = &cmd.args;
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
        "undo" => Op::Undo { plan_id: s(a, "plan_id")?.to_string() },
        "screen_task" => {
            let task = s(a, "task")?.trim();
            if task.is_empty() || task.chars().count() > 1000 {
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
        "screenshot" => Op::Screenshot { folder: path("folder")? },
        "open_app" => Op::OpenApp { name: s(a, "name")?.to_string() },
        "quit_app" => Op::QuitApp { name: s(a, "name")?.to_string() },
        // Anything else — "shell", "run", a kind from a newer server — is refused.
        _ => return Err(Refusal::NotApproved),
    };
    Ok(Parsed::Op(op))
}
