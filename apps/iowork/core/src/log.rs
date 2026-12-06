//! RULE 5 — EVERYTHING IS WRITTEN DOWN. One line per op: when, which plan,
//! what, and how it ended. Append-only; the app shows it as "What Pilot
//! did" and the person can read it whenever they want.

use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone)]
pub struct ActionLog {
    path: PathBuf,
}

fn clean(s: &str) -> String {
    s.chars().map(|c| if c == '\t' || c == '\n' || c == '\r' { ' ' } else { c }).collect()
}

impl ActionLog {
    pub fn at(path: &Path) -> Self {
        Self { path: path.to_path_buf() }
    }

    pub fn write(&self, plan_id: &str, summary: &str, outcome: &str) -> std::io::Result<()> {
        let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let mut f = OpenOptions::new().create(true).append(true).open(&self.path)?;
        writeln!(f, "{secs}\t{}\t{}\t{}", clean(plan_id), clean(summary), clean(outcome))
    }

    pub fn read_all(&self) -> std::io::Result<String> {
        std::fs::read_to_string(&self.path)
    }
}
