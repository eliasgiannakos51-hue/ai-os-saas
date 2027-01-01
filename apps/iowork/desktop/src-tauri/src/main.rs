//! IOWORK, THE DESKTOP APP — the window the person sees, and nothing more.
//!
//! Every decision about what may happen is made by the two crates under it:
//! apps/iowork/core (folders, denylist, approval, undo, apps by name) and
//! apps/iowork/agent (reading IONEXA's commands, the approval queue, the
//! HTTPS calls). This file connects them to buttons:
//!
//! - pairing: shows the eight-character code; the person types it at
//!   IONEXA (IOWork → Υπολογιστές). The device token goes to the system keychain
//!   (Keychain on macOS, Credential Manager on Windows), never to a file.
//! - folders: added only through the system folder picker (plan §2, rule 1).
//! - approvals: a change from IONEXA waits here until the person presses
//!   Approve in THIS window (rule 2). The window comes to the front.
//! - Stop everything: refuses the whole queue, and every new command, until
//!   the person presses Resume. It also ends a screen task at its next step.
//! - a screen task (look, click, type — §9): approved once here, then run by
//!   iowork_agent::screen_task::run with the real screen, mouse and keyboard
//!   (hands.rs), every action checked by iowork_core::screen. While it runs,
//!   a small window stays on top: «Το IOWork χειρίζεται τον υπολογιστή»
//!   with a Stop button; moving the mouse yourself also stops it.
//!
//! The page (../ui) gets no file, shell or HTTP permission of its own
//! (capabilities/default.json): it can only call the commands below.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod hands;
mod hand_control;

use iowork_agent::agent::{Agent, Begun, Report};
use iowork_agent::screen_task::{self, Brain, Shot, Step};
use iowork_agent::wire::Parsed;
use iowork_agent::client::{Client, ClientError, PairState, DEFAULT_BASE};
use iowork_core::guard::Roots;
use iowork_core::log::ActionLog;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::DialogExt;

const KEYRING_SERVICE: &str = "ai.ionexa.iowork";
const KEYRING_USER: &str = "device-token";
const POLL_EVERY: Duration = Duration::from_secs(2);

#[derive(Default, Serialize, Deserialize)]
struct Config {
    /// IONEXA's address; https only (iowork_agent::client::Client::new).
    base: Option<String>,
    /// The folders the person picked, in their real form.
    folders: Vec<PathBuf>,
    /// The account this computer joined, shown so a wrong one is noticed.
    account: Option<String>,
    /// The person's trust switch (Agent::set_trust). ON unless they turned
    /// it off here (the owner, 2026-12-12: «ο πελάτης να πατάει στο IONEXA
    /// ένα confirm και να τελειώνει … δεν το ανοίγω, δεν το πειράζω»): the
    /// confirm in the IONEXA chat is the approval. Read through trust_on().
    #[serde(default)]
    trust: bool,
    /// True once the person moved the switch in this window; until then the
    /// switch is on, also for a config saved with the old default (off).
    #[serde(default)]
    trust_chosen: bool,
    /// The build that last asked the Mac's own two permissions
    /// (hands::ask_mac_permissions). An unsigned build is a new app to macOS,
    /// so each new build asks again, once, if they are missing.
    #[serde(default)]
    permissions_asked_by: Option<String>,
    /// The release this app last updated itself to (auto_update): never
    /// twice to the same one, so a release still uploading cannot loop.
    #[serde(default)]
    updated_to: Option<String>,
}

impl Config {
    fn trust_on(&self) -> bool {
        if self.trust_chosen { self.trust } else { true }
    }
}

struct Inner {
    agent: Agent,
    config: Config,
    config_path: PathBuf,
    log_path: PathBuf,
    token: Option<String>,
    /// (code as shown, claim secret) while a pairing is waiting.
    pairing: Option<(String, String)>,
    /// Loop ticks between two pairing polls: the server's pollSeconds, not
    /// the 2-second command poll (api/iowork/pair/token allows 180 calls an
    /// hour per address; every 2 s would be refused after six minutes).
    pair_every_ticks: u64,
    error: Option<String>,
}

type Shared = Arc<Mutex<Inner>>;

/// The shared state, even after a thread panicked holding it: a poisoned
/// lock would otherwise make every later button and the polling panic too,
/// and the app would stop answering until it is reopened.
fn lock(shared: &Shared) -> MutexGuard<'_, Inner> {
    shared.lock().unwrap_or_else(|e| e.into_inner())
}

/// Approved changes run one at a time (as they did under the one lock),
/// but outside the lock, so the window and the polling keep going.
static RUN: Mutex<()> = Mutex::new(());

/// Jobs started by approve_now and not yet reported (auto_update waits for 0).
static JOBS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
/// Counts one job for as long as it lives.
struct Job;
impl Job {
    fn start() -> Job {
        JOBS.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Job
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        JOBS.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}

/// Commands the person stopped from IONEXA (the Stop button, 2026-12-08),
/// as the poll reports them: a running list or screen task ends at its next
/// step, a restart's countdown ends, a waiting one is dropped.
static CANCELLED: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn stopped_from_ionexa(id: &str) -> bool {
    CANCELLED.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|c| c == id)
}

#[derive(Serialize)]
struct WaitingView {
    id: String,
    summary: String,
    /// A screen task: the app says Pilot will use the mouse and keyboard.
    screen: bool,
    /// Undo cannot take it back (uninstall, restart): the window asks twice.
    irreversible: bool,
    /// Steps in it (a batch carries many, under one approval).
    steps: usize,
    /// Usual folders it needs that are not allowed yet («Documents»): the
    /// card offers «Επίτρεψε και συνέχισε» instead of Approve.
    needs_folders: Vec<String>,
    /// Each thing it will do, with its places (Waiting::lines).
    lines: Vec<iowork_agent::agent::Line>,
}

#[derive(Serialize)]
struct StatusView {
    paired: bool,
    account: Option<String>,
    code: Option<String>,
    folders: Vec<String>,
    waiting: Vec<WaitingView>,
    stopped: bool,
    trust: bool,
    error: Option<String>,
}

fn keyring_entry() -> Option<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()
}

/// Where the Mac keeps this computer's token: a file only this user can
/// read, in the app's own folder. NOT the Keychain on a Mac (2026-12-07):
/// a Keychain item belongs to the exact build that made it, so every new
/// unsigned build asked «IOWork wants to use the keychain» — a dialog that
/// can sit behind the windows while the app waits, or a «Deny» that
/// silently left the app unpaired, and the chat then waited ten minutes
/// for a computer that was not listening. Windows keeps Credential Manager,
/// which asks nothing.
static TOKEN_FILE: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// WHAT THE APP DID, in a file the owner can print from Terminal
/// (`diagnostics.log` in the app's folder, 2026-12-09): started which build,
/// found a token or not, each change between "IONEXA answers" and an error,
/// each command it was given. Three tests in a row sat untaken while nothing
/// on either screen said why, and the owner's Mac cannot be seen from here.
/// No token, no file contents, no paths: states and command ids only.
static DIAG_FILE: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// How many times one start of the app asks to be connected by itself
/// (each code lives 10 minutes): the first at start, then after each expiry.
const AUTO_PAIR_TRIES: u32 = 3;
static AUTO_PAIR: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
/// Polls between tries when IONEXA could not be reached (~40 s at POLL_EVERY).
const AUTO_PAIR_RETRY_TICKS: u64 = 20;

/// One automatic «Σύνδεση», while this start has tries left and no token.
/// Each opens IONEXA in the browser, so the count keeps it from nagging.
fn auto_pair(app: &AppHandle, shared: &Shared) {
    if lock(shared).token.is_some() || AUTO_PAIR.fetch_add(1, Ordering::SeqCst) >= AUTO_PAIR_TRIES {
        return;
    }
    if let Err(e) = start_pairing(app, shared) {
        // Not reached (no network yet): this try does not count.
        AUTO_PAIR.fetch_sub(1, Ordering::SeqCst);
        diag(&format!("pairing could not start: {e}"));
    }
}
static DIAG_LAST: Mutex<String> = Mutex::new(String::new());

fn diag(line: &str) {
    let Some(p) = DIAG_FILE.get() else { return };
    // The same state again is not written again (a poll every few seconds).
    {
        let mut last = DIAG_LAST.lock().unwrap_or_else(|e| e.into_inner());
        if *last == line {
            return;
        }
        *last = line.to_string();
    }
    if std::fs::metadata(p).map(|m| m.len() > 300_000).unwrap_or(false) {
        let _ = std::fs::rename(p, p.with_extension("old.log"));
    }
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) {
        use std::io::Write;
        let _ = writeln!(f, "{secs} {line}");
    }
}

fn token_load() -> Option<String> {
    if cfg!(target_os = "macos") {
        if let Some(t) = TOKEN_FILE.get().and_then(|p| std::fs::read_to_string(p).ok()).map(|t| t.trim().to_string()).filter(|t| !t.is_empty()) {
            return Some(t);
        }
        // Once: a token an earlier build left in the Keychain moves to the file.
        let t = keyring_entry().and_then(|e| e.get_password().ok())?;
        token_save(&t);
        return Some(t);
    }
    keyring_entry().and_then(|e| e.get_password().ok())
}

fn token_save(token: &str) {
    if cfg!(target_os = "macos") {
        if let Some(p) = TOKEN_FILE.get() {
            if let Some(dir) = p.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let _ = std::fs::write(p, token);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o600));
            }
        }
        return;
    }
    if let Some(e) = keyring_entry() {
        let _ = e.set_password(token);
    }
}

fn token_clear() {
    if let Some(p) = TOKEN_FILE.get() {
        let _ = std::fs::remove_file(p);
    }
    if !cfg!(target_os = "macos") {
        if let Some(e) = keyring_entry() {
            let _ = e.delete_credential();
        }
    }
}

fn platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "mac"
    } else {
        "windows"
    }
}

/// The name this computer shows in the person's list in IONEXA.
fn computer_name() -> String {
    if let Ok(n) = std::env::var("COMPUTERNAME") {
        return n;
    }
    #[cfg(target_os = "macos")]
    if let Ok(out) = std::process::Command::new("/usr/sbin/scutil").args(["--get", "ComputerName"]).output() {
        let n = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if !n.is_empty() {
            return n;
        }
    }
    if cfg!(target_os = "macos") { "Mac".into() } else { "Windows".into() }
}

fn client(inner: &Inner) -> Result<Client, String> {
    Client::new(inner.config.base.as_deref().unwrap_or(DEFAULT_BASE)).map_err(|e| e.to_string())
}

fn save(inner: &Inner) {
    if let Some(dir) = inner.config_path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(text) = serde_json::to_string_pretty(&inner.config) {
        let _ = std::fs::write(&inner.config_path, text);
    }
}

fn view(inner: &Inner) -> StatusView {
    StatusView {
        paired: inner.token.is_some(),
        account: inner.config.account.clone(),
        code: inner.pairing.as_ref().map(|(c, _)| c.clone()),
        folders: inner.agent.roots.labels(),
        waiting: inner.agent.waiting().iter().map(|w| WaitingView { id: w.id.clone(), summary: w.summary.clone(), screen: w.is_screen(), irreversible: w.is_irreversible(), steps: w.step_count(), needs_folders: w.needs_folders().map(|f| f.to_vec()).unwrap_or_default(), lines: w.lines(&inner.agent.roots) }).collect(),
        stopped: inner.agent.is_stopped(),
        trust: inner.agent.trust(),
        error: inner.error.clone(),
    }
}

/// The ids of what this window does by itself.
const LOCAL: &str = "local-";

/// Send reports without holding the lock across the network.
fn send(shared: &Shared, reports: Vec<Report>) {
    if reports.is_empty() {
        return;
    }
    let (c, token) = {
        let inner = lock(&shared);
        (client(&inner), inner.token.clone())
    };
    let (Ok(c), Some(token)) = (c, token) else { return };
    for mut r in reports {
        // Pressed here and never asked by IONEXA (undo_here): nobody there waits for it.
        if r.id.starts_with(LOCAL) {
            continue;
        }
        // Which build answered: IONEXA tells the person their IOWork is an
        // old copy when a refusal comes without it (2026-12-07 — the owner's
        // Mac kept answering from the copy installed before the fixes).
        if let Some(o) = r.result.as_object_mut() {
            o.insert("build".into(), serde_json::json!(BUILD_SHA.map(|b| b.chars().take(7).collect::<String>()).unwrap_or_else(|| "dev".into())));
        }
        // Three tries: a lost report leaves the chat waiting for an answer
        // that already happened.
        let mut tries = 0;
        loop {
            match c.report(&token, &r) {
                Ok(()) => break,
                Err(e) if e.passing() && tries < 2 => {
                    tries += 1;
                    std::thread::sleep(Duration::from_secs(2 * tries));
                }
                Err(e) => {
                    lock(&shared).error = Some(e.to_string());
                    break;
                }
            }
        }
    }
}

fn changed(app: &AppHandle) {
    let _ = app.emit("iowork-changed", ());
}

#[tauri::command]
fn status(state: State<'_, Shared>) -> StatusView {
    view(&lock(&state))
}

#[tauri::command]
async fn pair_start(app: AppHandle, state: State<'_, Shared>) -> Result<String, String> {
    let shared: Shared = (*state).clone();
    start_pairing(&app, &shared)
}

/// Ask IONEXA for a pairing code and open IONEXA in the browser with it.
/// The window's «Σύνδεση», and — since 2026-12-12 — the app by itself on
/// start when it has no token: the owner never opened the app to press it
/// («δεν το ανοίγω, δεν το πειράζω… να το κάνει μόνο του»).
fn start_pairing(app: &AppHandle, state: &Shared) -> Result<String, String> {
    let c = client(&lock(state))?;
    let started = c.pair_start(&computer_name(), platform()).map_err(|e| match e {
        other => other.to_string(),
    })?;
    {
        let mut inner = lock(state);
        inner.pairing = Some((started.display.clone(), started.claim_secret));
        inner.pair_every_ticks = (started.poll_seconds.max(5) + POLL_EVERY.as_secs() - 1) / POLL_EVERY.as_secs();
        inner.error = None;
    }
    changed(app);
    // ONE PRESS, NO TYPING (2026-12-10): IONEXA opens in the browser with
    // this code in the link; the person, signed in there, sees which
    // computer asks and presses «Σύνδεσε». The link connects nothing alone.
    let base = lock(state).config.base.clone().unwrap_or_else(|| DEFAULT_BASE.to_string());
    let url = format!("{}/dashboard/iowork?pair={}", base.trim_end_matches('/'), started.display);
    diag("pairing: opened IONEXA in the browser with the code");
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("/usr/bin/open").arg(&url).spawn();
    #[cfg(windows)]
    let _ = std::process::Command::new("explorer.exe").arg(&url).spawn();
    Ok(started.display)
}

#[tauri::command]
async fn add_folder(app: AppHandle, state: State<'_, Shared>) -> Result<Vec<String>, String> {
    // The system's own folder picker: never a typed path (plan §2, rule 1).
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Ok(lock(&state).agent.roots.labels());
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let mut inner = lock(&state);
    let real = inner.agent.roots.allow(&path).map_err(|r| iowork_agent::agent::refusal_text(&r))?;
    if !inner.config.folders.contains(&real) {
        inner.config.folders.push(real);
    }
    save(&inner);
    let labels = inner.agent.roots.labels();
    drop(inner);
    changed(&app);
    Ok(labels)
}

#[tauri::command]
fn remove_folder(app: AppHandle, state: State<'_, Shared>, label: String) -> Result<(), String> {
    let mut inner = lock(&state);
    let root = inner.agent.roots.from_label(&label).map_err(|r| iowork_agent::agent::refusal_text(&r))?;
    inner.agent.roots.remove(&root);
    inner.config.folders.retain(|f| f != &root);
    save(&inner);
    drop(inner);
    changed(&app);
    Ok(())
}

/// THE PRESS. The only way a change from IONEXA runs — or, with the
/// person's own trust switch on, the same path taken without the press
/// (never for what Undo cannot take back: Agent::auto_approves).
#[tauri::command]
async fn approve(app: AppHandle, state: State<'_, Shared>, id: String) -> Result<(), String> {
    approve_now(&app, state.inner(), &id);
    Ok(())
}

fn approve_now(app: &AppHandle, shared: &Shared, id: &str) {
    let (begun, worker, screen, restart, batch) = {
        let mut inner = lock(&shared);
        let b = inner.agent.begin(id);
        (b, inner.agent.worker(), inner.agent.take_screen(), inner.agent.take_restart(), inner.agent.take_batch())
    };
    match begun {
        Some(Begun::Report(r)) => send(shared, vec![r]),
        Some(Begun::Op(work)) => {
            let (app, shared) = (app.clone(), shared.clone());
            let job = Job::start();
            std::thread::spawn(move || {
            let _job = job;
                let report = {
                    let _one = RUN.lock().unwrap_or_else(|e| e.into_inner());
                    worker.finish(work, &hands::DesktopLauncher)
                };
                send(&shared, vec![report]);
                changed(&app);
            });
        }
        None => {}
    }
    if let Some((command_id, session)) = screen {
        let (app, shared) = (app.clone(), shared.clone());
        let job = Job::start();
        std::thread::spawn(move || {
            let _job = job;
            let task = session.task.clone();
            let ending = run_screen_blocking(&app, &shared, &command_id, None, session);
            let report = lock(&shared).agent.screen_ended(&command_id, &task, ending.status, &ending.say, ending.steps);
            send(&shared, vec![report]);
            changed(&app);
        });
    }
    if let Some(command_id) = restart {
        let (app, shared) = (app.clone(), shared.clone());
        let job = Job::start();
        std::thread::spawn(move || {
            let _job = job;
            let restarted = run_restart_blocking(&app, &shared, &command_id);
            let report = lock(&shared).agent.restart_ended(&command_id, restarted);
            send(&shared, vec![report]);
            changed(&app);
        });
    }
    if let Some((command_id, steps)) = batch {
        let (app, shared) = (app.clone(), shared.clone());
        let job = Job::start();
        std::thread::spawn(move || {
            let _job = job;
            run_batch(&app, &shared, &command_id, steps)
        });
    }
    changed(app);
}

/// «Επίτρεψε και συνέχισε»: the person, on this computer, allows the usual
/// folders a command named (found where they live: ~/Documents…), and the
/// same press approves the command.
#[tauri::command]
async fn allow_folders(app: AppHandle, state: State<'_, Shared>, id: String) -> Result<(), String> {
    allow_usual_folders(&app, state.inner(), &id)
}

/// Allow the usual folders a waiting command named («Desktop», «Documents»…)
/// and run it. From the window's button, or by itself when the trust switch
/// is on: the confirm in IONEXA already said yes to this list, and a usual
/// folder is the person's own (guard::known_folder; never Library or a
/// hidden folder).
fn allow_usual_folders(app: &AppHandle, shared: &Shared, id: &str) -> Result<(), String> {
    let state = shared;
    let id = id.to_string();
    let home = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).map_err(|_| "no home folder".to_string())?;
    let home = PathBuf::from(home);
    let report = {
        let mut inner = lock(state);
        let wanted: Vec<String> = inner.agent.waiting().iter().find(|w| w.id == id).and_then(|w| w.needs_folders().map(|f| f.to_vec())).unwrap_or_default();
        let mut paths = Vec::new();
        for name in &wanted {
            let p = iowork_core::guard::known_folder_path(&home, name).ok_or_else(|| format!("{name} was not found on this computer"))?;
            paths.push(p);
        }
        let report = inner.agent.allow_folders_and_retry(&id, &paths);
        for root in inner.agent.roots.list().to_vec() {
            if !inner.config.folders.contains(&root) {
                inner.config.folders.push(root);
            }
        }
        save(&inner);
        report
    };
    let ready = report.as_ref().map(|r| r.status == "awaiting_approval").unwrap_or(false);
    send(state, report.into_iter().collect());
    if ready {
        approve_now(app, state, &id);
    }
    changed(app);
    Ok(())
}

/// Which build this is, set by .github/workflows/iowork-desktop.yml.
const BUILD_SHA: Option<&str> = option_env!("IOWORK_BUILD_SHA");
const RELEASE_API: &str = "https://api.github.com/repos/eliasgiannakos51-hue/ai-os-saas/releases/tags/iowork-test";
const RELEASE_PAGE: &str = "https://github.com/eliasgiannakos51-hue/ai-os-saas/releases/tag/iowork-test";

#[derive(Serialize)]
struct VersionView {
    build: String,
    /// True when the published build is not this one (2026-12-06: the owner
    /// tested a fix with the old app still open, and nothing could tell).
    newer: bool,
}

#[tauri::command]
async fn version_info() -> VersionView {
    let build = BUILD_SHA.map(|s| s.chars().take(7).collect()).unwrap_or_else(|| "dev".to_string());
    // Blocking HTTP, so off the async threads the window's commands share.
    let latest: Option<String> = tauri::async_runtime::spawn_blocking(|| {
        ureq::get(RELEASE_API)
            .set("User-Agent", "IOWork")
            .timeout(Duration::from_secs(10))
            .call()
            .ok()
            .and_then(|r| r.into_json::<serde_json::Value>().ok())
            .and_then(|v| v["target_commitish"].as_str().map(str::to_string))
    })
    .await
    .ok()
    .flatten();
    let newer = matches!((BUILD_SHA, latest.as_deref()), (Some(mine), Some(theirs)) if mine != theirs);
    VersionView { build, newer }
}

/// Opens the download page in the browser. A fixed address, never one sent from anywhere.
#[tauri::command]
fn open_download() {
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("/usr/bin/open").arg(RELEASE_PAGE).spawn();
    #[cfg(windows)]
    let _ = std::process::Command::new("explorer.exe").arg(RELEASE_PAGE).spawn();
}

const DOWNLOAD_BASE: &str = "https://github.com/eliasgiannakos51-hue/ai-os-saas/releases/download/iowork-test";

/// «Ενημέρωση τώρα»: the newest build, installed by the app itself, from
/// the one fixed address above (2026-12-07 — replacing the app by hand left
/// an old copy running three times in one morning, and the old copy kept
/// answering). The download finishes BEFORE this app quits, so a failed
/// download changes nothing. Then, on a Mac, a small script waits for this
/// app to close, ends every other IOWork still running (an old copy from a
/// .dmg or another folder), puts the new one in place of this one (or in
/// /Applications when this one runs from a .dmg), and opens it. On Windows
/// the downloaded setup opens and replaces the installed app.
#[tauri::command]
async fn update_now(app: AppHandle) -> Result<(), String> {
    let ready = tauri::async_runtime::spawn_blocking(|| prepare_update_with(false)).await.map_err(|e| e.to_string())??;
    let _ = std::process::Command::new(&ready.0).args(&ready.1).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

/// Download and unpack the new build; the program and arguments that finish the job.
fn prepare_update_with(background: bool) -> Result<(String, Vec<String>), String> {
    let dir = std::env::temp_dir().join(format!("iowork-update-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    let file = dir.join("IOWork.dmg");
    #[cfg(not(target_os = "macos"))]
    let file = dir.join("IOWork-setup.exe");
    #[cfg(target_os = "macos")]
    let url = format!("{DOWNLOAD_BASE}/IOWork-mac.dmg");
    #[cfg(not(target_os = "macos"))]
    let url = format!("{DOWNLOAD_BASE}/IOWork-windows-setup.exe");
    let resp = ureq::get(&url).set("User-Agent", "IOWork").timeout(Duration::from_secs(600)).call().map_err(|e| format!("download: {e}"))?;
    let mut out = std::fs::File::create(&file).map_err(|e| e.to_string())?;
    let n = std::io::copy(&mut resp.into_reader(), &mut out).map_err(|e| format!("download: {e}"))?;
    drop(out);
    if n < 1_000_000 {
        return Err("download: the file is too small, try again".into());
    }

    #[cfg(target_os = "macos")]
    let done = finish_mac(&dir, &file, background);
    #[cfg(not(target_os = "macos"))]
    let done = { let _ = background; Ok((file.to_string_lossy().into_owned(), vec![])) };
    done
}

/// Mac: the new app unpacked next to the download, and the script that
/// swaps it in once this app has closed.
#[cfg(target_os = "macos")]
fn finish_mac(dir: &std::path::Path, file: &std::path::Path, background: bool) -> Result<(String, Vec<String>), String> {
    // .../IOWork.app/Contents/MacOS/IOWork → .../IOWork.app
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let bundle = exe.ancestors().nth(3).map(|p| p.to_path_buf()).filter(|p| p.extension().map(|e| e == "app").unwrap_or(false));
    let target = match bundle {
        Some(b) if !b.starts_with("/Volumes") && !b.to_string_lossy().contains("/AppTranslocation/") => b,
        _ => PathBuf::from("/Applications/IOWork.app"),
    };
    let mnt = dir.join("mnt");
    let ok = std::process::Command::new("/usr/bin/hdiutil")
        .args(["attach", "-nobrowse", "-readonly", "-mountpoint"])
        .arg(&mnt)
        .arg(&file)
        .status()
        .map_err(|e| e.to_string())?;
    if !ok.success() {
        return Err("the download could not be opened".into());
    }
    let staged = dir.join("IOWork.app");
    let copied = std::process::Command::new("/bin/cp").arg("-R").arg(mnt.join("IOWork.app")).arg(&staged).status().map_err(|e| e.to_string())?;
    let _ = std::process::Command::new("/usr/bin/hdiutil").arg("detach").arg(&mnt).arg("-force").status();
    if !copied.success() {
        return Err("the new app could not be copied".into());
    }
    let _ = std::process::Command::new("/usr/bin/xattr").arg("-cr").arg(&staged).status();
    let q = |p: &std::path::Path| format!("'{}'", p.to_string_lossy().replace('\'', "'\\''"));
    let script = format!(
        "while kill -0 {pid} 2>/dev/null; do sleep 0.3; done; \
         /usr/bin/pkill -x IOWork; sleep 1; /usr/bin/pkill -9 -x IOWork; \
         for v in /Volumes/IOWork*; do [ -d \"$v\" ] && /usr/bin/hdiutil detach \"$v\" -force; done; \
         /bin/rm -rf {target} && /bin/mv {staged} {target} && /usr/bin/xattr -cr {target}; \
         /usr/bin/open {target}{hidden}",
        pid = std::process::id(),
        target = q(&target),
        staged = q(&staged),
        // By itself: it comes back hidden, as it starts at login.
        hidden = if background { " --args --background" } else { "" },
    );
    Ok(("/bin/sh".into(), vec!["-c".into(), script]))
}

/// The trust switch («Εμπιστεύομαι τις εντολές μου από το IONEXA»). Set
/// only here, from the app's own window, and kept in its config file.
#[tauri::command]
fn set_trust(app: AppHandle, state: State<'_, Shared>, on: bool) {
    let mut inner = lock(&state);
    inner.agent.set_trust(on);
    inner.config.trust = on;
    inner.config.trust_chosen = true;
    save(&inner);
    drop(inner);
    changed(&app);
}

/// A batch: every step in order, under the one approval. A step that fails
/// is reported and the next one still runs; "Stop everything" ends the rest.
fn run_batch(app: &AppHandle, shared: &Shared, id: &str, steps: Vec<Parsed>) {
    let of = steps.len();
    let mut done: Vec<serde_json::Value> = Vec::new();
    let mut failed = false;
    for (i, step) in steps.into_iter().enumerate() {
        if stopped_from_ionexa(id) {
            // IONEXA closed it already: nothing more to run or to report.
            return;
        }
        if lock(&shared).agent.is_stopped() {
            done.push(serde_json::json!({ "status": "refused", "say": "Stop everything" }));
            failed = true;
            break;
        }
        let entry = match step {
            Parsed::Folders => serde_json::json!({ "summary": "list the allowed folders", "status": "done", "result": lock(&shared).agent.folders_json() }),
            Parsed::Op(iowork_core::ops::Op::Restart) => {
                let restarted = run_restart_blocking(app, shared, id);
                serde_json::json!({ "summary": "restart", "status": if restarted { "done" } else { "refused" } })
            }
            Parsed::Op(op) => {
                let summary = op.summary();
                let worker = lock(&shared).agent.worker();
                let out = {
                    let _one = RUN.lock().unwrap_or_else(|e| e.into_inner());
                    worker.run_batch_op(id, op, &hands::DesktopLauncher)
                };
                match out {
                    Ok(result) => serde_json::json!({ "summary": summary, "status": "done", "result": result }),
                    Err(why) => serde_json::json!({ "summary": summary, "status": "refused", "say": why }),
                }
            }
            Parsed::Screen(task) => match iowork_core::screen::ScreenSession::by_local_press(&task) {
                Ok(session) => {
                    let e = run_screen_blocking(app, shared, id, Some(i), session);
                    serde_json::json!({ "summary": task, "status": e.status, "say": e.say })
                }
                Err(_) => serde_json::json!({ "summary": task, "status": "refused" }),
            },
            Parsed::Research { task, label } => run_research(shared, id, i, &task, &label),
            Parsed::Make { task, label, from } => run_make(shared, id, i, &task, &label, &from),
            Parsed::Download { url, folder, name } => run_download(shared, id, &url, &folder, name.as_deref()),
            Parsed::EmailMany { task, from } => run_email_many(shared, id, i, &task, &from),
            Parsed::Batch(_) => serde_json::json!({ "status": "refused", "say": "no batch inside a batch" }),
        };
        if entry["status"] != "done" {
            failed = true;
        }
        done.push(entry);
        let progress = lock(&shared).agent.batch_report(id, "running", &done, of);
        send(shared, vec![progress]);
        changed(app);
    }
    let status = if failed { "failed" } else { "done" };
    let report = lock(&shared).agent.batch_report(id, status, &done, of);
    send(shared, vec![report]);
    changed(app);
}

/// One research step: IONEXA searches the web and writes the answer
/// (POST /api/iowork/device/research); here it is only saved, as a new
/// file that never overwrites (Worker::save_text). Asked again twice on a
/// dropped connection, like a screen step.
fn run_research(shared: &Shared, id: &str, i: usize, task: &str, label: &str) -> serde_json::Value {
    let summary = format!("research: {task}");
    let (c, token) = {
        let inner = lock(shared);
        (client(&inner), inner.token.clone())
    };
    let (Ok(client), Some(token)) = (c, token) else {
        return serde_json::json!({ "summary": summary, "status": "refused", "say": "not connected to IONEXA" });
    };
    let mut tries = 0;
    let text = loop {
        match client.research(&token, id, Some(i)) {
            Ok(t) => break Ok(t),
            Err(e) if tries < 2 && e.passing() => {
                tries += 1;
                std::thread::sleep(Duration::from_secs(5));
            }
            Err(e) => break Err(e.to_string()),
        }
    };
    match text {
        Ok(t) => {
            let worker = lock(shared).agent.worker();
            match worker.save_text(id, label, &t) {
                Ok(saved) => serde_json::json!({ "summary": summary, "status": "done", "result": { "saved": saved } }),
                Err(why) => serde_json::json!({ "summary": summary, "status": "refused", "say": why }),
            }
        }
        Err(why) => serde_json::json!({ "summary": summary, "status": "refused", "say": why }),
    }
}

/// One make_file step: IONEXA writes the file (POST /api/iowork/device/make);
/// here it is only saved, new, never over another (Worker::save_bytes).
fn run_make(shared: &Shared, id: &str, i: usize, task: &str, label: &str, from: &[String]) -> serde_json::Value {
    let summary = format!("make {label}");
    let (c, token) = {
        let inner = lock(shared);
        (client(&inner), inner.token.clone())
    };
    let (Ok(client), Some(token)) = (c, token) else {
        return serde_json::json!({ "summary": summary, "status": "refused", "say": "not connected to IONEXA" });
    };
    let _ = task;
    // The files it is made from, read here (inside the allowed folders,
    // documents only, never over 10 MB) and sent with the request.
    let mut sources = Vec::new();
    {
        let worker = lock(shared).agent.worker();
        let mut total = 0u64;
        for f in from {
            match worker.read_source(f) {
                Ok(bytes) => {
                    total += bytes.len() as u64;
                    sources.push((f.clone(), bytes));
                }
                Err(why) => return serde_json::json!({ "summary": summary, "status": "refused", "say": format!("{f}: {why}") }),
            }
        }
        if total > iowork_agent::agent::MAX_SOURCE_BYTES {
            return serde_json::json!({ "summary": summary, "status": "refused", "say": "τα αρχεία μαζί ξεπερνούν τα 3 MB που μπορούν να σταλούν στο IONEXA" });
        }
    }
    let mut tries = 0;
    let bytes = loop {
        match client.make(&token, id, Some(i), &sources) {
            Ok(b) => break Ok(b),
            Err(e) if tries < 2 && e.passing() => {
                tries += 1;
                std::thread::sleep(Duration::from_secs(5));
            }
            Err(e) => break Err(e.to_string()),
        }
    };
    match bytes {
        Ok(b) => {
            let worker = lock(shared).agent.worker();
            match worker.save_bytes(id, label, &b) {
                Ok(saved) => serde_json::json!({ "summary": summary, "status": "done", "result": { "saved": saved } }),
                Err(why) => serde_json::json!({ "summary": summary, "status": "refused", "say": why }),
            }
        }
        Err(why) => serde_json::json!({ "summary": summary, "status": "refused", "say": why }),
    }
}

/// Personal emails to a list: the list read here, the emails written by
/// IONEXA, each opened in the computer's mail app (system::mail_link checks
/// every address again) — the person presses Send on each, nothing is sent.
fn run_email_many(shared: &Shared, id: &str, i: usize, task: &str, from: &[String]) -> serde_json::Value {
    let summary = format!("write emails: {task}");
    let _job = Job::start();
    let (c, token) = {
        let inner = lock(shared);
        (client(&inner), inner.token.clone())
    };
    let (Ok(client), Some(token)) = (c, token) else {
        return serde_json::json!({ "summary": summary, "status": "refused", "say": "not connected to IONEXA" });
    };
    let mut sources = Vec::new();
    {
        let worker = lock(shared).agent.worker();
        for f in from {
            match worker.read_source(f) {
                Ok(bytes) => sources.push((f.clone(), bytes)),
                Err(why) => return serde_json::json!({ "summary": summary, "status": "refused", "say": format!("{f}: {why}") }),
            }
        }
    }
    let emails = match client.emails(&token, id, Some(i), &sources) {
        Ok(e) => e,
        Err(e) => return serde_json::json!({ "summary": summary, "status": "refused", "say": e.to_string() }),
    };
    let mut opened = 0;
    for (to, subject, body) in &emails {
        if let Ok(link) = iowork_core::system::mail_link(std::slice::from_ref(to), subject, body) {
            if iowork_core::apps::Launcher::open_url(&hands::DesktopLauncher, &link).is_ok() {
                opened += 1;
                // One window at a time: a mail app opening twenty at once drops some.
                std::thread::sleep(Duration::from_millis(900));
            }
        }
    }
    if opened == 0 {
        return serde_json::json!({ "summary": summary, "status": "refused", "say": "no email could be opened" });
    }
    serde_json::json!({ "summary": summary, "status": "done", "result": { "opened": opened } })
}

/// A file from the web, saved as a new file in the folder (download.rs):
/// fetched by the computer itself, documents and media only.
fn run_download(shared: &Shared, id: &str, url: &str, folder: &str, name: Option<&str>) -> serde_json::Value {
    let summary = format!("download {url}");
    let _job = Job::start();
    match iowork_agent::download::fetch(url, name) {
        Ok((file, bytes)) => {
            let worker = lock(shared).agent.worker();
            let label = format!("{}/{file}", folder.trim_end_matches('/'));
            match worker.save_bytes(id, &label, &bytes) {
                Ok(saved) => serde_json::json!({ "summary": summary, "status": "done", "result": { "saved": saved } }),
                Err(why) => serde_json::json!({ "summary": summary, "status": "refused", "say": why }),
            }
        }
        Err(why) => serde_json::json!({ "summary": summary, "status": "refused", "say": why }),
    }
}

/// The model, asked through IONEXA (POST /api/iowork/device/step).
struct ClientBrain {
    client: Client,
    token: String,
    command_id: String,
    step_index: Option<usize>,
}

impl Brain for ClientBrain {
    fn next(&mut self, shot: &Shot, history: &[String]) -> Result<Step, String> {
        // A dropped connection or a busy moment at the model is asked again
        // (twice), instead of ending a long task half way.
        let mut tries = 0;
        loop {
            match self.client.step(&self.token, &self.command_id, self.step_index, shot, history) {
                Ok(step) => return Ok(step),
                Err(e) if e.passing() && tries < 2 => {
                    tries += 1;
                    std::thread::sleep(Duration::from_secs(3 * tries));
                }
                Err(ClientError::Server(s)) if s.starts_with("402") => return Err("not enough credits".to_string()),
                Err(e) => return Err(e.to_string()),
            }
        }
    }
}

static OVERLAY_STOP: AtomicBool = AtomicBool::new(false);
/// One task on the screen at a time: two would fight over one mouse.
static SCREEN_BUSY: AtomicBool = AtomicBool::new(false);

/// The overlay's Stop button.
#[tauri::command]
fn stop_screen() {
    OVERLAY_STOP.store(true, Ordering::SeqCst);
}

pub const RESTART_COUNTDOWN_SECS: u64 = 60;

/// Bottom centre of the main screen, above the Dock / taskbar: out of the
/// way of the menu bar and the Apple / Start menus a task may need.
fn overlay_position(app: &AppHandle) -> (f64, f64) {
    match app.primary_monitor() {
        Ok(Some(m)) => {
            let s = m.scale_factor().max(1.0);
            let w = m.size().width as f64 / s;
            let h = m.size().height as f64 / s;
            (((w - 420.0) / 2.0).max(0.0), (h - 150.0).max(0.0))
        }
        _ => (24.0, 24.0),
    }
}

fn overlay(app: &AppHandle, restart_secs: Option<u64>) -> Option<tauri::WebviewWindow> {
    let (x, y) = overlay_position(app);
    // A new label each time: closing a window is not instant, and a second
    // "overlay" built while the first is still closing fails — the next
    // step of a batch would then run with no Stop button on screen.
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let label = format!("overlay-{}", N.fetch_add(1, Ordering::SeqCst));
    let mut b = WebviewWindowBuilder::new(app, &label, WebviewUrl::App("overlay.html".into()));
    if let Some(secs) = restart_secs {
        // Read by ui/overlay.js. Not a query string: WebviewUrl::App is a
        // file path, where "?restart=60" would be part of the file name.
        b = b.initialization_script(&format!("window.__IOWORK_RESTART = {secs};"));
    }
    b.title("IOWork")
        .inner_size(420.0, 64.0)
        .position(x, y)
        .always_on_top(true)
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .focused(restart_secs.is_some())
        .build()
        .ok()
}

/// 60 seconds on top of everything with Cancel, then the system's own
/// restart (programs may still ask to save). True when it restarted.
fn run_restart_blocking(app: &AppHandle, shared: &Shared, command_id: &str) -> bool {
    while SCREEN_BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        if lock(&shared).agent.is_stopped() {
            return false;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    OVERLAY_STOP.store(false, Ordering::SeqCst);
    let window = overlay(app, Some(RESTART_COUNTDOWN_SECS));
    let mut cancelled = false;
    for _ in 0..(RESTART_COUNTDOWN_SECS * 4) {
        std::thread::sleep(Duration::from_millis(250));
        if OVERLAY_STOP.load(Ordering::SeqCst) || lock(&shared).agent.is_stopped() || stopped_from_ionexa(command_id) {
            cancelled = true;
            break;
        }
    }
    if let Some(o) = window {
        let _ = o.close();
    }
    SCREEN_BUSY.store(false, Ordering::SeqCst);
    !cancelled && iowork_core::system::real::restart().is_ok()
}

/// One approved screen task, with the overlay on top, on the calling thread.
fn run_screen_blocking(app: &AppHandle, shared: &Shared, command_id: &str, step_index: Option<usize>, mut session: iowork_core::screen::ScreenSession) -> screen_task::Ending {
    // Another task has the screen (two lists sent one after the other):
    // wait for it, instead of failing this one. "Stop everything" ends the wait.
    while SCREEN_BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        if lock(&shared).agent.is_stopped() {
            return screen_task::Ending { status: "refused", say: "Stop everything".into(), steps: 0 };
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    OVERLAY_STOP.store(false, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.minimize();
    }
    let window = overlay(app, None);
    let (c, token) = {
        let inner = lock(&shared);
        (client(&inner), inner.token.clone())
    };
    let ready = hands::permissions_ready();
    let ending = match (c, token, ready.and_then(|_| hands::RealHands::new())) {
        (Ok(client), Some(token), Ok(mut hands)) => {
            let mut brain = ClientBrain { client, token, command_id: command_id.to_string(), step_index };
            let mut stopped = || OVERLAY_STOP.load(Ordering::SeqCst) || lock(&shared).agent.is_stopped() || stopped_from_ionexa(command_id);
            // What the task finds, it may keep as new text files (save_text),
            // through the agent's own guard — allowed folders, never overwriting.
            let worker = lock(&shared).agent.worker();
            let mut save = |p: &str, t: &str| {
                let _one = RUN.lock().unwrap_or_else(|e| e.into_inner());
                worker.save_text(command_id, p, t)
            };
            screen_task::run_with_files(&mut session, &mut hands, &mut brain, &mut stopped, &mut save)
        }
        (_, None, _) => screen_task::Ending { status: "failed", say: "not connected to IONEXA".into(), steps: 0 },
        (Err(e), _, _) | (_, _, Err(e)) => screen_task::Ending { status: "failed", say: e, steps: 0 },
    };
    if let Some(o) = window {
        let _ = o.close();
    }
    SCREEN_BUSY.store(false, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
    }
    ending
}

#[tauri::command]
async fn refuse(app: AppHandle, state: State<'_, Shared>, id: String) -> Result<(), String> {
    let report = lock(&state).agent.refuse(&id);
    send(&state, report.into_iter().collect());
    changed(&app);
    Ok(())
}

#[tauri::command]
async fn stop_all(app: AppHandle, state: State<'_, Shared>) -> Result<(), String> {
    let reports = lock(&state).agent.stop_all();
    send(&state, reports);
    changed(&app);
    Ok(())
}

/// The field at the foot of the window: the words, and the names of what is in the allowed
/// folders, go to IONEXA; the plan comes with the next poll and waits here for the press.
#[tauri::command]
async fn ask(state: State<'_, Shared>, words: String) -> Result<iowork_agent::client::Asked, String> {
    let shared: Shared = (*state).clone();
    let words = words.trim().to_string();
    if words.is_empty() {
        return Err("nothing was written".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let (c, token, roots) = {
            let inner = lock(&shared);
            (client(&inner)?, inner.token.clone().ok_or_else(|| "connect this computer first".to_string())?, inner.agent.roots.clone())
        };
        let names: Vec<String> = iowork_core::ops::names(&roots, MOST_NAMES).iter().filter_map(|p| roots.to_label(p)).collect();
        c.ask(&token, &words, &names).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
/// As many names as IONEXA reads (MAX_FILE_NAMES, lib/pilot/ai-plan.ts).
const MOST_NAMES: usize = 600;
/// Past this a folder is «so many and more»: counting a whole disk is not what the window is for.
const MOST_COUNTED: usize = 5000;

#[derive(Serialize)]
struct FolderCount {
    label: String,
    files: usize,
    more: bool,
}

/// How many files each allowed folder holds, in the order of `status`.folders. Off the
/// window's threads: a big folder takes a moment.
#[tauri::command]
async fn folder_counts(state: State<'_, Shared>) -> Result<Vec<FolderCount>, String> {
    let roots = lock(&state).agent.roots.clone();
    tauri::async_runtime::spawn_blocking(move || {
        roots.labels().into_iter().zip(roots.list()).map(|(label, root)| {
            let files = iowork_core::ops::count_files(root, MOST_COUNTED);
            FolderCount { label, files, more: files >= MOST_COUNTED }
        }).collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// «Undo» beside something done: the press is the approval, here on the computer.
#[tauri::command]
fn undo_here(app: AppHandle, state: State<'_, Shared>, plan: String) -> Result<(), String> {
    let id = format!("{LOCAL}{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0));
    let cmd = serde_json::from_value(serde_json::json!({ "id": id, "kind": "undo", "args": { "plan_id": plan }, "summary": "undo" })).map_err(|e| e.to_string())?;
    let report = lock(&state).agent.receive(cmd);
    if report.status != "awaiting_approval" {
        return Err(report.result["reason"].as_str().unwrap_or("it could not be undone").to_string());
    }
    approve_now(&app, state.inner(), &id);
    Ok(())
}

#[tauri::command]
fn resume(app: AppHandle, state: State<'_, Shared>) {
    lock(&state).agent.resume();
    changed(&app);
}

#[tauri::command]
fn disconnect(app: AppHandle, state: State<'_, Shared>) {
    token_clear();
    let mut inner = lock(&state);
    inner.token = None;
    inner.pairing = None;
    inner.config.account = None;
    save(&inner);
    drop(inner);
    changed(&app);
}

/// The last lines of the action log, newest last.
#[tauri::command]
fn activity(state: State<'_, Shared>) -> Vec<String> {
    let path = lock(&state).log_path.clone();
    let text = std::fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<String> = text.lines().map(str::to_string).collect();
    lines[lines.len().saturating_sub(200)..].to_vec()
}

/// The loop: finish a waiting pairing, then ask IONEXA for commands.
/// Outbound HTTPS only; no port is opened on this computer (plan §3).
/// The Mac's two questions (Screen Recording, Accessibility), once per
/// build and only while one is missing: asked while the person is setting
/// up, not in the middle of a long job.
fn ask_permissions_once(shared: &Shared) {
    let build = BUILD_SHA.unwrap_or("dev").to_string();
    let ask = {
        let mut inner = lock(shared);
        let ask = inner.config.permissions_asked_by.as_deref() != Some(build.as_str());
        inner.config.permissions_asked_by = Some(build);
        save(&inner);
        ask
    };
    if ask && !hands::permissions_granted() {
        diag("permissions: asking the Mac for Screen Recording and Accessibility");
        hands::ask_mac_permissions();
    }
}

/// How often the hidden app checks whether Screen Recording was switched on.
const SCREEN_WATCH_TICKS: u64 = 15;

/// THE SWITCH IS ENOUGH (2026-12-14: the owner's research steps all stopped
/// on Screen Recording, and macOS only applies that switch to a NEW start of
/// the app — «quit and reopen» is a step nobody takes on a hidden app). While
/// this copy cannot see the screen, a fresh copy is asked; once it can, this
/// one starts again by itself, hidden, when nothing is running — at most once
/// in ten minutes, so a Mac that keeps saying no cannot make it loop.
fn watch_screen_permission(app: &AppHandle) {
    if !cfg!(target_os = "macos") || hands::screen_ok() {
        return;
    }
    if JOBS.load(std::sync::atomic::Ordering::SeqCst) > 0 || SCREEN_BUSY.load(std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let Ok(exe) = std::env::current_exe() else { return };
    let fresh_sees = std::process::Command::new(&exe).arg("--probe-screen").status().map(|s| s.success()).unwrap_or(false);
    if !fresh_sees {
        return;
    }
    let Some(marker) = DIAG_FILE.get().and_then(|p| p.parent()).map(|d| d.join("screen-restart")) else { return };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let last = std::fs::read_to_string(&marker).ok().and_then(|t| t.trim().parse::<u64>().ok()).unwrap_or(0);
    if now.saturating_sub(last) < 600 {
        return;
    }
    let _ = std::fs::write(&marker, now.to_string());
    // …/IOWork.app/Contents/MacOS/IOWork → …/IOWork.app
    let Some(bundle) = exe.ancestors().nth(3).map(|p| p.to_path_buf()) else { return };
    diag("permissions: Screen Recording is on now — starting again so it applies");
    let script = format!("sleep 2; /usr/bin/open '{}' --args --background", bundle.to_string_lossy().replace('\'', "'\\''"));
    if std::process::Command::new("/bin/sh").arg("-c").arg(script).spawn().is_ok() {
        app.exit(0);
    }
}

/// How often the hidden app looks for a newer build: every 5 minutes
/// (2026-12-15: at 30, the owner's test ran on the old copy twice after a
/// fix had shipped). Twelve calls an hour, under GitHub's sixty.
const AUTO_UPDATE_TICKS: u64 = 150;

/// THE APP KEEPS ITSELF CURRENT (2026-12-12: the owner never opens its
/// window, so «Ενημέρωση τώρα» is a button nobody presses). When a newer
/// build is published and nothing is waiting or running, it installs it
/// the way update_now does and starts again hidden. Never twice to the same
/// release (Config::updated_to).
fn auto_update(app: &AppHandle, shared: &Shared) {
    // Mac only for now: on Windows the setup would not start the app again.
    if !cfg!(target_os = "macos") {
        return;
    }
    let Some(mine) = BUILD_SHA else { return };
    let latest: Option<String> = ureq::get(RELEASE_API)
        .set("User-Agent", "IOWork")
        .timeout(Duration::from_secs(10))
        .call()
        .ok()
        .and_then(|r| r.into_json::<serde_json::Value>().ok())
        .and_then(|v| v["target_commitish"].as_str().map(str::to_string));
    let Some(latest) = latest else { return };
    {
        let inner = lock(shared);
        if latest == mine || inner.config.updated_to.as_deref() == Some(latest.as_str()) || !inner.agent.waiting().is_empty() {
            return;
        }
    }
    // Nothing running: no job alive, no screen task on screen.
    if JOBS.load(std::sync::atomic::Ordering::SeqCst) > 0 || SCREEN_BUSY.load(std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    diag(&format!("update: {mine} → {latest}, by itself"));
    match prepare_update_with(true) {
        Ok((prog, args)) => {
            let mut inner = lock(shared);
            inner.config.updated_to = Some(latest);
            save(&inner);
            drop(inner);
            if std::process::Command::new(&prog).args(&args).spawn().is_ok() {
                app.exit(0);
            }
        }
        Err(e) => diag(&format!("update: {e}")),
    }
}

fn run_loop(app: AppHandle, shared: Shared) {
    let mut tick: u64 = 0;
    // The first poll since the app opened tells IONEXA (Client::poll).
    let mut started = true;
    // How busy this computer is, for the Assistant's screen (load.rs).
    let mut meter = iowork_agent::load::Meter::new();
    std::thread::spawn(move || {
    diag(&format!("started build {} base {}", BUILD_SHA.unwrap_or("dev"), lock(&shared).config.base.as_deref().unwrap_or(DEFAULT_BASE)));
    if let Some(t) = token_load() {
        lock(&shared).token = Some(t);
        changed(&app);
        diag("token: found — connected");
        // Connected before, maybe by an older copy that never asked them.
        ask_permissions_once(&shared);
    } else {
        diag("token: none — asking IONEXA to connect, by itself");
        // By itself: IONEXA opens in the browser with the code, and one
        // press there connects this computer for good.
        auto_pair(&app, &shared);
    }
    loop {
        std::thread::sleep(POLL_EVERY);
        tick += 1;
        if tick % AUTO_UPDATE_TICKS == 0 {
            auto_update(&app, &shared);
        }
        if tick % SCREEN_WATCH_TICKS == 0 {
            watch_screen_permission(&app);
        }

        let (c, token, pairing) = {
            let inner = lock(&shared);
            (client(&inner), inner.token.clone(), inner.pairing.clone())
        };
        let c = match c {
            Ok(c) => c,
            Err(e) => {
                diag(&format!("client error: {e}"));
                continue;
            }
        };

        if token.is_none() {
            // At login the network may not be up yet: a start that could not
            // reach IONEXA tries again about every minute (auto_pair's own count).
            if pairing.is_none() && tick % AUTO_PAIR_RETRY_TICKS == 0 {
                auto_pair(&app, &shared);
            }
            let every = lock(&shared).pair_every_ticks.max(1);
            if tick % every != 0 {
                continue;
            }
            if let Some((_, secret)) = pairing {
                match c.pair_poll(&secret) {
                    Ok(PairState::Paired { token, account, .. }) => {
                        diag("pairing: paired");
                        token_save(&token);
                        let mut inner = lock(&shared);
                        inner.token = Some(token);
                        inner.pairing = None;
                        inner.config.account = account;
                        inner.error = None;
                        save(&inner);
                        drop(inner);
                        changed(&app);
                        ask_permissions_once(&shared);
                    }
                    Ok(PairState::Expired) => {
                        diag("pairing: code expired");
                        lock(&shared).pairing = None;
                        changed(&app);
                        // Nobody pressed it in time (signed out, away from the
                        // desk): ask again, by itself, up to AUTO_PAIR_TRIES
                        // times per start — then the window's Connect remains.
                        auto_pair(&app, &shared);
                    }
                    Ok(PairState::Refused(code)) => {
                        diag(&format!("pairing: refused {code}"));
                        let mut inner = lock(&shared);
                        inner.pairing = None;
                        inner.error = Some(if code == "too_many_devices" {
                            "this account has as many computers as it may: disconnect one in IONEXA → IOWork → Computers, then press Connect again".into()
                        } else {
                            "that code was used already: press Connect for a new one".into()
                        });
                        drop(inner);
                        changed(&app);
                    }
                    Ok(PairState::Waiting) => {}
                    Err(e) => {
                        diag(&format!("pairing error: {e}"));
                        lock(&shared).error = Some(e.to_string());
                    }
                }
            }
            continue;
        }

        let token = token.unwrap();
        let polled = c.poll_all(&token, started, meter.read_if_due().as_ref()).map(|p| {
            if !p.cancelled.is_empty() {
                let mut dropped = false;
                {
                    let mut inner = lock(&shared);
                    for id in &p.cancelled {
                        dropped |= inner.agent.cancel(id);
                    }
                }
                let mut known = CANCELLED.lock().unwrap_or_else(|e| e.into_inner());
                for id in p.cancelled {
                    if !known.contains(&id) {
                        known.push(id);
                    }
                }
                // Only the newest are ever asked about; the list stays small.
                let excess = known.len().saturating_sub(200);
                known.drain(..excess);
                drop(known);
                if dropped {
                    changed(&app);
                }
            }
            p.commands
        });
        if polled.is_ok() {
            diag("poll: IONEXA answers");
            started = false;
            // An old "no answer from IONEXA" goes once IONEXA answers again.
            let mut inner = lock(&shared);
            if inner.error.is_some() {
                inner.error = None;
                drop(inner);
                changed(&app);
            }
        }
        match polled {
            Ok(commands) if commands.is_empty() => {}
            Ok(commands) => {
                diag(&format!("poll: got {} command(s): {}", commands.len(), commands.iter().map(|c| format!("{} {}", c.kind, c.id)).collect::<Vec<_>>().join(", ")));
                let reports: Vec<Report> = {
                    let mut inner = lock(&shared);
                    commands.into_iter().map(|cmd| inner.agent.receive(cmd)).collect()
                };
                // With the person's trust switch on, what may run without the
                // press runs now; only the rest waits and brings the window up.
                let waiting_ids: Vec<String> = reports.iter().filter(|r| r.status == "awaiting_approval").map(|r| r.id.clone()).collect();
                send(&shared, reports);
                let mut needs_press = false;
                for id in waiting_ids {
                    let (auto, folders_only) = {
                        let inner = lock(&shared);
                        let folders = inner.agent.trust() && !inner.agent.is_stopped()
                            && inner.agent.waiting().iter().any(|w| w.id == id && !w.press && w.needs_folders().is_some());
                        (inner.agent.auto_approves(&id), folders)
                    };
                    if auto {
                        approve_now(&app, &shared, &id);
                    } else if folders_only {
                        // Trusted, and only waiting for a usual folder: allowed
                        // here, then run — no window (allow_usual_folders).
                        if let Err(e) = allow_usual_folders(&app, &shared, &id) {
                            diag(&format!("folders: {e}"));
                            needs_press = true;
                        }
                    } else {
                        needs_press = true;
                    }
                }
                if needs_press {
                    // A change is waiting: bring the window forward so the person sees it.
                    if let Some(w) = app.get_webview_window("main") {
                        let _ = w.show();
                        let _ = w.unminimize();
                        let _ = w.set_focus();
                        let _ = w.request_user_attention(Some(tauri::UserAttentionType::Critical));
                    }
                }
                changed(&app);
            }
            Err(ClientError::NotPaired) => {
                diag("poll: IONEXA says not paired — the window shows Connect");
                // Disconnected in IONEXA, or 30 days idle: pair again.
                token_clear();
                let mut inner = lock(&shared);
                inner.token = None;
                inner.config.account = None;
                save(&inner);
                drop(inner);
                changed(&app);
            }
            Err(e) => {
                diag(&format!("poll error: {e}"));
                lock(&shared).error = Some(e.to_string());
            }
        }
    }
    });
}

fn main() {
    // A copy started only to ask «may IOWork see the screen now?»
    // (watch_screen_permission): it answers by its exit code, before any window.
    if std::env::args().any(|a| a == "--probe-screen") {
        std::process::exit(if hands::screen_ok() { 0 } else { 1 });
    }
    tauri::Builder::default()
        // First, so a second copy hands over to this one and quits before
        // it starts polling with the same token: the open window comes forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        // STARTS WITH THE COMPUTER, IN THE BACKGROUND (2026-12-12): the owner
        // never opens the app, so it opens itself at login with no window
        // (--background) and keeps listening for IONEXA. Closing the window
        // hides it; Quit (⌘Q) ends it; Settings → General → Login Items
        // turns the start-at-login off.
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--background"])))
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(|app| {
            {
                use tauri_plugin_autostart::ManagerExt;
                let auto = app.autolaunch();
                if !auto.is_enabled().unwrap_or(false) {
                    let _ = auto.enable();
                }
            }
            if std::env::args().any(|a| a == "--background") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            let dir = app.path().app_config_dir().expect("a config folder");
            let config_path = dir.join("config.json");
            let log_path = dir.join("actions.log");
            let _ = std::fs::create_dir_all(&dir);
            let _ = DIAG_FILE.set(dir.join("diagnostics.log"));
            let config: Config = std::fs::read_to_string(&config_path)
                .ok()
                .and_then(|t| serde_json::from_str(&t).ok())
                .unwrap_or_default();
            let mut roots = Roots::new();
            for f in &config.folders {
                // A folder that is gone, or is denied now, is dropped, not trusted.
                let _ = roots.allow(f);
            }
            let _ = TOKEN_FILE.set(dir.join("device-token"));
            // Read in the polling thread (run_loop), not here: whatever the
            // system asks on the way can never hold the window up.
            let token = None;
            let mut agent = Agent::new(roots, Some(ActionLog::at(&log_path)));
            agent.set_trust(config.trust_on());
            let shared: Shared = Arc::new(Mutex::new(Inner {
                agent,
                config,
                config_path,
                log_path,
                token,
                pairing: None,
                pair_every_ticks: 5,
                error: None,
            }));
            app.manage(shared.clone());
            run_loop(app.handle().clone(), shared);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            status, pair_start, add_folder, remove_folder, approve, refuse, stop_all, resume, disconnect, activity, stop_screen, set_trust, allow_folders, version_info, open_download, update_now, ask, folder_counts, undo_here,
            hand_control::hand_mode, hand_control::hand_move, hand_control::hand_button, hand_control::hand_scroll, hand_control::hand_stop
        ])
        .build(tauri::generate_context!())
        .expect("IOWork could not start")
        .run(|app, event| {
            // A click on the Dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
