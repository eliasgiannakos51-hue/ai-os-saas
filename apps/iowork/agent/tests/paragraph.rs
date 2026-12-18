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
            Parsed::Research { .. } | Parsed::Make { .. } | Parsed::Download { .. } | Parsed::EmailMany { .. } => panic!("no research or made file in this paragraph"),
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

/// The owner's real case (2026-12-06): the list named Documents, which was
/// not allowed yet. It waits for «Επίτρεψε και συνέχισε», then runs whole.
#[test]
fn a_list_that_needs_documents_waits_for_the_person_to_allow_it() {
    use iowork_core::guard::{known_folder, known_folder_path};
    let fixture = fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../scripts/tests/fixtures/iowork-paragraph.json")).unwrap();
    let cmd: WireCommand = serde_json::from_str(&fixture).unwrap();
    let home = std::env::temp_dir().join(format!("iowork-home-{}", std::process::id()));
    let _ = fs::remove_dir_all(&home);
    fs::create_dir_all(home.join("Documents")).unwrap();
    fs::create_dir_all(home.join("Desktop")).unwrap();
    // Only the Desktop was allowed.
    let mut roots = Roots::new();
    roots.allow(&home.join("Desktop")).unwrap();
    let mut agent = Agent::new(roots, None);
    let desk = Desk::default();

    let r = agent.receive(cmd);
    assert_eq!(r.status, "awaiting_approval", "not refused: it asks");
    assert_eq!(r.result["needsFolders"], serde_json::json!(["Documents"]));
    assert_eq!(agent.waiting()[0].needs_folders().unwrap(), &["Documents".to_string()]);
    assert!(agent.approve("paragraph-1", &desk).is_none(), "Approve alone cannot run it: the folder is the person's to allow");
    assert!(!home.join("Documents").join("Δοκιμή IOWork").exists());

    // «Επίτρεψε και συνέχισε»: the app finds ~/Documents and allows it.
    assert_eq!(known_folder("Έγγραφα"), Some("Documents"));
    let path = known_folder_path(&home, "Documents").unwrap();
    let again = agent.allow_folders_and_retry("paragraph-1", &[path]).unwrap();
    assert_eq!(again.status, "awaiting_approval");
    assert_eq!(agent.waiting()[0].step_count(), 16);
    assert_eq!(agent.approve("paragraph-1", &desk).unwrap().status, "running");
    let (id, steps) = agent.take_batch().unwrap();
    for s in steps {
        if let Parsed::Op(op) = s {
            assert!(agent.run_batch_op(&id, op, &desk).is_ok());
        }
    }
    assert!(home.join("Documents").join("Δοκιμή IOWork").join("τελικό.txt").exists());

    // A folder that is not one of the usual ones is still refused outright.
    let odd: WireCommand = serde_json::from_value(serde_json::json!({ "id": "o", "kind": "create_dir", "args": { "path": "Secret/x" } })).unwrap();
    assert_eq!(agent.receive(odd).status, "refused");
}

#[test]
fn trust_never_allows_a_folder_for_the_person() {
    let home = std::env::temp_dir().join(format!("iowork-trust-{}", std::process::id()));
    fs::create_dir_all(home.join("Desktop")).unwrap();
    let mut roots = Roots::new();
    roots.allow(&home.join("Desktop")).unwrap();
    let mut agent = Agent::new(roots, None);
    agent.set_trust(true);
    let cmd: WireCommand = serde_json::from_value(serde_json::json!({ "id": "n", "kind": "create_dir", "args": { "path": "Έγγραφα/x" } })).unwrap();
    assert_eq!(agent.receive(cmd).status, "awaiting_approval");
    assert!(!agent.auto_approves("n"));
}

/// The owner's list of 2026-12-07 (19 steps, as the chat showed it), on a
/// computer that has allowed nothing yet: it asks for Documents, never
/// refuses. And a folder that cannot be allowed ends it with that reason
/// instead of asking for it again for ever.
#[test]
fn the_list_of_2026_12_07_asks_and_a_missing_documents_says_so() {
    use iowork_core::guard::known_folder_path;
    let d = "Documents/Δοκιμή IOWork";
    let step = |k: &str, a: Value| serde_json::json!({ "kind": k, "args": a });
    let steps = vec![
        step("list", serde_json::json!({})),
        step("create_dir", serde_json::json!({ "path": d })),
        step("create_dir", serde_json::json!({ "path": format!("{d}/Αναφορές") })),
        step("create_dir", serde_json::json!({ "path": format!("{d}/Εικόνες") })),
        step("write_file", serde_json::json!({ "path": format!("{d}/Αναφορές/σημειώσεις.txt"), "text": "Αυτή είναι μια δοκιμή του IOWork." })),
        step("copy", serde_json::json!({ "from": format!("{d}/Αναφορές/σημειώσεις.txt"), "to": format!("{d}/Αναφορές/σημειώσεις-αντίγραφο.txt") })),
        step("rename", serde_json::json!({ "path": format!("{d}/Αναφορές/σημειώσεις-αντίγραφο.txt"), "new_name": "τελικό.txt" })),
        step("move", serde_json::json!({ "from": format!("{d}/Αναφορές/τελικό.txt"), "to": format!("{d}/τελικό.txt") })),
        step("read", serde_json::json!({ "path": format!("{d}/τελικό.txt") })),
        step("search", serde_json::json!({ "query": "σημειώσεις" })),
        step("screenshot", serde_json::json!({ "folder": format!("{d}/Εικόνες") })),
        step("setting", serde_json::json!({ "name": "volume", "value": 25 })),
        step("open_settings", serde_json::json!({ "page": "sound" })),
        step("open_folder", serde_json::json!({ "path": d })),
        step("open_app", serde_json::json!({ "name": "Calculator" })),
        step("screen_task", serde_json::json!({ "task": "Υπολόγισε 1234 επί 56 και βάλε το αποτέλεσμα στην αριθμομηχανή" })),
        step("quit_app", serde_json::json!({ "name": "Calculator" })),
        step("open_app", serde_json::json!({ "name": "Notes" })),
        step("screen_task", serde_json::json!({ "task": "Δημιούργησε μια νέα σημείωση και γράψε 'Το IOWork τελείωσε τη δοκιμή'" })),
    ];
    let cmd = WireCommand { id: "dec7".into(), kind: "batch".into(), args: serde_json::json!({ "steps": steps }).as_object().unwrap().clone(), summary: "19 steps".into() };

    let home = std::env::temp_dir().join(format!("iowork-dec7-{}", std::process::id()));
    let _ = fs::remove_dir_all(&home);
    fs::create_dir_all(home.join("Documents")).unwrap();
    let mut agent = Agent::new(Roots::new(), None);
    let r = agent.receive(cmd.clone());
    assert_eq!(r.status, "awaiting_approval", "{:?}", r.result);
    assert_eq!(r.result["needsFolders"], serde_json::json!(["Documents"]));
    let again = agent.allow_folders_and_retry("dec7", &[known_folder_path(&home, "Documents").unwrap()]).unwrap();
    assert_eq!(again.status, "awaiting_approval");
    assert_eq!(agent.waiting()[0].step_count(), 19);

    // The same list where Documents cannot be allowed (it is not there).
    let mut agent = Agent::new(Roots::new(), None);
    assert_eq!(agent.receive(cmd).status, "awaiting_approval");
    let end = agent.allow_folders_and_retry("dec7", &[home.join("Gone")]).unwrap();
    assert_eq!(end.status, "refused");
    assert!(agent.waiting().is_empty(), "not asked again");
    let _ = fs::remove_dir_all(&home);
}

/// The short test of 2026-12-08, as the planner may write it — with the
/// Greek name of the Desktop — on a computer that allowed nothing: one ask
/// for Desktop, then five steps for one press.
#[test]
fn the_desktop_test_of_2026_12_08_asks_once_then_is_ready() {
    use iowork_core::guard::known_folder_path;
    let d = "Επιφάνεια εργασίας/Αποτέλεσμα IOWork";
    let step = |k: &str, a: Value| serde_json::json!({ "kind": k, "args": a });
    let steps = vec![
        step("create_dir", serde_json::json!({ "path": d })),
        step("write_file", serde_json::json!({ "path": format!("{d}/αναφορά.txt"), "text": "Το IOWork δουλεύει! Δοκιμή 8 Δεκεμβρίου" })),
        step("read", serde_json::json!({ "path": format!("{d}/αναφορά.txt") })),
        step("screenshot", serde_json::json!({ "folder": d })),
        step("open_folder", serde_json::json!({ "path": d })),
    ];
    let cmd = WireCommand { id: "dec8".into(), kind: "batch".into(), args: serde_json::json!({ "steps": steps }).as_object().unwrap().clone(), summary: "5 steps".into() };
    let home = std::env::temp_dir().join(format!("iowork-dec8-{}", std::process::id()));
    let _ = fs::remove_dir_all(&home);
    fs::create_dir_all(home.join("Desktop")).unwrap();
    let mut agent = Agent::new(Roots::new(), None);
    let r = agent.receive(cmd);
    assert_eq!(r.status, "awaiting_approval", "{:?}", r.result);
    assert_eq!(r.result["needsFolders"], serde_json::json!(["Desktop"]));
    let again = agent.allow_folders_and_retry("dec8", &[known_folder_path(&home, "Desktop").unwrap()]).unwrap();
    assert_eq!(again.status, "awaiting_approval", "{:?}", again.result);
    assert_eq!(agent.waiting()[0].step_count(), 5);
    let _ = fs::remove_dir_all(&home);
}
