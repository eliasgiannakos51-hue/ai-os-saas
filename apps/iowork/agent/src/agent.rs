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
#[derive(Debug, Clone, PartialEq, Eq)]
enum Pending {
    Op(Op),
    Screen(String),
}

/// A change waiting for the person's press. Shown in the app as `summary`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Waiting {
    pub id: String,
    pub summary: String,
    pending: Pending,
}

impl Waiting {
    /// True for a screen task: the app says "Pilot will use your mouse and keyboard".
    pub fn is_screen(&self) -> bool {
        matches!(self.pending, Pending::Screen(_))
    }
    /// True when Undo cannot take it back: the app asks twice.
    pub fn is_irreversible(&self) -> bool {
        matches!(&self.pending, Pending::Op(op) if op.irreversible())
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

impl Agent {
    pub fn new(roots: Roots, log: Option<ActionLog>) -> Self {
        Self { roots, waiting: Vec::new(), stopped: false, screen: None, restart: None, log }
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
        match out {
            Output::Entries(e) => json!({ "entries": e }),
            Output::Text(t) => json!({ "text": t }),
            // Full paths never leave the computer: labels only.
            Output::Found(f) => json!({ "found": f.iter().filter_map(|p| self.roots.to_label(p)).collect::<Vec<_>>() }),
            Output::Done => json!({}),
        }
    }

    fn refused(&self, id: &str, summary: &str, r: &Refusal) -> Report {
        let why = refusal_text(r);
        self.note(id, summary, &format!("refused: {why}"));
        Report { id: id.into(), status: "refused", result: json!({ "reason": why }) }
    }

    /// A command from IONEXA. Reading runs now; a change waits for a press.
    pub fn receive(&mut self, cmd: WireCommand) -> Report {
        let summary = if cmd.summary.is_empty() { cmd.kind.clone() } else { cmd.summary.clone() };
        if self.stopped {
            return self.refused(&cmd.id, &summary, &Refusal::NotApproved);
        }
        let parsed = match parse(&cmd, &self.roots) {
            Ok(p) => p,
            Err(r) => return self.refused(&cmd.id, &summary, &r),
        };
        match parsed {
            Parsed::Screen(task) => {
                self.note(&cmd.id, &format!("screen task: {task}"), "waiting for approval");
                self.waiting.push(Waiting { id: cmd.id.clone(), summary: summary.clone(), pending: Pending::Screen(task) });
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
                self.waiting.push(Waiting { id: cmd.id.clone(), summary: summary.clone(), pending: Pending::Op(op) });
                Report { id: cmd.id, status: "awaiting_approval", result: json!({}) }
            }
        }
    }

    /// The person pressed Approve IN THE APP. The only caller is the
    /// desktop app's button handler; nothing from the network reaches it.
    pub fn approve(&mut self, id: &str, launcher: &dyn Launcher) -> Option<Report> {
        let i = self.waiting.iter().position(|w| w.id == id)?;
        let w = self.waiting.remove(i);
        let op = match w.pending {
            Pending::Op(op) => op,
            Pending::Screen(task) => {
                // THE ONE PRESS FOR A WHOLE SCREEN TASK: the session is made
                // here and handed to the app's runner through take_screen().
                return Some(match ScreenSession::by_local_press(&task) {
                    Ok(session) => {
                        self.note(&w.id, &format!("screen task: {task}"), "approved — running");
                        self.screen = Some((w.id.clone(), session));
                        Report { id: w.id, status: "running", result: json!({}) }
                    }
                    Err(r) => self.refused(&w.id, &task, &r),
                });
            }
        };
        let summary = op.summary();
        if op == Op::Restart {
            // Never at once: handed to the app's 60-second countdown (take_restart).
            self.note(&w.id, &summary, "approved — counting down");
            self.restart = Some(w.id.clone());
            return Some(Report { id: w.id, status: "running", result: json!({ "countdown": 60 }) });
        }
        let plan = Plan { id: w.id.clone(), ops: vec![op] };
        let approved = match ApprovedPlan::by_local_press(plan) {
            Ok(a) => a,
            Err(r) => return Some(self.refused(&w.id, &summary, &r)),
        };
        let out = execute_with(&self.roots, approved, launcher).remove(0);
        Some(match out {
            Ok(o) => {
                self.note(&w.id, &summary, "done");
                let result = self.output_json(o);
                Report { id: w.id, status: "done", result }
            }
            Err(Refusal::Io(e)) => {
                self.note(&w.id, &summary, &format!("failed: {e}"));
                Report { id: w.id, status: "failed", result: json!({ "reason": e }) }
            }
            Err(r) => self.refused(&w.id, &summary, &r),
        })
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
