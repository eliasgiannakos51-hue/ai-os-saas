//! Run: cargo test (in apps/iowork/agent)

use iowork_agent::agent::Agent;
use iowork_agent::client::Client;
use iowork_agent::wire::WireCommand;
use iowork_core::apps::Launcher;
use iowork_core::guard::{Refusal, Roots};
use iowork_core::log::ActionLog;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::atomic::{AtomicU32, Ordering};

static N: AtomicU32 = AtomicU32::new(0);

#[derive(Default)]
struct Recorder(RefCell<Vec<String>>);
impl Launcher for Recorder {
    fn open(&self, n: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("open {n}")); Ok(()) }
    fn quit(&self, n: &str) -> Result<(), Refusal> { self.0.borrow_mut().push(format!("quit {n}")); Ok(()) }
}

fn setup() -> (std::path::PathBuf, Agent) {
    let base = std::env::temp_dir().join(format!("iowork-agent-{}-{}", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
    let _ = fs::remove_dir_all(&base);
    let docs = base.join("Documents");
    fs::create_dir_all(docs.join("reports")).unwrap();
    fs::write(docs.join("reports").join("q3.txt"), "Q3 numbers").unwrap();
    fs::write(docs.join(".env"), "SECRET=1").unwrap();
    let mut roots = Roots::new();
    let real = roots.allow(&docs).unwrap();
    let log = ActionLog::at(&base.join("actions.log"));
    (real, Agent::new(roots, Some(log)))
}

fn cmd(id: &str, kind: &str, args: Value) -> WireCommand {
    serde_json::from_value(json!({ "id": id, "kind": kind, "args": args, "summary": "" })).unwrap()
}

#[test]
fn reading_runs_at_once_and_speaks_in_labels() {
    let (_d, mut a) = setup();
    assert_eq!(a.receive(cmd("1", "list", json!({ "path": "" }))).result, json!({ "folders": ["Documents"] }));
    let r = a.receive(cmd("2", "read", json!({ "path": "Documents/reports/q3.txt" })));
    assert_eq!((r.status, r.result), ("done", json!({ "text": "Q3 numbers" })));
    let r = a.receive(cmd("3", "search", json!({ "query": "q3" })));
    assert_eq!(r.result, json!({ "found": ["Documents/reports/q3.txt"] }));
    let r = a.receive(cmd("4", "read", json!({ "path": "Documents/.env" })));
    assert_eq!(r.status, "refused");
    assert!(a.waiting().is_empty());
}

#[test]
fn a_change_waits_for_the_press_and_only_then_runs() {
    let (d, mut a) = setup();
    let rec = Recorder::default();
    let r = a.receive(cmd("c1", "trash", json!({ "path": "Documents/reports/q3.txt" })));
    assert_eq!(r.status, "awaiting_approval");
    let r = a.receive(cmd("c2", "open_app", json!({ "name": "Spotify" })));
    assert_eq!(r.status, "awaiting_approval");
    assert!(d.join("reports").join("q3.txt").exists(), "nothing happened before the press");
    assert!(rec.0.borrow().is_empty());
    assert_eq!(a.waiting().len(), 2);

    assert_eq!(a.approve("c1", &rec).unwrap().status, "done");
    assert!(!d.join("reports").join("q3.txt").exists());
    assert_eq!(a.refuse("c2").unwrap().status, "refused");
    assert!(rec.0.borrow().is_empty(), "refused app never opened");
    // undo is itself a change, and it puts the file back
    a.receive(cmd("u1", "undo", json!({ "plan_id": "c1" })));
    assert_eq!(a.approve("u1", &rec).unwrap().status, "done");
    assert_eq!(fs::read_to_string(d.join("reports").join("q3.txt")).unwrap(), "Q3 numbers");
    // an id that is not waiting cannot be approved
    assert!(a.approve("c1", &rec).is_none());
}

#[test]
fn stop_everything_refuses_the_queue_and_what_comes_next() {
    let (d, mut a) = setup();
    a.receive(cmd("s1", "trash", json!({ "path": "Documents/reports" })));
    a.receive(cmd("s2", "create_dir", json!({ "path": "Documents/new" })));
    let reps = a.stop_all();
    assert_eq!(reps.iter().map(|r| r.status).collect::<Vec<_>>(), vec!["refused", "refused"]);
    assert!(a.waiting().is_empty() && a.is_stopped());
    assert_eq!(a.receive(cmd("s3", "read", json!({ "path": "Documents/reports/q3.txt" }))).status, "refused");
    a.resume();
    assert_eq!(a.receive(cmd("s4", "read", json!({ "path": "Documents/reports/q3.txt" }))).status, "done");
    assert!(d.join("reports").exists() && !d.join("new").exists());
}

#[test]
fn unknown_kinds_and_bad_paths_are_refused() {
    let (_d, mut a) = setup();
    for (k, args) in [
        ("shell", json!({ "cmd": "rm -rf /" })),
        ("run", json!({})),
        ("read", json!({ "path": "/etc/passwd" })),
        ("read", json!({})),
        ("open_app", json!({ "name": "Terminal" })),
    ] {
        let r = a.receive(cmd("x", k, args.clone()));
        // open_app Terminal waits (a change) but is refused when approved
        if k == "open_app" {
            assert_eq!(r.status, "awaiting_approval");
            let rec = Recorder::default();
            assert_eq!(a.approve("x", &rec).unwrap().status, "refused");
            assert!(rec.0.borrow().is_empty());
        } else {
            assert_eq!(r.status, "refused", "{k} {args}");
        }
    }
    // A usual folder not allowed (Music) is not run: it asks the person (2026-12-06).
    let r = a.receive(cmd("m", "read", json!({ "path": "Music/x" })));
    assert_eq!((r.status, r.result["needsFolders"].clone()), ("awaiting_approval", json!(["Music"])));
    assert!(a.approve("m", &Recorder::default()).is_none(), "Approve alone never reaches it");
}

/// One canned HTTP answer per connection; returns the request bodies seen.
fn serve(answers: Vec<&'static str>) -> (String, std::thread::JoinHandle<Vec<String>>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = format!("http://127.0.0.1:{}", l.local_addr().unwrap().port());
    let h = std::thread::spawn(move || {
        let mut seen = Vec::new();
        for ans in answers {
            let (mut s, _) = l.accept().unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let mut len = 0;
            let mut head = String::new();
            loop {
                let mut line = String::new();
                r.read_line(&mut line).unwrap();
                if line == "\r\n" { break; }
                if let Some(v) = line.to_lowercase().strip_prefix("content-length:") { len = v.trim().parse().unwrap(); }
                head.push_str(&line);
            }
            let mut body = vec![0; len];
            r.read_exact(&mut body).unwrap();
            seen.push(format!("{head}\n{}", String::from_utf8_lossy(&body)));
            // "409 {...}" answers with that status; anything else is a 200.
            let (code, ans) = match ans.split_once(' ') {
                Some((c, rest)) if c.len() == 3 && c.chars().all(|x| x.is_ascii_digit()) => (c, rest),
                _ => ("200", ans),
            };
            write!(s, "HTTP/1.1 {code} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{ans}", ans.len()).unwrap();
        }
        seen
    });
    (addr, h)
}

#[test]
fn the_client_polls_and_reports_with_its_token() {
    let (addr, h) = serve(vec![
        r#"{"ok":true,"commands":[{"id":"k1","kind":"read","args":{"path":"Documents/reports/q3.txt"},"summary":"read","created_at":"x"}]}"#,
        r#"{"ok":true}"#,
    ]);
    let c = Client::new(&addr).unwrap();
    let cmds = c.poll("tok_abcdefghijklmnopqrstuvwxyz", true).unwrap();
    assert_eq!(cmds.len(), 1);
    let (_d, mut a) = setup();
    let rep = a.receive(cmds[0].clone());
    c.report("tok_abcdefghijklmnopqrstuvwxyz", &rep).unwrap();
    let seen = h.join().unwrap();
    assert!(seen[0].starts_with("POST /api/iowork/device/poll"));
    assert!(seen.iter().all(|s| s.to_lowercase().contains("authorization: bearer tok_abcdefghijklmnopqrstuvwxyz")));
    assert!(seen[1].contains("\"status\":\"done\"") && seen[1].contains("Q3 numbers"));
}

#[test]
fn only_https_or_a_local_dev_server() {
    assert!(Client::new("http://ionexa.ai").is_err());
    assert!(Client::new("ftp://x").is_err());
    assert!(Client::new("https://ionexa.ai").is_ok());
    assert!(Client::new("http://localhost:3000").is_ok());
}

#[test]
fn settings_install_uninstall_restart_wait_for_the_press() {
    let (_d, mut a) = setup();
    let rec = Recorder::default();
    for (id, kind, args) in [
        ("v", "setting", json!({ "name": "volume", "value": 40 })),
        ("d", "setting", json!({ "name": "dark_mode", "value": "on" })),
        ("p", "open_settings", json!({ "page": "sound" })),
        ("i", "install", json!({ "package": "Valve.Steam" })),
        ("u", "uninstall", json!({ "package": "Spotify.Spotify" })),
        ("r", "restart", json!({})),
    ] {
        assert_eq!(a.receive(cmd(id, kind, args)).status, "awaiting_approval", "{kind}");
    }
    let irreversible: Vec<&str> = a.waiting().iter().filter(|w| w.is_irreversible()).map(|w| w.id.as_str()).collect();
    assert_eq!(irreversible, vec!["u", "r"]);
    // the restart is never run by approve: it goes to the app's countdown
    assert_eq!(a.approve("r", &rec).unwrap().status, "running");
    assert_eq!(a.take_restart().as_deref(), Some("r"));
    assert_eq!(a.restart_ended("r", false).status, "refused");
    // bad values never reach the queue
    for (kind, args) in [("setting", json!({ "name": "volume", "value": 900 })), ("setting", json!({ "name": "firewall", "value": "off" })), ("x", json!({}))] {
        assert_eq!(a.receive(cmd("z", kind, args)).status, "refused", "{kind}");
    }
}

#[test]
fn a_screen_step_goes_to_the_server_and_its_answer_comes_back_as_one_action() {
    use iowork_agent::screen_task::{Shot, Step};
    use iowork_core::screen::{Action, MouseButton};
    let (addr, h) = serve(vec![
        r#"{"ok":true,"step":{"action":"click","x":640,"y":400,"say":"Πατάω το Library"}}"#,
        r#"{"ok":true,"step":{"action":"done","say":"Άλλαξα παιχνίδι."}}"#,
    ]);
    let c = Client::new(&addr).unwrap();
    let shot = Shot { jpeg_base64: "QUJD".into(), width: 1280, height: 800 };
    let first = c.step("tok_abcdefghijklmnopqrstuvwxyz", "cmd-1", None, &shot, &[]).unwrap();
    assert_eq!(first, Step::Act(Action::Click { x: 640, y: 400, button: MouseButton::Left, double: false }, "Πατάω το Library".into()));
    let second = c.step("tok_abcdefghijklmnopqrstuvwxyz", "cmd-1", None, &shot, &["Πατάω το Library".to_string()]).unwrap();
    assert_eq!(second, Step::Done("Άλλαξα παιχνίδι.".into()));
    let seen = h.join().unwrap();
    assert!(seen[0].starts_with("POST /api/iowork/device/step"));
    assert!(seen[0].contains("\"commandId\":\"cmd-1\"") && seen[0].contains("\"screenshot\":\"QUJD\"") && seen[0].contains("\"width\":1280"));
    assert!(seen[1].contains("\"history\":[\"Πατάω το Library\"]"));
}

#[test]
fn open_folder_and_screenshot_wait_for_the_press_and_take_labels() {
    let (_d, mut a) = setup();
    assert_eq!(a.receive(cmd("of", "open_folder", json!({ "path": "Documents/reports" }))).status, "awaiting_approval");
    assert_eq!(a.receive(cmd("ss", "screenshot", json!({ "folder": "Documents" }))).status, "awaiting_approval");
    assert_eq!(a.receive(cmd("bad", "screenshot", json!({ "folder": "/tmp" }))).status, "refused");
}

#[test]
fn a_paragraph_becomes_one_batch_one_approval_and_undo_takes_it_all_back() {
    use iowork_agent::wire::Parsed;
    let (d, mut a) = setup();
    let rec = Recorder::default();
    let batch = cmd("b1", "batch", json!({ "steps": [
        { "kind": "create_dir", "args": { "path": "Documents/Δοκιμή" } },
        { "kind": "write_file", "args": { "path": "Documents/Δοκιμή/a.txt", "text": "γεια" } },
        { "kind": "list", "args": { "path": "" } },
        { "kind": "open_app", "args": { "name": "Spotify" } },
        { "kind": "screen_task", "args": { "task": "άνοιξε την αριθμομηχανή" } }
    ] }));
    assert_eq!(a.receive(batch).status, "awaiting_approval");
    assert_eq!(a.waiting()[0].step_count(), 5);
    assert!(!a.waiting()[0].is_irreversible());
    assert!(!d.join("Δοκιμή").exists(), "nothing before the press");
    assert_eq!(a.approve("b1", &rec).unwrap().status, "running");
    let (id, steps) = a.take_batch().unwrap();
    for s in steps {
        match s {
            Parsed::Op(op) => { a.run_batch_op(&id, op, &rec).unwrap(); }
            Parsed::Folders => { assert_eq!(a.folders_json(), json!({ "folders": ["Documents"] })); }
            Parsed::Screen(t) => assert_eq!(t, "άνοιξε την αριθμομηχανή"),
            Parsed::Batch(_) => panic!("no batch in a batch"),
            Parsed::Research { .. } | Parsed::Make { .. } | Parsed::Download { .. } | Parsed::EmailMany { .. } => panic!("no research or made file in this list"),
        }
    }
    assert_eq!(std::fs::read_to_string(d.join("Δοκιμή").join("a.txt")).unwrap(), "γεια");
    assert_eq!(*rec.0.borrow(), vec!["open Spotify".to_string()]);
    // one undo takes the whole list back
    a.receive(cmd("u", "undo", json!({ "plan_id": "b1" })));
    assert_eq!(a.approve("u", &rec).unwrap().status, "done");
    assert!(!d.join("Δοκιμή").exists());
}

#[test]
fn a_batch_refuses_whole_if_any_step_is_bad_and_cannot_nest() {
    let (_d, mut a) = setup();
    let bad = cmd("b2", "batch", json!({ "steps": [
        { "kind": "create_dir", "args": { "path": "Documents/x" } },
        { "kind": "read", "args": { "path": "/etc/passwd" } }
    ] }));
    assert_eq!(a.receive(bad).status, "refused");
    let nested = cmd("b3", "batch", json!({ "steps": [{ "kind": "batch", "args": { "steps": [] } }] }));
    assert_eq!(a.receive(nested).status, "refused");
    let huge: Vec<_> = (0..1001).map(|_| json!({ "kind": "list", "args": { "path": "" } })).collect();
    assert_eq!(a.receive(cmd("b4", "batch", json!({ "steps": huge }))).status, "refused");
}

#[test]
fn trust_is_set_only_here_and_never_covers_what_cannot_be_undone() {
    let (_d, mut a) = setup();
    a.receive(cmd("t1", "create_dir", json!({ "path": "Documents/n" })));
    a.receive(cmd("t2", "restart", json!({})));
    a.receive(cmd("t3", "batch", json!({ "steps": [{ "kind": "open_app", "args": { "name": "Spotify" } }, { "kind": "uninstall", "args": { "package": "Spotify.Spotify" } }] })));
    assert!(!a.auto_approves("t1"), "off by default");
    a.set_trust(true);
    assert!(a.auto_approves("t1"));
    assert!(!a.auto_approves("t2"), "a restart always asks");
    assert!(!a.auto_approves("t3"), "a batch with an uninstall always asks");
    a.stop_all();
    assert!(!a.auto_approves("t1"), "stopped means stopped");
}

// 2026-12-06 review: the desktop app takes the press under its lock
// (begin) and carries the change out after letting go (Worker::finish),
// so a minutes-long install never freezes the window or the polling.
#[test]
fn the_press_and_the_work_are_two_halves() {
    use iowork_agent::agent::Begun;
    let (d, mut a) = setup();
    let rec = Recorder::default();
    assert_eq!(a.receive(cmd("h1", "trash", json!({ "path": "Documents/reports/q3.txt" }))).status, "awaiting_approval");
    let job = match a.begin("h1") {
        Some(Begun::Op(job)) => job,
        _ => panic!("a change must come back as work to do"),
    };
    assert!(a.waiting().is_empty(), "the press takes it off the list at once");
    assert!(d.join("reports").join("q3.txt").exists(), "nothing happened before finish");
    let r = a.worker().finish(job, &rec);
    assert_eq!(r.status, "done");
    assert!(!d.join("reports").join("q3.txt").exists());
    assert!(a.begin("h1").is_none(), "a second press does nothing");
}

// api/iowork/device/result refuses a result over 200 000 characters; a
// refused final report left IONEXA waiting for 100 minutes.
#[test]
fn a_huge_batch_report_still_fits_what_the_server_takes() {
    let (_d, a) = setup();
    let big = "x".repeat(900_000);
    let steps: Vec<Value> = (0..200).map(|i| json!({ "summary": format!("read {i}"), "status": "done", "result": { "text": big.clone() } })).collect();
    let r = a.batch_report("b1", "done", &steps, 200);
    let len = r.result.to_string().len();
    assert!(len < 200_000, "{len} characters");
    assert_eq!(r.result["steps"].as_array().unwrap().len(), 200, "every step is still reported");
    assert_eq!(r.result["done"], 200);
    // A small report is left as it was.
    let small = vec![json!({ "summary": "read", "status": "done", "result": { "text": "Q3 numbers" } })];
    assert_eq!(a.batch_report("b2", "done", &small, 1).result["steps"][0]["result"]["text"], "Q3 numbers");
}

// 2026-12-06 review: a 409 from pair/token (code used already, or too
// many computers) was an error repeated every few seconds for ever, with
// the code still on screen. It is an answer: drop the code, say why.
#[test]
fn a_pairing_ionexa_refuses_ends_with_its_reason() {
    use iowork_agent::client::PairState;
    let (addr, h) = serve(vec![
        r#"409 {"ok":false,"code":"too_many_devices"}"#,
        r#"{"ok":true,"status":"waiting"}"#,
    ]);
    let c = Client::new(&addr).unwrap();
    assert_eq!(c.pair_poll("secret").unwrap(), PairState::Refused("too_many_devices".into()));
    assert_eq!(c.pair_poll("secret").unwrap(), PairState::Waiting);
    let seen = h.join().unwrap();
    assert!(seen[0].contains("\"claimSecret\":\"secret\""));
}

#[test]
fn the_first_poll_says_the_app_just_started() {
    let (addr, h) = serve(vec![r#"{"ok":true,"commands":[]}"#, r#"{"ok":true,"commands":[]}"#]);
    let c = Client::new(&addr).unwrap();
    c.poll("tok_abcdefghijklmnopqrstuvwxyz", true).unwrap();
    c.poll("tok_abcdefghijklmnopqrstuvwxyz", false).unwrap();
    let seen = h.join().unwrap();
    assert!(seen[0].contains("\"started\":true"));
    assert!(seen[1].contains("\"started\":false"));
}

// 2026-12-31: how busy the computer is goes with a poll when it is due, and is not mentioned when it is not.
#[test]
fn a_poll_carries_the_load_only_when_there_is_one() {
    let (addr, h) = serve(vec![r#"{"ok":true,"commands":[]}"#, r#"{"ok":true,"commands":[]}"#]);
    let c = Client::new(&addr).unwrap();
    let load = iowork_agent::load::Load { cpu: 12, memory_used_mb: 8000, memory_total_mb: 16384, disk_free_gb: 200, disk_total_gb: 494 };
    c.poll_all("tok_abcdefghijklmnopqrstuvwxyz", false, Some(&load)).unwrap();
    c.poll_all("tok_abcdefghijklmnopqrstuvwxyz", false, None).unwrap();
    let seen = h.join().unwrap();
    assert!(seen[0].contains("\"cpu\":12") && seen[0].contains("\"memoryTotalMb\":16384"), "{}", seen[0]);
    assert!(!seen[1].contains("load"));
}

// 2026-12-08, the Stop button: the poll carries what the person stopped,
// and a command still waiting for the press is dropped.
#[test]
fn a_command_stopped_from_ionexa_is_dropped_here() {
    let (addr, h) = serve(vec![r#"{"ok":true,"commands":[],"cancelled":["c9"]}"#]);
    let c = Client::new(&addr).unwrap();
    let p = c.poll_all("tok_abcdefghijklmnopqrstuvwxyz", false, None).unwrap();
    assert_eq!(p.cancelled, vec!["c9".to_string()]);
    h.join().unwrap();

    let (_d, mut a) = setup();
    assert_eq!(a.receive(cmd("c9", "trash", json!({ "path": "Documents/reports/q3.txt" }))).status, "awaiting_approval");
    assert!(a.cancel("c9"));
    assert!(a.waiting().is_empty());
    assert!(!a.cancel("c9"), "only once");
}

// 2026-12-11: a web page on the computer itself — https:// only.
#[test]
fn a_web_page_opens_on_the_computer_only_over_https() {
    let (_d, mut a) = setup();
    let rec = Recorder::default();
    let r = a.receive(cmd("u1", "open_url", json!({ "url": "https://www.youtube.com/" })));
    assert_eq!(r.status, "awaiting_approval", "{:?}", r.result);
    for bad in ["http://example.com", "file:///etc/passwd", "javascript:alert(1)", "https://", "https://a b", "tg://resolve"] {
        let r = a.receive(cmd("u2", "open_url", json!({ "url": bad })));
        assert_eq!(r.status, "refused", "{bad} must be refused");
    }
    let _ = a.approve("u1", &rec);
}


#[test]
fn a_research_step_is_checked_for_its_folder_and_waits_for_the_press_as_a_list() {
    // 2026-12-15: research on the web needs no screen; the computer only
    // saves what IONEXA found. Its file must be inside the allowed folders.
    let dir = std::env::temp_dir().join(format!("iowork-research-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(dir.join("Documents")).unwrap();
    let mut roots = Roots::new();
    roots.allow(&dir.join("Documents")).unwrap();
    let mut a = Agent::new(roots, None);
    let r = a.receive(cmd("r1", "research", json!({ "task": "τιμές AirPods Pro 2 στο Skroutz", "path": "Documents/skroutz.txt" })));
    assert_eq!(r.status, "awaiting_approval");
    assert_eq!(a.waiting()[0].step_count(), 1, "on its own it is a list of one");
    let out = a.receive(cmd("r2", "research", json!({ "task": "x", "path": "/etc/passwd" })));
    assert_ne!(out.status, "awaiting_approval", "a file outside the allowed folders is never a research target");
    let empty = a.receive(cmd("r3", "research", json!({ "task": "  ", "path": "Documents/a.txt" })));
    assert_eq!(empty.status, "refused");
    let _ = std::fs::remove_dir_all(&dir);
}


#[test]
fn a_made_file_is_a_document_kind_inside_the_folders_and_never_a_program() {
    // 2026-12-17: Word, Excel, PowerPoint, CSV, PDF, a report — made by
    // IONEXA, saved here. Never a .command, .sh, .app or any other kind.
    let dir = std::env::temp_dir().join(format!("iowork-make-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(dir.join("Documents")).unwrap();
    let mut roots = Roots::new();
    roots.allow(&dir.join("Documents")).unwrap();
    let mut a = Agent::new(roots, None);
    for ok in ["Documents/Προϋπολογισμός.xlsx", "Documents/Προσφορά.docx", "Documents/deck.pptx", "Documents/t.csv", "Documents/r.pdf", "Documents/r.md"] {
        let r = a.receive(cmd(&format!("m-{ok}"), "make_file", json!({ "task": "κάτι", "path": ok })));
        assert_eq!(r.status, "awaiting_approval", "{ok}");
    }
    for bad in ["Documents/run.command", "Documents/x.sh", "Documents/Evil.app", "Documents/noext"] {
        let r = a.receive(cmd(&format!("b-{bad}"), "make_file", json!({ "task": "κάτι", "path": bad })));
        assert_eq!(r.status, "refused", "{bad}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn base64_from_ionexa_decodes_back_to_the_bytes() {
    assert_eq!(iowork_agent::client::base64_decode("UEsDBA==").unwrap(), vec![0x50, 0x4b, 0x03, 0x04]);
    assert_eq!(iowork_agent::client::base64_decode("zrPOtc65zrE=").unwrap(), "γεια".as_bytes());
    assert_eq!(iowork_agent::client::base64_decode("YWJj").unwrap(), b"abc");
    assert!(iowork_agent::client::base64_decode("abc").is_none());
}

#[test]
fn a_made_file_may_be_made_from_up_to_three_documents_inside_the_folders() {
    // 2026-12-18: «άλλαξε / μετάφρασε / σύγκρινε το αρχείο μου», an Excel
    // from what research found — the files are named when confirmed.
    let (_docs, mut a) = setup();
    let r = a.receive(cmd("f1", "make_file", json!({ "task": "μετάφρασε", "path": "Documents/en.docx", "sources": ["Documents/reports/q3.txt"] })));
    assert_eq!(r.status, "awaiting_approval");
    for (id, from) in [
        ("f2", json!(["Documents/a.exe"])),
        ("f3", json!(["Documents/a.txt", "Documents/b.txt", "Documents/c.txt", "Documents/d.txt"])),
        ("f4", json!(["/etc/passwd.txt"])),
        ("f5", json!("Documents/reports/q3.txt")),
    ] {
        let r = a.receive(cmd(id, "make_file", json!({ "task": "x", "path": "Documents/x.docx", "sources": from })));
        assert_eq!(r.status, "refused", "{id}");
    }
}

#[test]
fn a_source_is_read_only_inside_the_folders_and_only_a_document() {
    let (docs, a) = setup();
    let w = a.worker();
    assert_eq!(w.read_source("Documents/reports/q3.txt").unwrap(), b"Q3 numbers");
    // named without its folder: found by its name inside the allowed folders
    assert_eq!(w.read_source("Documents/Q3.TXT").unwrap(), b"Q3 numbers");
    assert!(w.read_source("Documents/.env").is_err());
    assert!(w.read_source("Documents/missing.txt").is_err());
    fs::write(docs.join("tool.sh"), "echo").unwrap();
    assert!(w.read_source("Documents/tool.sh").is_err());
}

#[test]
fn a_made_file_into_a_folder_not_there_yet_makes_the_folder() {
    let (docs, a) = setup();
    let w = a.worker();
    let saved = w.save_bytes("t1", "Documents/Προσφορές/2027/Προσφορά.docx", b"PK").unwrap();
    assert_eq!(saved, "Documents/Προσφορές/2027/Προσφορά.docx");
    assert_eq!(fs::read(docs.join("Προσφορές").join("2027").join("Προσφορά.docx")).unwrap(), b"PK");
    // a second one never overwrites
    assert_eq!(w.save_bytes("t1", "Documents/Προσφορές/2027/Προσφορά.docx", b"PK2").unwrap(), "Documents/Προσφορές/2027/Προσφορά (2).docx");
    // never outside the allowed folders
    assert!(w.save_bytes("t1", "Elsewhere/x.docx", b"PK").is_err());
}

#[test]
fn base64_round_trips_for_the_files_sent_to_ionexa() {
    use iowork_agent::client::{base64_decode, base64_encode};
    for b in [&b""[..], b"a", b"ab", b"abc", "γεια σου".as_bytes(), &[0u8, 255, 128, 7]] {
        assert_eq!(base64_decode(&base64_encode(b)).unwrap(), b);
    }
    assert_eq!(base64_encode(b"abc"), "YWJj");
    assert_eq!(base64_encode(&[0x50, 0x4b, 0x03, 0x04]), "UEsDBA==");
}

#[test]
fn an_email_step_waits_for_the_press_and_refuses_a_bad_address_at_once() {
    let (_docs, mut a) = setup();
    let ok = a.receive(cmd("e1", "email", json!({ "to": ["maria@example.gr"], "subject": "Προσφορά", "body": "Γεια σας" })));
    assert_eq!(ok.status, "awaiting_approval");
    let also = a.receive(cmd("e2", "email", json!({ "to": "a@x.com; b@y.com", "body": "x" })));
    assert_eq!(also.status, "awaiting_approval");
    for (id, to) in [("e3", json!("a@x.com?bcc=evil@z.com")), ("e4", json!([])), ("e5", json!(42))] {
        assert_eq!(a.receive(cmd(id, "email", json!({ "to": to, "body": "x" }))).status, "refused", "{id}");
    }
}

#[test]
fn a_drawing_is_saved_only_when_nothing_in_it_can_run() {
    use iowork_agent::agent::svg_is_plain;
    let ok = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="512" height="512"/><use href="#g"/><text>Φούρνος Ελένη</text></svg>"##.as_bytes();
    assert!(svg_is_plain(ok));
    for bad in [
        &br#"<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>"#[..],
        br#"<svg viewBox="0 0 1 1" onload="x()"></svg>"#,
        br#"<svg viewBox="0 0 1 1"><a href="javascript:x()"/></svg>"#,
        br#"<svg viewBox="0 0 1 1"><image href="https://evil.example/x.png"/></svg>"#,
        br#"<svg viewBox="0 0 1 1"><rect style="fill:url(https://evil.example/f)"/></svg>"#,
        br#"<svg viewBox="0 0 1 1"><foreignObject><div/></foreignObject></svg>"#,
        br#"<svg viewBox="0 0 1 1"><rect ONCLICK = "x()"/></svg>"#,
    ] {
        assert!(!svg_is_plain(bad), "{}", String::from_utf8_lossy(bad));
    }
    let (_docs, a) = setup();
    let w = a.worker();
    assert!(w.save_bytes("t", "Documents/logo.svg", br#"<svg viewBox="0 0 1 1"><script/></svg>"#).is_err());
    assert_eq!(w.save_bytes("t", "Documents/logo.svg", ok).unwrap(), "Documents/logo.svg");
}

#[test]
fn many_files_renamed_by_one_rule_wait_for_the_press_and_refuse_a_path() {
    let (_docs, mut a) = setup();
    let ok = a.receive(cmd("r1", "rename_many", json!({ "folder": "Documents/reports", "match": "*.txt", "template": "Αναφορά {n:2}", "case": "title", "order": "date", "start": "5" })));
    assert_eq!(ok.status, "awaiting_approval");
    for (id, args) in [
        ("r2", json!({ "folder": "Documents/reports", "template": "../x {n}" })),
        ("r3", json!({ "folder": "Documents/reports", "template": "x", "case": "shout" })),
        ("r4", json!({ "folder": "/etc", "template": "x" })),
        ("r5", json!({ "folder": "Documents/reports", "template": "   " })),
    ] {
        assert_eq!(a.receive(cmd(id, "rename_many", args)).status, "refused", "{id}");
    }
}

#[test]
fn a_download_is_a_document_or_media_never_a_program() {
    use iowork_agent::download::file_name;
    assert_eq!(file_name(None, "https://x.gr/files/%CE%A4%CE%B9%CE%BC%CE%AD%CF%82.pdf", None, "application/pdf").unwrap(), "Τιμές.pdf");
    assert_eq!(file_name(None, "https://x.gr/get?id=4", Some("attachment; filename=\"menu.docx\""), "application/octet-stream").unwrap(), "menu.docx");
    assert_eq!(file_name(None, "https://x.gr/get", Some("attachment; filename*=UTF-8''%CE%91.xlsx"), "application/octet-stream").unwrap(), "Α.xlsx");
    assert_eq!(file_name(None, "https://x.gr/report", None, "application/pdf").unwrap(), "report.pdf");
    assert_eq!(file_name(None, "https://x.gr/download.php?id=3", None, "application/pdf").unwrap(), "download.pdf");
    assert_eq!(file_name(Some("Κατάλογος.pdf"), "https://x.gr/a.pdf", None, "application/pdf").unwrap(), "Κατάλογος.pdf");
    for (url, disp, ct) in [
        ("https://x.gr/setup.exe", None, "application/octet-stream"),
        ("https://x.gr/app.dmg", None, "application/x-apple-diskimage"),
        ("https://x.gr/a.zip", None, "application/zip"),
        ("https://x.gr/get", Some("attachment; filename=\"run.command\""), "application/pdf"),
        ("https://x.gr/x.sh", None, "text/plain"),
        ("https://x.gr/get", Some("attachment; filename=\"../../evil.pdf\""), "application/pdf"),
    ] {
        assert!(file_name(None, url, disp, ct).is_none(), "{url} {disp:?}");
    }
    // the step itself: https only, a folder inside, a name that is a document
    let (_docs, mut a) = setup();
    assert_eq!(a.receive(cmd("d1", "download", json!({ "url": "https://x.gr/a.pdf", "folder": "Documents/reports" }))).status, "awaiting_approval");
    for (id, args) in [
        ("d2", json!({ "url": "http://x.gr/a.pdf", "folder": "Documents" })),
        ("d3", json!({ "url": "https://x.gr/a.pdf", "folder": "/etc" })),
        ("d4", json!({ "url": "https://x.gr/a", "folder": "Documents", "name": "setup.exe" })),
        ("d5", json!({ "url": "file:///etc/passwd", "folder": "Documents" })),
    ] {
        assert_eq!(a.receive(cmd(id, "download", args)).status, "refused", "{id}");
    }
}

#[test]
fn emails_to_a_list_read_one_to_three_text_files_inside_the_folders() {
    let (_docs, mut a) = setup();
    assert_eq!(a.receive(cmd("m1", "email_many", json!({ "task": "ευχαριστήριο", "sources": ["Documents/reports/q3.txt"] }))).status, "awaiting_approval");
    for (id, args) in [
        ("m2", json!({ "task": "x", "sources": [] })),
        ("m3", json!({ "task": "x", "sources": ["Documents/photo.jpg"] })),
        ("m4", json!({ "task": "x", "sources": ["/etc/passwd.txt"] })),
        ("m5", json!({ "task": " ", "sources": ["Documents/reports/q3.txt"] })),
    ] {
        assert_eq!(a.receive(cmd(id, "email_many", args)).status, "refused", "{id}");
    }
}

#[test]
fn one_list_with_every_new_kind_as_ionexa_sends_it_is_read_whole() {
    // 2026-12-19: the shapes src/lib/iowork/commands.ts stores (email «to»
    // as a list, rename_many «start» as text), all in ONE confirmed list.
    let (_docs, mut a) = setup();
    let steps = json!([
        { "kind": "create_dir", "args": { "path": "Documents/Τεστ" } },
        { "kind": "make_file", "args": { "task": "λογότυπο", "path": "Documents/Τεστ/Λογότυπο.svg" } },
        { "kind": "make_file", "args": { "task": "μετάφρασε", "path": "Documents/Τεστ/en.docx", "sources": ["Documents/reports/q3.txt"] } },
        { "kind": "email", "args": { "to": ["maria@example.gr"], "subject": "Γεια", "body": "Κείμενο" } },
        { "kind": "email_many", "args": { "task": "ευχαριστήριο", "sources": ["Documents/reports/q3.txt"] } },
        { "kind": "rename_many", "args": { "folder": "Documents/reports", "match": "*.txt", "template": "Αναφορά {n:3}", "order": "date", "start": "1" } },
        { "kind": "download", "args": { "url": "https://x.gr/a.pdf", "folder": "Documents" } },
        { "kind": "research", "args": { "task": "SEO στο fournos.gr", "path": "Documents/Τεστ/seo.md" } },
        { "kind": "open_folder", "args": { "path": "Documents" } }
    ]);
    let r = a.receive(cmd("all1", "batch", json!({ "steps": steps })));
    assert_eq!(r.status, "awaiting_approval", "{:?}", r);
}

// ASKED FROM THE WINDOW (docs/design/approved/23-iowork.png, 2027-01-01): words typed here were
// never confirmed anywhere, so their plan waits for the press even with the trust switch on.
#[test]
fn what_is_asked_from_this_window_waits_for_the_press_whatever_trust_says() {
    let (real, mut a) = setup();
    fs::write(real.join("a.pdf"), "1").unwrap();
    a.set_trust(true);
    let steps = json!([{ "kind": "create_dir", "args": { "path": "Documents/Σεπτέμβριος" } }, { "kind": "move", "args": { "from": "Documents/a.pdf", "to": "Documents/Σεπτέμβριος/a.pdf" } }]);
    a.receive(cmd("w1", "batch", json!({ "steps": steps.clone(), "press": true })));
    a.receive(cmd("w2", "batch", json!({ "steps": steps })));
    a.receive(cmd("w3", "create_dir", json!({ "path": "Documents/x", "press": true })));
    assert!(!a.auto_approves("w1") && !a.auto_approves("w3"), "nobody has said yes to these");
    assert!(a.auto_approves("w2"), "what was confirmed in IONEXA goes on as before");
    a.receive(cmd("w4", "read", json!({ "path": "Music/x", "press": true })));
    assert!(a.waiting().iter().any(|w| w.id == "w4" && w.press && w.needs_folders().is_some()), "a folder it needs is asked for here too");
}

#[test]
fn the_list_says_each_thing_it_will_do_by_its_place_inside_the_folders() {
    let (real, mut a) = setup();
    fs::write(real.join("a.pdf"), "1").unwrap();
    a.receive(cmd("l1", "batch", json!({ "steps": [
        { "kind": "create_dir", "args": { "path": "Documents/Σεπτέμβριος" } },
        { "kind": "move", "args": { "from": "Documents/a.pdf", "to": "Documents/Σεπτέμβριος/a.pdf" } },
        { "kind": "rename", "args": { "path": "Documents/reports/q3.txt", "new_name": "q3-2026.txt" } },
        { "kind": "trash", "args": { "path": "Documents/a.pdf" } }
    ] })));
    let w = a.waiting().iter().find(|w| w.id == "l1").unwrap();
    let lines = w.lines(&a.roots);
    let say: Vec<String> = lines.iter().map(|l| format!("{}|{}|{}", l.what, l.from, l.to)).collect();
    assert_eq!(say, ["create_dir|Documents/Σεπτέμβριος|", "move|Documents/a.pdf|Documents/Σεπτέμβριος/", "rename|Documents/reports/q3.txt|q3-2026.txt", "trash|Documents/a.pdf|"]);
    assert!(say.iter().all(|s| !s.contains(&*real.to_string_lossy())), "no full path of this computer");
}

#[test]
fn the_names_that_go_with_the_words_are_names_and_never_a_secret() {
    let (real, a) = setup();
    fs::write(real.join("a.pdf"), "1").unwrap();
    let names: Vec<String> = iowork_core::ops::names(&a.roots, 50).iter().filter_map(|p| a.roots.to_label(p)).collect();
    assert_eq!(names, ["Documents/a.pdf", "Documents/reports/q3.txt"], "nearest first, .env left out");
    assert_eq!(iowork_core::ops::names(&a.roots, 1).len(), 1);
    assert_eq!(iowork_core::ops::count_files(&real, 50), 2);
    let (addr, h) = serve(vec![r#"{"ok":true,"queued":true,"id":"c1","say":"14","lines":["x"]}"#, r#"{"ok":true,"queued":false,"say":"","url":"https://www.gov.gr"}"#]);
    let c = Client::new(&addr).unwrap();
    let one = c.ask("tok_abcdefghijklmnopqrstuvwxyz", "βάλε τα τιμολόγια", &names).unwrap();
    assert!(one.queued && one.say == "14");
    assert_eq!(c.ask("tok_abcdefghijklmnopqrstuvwxyz", "gov", &[]).unwrap().url.as_deref(), Some("https://www.gov.gr"));
    let seen = h.join().unwrap();
    assert!(seen[0].starts_with("POST /api/iowork/device/ask") && seen[0].contains("Documents/a.pdf") && !seen[0].contains("Q3 numbers"));
}
