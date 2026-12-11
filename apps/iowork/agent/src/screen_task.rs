//! A SCREEN TASK, RUN: look, ask, check, act — until done, given up,
//! stopped, or out of steps.
//!
//! The eyes and hands (`Hands`) and the model (`Brain`) are passed in, so
//! the loop itself is tested here with fakes; the desktop app passes the
//! real screen capture, mouse and keyboard, and the HTTPS call to
//! POST /api/iowork/device/step. Every action goes through
//! `iowork_core::screen::ScreenSession::check` first — that is the line a
//! wrong or hostile model answer cannot cross.
//!
//! All coordinates are in the screenshot's own pixels; `Hands` maps them
//! to the real screen.

use iowork_core::guard::Refusal;
use iowork_core::screen::{Action, MouseButton, ScreenContext, ScreenSession};
use serde_json::Value;

/// One screenshot, JPEG, base64.
pub struct Shot {
    pub jpeg_base64: String,
    pub width: i32,
    pub height: i32,
}

pub trait Hands {
    fn capture(&mut self) -> Result<Shot, String>;
    /// Password field? front app? pointer (in screenshot pixels)?
    fn context(&mut self, shot: &Shot) -> ScreenContext;
    fn perform(&mut self, action: &Action, shot: &Shot) -> Result<(), String>;
    fn pointer(&mut self, shot: &Shot) -> Option<(i32, i32)>;
}

#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    Act(Action, String),
    /// Save what the task found as a NEW text file in an allowed folder
    /// (2026-12-11: a research task must end in real files, not only in
    /// what it saw). Label path, text, say. Never overwrites.
    Save(String, String, String),
    /// Keep one finding in the task's memory: the server keeps every
    /// "REMEMBERED: " line, not only the last steps (readHistory).
    Remember(String, String),
    Done(String),
    GiveUp(String),
}

pub trait Brain {
    fn next(&mut self, shot: &Shot, history: &[String]) -> Result<Step, String>;
}

/// The model's answer (src/lib/iowork/screen-step.ts ScreenStep) → a Step.
pub fn read_step(v: &Value) -> Step {
    let say = v["say"].as_str().unwrap_or("").to_string();
    let i = |k: &str| v[k].as_i64().map(|n| n as i32);
    let at = |b: MouseButton, double: bool| match (i("x"), i("y")) {
        (Some(x), Some(y)) => Step::Act(Action::Click { x, y, button: b, double }, say.clone()),
        _ => Step::GiveUp(say.clone()),
    };
    match v["action"].as_str().unwrap_or("") {
        "click" => at(MouseButton::Left, false),
        "double_click" => at(MouseButton::Left, true),
        "right_click" => at(MouseButton::Right, false),
        "move" => match (i("x"), i("y")) {
            (Some(x), Some(y)) => Step::Act(Action::Move { x, y }, say),
            _ => Step::GiveUp(say),
        },
        "scroll" => match (i("x"), i("y")) {
            (Some(x), Some(y)) => Step::Act(Action::Scroll { x, y, dx: i("dx").unwrap_or(0), dy: i("dy").unwrap_or(0) }, say),
            _ => Step::GiveUp(say),
        },
        "type" => match v["text"].as_str() {
            Some(t) => Step::Act(Action::Type { text: t.to_string() }, say),
            None => Step::GiveUp(say),
        },
        "keys" => {
            let keys: Vec<String> = v["keys"].as_array().map(|a| a.iter().filter_map(|k| k.as_str().map(str::to_string)).collect()).unwrap_or_default();
            if keys.is_empty() { Step::GiveUp(say) } else { Step::Act(Action::Keys { keys }, say) }
        }
        "wait" => Step::Act(Action::Wait { ms: v["ms"].as_u64().unwrap_or(1000).min(10_000) as u32 }, say),
        "remember" => match v["text"].as_str() {
            Some(t) if !t.trim().is_empty() => Step::Remember(t.trim().chars().take(400).collect(), say),
            _ => Step::GiveUp(say),
        },
        "save_text" => match (v["path"].as_str(), v["text"].as_str()) {
            (Some(p), Some(t)) if !p.trim().is_empty() && !t.is_empty() => Step::Save(p.trim().to_string(), t.to_string(), say),
            _ => Step::GiveUp(say),
        },
        "done" => Step::Done(say),
        _ => Step::GiveUp(say),
    }
}

/// How a task ended: the status for api/iowork/device/result and the sentence Pilot shows.
#[derive(Debug, Clone, PartialEq)]
pub struct Ending {
    pub status: &'static str,
    pub say: String,
    pub steps: u32,
}

/// Run one approved task. `stopped` is asked before every step ("Stop everything").
/// A task that asks to save a file is told it cannot here; see `run_with_files`.
pub fn run(session: &mut ScreenSession, hands: &mut dyn Hands, brain: &mut dyn Brain, stopped: &mut dyn FnMut() -> bool) -> Ending {
    run_with_files(session, hands, brain, stopped, &mut |_, _| Err("saving files is not available here".into()))
}

/// As `run`, with `save(label_path, text)` for the task's own findings: it
/// writes a new file through the same guard as every other change (allowed
/// folders, never overwriting) and answers the name it wrote.
pub fn run_with_files(
    session: &mut ScreenSession,
    hands: &mut dyn Hands,
    brain: &mut dyn Brain,
    stopped: &mut dyn FnMut() -> bool,
    save: &mut dyn FnMut(&str, &str) -> Result<String, String>,
) -> Ending {
    let mut history: Vec<String> = Vec::new();
    let mut refusals = 0;
    loop {
        if stopped() {
            session.stop("Stop everything");
        }
        if let Some(why) = session.stopped() {
            return Ending { status: "refused", say: why.to_string(), steps: session.steps() };
        }
        let shot = match hands.capture() {
            Ok(s) => s,
            Err(e) => return Ending { status: "failed", say: format!("could not see the screen: {e}"), steps: session.steps() },
        };
        // The takeover check, before asking the model anything.
        let ctx = hands.context(&shot);
        if let Err(r) = session.check(&Action::Screenshot, &ctx) {
            let say = session.stopped().map(str::to_string).unwrap_or_else(|| format!("{r:?}"));
            return Ending { status: "refused", say, steps: session.steps() };
        }
        let step = match brain.next(&shot, &history) {
            Ok(s) => s,
            Err(e) => return Ending { status: "failed", say: e, steps: session.steps() },
        };
        match step {
            Step::Done(say) => return Ending { status: "done", say, steps: session.steps() },
            Step::GiveUp(say) => return Ending { status: "failed", say, steps: session.steps() },
            Step::Remember(text, _say) => history.push(format!("REMEMBERED: {text}")),
            Step::Save(path, text, say) => {
                // Not a screen action: no mouse, no keyboard; the guard behind
                // `save` is the line here, as for any write_file.
                match save(&path, &text) {
                    Ok(written) => history.push(format!("{} (saved {written}, {} characters)", if say.is_empty() { "saved" } else { &say }, text.chars().count())),
                    Err(why) => {
                        refusals += 1;
                        history.push(format!("REFUSED by the computer: save {path} — {why}"));
                        if refusals >= 3 {
                            return Ending { status: "refused", say: format!("the computer refused: {why}"), steps: session.steps() };
                        }
                    }
                }
            }
            Step::Act(action, say) => {
                let ctx = hands.context(&shot);
                match session.check(&action, &ctx) {
                    Ok(()) => {
                        if let Err(e) = hands.perform(&action, &shot) {
                            return Ending { status: "failed", say: e, steps: session.steps() };
                        }
                        let after = hands.pointer(&shot);
                        session.performed(&action, after);
                        history.push(if say.is_empty() { action.summary() } else { format!("{} ({})", say, action.summary()) });
                        refusals = 0;
                    }
                    Err(Refusal::Denied(why)) => {
                        // Tell the model, once or twice; then stop rather than loop.
                        refusals += 1;
                        history.push(format!("REFUSED by the computer: {} — {why}", action.summary()));
                        if refusals >= 3 {
                            return Ending { status: "refused", say: format!("the computer refused: {why}"), steps: session.steps() };
                        }
                    }
                    Err(r) => {
                        let say = session.stopped().map(str::to_string).unwrap_or_else(|| format!("{r:?}"));
                        return Ending { status: "refused", say, steps: session.steps() };
                    }
                }
            }
        }
    }
}
