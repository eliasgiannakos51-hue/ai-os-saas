//! §9 — SCREEN, MOUSE AND KEYBOARD: what one approved task may do.
//!
//! The owner, 2026-12-03: «να ελέγχει όλο τον υπολογιστή … μέχρι να αλλάζει
//! και παιχνίδια». A task in words ("switch to the other game") is approved
//! ONCE, in the app (`ScreenSession::by_local_press`); after that the model
//! looks at the screen and asks for one `Action` at a time, and every one
//! of them is checked here first:
//!
//! - no typing and no key presses while the system says a password field
//!   has the keyboard (macOS Secure Input, Windows' password controls) —
//!   §9: «ποτέ πληκτρολόγηση σε πεδίο κωδικού»;
//! - no typing and no keys into a shell, a terminal, the registry editor or
//!   a password manager (the apps of `apps::NEVER_OPEN`): rule 6 allows no
//!   shell, and a terminal reached by clicks is still a shell;
//! - no shortcut that opens a run box, a task killer or a lock screen;
//! - the person takes over by moving the mouse: if the pointer is not where
//!   the last action left it, the session stops;
//! - NOTHING AT ALL — not a click — while a security window is in front:
//!   privacy and security settings, users and passwords, Windows Security,
//!   a password manager (§9: «ποτέ ρυθμίσεις ασφαλείας»);
//! - a ceiling on steps and on minutes, far past any real task, against a runaway; "Stop everything" ends it at once.
//!
//! The session is not Clone and not Default: the only way to have one is
//! the press.

use crate::apps::{app_name, NEVER_OPEN};
use crate::guard::Refusal;
use std::time::{Duration, Instant};

// The owner, 2026-12-04: «να μην έχει όριο όσα ζητήσεις». Not none: a
// model that loops would click and spend credits until someone noticed. So
// a ceiling well past any real task (it was 80 steps / 15 minutes), there
// only to end a runaway.
pub const MAX_STEPS: u32 = 2000;
pub const MAX_DURATION: Duration = Duration::from_secs(8 * 60 * 60);
pub const MAX_TYPED_CHARS: usize = 2000;
/// How far the pointer may be from where the last action left it before
/// the person is taken to have grabbed the mouse.
pub const TAKEOVER_PIXELS: i32 = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MouseButton {
    Left,
    Right,
    Middle,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Action {
    Screenshot,
    Move { x: i32, y: i32 },
    Click { x: i32, y: i32, button: MouseButton, double: bool },
    Scroll { x: i32, y: i32, dx: i32, dy: i32 },
    Type { text: String },
    /// A combination of named keys, e.g. ["ctrl", "c"] or ["enter"].
    Keys { keys: Vec<String> },
    Wait { ms: u32 },
}

impl Action {
    pub fn summary(&self) -> String {
        match self {
            Action::Screenshot => "look at the screen".into(),
            Action::Move { x, y } => format!("move the pointer to {x},{y}"),
            Action::Click { x, y, button, double } => format!("{}{:?} click at {x},{y}", if *double { "double " } else { "" }, button),
            Action::Scroll { dx, dy, .. } => format!("scroll {dx},{dy}"),
            Action::Type { text } => format!("type {} characters", text.chars().count()),
            Action::Keys { keys } => format!("press {}", keys.join("+")),
            Action::Wait { ms } => format!("wait {ms} ms"),
        }
    }
    fn uses_keyboard(&self) -> bool {
        matches!(self, Action::Type { .. } | Action::Keys { .. })
    }
}

/// Keys that may appear in `Action::Keys`. Anything else is refused.
pub const NAMED_KEYS: &[&str] = &[
    "ctrl", "control", "shift", "alt", "option", "cmd", "command", "meta", "win", "windows", "super",
    "enter", "return", "tab", "escape", "esc", "backspace", "delete", "del", "space",
    "up", "down", "left", "right", "home", "end", "pageup", "pagedown",
    "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
];

/// Shortcuts that open a run box, kill processes, lock or log out.
/// Normalised: lower case, modifiers as "ctrl", "shift", "alt", "meta".
const DENIED_COMBOS: &[&[&str]] = &[
    &["meta", "r"],                 // Windows: Run
    &["meta", "x"],                 // Windows: power-user menu (terminal, admin)
    &["ctrl", "alt", "delete"],     // Windows: security screen
    &["ctrl", "shift", "escape"],   // Windows: Task Manager
    &["meta", "l"],                 // Windows: lock
    &["alt", "meta", "escape"],     // macOS: Force Quit
    &["ctrl", "meta", "q"],         // macOS: lock
    &["alt", "meta", "shift", "q"], // macOS: log out
    &["meta", "shift", "q"],        // macOS: log out
    &["ctrl", "alt", "t"],          // Linux: terminal
];

fn normal_key(k: &str) -> String {
    match k.to_lowercase().as_str() {
        "control" => "ctrl".into(),
        "option" => "alt".into(),
        "cmd" | "command" | "win" | "windows" | "super" => "meta".into(),
        "return" => "enter".into(),
        "esc" => "escape".into(),
        "del" => "delete".into(),
        other => other.to_string(),
    }
}

/// The keys as they will be pressed, or why not.
pub fn check_keys(keys: &[String]) -> Result<Vec<String>, Refusal> {
    if keys.is_empty() || keys.len() > 4 {
        return Err(Refusal::BadName);
    }
    let mut out = Vec::new();
    for k in keys {
        let lower = k.to_lowercase();
        let single = lower.chars().count() == 1 && lower.chars().all(|c| c.is_alphanumeric() || ".,-=/;'[]`\\".contains(c));
        if !single && !NAMED_KEYS.contains(&lower.as_str()) {
            return Err(Refusal::BadName);
        }
        out.push(normal_key(&lower));
    }
    let mut sorted = out.clone();
    sorted.sort();
    for combo in DENIED_COMBOS {
        let mut c: Vec<String> = combo.iter().map(|s| s.to_string()).collect();
        c.sort();
        if c == sorted {
            return Err(Refusal::Denied("a shortcut that opens a run box, a task killer or a lock screen"));
        }
    }
    Ok(out)
}

/// What the computer says right now, read before every action.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ScreenContext {
    /// A password field has the keyboard (macOS Secure Input, a Windows password control).
    pub password_field: bool,
    /// The app in front, as the system names it.
    pub front_app: Option<String>,
    /// The title of the window in front.
    pub front_title: Option<String>,
    /// Where the pointer is now.
    pub pointer: Option<(i32, i32)>,
    /// The size of the screen the coordinates are on.
    pub screen: (i32, i32),
}

#[derive(Debug)]
pub struct ScreenSession {
    pub task: String,
    started: Instant,
    steps: u32,
    last_pointer: Option<(i32, i32)>,
    stopped: Option<String>,
}

/// Apps whose every window is about security; and words that make a
/// settings window one. Lower case.
const SECURITY_APPS: &[&str] = &["windows security", "sechealthui", "securityhealthsystray", "keychain access", "passwords", "credential manager", "1password", "bitwarden", "keepassxc", "lastpass", "dashlane", "consent"];
const SETTINGS_APPS: &[&str] = &["system settings", "system preferences", "settings", "systemsettings", "control panel", "ρυθμίσεις", "ρυθμίσεις συστήματος"];
const SECURITY_WORDS: &[&str] = &[
    "privacy", "security", "password", "passkey", "firewall", "users", "accounts", "sign-in", "login", "touch id", "face id", "filevault", "bitlocker", "defender", "recovery", "update", "developer",
    "απόρρητο", "ασφάλεια", "κωδικ", "χρήστες", "λογαριασμ", "σύνδεση", "ενημέρωσ", "ανάκτηση",
];

/// Is the window in front about security? Then Pilot touches nothing.
pub fn security_window(app: Option<&str>, title: Option<&str>) -> bool {
    let a = app.map(|s| s.to_lowercase()).unwrap_or_default();
    let a = a.strip_suffix(".exe").unwrap_or(&a).to_string();
    if SECURITY_APPS.iter().any(|s| a == *s) {
        return true;
    }
    if SETTINGS_APPS.iter().any(|s| a == *s) {
        let t = title.map(|s| s.to_lowercase()).unwrap_or_default();
        return SECURITY_WORDS.iter().any(|w| t.contains(w));
    }
    false
}

fn is_shell_like(app: &str) -> bool {
    let k = app.to_lowercase();
    let k = k.strip_suffix(".exe").unwrap_or(&k);
    NEVER_OPEN.iter().any(|d| *d == k) || ["windows terminal", "command prompt", "1password", "bitwarden", "keepass", "keepassxc", "lastpass", "dashlane"].contains(&k)
}

impl ScreenSession {
    /// Called only from the desktop app's Approve button for a screen task.
    pub fn by_local_press(task: &str) -> Result<Self, Refusal> {
        let task = task.trim();
        if task.is_empty() || task.chars().count() > 1000 {
            return Err(Refusal::BadName);
        }
        Ok(Self { task: task.to_string(), started: Instant::now(), steps: 0, last_pointer: None, stopped: None })
    }

    pub fn steps(&self) -> u32 {
        self.steps
    }
    pub fn stopped(&self) -> Option<&str> {
        self.stopped.as_deref()
    }
    pub fn stop(&mut self, why: &str) {
        if self.stopped.is_none() {
            self.stopped = Some(why.to_string());
        }
    }

    /// Check one action against the rules and the computer's state now.
    /// On Ok, the caller performs it and then calls `performed`.
    pub fn check(&mut self, action: &Action, ctx: &ScreenContext) -> Result<(), Refusal> {
        if self.stopped.is_some() {
            return Err(Refusal::NotApproved);
        }
        if self.steps >= MAX_STEPS || self.started.elapsed() > MAX_DURATION {
            self.stop("the task reached its limit of steps or minutes");
            return Err(Refusal::TooLarge);
        }
        // THE PERSON TOOK THE MOUSE: stop, never fight them for it.
        if let (Some((lx, ly)), Some((px, py))) = (self.last_pointer, ctx.pointer) {
            if (lx - px).abs() > TAKEOVER_PIXELS || (ly - py).abs() > TAKEOVER_PIXELS {
                self.stop("you moved the mouse, so Pilot stopped");
                return Err(Refusal::NotApproved);
            }
        }
        if !matches!(action, Action::Screenshot | Action::Wait { .. }) && security_window(ctx.front_app.as_deref(), ctx.front_title.as_deref()) {
            return Err(Refusal::Denied("a security, privacy or password window is in front"));
        }
        if action.uses_keyboard() {
            if ctx.password_field {
                return Err(Refusal::Denied("a password field has the keyboard"));
            }
            if let Some(app) = &ctx.front_app {
                if is_shell_like(app) {
                    return Err(Refusal::Denied("never types into a terminal, a registry editor or a password manager"));
                }
            }
        }
        let (w, h) = ctx.screen;
        let on_screen = |x: i32, y: i32| x >= 0 && y >= 0 && (w == 0 || x < w) && (h == 0 || y < h);
        match action {
            Action::Move { x, y } | Action::Click { x, y, .. } | Action::Scroll { x, y, .. } if !on_screen(*x, *y) => {
                return Err(Refusal::OutsideAllowed);
            }
            Action::Type { text } if text.chars().count() > MAX_TYPED_CHARS || text.contains('\0') => return Err(Refusal::TooLarge),
            Action::Keys { keys } => {
                check_keys(keys)?;
            }
            Action::Wait { ms } if *ms > 10_000 => return Err(Refusal::TooLarge),
            _ => {}
        }
        Ok(())
    }

    /// After an action ran: count it, and remember where it left the pointer.
    pub fn performed(&mut self, action: &Action, pointer_after: Option<(i32, i32)>) {
        self.steps += 1;
        self.last_pointer = match action {
            Action::Move { x, y } | Action::Click { x, y, .. } | Action::Scroll { x, y, .. } => Some((*x, *y)),
            _ => pointer_after.or(self.last_pointer),
        };
    }
}

/// An app name as it may be reported up (the same alphabet as `apps`).
pub fn front_app_label(raw: &str) -> Option<String> {
    app_name(raw).ok()
}
