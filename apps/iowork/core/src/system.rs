//! §9 — SETTINGS, INSTALL, UNINSTALL, RESTART: named operations only.
//!
//! The owner, 2026-12-03: «κάν' το να έχει τα πάντα, και βάλ' του την
//! απαραίτητη ασφάλεια για να μη γίνει κάτι στον υπολογιστή». So each of
//! these is one fixed call with checked values — never a command line
//! built from text — and each one is a change, so each one waits for the
//! press in the app (ops.rs). On top of that:
//!
//! - SETTINGS: only `Setting` (volume, dark mode) and opening one of
//!   `SETTINGS_PAGES`. Security, privacy, users, passwords, firewall,
//!   updates and recovery are not on the list and cannot be named.
//! - INSTALL: only from the system's official catalogue — Windows' winget
//!   (Microsoft's own source, `--source winget`), on a Mac Homebrew when
//!   it is installed, otherwise the App Store page, where the person
//!   presses Get. Never a URL, never a downloaded file.
//! - UNINSTALL: never a part of the system (`PROTECTED_PACKAGES`). On a Mac
//!   the app goes to the Trash (it can be dragged back); on Windows winget
//!   removes it, which cannot be undone — `ops::Op::irreversible` says so
//!   and the app asks twice.
//! - RESTART: never at once. The app counts down 60 seconds with Cancel,
//!   and programs may still ask to save.
//!
//! A value is passed as ONE argument of a fixed program, and a package id
//! may not start with "-", so it can never become an option.

use crate::apps::app_name;
use crate::guard::Refusal;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Setting {
    /// 0–100.
    Volume(u8),
    DarkMode(bool),
}

/// Settings pages that may be opened. Nothing about security, privacy,
/// users, passwords, firewall, updates or recovery.
pub const SETTINGS_PAGES: &[&str] = &[
    "display", "sound", "network", "bluetooth", "notifications", "wallpaper", "battery", "keyboard", "mouse", "apps",
];

/// Parts of the system that are never uninstalled. Lower case; a package
/// whose id starts with one of these is refused.
pub const PROTECTED_PACKAGES: &[&str] = &[
    "microsoft.windows", "microsoft.vcredist", "microsoft.vclibs", "microsoft.dotnet", "microsoft.ui.",
    "microsoft.desktopappinstaller", "microsoft.edge", "microsoft.webview2", "microsoft.defender", "microsoft.directx",
    "microsoft.appinstaller", "microsoft.store", "microsoft.windowsstore",
    "safari", "finder", "app store", "system settings", "system preferences", "iowork",
];

pub fn setting_page(raw: &str) -> Result<&'static str, Refusal> {
    let k = raw.trim().to_lowercase();
    SETTINGS_PAGES.iter().find(|p| **p == k).copied().ok_or(Refusal::Denied("not a settings page Pilot may open"))
}

/// A catalogue id or an app name: letters, digits, space and `. _ + -`,
/// never starting with `-` or `.` (so never an option).
pub fn package_id(raw: &str) -> Result<String, Refusal> {
    let id = raw.trim();
    if id.is_empty() || id.chars().count() > 100 || id.starts_with('-') || id.starts_with('.') || id.contains("..") {
        return Err(Refusal::BadName);
    }
    if !id.chars().all(|c| c.is_alphanumeric() || matches!(c, ' ' | '.' | '_' | '+' | '-')) {
        return Err(Refusal::BadName);
    }
    Ok(id.to_string())
}

pub fn may_uninstall(raw: &str) -> Result<String, Refusal> {
    let id = package_id(raw)?;
    let k = id.to_lowercase();
    if PROTECTED_PACKAGES.iter().any(|p| k.starts_with(p)) {
        return Err(Refusal::Denied("part of the system"));
    }
    Ok(id)
}

#[allow(dead_code)]
fn status(cmd: &mut std::process::Command) -> Result<(), Refusal> {
    match cmd.status() {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(Refusal::Io(format!("the system answered {s}"))),
        Err(e) => Err(Refusal::Io(e.to_string())),
    }
}

/// The real calls, one per operation. Used by apps::SystemLauncher.
pub mod real {
    #[allow(unused_imports)]
    use super::{app_name, may_uninstall, package_id, setting_page, status, Refusal, Setting};
    #[allow(unused_imports)]
    use std::process::Command;

    #[allow(unused_variables)]
    pub fn set(setting: &Setting) -> Result<(), Refusal> {
        #[cfg(target_os = "macos")]
        {
            let script = match setting {
                Setting::Volume(v) => format!("set volume output volume {}", (*v).min(100)),
                Setting::DarkMode(on) => format!("tell application \"System Events\" to tell appearance preferences to set dark mode to {on}"),
            };
            return status(Command::new("/usr/bin/osascript").arg("-e").arg(script));
        }
        #[cfg(windows)]
        {
            match setting {
                Setting::DarkMode(on) => {
                    let light = if *on { "0" } else { "1" };
                    for name in ["AppsUseLightTheme", "SystemUsesLightTheme"] {
                        status(Command::new("reg").args(["add", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "/v", name, "/t", "REG_DWORD", "/d", light, "/f"]))?;
                    }
                    return Ok(());
                }
                Setting::Volume(v) => {
                    // The volume keys, pressed by a fixed script: 50 down (to 0), then up to v (each press is 2%).
                    let ups = ((*v).min(100) as u32) / 2;
                    let script = format!("$w = New-Object -ComObject WScript.Shell; 1..50 | % {{ $w.SendKeys([char]174) }}; 1..{ups} | % {{ $w.SendKeys([char]175) }}");
                    if ups == 0 {
                        return status(Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", "$w = New-Object -ComObject WScript.Shell; 1..50 | % { $w.SendKeys([char]174) }"]));
                    }
                    return status(Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &script]));
                }
            }
        }
        #[allow(unreachable_code)]
        Err(Refusal::Io("not available on this system".into()))
    }

    #[allow(unused_variables)]
    pub fn open_settings(page: &str) -> Result<(), Refusal> {
        let page = setting_page(page)?;
        #[cfg(target_os = "macos")]
        {
            let pane = match page {
                "display" => "com.apple.preference.displays",
                "sound" => "com.apple.preference.sound",
                "network" => "com.apple.preference.network",
                "bluetooth" => "com.apple.preferences.Bluetooth",
                "notifications" => "com.apple.preference.notifications",
                "wallpaper" => "com.apple.preference.desktopscreeneffect",
                "battery" => "com.apple.preference.battery",
                "keyboard" => "com.apple.preference.keyboard",
                "mouse" => "com.apple.preference.mouse",
                _ => "com.apple.preference.general",
            };
            return status(Command::new("/usr/bin/open").arg(format!("x-apple.systempreferences:{pane}")));
        }
        #[cfg(windows)]
        {
            let uri = match page {
                "display" => "ms-settings:display",
                "sound" => "ms-settings:sound",
                "network" => "ms-settings:network",
                "bluetooth" => "ms-settings:bluetooth",
                "notifications" => "ms-settings:notifications",
                "wallpaper" => "ms-settings:personalization-background",
                "battery" => "ms-settings:batterysaver",
                "keyboard" => "ms-settings:typing",
                "mouse" => "ms-settings:mousetouchpad",
                _ => "ms-settings:appsfeatures",
            };
            return status(Command::new("explorer.exe").arg(uri)).or(Ok(()));
        }
        #[allow(unreachable_code)]
        Err(Refusal::Io("not available on this system".into()))
    }

    #[allow(unused_variables)]
    pub fn install(id: &str) -> Result<(), Refusal> {
        let id = package_id(id)?;
        #[cfg(windows)]
        return status(Command::new("winget").args(["install", "--id"]).arg(&id).args([
            "--exact", "--source", "winget", "--silent", "--disable-interactivity",
            "--accept-package-agreements", "--accept-source-agreements",
        ]));
        #[cfg(target_os = "macos")]
        {
            for brew in ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"] {
                if std::path::Path::new(brew).exists() && !id.contains(' ') {
                    return status(Command::new(brew).args(["install", "--cask"]).arg(&id));
                }
            }
            // No Homebrew: the App Store's own page; the person presses Get.
            let q: String = id.chars().map(|c| if c == ' ' { '+' } else { c }).collect();
            return status(Command::new("/usr/bin/open").arg(format!("macappstore://search.itunes.apple.com/WebObjects/MZSearch.woa/wa/search?q={q}")));
        }
        #[allow(unreachable_code)]
        Err(Refusal::Io("not available on this system".into()))
    }

    #[allow(unused_variables)]
    pub fn uninstall(id: &str) -> Result<(), Refusal> {
        let id = may_uninstall(id)?;
        #[cfg(windows)]
        return status(Command::new("winget").args(["uninstall", "--id"]).arg(&id).args(["--exact", "--silent", "--disable-interactivity"]));
        #[cfg(target_os = "macos")]
        {
            // An app in /Applications, to the Trash through Finder: it can be dragged back.
            let name = app_name(&id)?;
            let path = std::path::PathBuf::from("/Applications").join(format!("{name}.app"));
            let meta = std::fs::symlink_metadata(&path).map_err(|_| Refusal::Missing)?;
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return Err(Refusal::Missing);
            }
            return status(Command::new("/usr/bin/osascript").arg("-e").arg(format!("tell application \"Finder\" to delete POSIX file \"{}\"", path.display())));
        }
        #[allow(unreachable_code)]
        Err(Refusal::Io("not available on this system".into()))
    }

    /// Called by the app only after its 60-second countdown ran out uncancelled.
    pub fn restart() -> Result<(), Refusal> {
        #[cfg(target_os = "macos")]
        return status(Command::new("/usr/bin/osascript").arg("-e").arg("tell application \"System Events\" to restart"));
        #[cfg(windows)]
        return status(Command::new("shutdown").args(["/r", "/t", "10", "/c", "IOWork: restart approved on this computer"]));
        #[allow(unreachable_code)]
        Err(Refusal::Io("not available on this system".into()))
    }
}

/// Recipients one written email may have.
pub const MAX_RECIPIENTS: usize = 20;

/// One plain address: name@domain.tld, nothing that could end the link
/// early or add a header (no ?, &, %, quotes, spaces, commas or angle brackets).
pub fn email_address(a: &str) -> bool {
    let a = a.trim();
    let Some((user, domain)) = a.split_once('@') else { return false };
    let plain = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || "._+-".contains(c));
    a.len() <= 254 && plain(user) && plain(domain) && domain.contains('.') && !domain.starts_with(['.', '-']) && !domain.ends_with(['.', '-'])
}

/// The mailto: link that opens the computer's mail app with the email
/// written in it — and nothing else: only `subject` and `body` are ever
/// set (no cc/bcc smuggled in a subject, no attachment parameters), each
/// percent-encoded whole. Never sends: the mail app waits for the person.
pub fn mail_link(to: &[String], subject: &str, body: &str) -> Result<String, Refusal> {
    if to.is_empty() || to.len() > MAX_RECIPIENTS || !to.iter().all(|a| email_address(a)) {
        return Err(Refusal::Io("an email needs one to twenty plain addresses (name@example.com)".into()));
    }
    if subject.chars().count() > 300 || body.chars().count() > 20_000 {
        return Err(Refusal::TooLarge);
    }
    fn enc(s: &str) -> String {
        let mut out = String::with_capacity(s.len() * 3);
        for b in s.replace("\r\n", "\n").replace('\n', "\r\n").bytes() {
            if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                out.push(b as char);
            } else {
                out.push_str(&format!("%{b:02X}"));
            }
        }
        out
    }
    let to: Vec<String> = to.iter().map(|a| a.trim().to_string()).collect();
    Ok(format!("mailto:{}?subject={}&body={}", to.join(","), enc(subject), enc(body)))
}

/// A web page IOWork may open on the computer: https:// only (no file:,
/// no javascript:, no app schemes that could run something), one line, no
/// spaces or quotes, at most 2000 characters, with a host.
pub fn web_page(url: &str) -> Result<String, Refusal> {
    let u = url.trim();
    let bad = || Refusal::Io("only an https:// web page can be opened".into());
    let rest = u.strip_prefix("https://").ok_or_else(bad)?;
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if u.len() > 2000 || host.is_empty() || host.starts_with('-') || u.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"' || c == '\'' || c == '`' || c == '\\') {
        return Err(bad());
    }
    Ok(u.to_string())
}
