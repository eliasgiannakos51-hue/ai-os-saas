//! Run: cargo test (in apps/iowork/core). §9: screen, mouse, keyboard.

use iowork_core::guard::Refusal;
use iowork_core::screen::{check_keys, Action, MouseButton, ScreenContext, ScreenSession, MAX_STEPS};

fn ctx() -> ScreenContext {
    ScreenContext { password_field: false, front_app: Some("Steam".into()), front_title: None, pointer: None, screen: (1920, 1080) }
}
fn click(x: i32, y: i32) -> Action {
    Action::Click { x, y, button: MouseButton::Left, double: false }
}

#[test]
fn a_session_only_starts_from_a_press_with_a_task() {
    assert!(ScreenSession::by_local_press("").is_err());
    assert!(ScreenSession::by_local_press(&"x".repeat(1001)).is_err());
    assert!(ScreenSession::by_local_press("switch to the other game").is_ok());
}

#[test]
fn never_types_into_a_password_field() {
    let mut s = ScreenSession::by_local_press("log in").unwrap();
    let c = ScreenContext { password_field: true, ..ctx() };
    assert!(matches!(s.check(&Action::Type { text: "hunter2".into() }, &c), Err(Refusal::Denied(_))));
    assert!(matches!(s.check(&Action::Keys { keys: vec!["enter".into()] }, &c), Err(Refusal::Denied(_))));
    // a click is still allowed: the person may want the field focused, not filled
    assert!(s.check(&click(10, 10), &c).is_ok());
}

#[test]
fn never_types_into_a_shell_or_password_manager() {
    let mut s = ScreenSession::by_local_press("x").unwrap();
    for app in ["Terminal", "cmd.exe", "PowerShell", "Windows Terminal", "iTerm2", "Keychain Access", "1Password", "regedit.exe"] {
        let c = ScreenContext { front_app: Some(app.into()), ..ctx() };
        assert!(matches!(s.check(&Action::Type { text: "rm -rf ~".into() }, &c), Err(Refusal::Denied(_))), "{app}");
    }
    assert!(s.check(&Action::Type { text: "hello".into() }, &ctx()).is_ok());
}

#[test]
fn run_boxes_task_killers_and_locks_are_never_pressed() {
    for combo in [vec!["win", "r"], vec!["meta", "x"], vec!["ctrl", "alt", "del"], vec!["ctrl", "shift", "esc"], vec!["cmd", "option", "esc"], vec!["cmd", "ctrl", "q"]] {
        let keys: Vec<String> = combo.iter().map(|s| s.to_string()).collect();
        assert!(matches!(check_keys(&keys), Err(Refusal::Denied(_))), "{combo:?}");
    }
    for ok in [vec!["ctrl", "c"], vec!["cmd", "tab"], vec!["alt", "tab"], vec!["enter"], vec!["f11"], vec!["space"]] {
        let keys: Vec<String> = ok.iter().map(|s| s.to_string()).collect();
        assert!(check_keys(&keys).is_ok(), "{ok:?}");
    }
    for bad in [vec![], vec!["rm -rf"], vec!["a", "b", "c", "d", "e"], vec!["printscreen-and-more"]] {
        let keys: Vec<String> = bad.iter().map(|s| s.to_string()).collect();
        assert!(check_keys(&keys).is_err(), "{bad:?}");
    }
}

#[test]
fn moving_the_mouse_yourself_stops_pilot() {
    let mut s = ScreenSession::by_local_press("x").unwrap();
    let a = click(100, 100);
    assert!(s.check(&a, &ctx()).is_ok());
    s.performed(&a, None);
    // pointer still where Pilot left it: fine
    assert!(s.check(&click(200, 200), &ScreenContext { pointer: Some((101, 99)), ..ctx() }).is_ok());
    // the person grabbed it
    assert!(s.check(&click(200, 200), &ScreenContext { pointer: Some((700, 400)), ..ctx() }).is_err());
    assert!(s.stopped().is_some());
    assert!(s.check(&Action::Screenshot, &ctx()).is_err(), "a stopped session stays stopped");
}

#[test]
fn off_screen_and_oversized_actions_are_refused() {
    let mut s = ScreenSession::by_local_press("x").unwrap();
    assert_eq!(s.check(&click(-1, 5), &ctx()), Err(Refusal::OutsideAllowed));
    assert_eq!(s.check(&click(5000, 5), &ctx()), Err(Refusal::OutsideAllowed));
    assert_eq!(s.check(&Action::Type { text: "x".repeat(2001) }, &ctx()), Err(Refusal::TooLarge));
    assert_eq!(s.check(&Action::Wait { ms: 60_000 }, &ctx()), Err(Refusal::TooLarge));
}

#[test]
fn a_session_has_a_ceiling_and_a_stop() {
    let mut s = ScreenSession::by_local_press("x").unwrap();
    for _ in 0..MAX_STEPS {
        assert!(s.check(&Action::Screenshot, &ctx()).is_ok());
        s.performed(&Action::Screenshot, None);
    }
    assert_eq!(s.check(&Action::Screenshot, &ctx()), Err(Refusal::TooLarge));
    let mut s2 = ScreenSession::by_local_press("y").unwrap();
    s2.stop("Stop everything");
    assert_eq!(s2.check(&Action::Screenshot, &ctx()), Err(Refusal::NotApproved));
}

#[test]
fn security_windows_are_never_touched() {
    use iowork_core::screen::security_window;
    let mut s = ScreenSession::by_local_press("x").unwrap();
    for (app, title) in [("System Settings", "Privacy & Security"), ("Settings", "Windows Update"), ("Windows Security", ""), ("Keychain Access", ""), ("SystemSettings.exe", "Accounts"), ("Ρυθμίσεις συστήματος", "Απόρρητο και ασφάλεια")] {
        let c = ScreenContext { front_app: Some(app.into()), front_title: Some(title.into()), ..ctx() };
        assert!(security_window(Some(app), Some(title)), "{app} / {title}");
        assert!(matches!(s.check(&click(10, 10), &c), Err(Refusal::Denied(_))), "{app}");
    }
    // ordinary settings pages and apps are fine
    for (app, title) in [("System Settings", "Sound"), ("Settings", "Display"), ("Steam", "Library")] {
        assert!(!security_window(Some(app), Some(title)), "{app} / {title}");
    }
}
