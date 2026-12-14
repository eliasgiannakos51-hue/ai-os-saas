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
    /// A folder the guard already resolved inside an allowed one.
    fn open_folder(&self, _real: &std::path::Path) -> Result<(), Refusal> {
        Err(Refusal::Io("not available here".into()))
    }
    /// The main screen as PNG bytes (the desktop app supplies the eyes).
    fn screenshot_png(&self) -> Result<Vec<u8>, Refusal> {
        Err(Refusal::Io("not available here".into()))
    }
    /// A page system::web_page already checked, in the default browser.
    fn open_url(&self, _url: &str) -> Result<(), Refusal> {
        Err(Refusal::Io("not available here".into()))
    }
}

pub struct SystemLauncher;

/// FINDING AN APP BY ITS NAME ON WINDOWS, without a shell. `start <name>`
/// knows only a few registered names and, for any other, opens an error box
/// that waits for a click (found 2026-12-04, before anyone ran it). So the
/// app is looked up among the Start menu's own shortcuts — what the person
/// would click — exact name first, then the shortest name that contains it.
pub fn best_shortcut(name: &str, shortcuts: &[std::path::PathBuf]) -> Option<std::path::PathBuf> {
    let want = name.trim().to_lowercase();
    let stem = |p: &std::path::PathBuf| p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    // Uninstallers and help files are never what "open X" means.
    let usable = |p: &&std::path::PathBuf| {
        let s = stem(p);
        !s.contains("uninstall") && !s.contains("readme") && !s.contains("help") && !s.contains("website")
    };
    if let Some(p) = shortcuts.iter().filter(usable).find(|p| stem(p) == want) {
        return Some(p.clone());
    }
    shortcuts
        .iter()
        .filter(usable)
        .filter(|p| stem(p).contains(&want))
        .min_by_key(|p| stem(p).len())
        .cloned()
}

/// The running program a name means, among the image names Windows lists
/// (e.g. "Microsoft Excel" → "EXCEL.EXE", "Spotify" → "Spotify.exe").
pub fn pick_process(name: &str, images: &[String]) -> Option<String> {
    let n = key(name);
    let squashed: String = n.chars().filter(|c| !c.is_whitespace()).collect();
    let last = n.split_whitespace().last().unwrap_or(&n).to_string();
    for want in [n.clone(), squashed, last] {
        if let Some(img) = images.iter().find(|i| key(i) == want) {
            return Some(img.clone());
        }
    }
    None
}

fn status(cmd: &mut std::process::Command) -> Result<(), Refusal> {
    match cmd.status() {
        Ok(s) if s.success() => Ok(()),
        Ok(_) => Err(Refusal::Missing),
        Err(e) => Err(Refusal::Io(e.to_string())),
    }
}

#[cfg(windows)]
fn collect_shortcuts(dir: &std::path::Path, depth: usize, out: &mut Vec<std::path::PathBuf>) {
    if depth > 4 || out.len() > 5000 {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        match e.file_type() {
            Ok(t) if t.is_dir() => collect_shortcuts(&p, depth + 1, out),
            Ok(t) if t.is_file() && p.extension().map(|x| x.eq_ignore_ascii_case("lnk")).unwrap_or(false) => out.push(p),
            _ => {}
        }
    }
}

/// Apple's own name for a built-in Mac app said in Greek (or in lower case),
/// for `open -a`, which looks apps up by their bundle name.
pub fn apple_name(name: &str) -> Option<&'static str> {
    let n = name.trim().to_lowercase();
    const MAP: &[(&[&str], &str)] = &[
        (&["σημειώσεις", "σημειωσεις", "notes"], "Notes"),
        (&["αριθμομηχανή", "αριθμομηχανη", "calculator"], "Calculator"),
        (&["ημερολόγιο", "ημερολογιο", "calendar"], "Calendar"),
        (&["υπενθυμίσεις", "υπενθυμισεις", "reminders"], "Reminders"),
        (&["μουσική", "μουσικη", "music"], "Music"),
        (&["φωτογραφίες", "φωτογραφιες", "photos"], "Photos"),
        (&["χάρτες", "χαρτες", "maps"], "Maps"),
        (&["μηνύματα", "μηνυματα", "messages"], "Messages"),
        (&["αλληλογραφία", "αλληλογραφια", "mail"], "Mail"),
        (&["επαφές", "επαφες", "contacts"], "Contacts"),
        (&["προεπισκόπηση", "προεπισκοπηση", "preview"], "Preview"),
        (&["επεξεργασία κειμένου", "επεξεργασια κειμενου", "textedit"], "TextEdit"),
        (&["ρολόι", "ρολοι", "clock"], "Clock"),
        (&["καιρός", "καιρος", "weather"], "Weather"),
        (&["βιβλία", "βιβλια", "books"], "Books"),
        (&["σελίδες", "σελιδες", "pages"], "Pages"),
        (&["αριθμοί", "αριθμοι", "numbers"], "Numbers"),
        (&["σαφάρι", "safari"], "Safari"),
    ];
    MAP.iter().find(|(names, _)| names.contains(&n.as_str())).map(|(_, en)| *en)
}

impl Launcher for SystemLauncher {
    #[allow(unused_variables)]
    fn open(&self, name: &str) -> Result<(), Refusal> {
        let name = may_open(name)?;
        #[cfg(target_os = "macos")]
        {
            // A Greek Mac shows «Σημειώσεις», but `open -a` knows «Notes»
            // (2026-12-14): the shown name first, then Apple's own.
            let first = status(std::process::Command::new("/usr/bin/open").arg("-a").arg(&name));
            return match (first, apple_name(&name)) {
                (Err(Refusal::Missing), Some(en)) => status(std::process::Command::new("/usr/bin/open").arg("-a").arg(en)),
                (r, _) => r,
            };
        }
        #[cfg(windows)]
        {
            let mut found = Vec::new();
            for base in [std::env::var("ProgramData").ok().map(|p| format!(r"{p}\Microsoft\Windows\Start Menu\Programs")), std::env::var("APPDATA").ok().map(|p| format!(r"{p}\Microsoft\Windows\Start Menu\Programs"))].into_iter().flatten() {
                collect_shortcuts(std::path::Path::new(&base), 0, &mut found);
            }
            let lnk = best_shortcut(&name, &found).ok_or(Refusal::Missing)?;
            // explorer.exe opens the shortcut as a click would; its exit code means nothing.
            std::process::Command::new("explorer.exe").arg(&lnk).spawn().map_err(|e| Refusal::Io(e.to_string()))?;
            return Ok(());
        }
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
        {
            let out = std::process::Command::new("tasklist").args(["/FO", "CSV", "/NH"]).output().map_err(|e| Refusal::Io(e.to_string()))?;
            let images: Vec<String> = String::from_utf8_lossy(&out.stdout)
                .lines()
                .filter_map(|l| l.split("\",\"").next().map(|s| s.trim_matches('"').to_string()))
                .collect();
            let image = pick_process(&name, &images).ok_or(Refusal::Missing)?;
            may_quit(&image)?;
            return status(std::process::Command::new("taskkill").arg("/IM").arg(&image));
        }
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
    #[allow(unused_variables)]
    fn open_folder(&self, real: &std::path::Path) -> Result<(), Refusal> {
        #[cfg(target_os = "macos")]
        return status(std::process::Command::new("/usr/bin/open").arg(real));
        #[cfg(windows)]
        {
            // explorer.exe's exit code means nothing; it opened or showed why not.
            std::process::Command::new("explorer.exe").arg(real).spawn().map_err(|e| Refusal::Io(e.to_string()))?;
            return Ok(());
        }
        #[cfg(not(any(target_os = "macos", windows)))]
        return status(std::process::Command::new("xdg-open").arg(real));
    }
    #[allow(unused_variables)]
    fn open_url(&self, url: &str) -> Result<(), Refusal> {
        // An argument, never a shell line: the URL is one checked word.
        #[cfg(target_os = "macos")]
        return status(std::process::Command::new("/usr/bin/open").arg(url));
        #[cfg(windows)]
        {
            std::process::Command::new("explorer.exe").arg(url).spawn().map_err(|e| Refusal::Io(e.to_string()))?;
            return Ok(());
        }
        #[cfg(not(any(target_os = "macos", windows)))]
        return status(std::process::Command::new("xdg-open").arg(url));
    }
}
