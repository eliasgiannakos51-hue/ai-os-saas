//! Run: cargo test (in apps/iowork/core). §9: apps by name, behind approval.

use iowork_core::apps::{app_name, may_open, may_quit, Launcher};
use iowork_core::guard::{Refusal, Roots};
use iowork_core::ops::{execute_read, execute_with, ApprovedPlan, Op, Plan};
use std::cell::RefCell;
use std::fs;

#[derive(Default)]
struct Recorder(RefCell<Vec<String>>);
impl Launcher for Recorder {
    fn open(&self, name: &str) -> Result<(), Refusal> {
        self.0.borrow_mut().push(format!("open {name}"));
        Ok(())
    }
    fn quit(&self, name: &str) -> Result<(), Refusal> {
        self.0.borrow_mut().push(format!("quit {name}"));
        Ok(())
    }
}

#[test]
fn names_cannot_carry_a_command() {
    for ok in ["Microsoft Excel", "Spotify", "Google Chrome", "Visual Studio Code", "Notepad++", "Word (Preview)", "Τηλεγράφημα"] {
        assert!(app_name(ok).is_ok(), "{ok}");
    }
    for bad in ["", "a & calc", "x\"; rm -rf /", "../../bin/sh", "/Applications/Calculator.app", "C:\\Windows\\cmd.exe", "a|b", "%COMSPEC%", "x'y", "-a Terminal", ".hidden", "a\nb", &"x".repeat(81)] {
        assert_eq!(app_name(bad), Err(Refusal::BadName), "{bad:?}");
    }
}

#[test]
fn shells_and_security_tools_are_never_opened() {
    for n in ["Terminal", "cmd", "PowerShell", "powershell.exe", "regedit", "Keychain Access", "iTerm.app"] {
        assert!(matches!(may_open(n), Err(Refusal::Denied(_))), "{n}");
    }
    assert!(may_open("Calculator").is_ok());
}

#[test]
fn system_processes_are_never_closed() {
    for n in ["explorer.exe", "Finder", "lsass", "WindowServer", "Dock", "svchost.exe", "IOWork"] {
        assert!(matches!(may_quit(n), Err(Refusal::Denied(_))), "{n}");
    }
    assert!(may_quit("Spotify").is_ok());
}

#[test]
fn apps_open_and_close_only_with_approval() {
    let roots = Roots::new();
    let rec = Recorder::default();
    for op in [Op::OpenApp { name: "Spotify".into() }, Op::QuitApp { name: "Spotify".into() }] {
        assert!(op.changes_something());
        assert_eq!(execute_read(&roots, &op), Err(Refusal::NotApproved));
    }
    assert!(rec.0.borrow().is_empty());
    let plan = Plan { id: "a1".into(), ops: vec![
        Op::OpenApp { name: "Spotify".into() },
        Op::QuitApp { name: "Spotify".into() },
        Op::OpenApp { name: "Terminal".into() },
        Op::QuitApp { name: "Finder".into() },
    ] };
    let out = execute_with(&roots, ApprovedPlan::by_local_press(plan).unwrap(), &rec);
    assert!(out[0].is_ok() && out[1].is_ok());
    assert!(out[2].is_err() && out[3].is_err());
    assert_eq!(*rec.0.borrow(), vec!["open Spotify".to_string(), "quit Spotify".to_string()]);
}

#[test]
fn folders_are_named_by_label_never_by_full_path() {
    let base = std::env::temp_dir().join(format!("iowork-labels-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    for d in ["one/Documents", "two/Documents", "Photos"] {
        fs::create_dir_all(base.join(d)).unwrap();
    }
    let mut roots = Roots::new();
    let d1 = roots.allow(&base.join("one/Documents")).unwrap();
    let d2 = roots.allow(&base.join("two/Documents")).unwrap();
    let ph = roots.allow(&base.join("Photos")).unwrap();
    assert_eq!(roots.labels(), vec!["Documents", "Documents (2)", "Photos"]);
    assert_eq!(roots.from_label("Documents/a/b.txt").unwrap(), d1.join("a").join("b.txt"));
    assert_eq!(roots.from_label("Documents (2)/x").unwrap(), d2.join("x"));
    assert_eq!(roots.from_label("Photos").unwrap(), ph);
    assert_eq!(roots.from_label("Music/x"), Err(Refusal::OutsideAllowed));
    assert_eq!(roots.from_label("/etc/passwd"), Err(Refusal::OutsideAllowed));
    assert_eq!(roots.from_label("Documentsx/y"), Err(Refusal::OutsideAllowed));
    // a label path with .. still meets the guard afterwards
    let escaped = roots.from_label("Photos/../one/Documents").unwrap();
    assert!(roots.existing(&escaped).is_ok()); // inside Documents: allowed
    let out = roots.from_label("Photos/../../").unwrap();
    assert_eq!(roots.existing(&out), Err(Refusal::OutsideAllowed));
}

#[test]
fn windows_finds_apps_by_their_start_menu_shortcut() {
    use iowork_core::apps::best_shortcut;
    use std::path::PathBuf;
    let s: Vec<PathBuf> = ["Steam/Steam.lnk", "Steam/Uninstall Steam.lnk", "Spotify.lnk", "Microsoft Office/Excel.lnk", "Discord Inc/Discord.lnk", "Discord Inc/Discord Website.lnk", "Visual Studio Code/Visual Studio Code.lnk"]
        .iter().map(PathBuf::from).collect();
    assert_eq!(best_shortcut("steam", &s), Some(PathBuf::from("Steam/Steam.lnk")));
    assert_eq!(best_shortcut("Excel", &s), Some(PathBuf::from("Microsoft Office/Excel.lnk")));
    assert_eq!(best_shortcut("discord", &s), Some(PathBuf::from("Discord Inc/Discord.lnk")));
    assert_eq!(best_shortcut("Visual Studio", &s), Some(PathBuf::from("Visual Studio Code/Visual Studio Code.lnk")));
    assert_eq!(best_shortcut("Photoshop", &s), None);
    // never the uninstaller
    let only_uninstall: Vec<PathBuf> = vec![PathBuf::from("Uninstall Steam.lnk")];
    assert_eq!(best_shortcut("steam", &only_uninstall), None);
}

#[test]
fn windows_closes_the_process_a_name_means() {
    use iowork_core::apps::pick_process;
    let imgs: Vec<String> = ["explorer.exe", "EXCEL.EXE", "Spotify.exe", "steamwebhelper.exe", "steam.exe", "Code.exe"].iter().map(|s| s.to_string()).collect();
    assert_eq!(pick_process("Microsoft Excel", &imgs).as_deref(), Some("EXCEL.EXE"));
    assert_eq!(pick_process("Spotify", &imgs).as_deref(), Some("Spotify.exe"));
    assert_eq!(pick_process("Steam", &imgs).as_deref(), Some("steam.exe"));
    assert_eq!(pick_process("Photoshop", &imgs), None);
}

#[test]
fn a_folder_is_found_by_the_name_the_person_says() {
    let base = std::env::temp_dir().join(format!("iowork-alias-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    for d in ["Documents", "Pictures"] {
        fs::create_dir_all(base.join(d)).unwrap();
    }
    let mut roots = Roots::new();
    let docs = roots.allow(&base.join("Documents")).unwrap();
    let pics = roots.allow(&base.join("Pictures")).unwrap();
    assert_eq!(roots.from_label("Έγγραφα/Δοκιμή IOWork/a.txt").unwrap(), docs.join("Δοκιμή IOWork").join("a.txt"));
    assert_eq!(roots.from_label("documents/x").unwrap(), docs.join("x"));
    assert_eq!(roots.from_label("Εικόνες").unwrap(), pics);
    assert_eq!(roots.from_label("Λήψεις/x"), Err(Refusal::OutsideAllowed), "Downloads was not allowed");
    assert_eq!(roots.from_label("Μουσική"), Err(Refusal::OutsideAllowed));
}

#[test]
fn a_greek_mac_app_name_finds_apples_own() {
    // 2026-12-14: a Greek Mac shows «Σημειώσεις»; `open -a` knows «Notes».
    assert_eq!(iowork_core::apps::apple_name("Σημειώσεις"), Some("Notes"));
    assert_eq!(iowork_core::apps::apple_name(" αριθμομηχανή "), Some("Calculator"));
    assert_eq!(iowork_core::apps::apple_name("Steam"), None);
}
