//! §9 OF THE PLAN — OPENING AND CLOSING APPS, BY NAME AND NOTHING ELSE.
//!
//! The owner's list (2026-12-03) asks for "open/close apps". The new rule 6
//! allows exactly that and no more: an installed app, named the way the
//! operating system names it, opened or politely closed. Never a path,
//! never a downloaded file, never arguments, never a process killed.
//!
//! A name is held to a narrow alphabet (letters in any script, digits,
//! space and `. - _ + ( )`), so it can never carry a quote, a separator, a
//! `&` or a `%` into the system call that opens it. Both calls receive the
//! name as ONE argument of a fixed program; nothing is joined into a
//! command line by hand.

use crate::guard::Refusal;

pub const MAX_APP_NAME: usize = 80;

/// Parts of the operating system that are never closed (§9: "never kill
/// system processes"). Lower case, without ".exe".
pub const SYSTEM_APPS: &[&str] = &[
    // Windows
    "explorer", "winlogon", "csrss", "lsass", "svchost", "services", "smss", "wininit", "dwm",
    "system", "registry", "msmpeng", "securityhealthservice", "taskmgr", "conhost", "fontdrvhost",
    // macOS
    "finder", "loginwindow", "windowserver", "dock", "systemuiserver", "controlcenter",
    "launchd", "kernel_task", "securityagent", "keychain access",
    // this app itself: closing it is the person's own button
    "iowork",
];

/// Apps that are never opened, because opening them is a security setting
/// or a shell (§9: never security settings; rule 6: never a shell).
pub const NEVER_OPEN: &[&str] = &[
    "terminal", "iterm", "iterm2", "cmd", "powershell", "pwsh", "wt", "windowsterminal", "bash", "sh", "zsh",
    "regedit", "gpedit", "secpol", "mmc", "keychain access", "passwords", "credential manager",
    "script editor", "automator", "wscript", "cscript", "mshta", "rundll32", "regsvr32", "control",
];

/// The name as it will be passed on, or why it is refused.
pub fn app_name(raw: &str) -> Result<String, Refusal> {
    let name = raw.trim();
    if name.is_empty() || name.chars().count() > MAX_APP_NAME {
        return Err(Refusal::BadName);
    }
    let ok = name.chars().all(|c| c.is_alphanumeric() || matches!(c, ' ' | '.' | '-' | '_' | '+' | '(' | ')'));
    if !ok || name.starts_with('.') || name.starts_with('-') || name.contains("..") {
        return Err(Refusal::BadName);
    }
    Ok(name.to_string())
}

fn key(name: &str) -> String {
    let l = name.to_lowercase();
    let l = l.strip_suffix(".exe").or_else(|| l.strip_suffix(".app")).unwrap_or(&l).to_string();
    l
}

pub fn may_open(name: &str) -> Result<String, Refusal> {
    let n = app_name(name)?;
    let k = key(&n);
    if NEVER_OPEN.iter().any(|d| *d == k) {
        return Err(Refusal::Denied("never opened"));
    }
    Ok(n)
}

pub fn may_quit(name: &str) -> Result<String, Refusal> {
    let n = app_name(name)?;
    if SYSTEM_APPS.iter().any(|d| *d == key(&n)) {
        return Err(Refusal::Denied("part of the system"));
    }
    Ok(n)
}

/// What actually opens and closes an app. Tests use a recorder; the app
/// uses `SystemLauncher`.
pub trait Launcher {
    fn open(&self, name: &str) -> Result<(), Refusal>;
    fn quit(&self, name: &str) -> Result<(), Refusal>;
    // §9's settings, install and uninstall (system.rs). A launcher that
    // cannot do them says so; it never pretends.
    fn set(&self, _setting: &crate::system::Setting) -> Result<(), Refusal> {
        Err(Refusal::Io("not available here".into()))
    }
    fn open_settings(&self, _page: &str) -> Result<(), Refusal> {
        Err(Refusal::Io("not available here".into()))
    }
    fn install(&self, _id: &str) -> Result<(), Refusal> {
        Err(Refusal::Io("not available here".into()))
    }
    fn uninstall(&self, _id: &str) -> Result<(), Refusal> {
        Err(Refusal::Io("not available here".into()))
    }
}

pub struct SystemLauncher;

fn status(cmd: &mut std::process::Command) -> Result<(), Refusal> {
    match cmd.status() {
        Ok(s) if s.success() => Ok(()),
        Ok(_) => Err(Refusal::Missing),
        Err(e) => Err(Refusal::Io(e.to_string())),
    }
}

impl Launcher for SystemLauncher {
    #[allow(unused_variables)]
    fn open(&self, name: &str) -> Result<(), Refusal> {
        let name = may_open(name)?;
        #[cfg(target_os = "macos")]
        return status(std::process::Command::new("/usr/bin/open").arg("-a").arg(&name));
        #[cfg(windows)]
        return status(std::process::Command::new("cmd").args(["/C", "start", ""]).arg(&name));
        #[cfg(not(any(target_os = "macos", windows)))]
        return status(std::process::Command::new("gtk-launch").arg(&name));
    }
    #[allow(unused_variables)]
    fn quit(&self, name: &str) -> Result<(), Refusal> {
        let name = may_quit(name)?;
        // A polite close: the app may ask to save. Never /F, never kill -9.
        #[cfg(target_os = "macos")]
        return status(std::process::Command::new("/usr/bin/osascript").arg("-e").arg(format!("tell application \"{name}\" to quit")));
        #[cfg(windows)]
        return status(std::process::Command::new("taskkill").arg("/IM").arg(format!("{}.exe", key(&name))));
        #[cfg(not(any(target_os = "macos", windows)))]
        return status(std::process::Command::new("pkill").arg("-TERM").arg("-x").arg(&name));
    }
    fn set(&self, setting: &crate::system::Setting) -> Result<(), Refusal> {
        crate::system::real::set(setting)
    }
    fn open_settings(&self, page: &str) -> Result<(), Refusal> {
        crate::system::real::open_settings(page)
    }
    fn install(&self, id: &str) -> Result<(), Refusal> {
        crate::system::real::install(id)
    }
    fn uninstall(&self, id: &str) -> Result<(), Refusal> {
        crate::system::real::uninstall(id)
    }
}
