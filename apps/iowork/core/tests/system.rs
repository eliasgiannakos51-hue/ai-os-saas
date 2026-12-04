//! Run: cargo test (in apps/iowork/core). §9: settings, install, uninstall, restart.

use iowork_core::apps::Launcher;
use iowork_core::guard::{Refusal, Roots};
use iowork_core::ops::{execute_read, execute_with, ApprovedPlan, Op, Plan};
use iowork_core::system::{may_uninstall, package_id, setting_page, Setting};
use std::cell::RefCell;

#[derive(Default)]
struct Rec(RefCell<Vec<String>>);
impl Launcher for Rec {
    fn open(&self, n: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("open {n}")); Ok(()) }
    fn quit(&self, n: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("quit {n}")); Ok(()) }
    fn set(&self, s: &Setting) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("set {s:?}")); Ok(()) }
    fn open_settings(&self, p: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("settings {p}")); Ok(()) }
    fn install(&self, i: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("install {i}")); Ok(()) }
    fn uninstall(&self, i: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("uninstall {i}")); Ok(()) }
}

fn run(ops: Vec<Op>, rec: &Rec) -> Vec<Result<iowork_core::ops::Output, Refusal>> {
    execute_with(&Roots::new(), ApprovedPlan::by_local_press(Plan { id: "s1".into(), ops }).unwrap(), rec)
}

#[test]
fn security_pages_cannot_be_named() {
    for ok in ["sound", "Display", "bluetooth", "wallpaper"] {
        assert!(setting_page(ok).is_ok(), "{ok}");
    }
    for bad in ["privacy", "security", "users", "passwords", "firewall", "update", "recovery", "ms-settings:privacy", "../x"] {
        assert!(setting_page(bad).is_err(), "{bad}");
    }
}

#[test]
fn a_package_can_never_become_an_option_or_a_command() {
    for ok in ["Spotify.Spotify", "Valve.Steam", "Mozilla.Firefox", "visual-studio-code", "Google Chrome"] {
        assert!(package_id(ok).is_ok(), "{ok}");
    }
    for bad in ["", "--source=evil", "-h", ".hidden", "a;b", "a && calc", "https://evil.example/x.exe", "C:\\x.exe", "a|b", "x\"y", "../x"] {
        assert!(package_id(bad).is_err(), "{bad:?}");
    }
}

#[test]
fn the_system_is_never_uninstalled() {
    for bad in ["Microsoft.Edge", "Microsoft.WindowsTerminal", "Microsoft.VCRedist.2015+.x64", "Microsoft.DotNet.Runtime.8", "Safari", "Finder", "IOWork"] {
        assert!(matches!(may_uninstall(bad), Err(Refusal::Denied(_))), "{bad}");
    }
    assert!(may_uninstall("Spotify.Spotify").is_ok());
}

#[test]
fn every_one_of_them_waits_for_the_press() {
    let rec = Rec::default();
    let ops = vec![
        Op::Setting { setting: Setting::Volume(30) },
        Op::OpenSettings { page: "sound".into() },
        Op::Install { package: "Valve.Steam".into() },
        Op::Uninstall { package: "Spotify.Spotify".into() },
        Op::Restart,
    ];
    for op in &ops {
        assert!(op.changes_something());
        assert_eq!(execute_read(&Roots::new(), op), Err(Refusal::NotApproved));
    }
    assert!(rec.0.borrow().is_empty());
    let out = run(ops, &rec);
    assert!(out[..4].iter().all(|r| r.is_ok()), "{out:?}");
    assert_eq!(out[4], Err(Refusal::NotApproved), "restart never runs from execute: only after the app's countdown");
    assert_eq!(rec.0.borrow().len(), 4);
}

#[test]
fn bad_values_are_refused_after_the_press_too() {
    let rec = Rec::default();
    let out = run(vec![
        Op::Setting { setting: Setting::Volume(250) },
        Op::OpenSettings { page: "privacy".into() },
        Op::Install { package: "--source evil".into() },
        Op::Uninstall { package: "Microsoft.Edge".into() },
    ], &rec);
    assert!(out.iter().all(|r| r.is_err()), "{out:?}");
    assert!(rec.0.borrow().is_empty());
}

#[test]
fn only_uninstall_and_restart_are_irreversible() {
    assert!(Op::Uninstall { package: "x".into() }.irreversible());
    assert!(Op::Restart.irreversible());
    assert!(!Op::Install { package: "x".into() }.irreversible());
    assert!(!Op::Trash { path: "x".into() }.irreversible(), "trash has undo");
}

#[test]
fn a_screenshot_is_saved_as_a_new_file_inside_an_allowed_folder_and_undo_puts_it_away() {
    use iowork_core::ops::{undo, Output};
    struct Eyes;
    impl Launcher for Eyes {
        fn open(&self, _n: &str) -> Result<(), Refusal> { Ok(()) }
        fn quit(&self, _n: &str) -> Result<(), Refusal> { Ok(()) }
        fn screenshot_png(&self) -> Result<Vec<u8>, Refusal> { Ok(b"\x89PNG fake".to_vec()) }
        fn open_folder(&self, _p: &std::path::Path) -> Result<(), Refusal> { Ok(()) }
    }
    let base = std::env::temp_dir().join(format!("iowork-shot-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    std::fs::create_dir_all(base.join("Pictures")).unwrap();
    std::fs::create_dir_all(base.join("outside")).unwrap();
    let mut roots = Roots::new();
    let pics = roots.allow(&base.join("Pictures")).unwrap();
    let plan = Plan { id: "shot1".into(), ops: vec![
        Op::Screenshot { folder: pics.clone() },
        Op::Screenshot { folder: base.join("outside") },
        Op::OpenFolder { path: pics.clone() },
        Op::OpenFolder { path: base.join("outside") },
    ] };
    assert!(Op::Screenshot { folder: pics.clone() }.changes_something());
    let out = execute_with(&roots, ApprovedPlan::by_local_press(plan).unwrap(), &Eyes);
    let Ok(Output::Found(saved)) = &out[0] else { panic!("{out:?}") };
    assert!(saved[0].starts_with(&pics) && saved[0].extension().unwrap() == "png");
    assert_eq!(std::fs::read(&saved[0]).unwrap(), b"\x89PNG fake");
    assert_eq!(out[1], Err(Refusal::OutsideAllowed));
    assert!(out[2].is_ok());
    assert_eq!(out[3], Err(Refusal::OutsideAllowed));
    assert_eq!(undo(&roots, "shot1").unwrap(), 1);
    assert!(!saved[0].exists());
}
