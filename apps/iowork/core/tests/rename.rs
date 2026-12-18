// MANY FILES BY ONE RULE (2026-12-18): src/rename.rs and Op::RenameMany.
use iowork_core::guard::{Refusal, Roots};
use iowork_core::ops::{execute, undo, ApprovedPlan, Op, Output, Plan};
use iowork_core::rename::{glob_match, new_stem, Case, Order, RenameRule};
use std::fs;
use std::sync::atomic::{AtomicU32, Ordering};

static N: AtomicU32 = AtomicU32::new(0);

fn folder(names: &[&str]) -> (std::path::PathBuf, Roots) {
    let base = std::env::temp_dir().join(format!("iowork-rename-{}-{}", std::process::id(), N.fetch_add(1, Ordering::SeqCst)));
    let _ = fs::remove_dir_all(&base);
    let dir = base.join("Photos");
    fs::create_dir_all(dir.join("sub")).unwrap();
    for n in names {
        fs::write(dir.join(n), n.as_bytes()).unwrap();
    }
    let mut roots = Roots::new();
    let real = roots.allow(&dir).unwrap();
    (real, roots)
}

fn names(dir: &std::path::Path) -> Vec<String> {
    let mut v: Vec<String> = fs::read_dir(dir).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| !n.starts_with('.')).collect();
    v.sort();
    v
}

fn run(roots: &Roots, id: &str, op: Op) -> Result<Output, Refusal> {
    execute(roots, ApprovedPlan::by_local_press(Plan { id: id.into(), ops: vec![op] }).unwrap()).remove(0)
}

#[test]
fn the_pattern_language() {
    assert!(glob_match("*.JPG", "img_01.jpg") && glob_match("IMG_??.*", "img_07.png") && !glob_match("*.jpg", "a.jpeg"));
    let rule = RenameRule { template: "Διακοπές 2026 - {n:3}".into(), ..Default::default() };
    assert_eq!(new_stem(&rule, "IMG_4411", 0, "2026-08-01"), "Διακοπές 2026 - 001");
    let rule = RenameRule { template: "{date} {name}".into(), find: Some(("_".into(), " ".into())), case: Case::Title, ..Default::default() };
    assert_eq!(new_stem(&rule, "τιμολόγιο_ΑΒ_μαρτίου", 3, "2026-03-31"), "2026-03-31 Τιμολόγιο Αβ Μαρτίου");
    let rule = RenameRule { template: "{unknown}-{n}".into(), start: 10, ..Default::default() };
    assert_eq!(new_stem(&rule, "x", 2, ""), "{unknown}-12");
}

#[test]
fn numbering_keeps_extensions_and_one_undo_takes_it_all_back() {
    let (dir, roots) = folder(&["IMG_0003.jpg", "IMG_0001.jpg", "IMG_0002.JPG", "notes.txt", ".hidden.jpg"]);
    let rule = RenameRule { matching: "*.jpg".into(), template: "Νάξος {n:2}".into(), ..Default::default() };
    let out = run(&roots, "rn1", Op::RenameMany { folder: dir.clone(), rule }).unwrap();
    assert_eq!(names(&dir), vec!["notes.txt", "sub", "Νάξος 01.jpg", "Νάξος 02.JPG", "Νάξος 03.jpg"]);
    assert!(fs::read_to_string(dir.join(".hidden.jpg")).is_ok(), "hidden files are never touched");
    assert!(matches!(out, Output::Entries(ref l) if l.len() == 3 && l[0] == "IMG_0001.jpg → Νάξος 01.jpg"));
    assert_eq!(fs::read_to_string(dir.join("Νάξος 01.jpg")).unwrap(), "IMG_0001.jpg", "the right file got the right name");
    undo(&roots, "rn1").unwrap();
    assert_eq!(names(&dir), vec!["IMG_0001.jpg", "IMG_0002.JPG", "IMG_0003.jpg", "notes.txt", "sub"]);
}

#[test]
fn names_that_trade_places_and_names_already_taken() {
    // 1→0, 2→1: a file takes the name another one is leaving.
    let (dir, roots) = folder(&["1.txt", "2.txt", "keep 0.txt"]);
    let rule = RenameRule { matching: "?.txt".into(), template: "{n}".into(), start: 0, ..Default::default() };
    run(&roots, "rn2", Op::RenameMany { folder: dir.clone(), rule }).unwrap();
    assert_eq!(fs::read_to_string(dir.join("0.txt")).unwrap(), "1.txt");
    assert_eq!(fs::read_to_string(dir.join("1.txt")).unwrap(), "2.txt");
    // a name that is there and not moving is never overwritten
    let rule = RenameRule { matching: "?.txt".into(), template: "keep {n}".into(), start: 0, ..Default::default() };
    run(&roots, "rn3", Op::RenameMany { folder: dir.clone(), rule }).unwrap();
    assert_eq!(fs::read_to_string(dir.join("keep 0.txt")).unwrap(), "keep 0.txt");
    assert_eq!(fs::read_to_string(dir.join("keep 0 (2).txt")).unwrap(), "1.txt");
}

#[test]
fn never_a_path_never_outside_never_the_denylist() {
    let (dir, roots) = folder(&["a.txt", ".env"]);
    for bad in ["../x", "a/b", "  "] {
        let rule = RenameRule { template: bad.into(), ..Default::default() };
        assert!(run(&roots, "rn4", Op::RenameMany { folder: dir.clone(), rule }).is_err(), "{bad}");
    }
    let outside = std::env::temp_dir();
    assert!(run(&roots, "rn5", Op::RenameMany { folder: outside, rule: RenameRule::default() }).is_err());
    let rule = RenameRule { template: "x {n}".into(), order: Order::Date, ..Default::default() };
    run(&roots, "rn6", Op::RenameMany { folder: dir.clone(), rule }).unwrap();
    assert!(dir.join(".env").exists(), "a hidden or denied file keeps its name");
}
