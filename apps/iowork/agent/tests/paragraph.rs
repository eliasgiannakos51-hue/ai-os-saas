//! Run: node scripts/tests/iowork-paragraph.test.mjs (it runs this too), or
//! cargo test --test paragraph.
//!
//! The owner's test paragraph as the server stores it
//! (scripts/tests/fixtures/iowork-paragraph.json, written by that gate from
//! the real web code), run here by the real agent on real folders: a
//! "Documents" folder the person allowed and named «Έγγραφα», files written,
//! copied, renamed, moved, read, searched, a screenshot saved, then the
//! whole list undone. Apps, settings and the screen are recorded, not run:
//! those need a real desktop (they run in the app, apps/iowork/desktop).

use iowork_agent::agent::Agent;
use iowork_agent::wire::{Parsed, WireCommand};
use iowork_core::apps::Launcher;
use iowork_core::guard::{Refusal, Roots};
use iowork_core::system::Setting;
use serde_json::Value;
use std::cell::RefCell;
use std::fs;
use std::path::Path;

#[derive(Default)]
struct Desk(RefCell<Vec<String>>);
impl Launcher for Desk {
    fn open(&self, n: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("open {n}")); Ok(()) }
    fn quit(&self, n: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("quit {n}")); Ok(()) }
    fn set(&self, s: &Setting) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("set {s:?}")); Ok(()) }
    fn open_settings(&self, p: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("settings {p}")); Ok(()) }
    fn open_folder(&self, p: &Path) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("folder {}", p.file_name().unwrap().to_string_lossy())); Ok(()) }
    fn screenshot_png(&self) -> Result<Vec<u8>, Refusal> { Ok(b"\x89PNG test".to_vec()) }
}

#[test]
fn the_owners_paragraph_runs_and_undoes() {
    let fixture = fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../scripts/tests/fixtures/iowork-paragraph.json")).unwrap();
    let row: Value = serde_json::from_str(&fixture).unwrap();
    let cmd: WireCommand = serde_json::from_value(row.clone()).unwrap();
    assert_eq!(cmd.kind, "batch");

    let base = std::env::temp_dir().join(format!("iowork-paragraph-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    fs::create_dir_all(base.join("Documents")).unwrap();
    fs::write(base.join("Documents").join(".env"), "SECRET=1").unwrap();
    let mut roots = Roots::new();
    let docs = roots.allow(&base.join("Documents")).unwrap();
    let mut agent = Agent::new(roots, None);
    let desk = Desk::default();

    // Arrives, waits for the one press, then is handed to the runner.
    assert_eq!(agent.receive(cmd).status, "awaiting_approval");
    assert_eq!(agent.waiting()[0].step_count(), 16);
    assert!(!agent.waiting()[0].is_irreversible());
    assert_eq!(agent.approve("paragraph-1", &desk).unwrap().status, "running");
    let (id, steps) = agent.take_batch().unwrap();

    let mut results: Vec<Result<Value, String>> = Vec::new();
    let mut screen = Vec::new();
    for s in steps {
        match s {
            Parsed::Folders => results.push(Ok(agent.folders_json())),
            Parsed::Op(op) => results.push(agent.run_batch_op(&id, op, &desk)),
            Parsed::Screen(task) => screen.push(task),
            Parsed::Batch(_) => panic!("no batch in a batch"),
        }
    }
    for (i, r) in results.iter().enumerate() {
        assert!(r.is_ok(), "step {} failed: {:?}", i + 1, r);
    }

    let d = docs.join("Δοκιμή IOWork");
    assert_eq!(results[0].as_ref().unwrap()["folders"], serde_json::json!(["Documents"]));
    assert!(d.join("Αναφορές").is_dir() && d.join("Εικόνες").is_dir());
    assert_eq!(fs::read_to_string(d.join("Αναφορές").join("σημειώσεις.txt")).unwrap(), "Αυτή είναι μια δοκιμή του IOWork. Ημερομηνία: σήμερα.");
    assert!(!d.join("Αναφορές").join("σημειώσεις-αντίγραφο.txt").exists(), "renamed away");
    assert!(!d.join("Αναφορές").join("τελικό.txt").exists(), "moved away");
    assert_eq!(fs::read_to_string(d.join("τελικό.txt")).unwrap(), "Αυτή είναι μια δοκιμή του IOWork. Ημερομηνία: σήμερα.");
    assert_eq!(results[8].as_ref().unwrap()["text"], "Αυτή είναι μια δοκιμή του IOWork. Ημερομηνία: σήμερα.");
    let found: Vec<String> = results[9].as_ref().unwrap()["found"].as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_string()).collect();
    assert_eq!(found, vec!["Documents/Δοκιμή IOWork/Αναφορές/σημειώσεις.txt".to_string()], "labels only, never .env");
    let shots: Vec<_> = fs::read_dir(d.join("Εικόνες")).unwrap().flatten().collect();
    assert_eq!(shots.len(), 1);
    assert_eq!(*desk.0.borrow(), vec!["set Volume(25)".to_string(), "settings sound".to_string(), "folder Δοκιμή IOWork".to_string()]);
    assert_eq!(screen.len(), 2, "the two screen tasks go to the app's screen runner");
    assert!(screen[0].contains("1234 επί 56"));

    // «αναίρεσε την τελευταία δουλειά»: one undo takes the whole list back.
    let undo: WireCommand = serde_json::from_value(serde_json::json!({ "id": "u", "kind": "undo", "args": { "plan_id": "paragraph-1" } })).unwrap();
    agent.receive(undo);
    assert_eq!(agent.approve("u", &desk).unwrap().status, "done");
    assert!(!d.exists(), "the folder, its files and the screenshot are gone");
    assert!(docs.join(".env").exists(), "nothing else was touched");
}

/// More than the paragraph: 120 steps in one list — folders, files, copies,
/// renames, moves, trash, reads, apps — then all of it undone.
#[test]
fn a_much_longer_list_runs_in_order_and_undoes() {
    let base = std::env::temp_dir().join(format!("iowork-long-{}", std::process::id()));
    let _ = fs::remove_dir_all(&base);
    fs::create_dir_all(base.join("Documents")).unwrap();
    let mut roots = Roots::new();
    let docs = roots.allow(&base.join("Documents")).unwrap();
    let mut agent = Agent::new(roots, None);
    let desk = Desk::default();

    let mut steps = vec![serde_json::json!({ "kind": "create_dir", "args": { "path": "Έγγραφα/Έργο" } })];
    for i in 0..20 {
        steps.push(serde_json::json!({ "kind": "create_dir", "args": { "path": format!("Έγγραφα/Έργο/Μέρος {i}") } }));
        steps.push(serde_json::json!({ "kind": "write_file", "args": { "path": format!("Έγγραφα/Έργο/Μέρος {i}/σχέδιο.txt"), "text": format!("μέρος {i}") } }));
        steps.push(serde_json::json!({ "kind": "copy", "args": { "from": format!("Έγγραφα/Έργο/Μέρος {i}/σχέδιο.txt"), "to": format!("Έγγραφα/Έργο/Μέρος {i}/αντίγραφο.txt") } }));
        steps.push(serde_json::json!({ "kind": "rename", "args": { "path": format!("Έγγραφα/Έργο/Μέρος {i}/αντίγραφο.txt"), "new_name": "τελικό.txt" } }));
        steps.push(serde_json::json!({ "kind": "trash", "args": { "path": format!("Έγγραφα/Έργο/Μέρος {i}/σχέδιο.txt") } }));
        steps.push(serde_json::json!({ "kind": "read", "args": { "path": format!("Έγγραφα/Έργο/Μέρος {i}/τελικό.txt") } }));
    }
    steps.truncate(119);
    steps.push(serde_json::json!({ "kind": "open_app", "args": { "name": "Steam" } }));
    assert_eq!(steps.len(), 120);
    let cmd: WireCommand = serde_json::from_value(serde_json::json!({ "id": "long-1", "kind": "batch", "args": { "steps": steps } })).unwrap();

    // With the person's trust switch on, it needs no press at all.
    agent.set_trust(true);
    assert_eq!(agent.receive(cmd).status, "awaiting_approval");
    assert!(agent.auto_approves("long-1"));
    agent.approve("long-1", &desk).unwrap();
    let (id, parsed) = agent.take_batch().unwrap();
    for (i, s) in parsed.into_iter().enumerate() {
        match s {
            Parsed::Op(op) => assert!(agent.run_batch_op(&id, op, &desk).is_ok(), "step {}", i + 1),
            other => panic!("unexpected {other:?}"),
        }
    }
    for i in 0..19 {
        let p = docs.join("Έργο").join(format!("Μέρος {i}"));
        assert_eq!(fs::read_to_string(p.join("τελικό.txt")).unwrap(), format!("μέρος {i}"));
        assert!(!p.join("σχέδιο.txt").exists(), "trashed");
    }
    assert_eq!(desk.0.borrow().last().unwrap(), "open Steam");

    let undo: WireCommand = serde_json::from_value(serde_json::json!({ "id": "u", "kind": "undo", "args": { "plan_id": "long-1" } })).unwrap();
    agent.set_trust(false);
    agent.receive(undo);
    assert_eq!(agent.approve("u", &desk).unwrap().status, "done");
    assert!(!docs.join("Έργο").exists(), "all 120 steps taken back");
}

/// What cannot be undone always asks on the computer, even in a list, even with trust on.
#[test]
fn a_list_with_an_uninstall_or_restart_always_asks() {
    let mut roots = Roots::new();
    let base = std::env::temp_dir().join(format!("iowork-ask-{}", std::process::id()));
    fs::create_dir_all(base.join("Documents")).unwrap();
    roots.allow(&base.join("Documents")).unwrap();
    let mut agent = Agent::new(roots, None);
    agent.set_trust(true);
    for (id, risky) in [("r1", serde_json::json!({ "kind": "uninstall", "args": { "package": "Spotify.Spotify" } })), ("r2", serde_json::json!({ "kind": "restart", "args": {} }))] {
        let cmd: WireCommand = serde_json::from_value(serde_json::json!({ "id": id, "kind": "batch", "args": { "steps": [
            { "kind": "create_dir", "args": { "path": "Έγγραφα/x" } }, risky
        ] } })).unwrap();
        agent.receive(cmd);
        assert!(!agent.auto_approves(id), "{id}");
    }
}
