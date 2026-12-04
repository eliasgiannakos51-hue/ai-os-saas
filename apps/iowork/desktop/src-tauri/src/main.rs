//! IOWORK, THE DESKTOP APP — the window the person sees, and nothing more.
//!
//! Every decision about what may happen is made by the two crates under it:
//! apps/iowork/core (folders, denylist, approval, undo, apps by name) and
//! apps/iowork/agent (reading IONEXA's commands, the approval queue, the
//! HTTPS calls). This file connects them to buttons:
//!
//! - pairing: shows the eight-character code; the person types it at
//!   ionexa.ai (Υπολογιστές). The device token goes to the system keychain
//!   (Keychain on macOS, Credential Manager on Windows), never to a file.
//! - folders: added only through the system folder picker (plan §2, rule 1).
//! - approvals: a change from IONEXA waits here until the person presses
//!   Approve in THIS window (rule 2). The window comes to the front.
//! - Stop everything: refuses the whole queue, and every new command, until
//!   the person presses Resume. It also ends a screen task at its next step.
//! - a screen task (look, click, type — §9): approved once here, then run by
//!   iowork_agent::screen_task::run with the real screen, mouse and keyboard
//!   (hands.rs), every action checked by iowork_core::screen. While it runs,
//!   a small window stays on top: «Ο Pilot χειρίζεται τον υπολογιστή» with
//!   a Stop button; moving the mouse yourself also stops it.
//!
//! The page (../ui) gets no file, shell or HTTP permission of its own
//! (capabilities/default.json): it can only call the commands below.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod hands;

use iowork_agent::agent::{Agent, Report};
use iowork_agent::screen_task::{self, Brain, Shot, Step};
use iowork_agent::client::{Client, ClientError, PairState, DEFAULT_BASE};
use iowork_core::apps::SystemLauncher;
use iowork_core::guard::Roots;
use iowork_core::log::ActionLog;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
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

#[derive(Serialize)]
struct WaitingView {
    id: String,
    summary: String,
    /// A screen task: the app says Pilot will use the mouse and keyboard.
    screen: bool,
    /// Undo cannot take it back (uninstall, restart): the window asks twice.
    irreversible: bool,
}

#[derive(Serialize)]
struct StatusView {
    paired: bool,
    account: Option<String>,
    code: Option<String>,
    folders: Vec<String>,
    waiting: Vec<WaitingView>,
    stopped: bool,
    error: Option<String>,
}

fn keyring_entry() -> Option<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()
}

fn platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "mac"
    } else {
        "windows"
    }
}

/// The name this computer shows in the person's list at ionexa.ai.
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
    Client::new(inner.config.base.as_deref().unwrap_or(DEFAULT_BASE)).map_err(|e| format!("{e:?}"))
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
        waiting: inner.agent.waiting().iter().map(|w| WaitingView { id: w.id.clone(), summary: w.summary.clone(), screen: w.is_screen(), irreversible: w.is_irreversible() }).collect(),
        stopped: inner.agent.is_stopped(),
        error: inner.error.clone(),
    }
}

/// Send reports without holding the lock across the network.
fn send(shared: &Shared, reports: Vec<Report>) {
    if reports.is_empty() {
        return;
    }
    let (c, token) = {
        let inner = shared.lock().unwrap();
        (client(&inner), inner.token.clone())
    };
    let (Ok(c), Some(token)) = (c, token) else { return };
    for r in reports {
        if let Err(e) = c.report(&token, &r) {
            shared.lock().unwrap().error = Some(format!("{e:?}"));
        }
    }
}

fn changed(app: &AppHandle) {
    let _ = app.emit("iowork-changed", ());
}

#[tauri::command]
fn status(state: State<'_, Shared>) -> StatusView {
    view(&state.lock().unwrap())
}

#[tauri::command]
async fn pair_start(app: AppHandle, state: State<'_, Shared>) -> Result<String, String> {
    let c = client(&state.lock().unwrap())?;
    let started = c.pair_start(&computer_name(), platform()).map_err(|e| match e {
        ClientError::NotEnabled => "IOWork is not open for this account yet.".to_string(),
        other => format!("{other:?}"),
    })?;
    {
        let mut inner = state.lock().unwrap();
        inner.pairing = Some((started.display.clone(), started.claim_secret));
        inner.pair_every_ticks = (started.poll_seconds.max(5) + POLL_EVERY.as_secs() - 1) / POLL_EVERY.as_secs();
        inner.error = None;
    }
    changed(&app);
    Ok(started.display)
}

#[tauri::command]
async fn add_folder(app: AppHandle, state: State<'_, Shared>) -> Result<Vec<String>, String> {
    // The system's own folder picker: never a typed path (plan §2, rule 1).
    let Some(picked) = app.dialog().file().blocking_pick_folder() else {
        return Ok(state.lock().unwrap().agent.roots.labels());
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let mut inner = state.lock().unwrap();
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
    let mut inner = state.lock().unwrap();
    let root = inner.agent.roots.from_label(&label).map_err(|r| iowork_agent::agent::refusal_text(&r))?;
    inner.agent.roots.remove(&root);
    inner.config.folders.retain(|f| f != &root);
    save(&inner);
    drop(inner);
    changed(&app);
    Ok(())
}

/// THE PRESS. The only way a change from IONEXA runs.
#[tauri::command]
async fn approve(app: AppHandle, state: State<'_, Shared>, id: String) -> Result<(), String> {
    let (report, screen, restart) = {
        let mut inner = state.lock().unwrap();
        let r = inner.agent.approve(&id, &SystemLauncher);
        (r, inner.agent.take_screen(), inner.agent.take_restart())
    };
    send(&state, report.into_iter().collect());
    if let Some((command_id, session)) = screen {
        start_screen_task(app.clone(), state.inner().clone(), command_id, session);
    }
    if let Some(command_id) = restart {
        start_restart_countdown(app.clone(), state.inner().clone(), command_id);
    }
    changed(&app);
    Ok(())
}

/// The model, asked through IONEXA (POST /api/iowork/device/step).
struct ClientBrain {
    client: Client,
    token: String,
    command_id: String,
}

impl Brain for ClientBrain {
    fn next(&mut self, shot: &Shot, history: &[String]) -> Result<Step, String> {
        self.client.step(&self.token, &self.command_id, shot, history).map_err(|e| match e {
            ClientError::Server(s) if s.starts_with("402") => "not enough credits".to_string(),
            other => format!("{other:?}"),
        })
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

/// An approved restart: 60 seconds on top of everything with Cancel, then
/// the system's own restart (programs may still ask to save).
fn start_restart_countdown(app: AppHandle, shared: Shared, command_id: String) {
    std::thread::spawn(move || {
        if SCREEN_BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            let report = shared.lock().unwrap().agent.restart_ended(&command_id, false);
            send(&shared, vec![report]);
            changed(&app);
            return;
        }
        OVERLAY_STOP.store(false, Ordering::SeqCst);
        let (x, y) = overlay_position(&app);
        let overlay = WebviewWindowBuilder::new(&app, "overlay", WebviewUrl::App("overlay.html".into()))
            // Read by ui/overlay.js. Not a query string: WebviewUrl::App is a
            // file path, where "?restart=60" would be part of the file name.
            .initialization_script(&format!("window.__IOWORK_RESTART = {RESTART_COUNTDOWN_SECS};"))
            .title("IOWork")
            .inner_size(420.0, 64.0)
            .position(x, y)
            .always_on_top(true)
            .decorations(false)
            .resizable(false)
            .skip_taskbar(true)
            .focused(true)
            .build()
            .ok();
        let mut cancelled = false;
        for _ in 0..(RESTART_COUNTDOWN_SECS * 4) {
            std::thread::sleep(Duration::from_millis(250));
            if OVERLAY_STOP.load(Ordering::SeqCst) || shared.lock().unwrap().agent.is_stopped() {
                cancelled = true;
                break;
            }
        }
        if let Some(o) = overlay {
            let _ = o.close();
        }
        SCREEN_BUSY.store(false, Ordering::SeqCst);
        let restarted = !cancelled && iowork_core::system::real::restart().is_ok();
        let report = shared.lock().unwrap().agent.restart_ended(&command_id, restarted);
        send(&shared, vec![report]);
        changed(&app);
    });
}

/// Runs an approved screen task on its own thread, with the overlay on top.
fn start_screen_task(app: AppHandle, shared: Shared, command_id: String, mut session: iowork_core::screen::ScreenSession) {
    std::thread::spawn(move || {
        let task = session.task.clone();
        if SCREEN_BUSY.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            let report = shared.lock().unwrap().agent.screen_ended(&command_id, &task, "refused", "another task is already using the screen", 0);
            send(&shared, vec![report]);
            changed(&app);
            return;
        }
        OVERLAY_STOP.store(false, Ordering::SeqCst);
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.minimize();
        }
        let (x, y) = overlay_position(&app);
        let overlay = WebviewWindowBuilder::new(&app, "overlay", WebviewUrl::App("overlay.html".into()))
            .title("IOWork")
            .inner_size(420.0, 64.0)
            .position(x, y)
            .always_on_top(true)
            .decorations(false)
            .resizable(false)
            .skip_taskbar(true)
            .focused(false)
            .build()
            .ok();

        let (c, token) = {
            let inner = shared.lock().unwrap();
            (client(&inner), inner.token.clone())
        };
        let ending = match (c, token, hands::RealHands::new()) {
            (Ok(client), Some(token), Ok(mut hands)) => {
                let mut brain = ClientBrain { client, token, command_id: command_id.clone() };
                let mut stopped = || OVERLAY_STOP.load(Ordering::SeqCst) || shared.lock().unwrap().agent.is_stopped();
                screen_task::run(&mut session, &mut hands, &mut brain, &mut stopped)
            }
            (_, None, _) => screen_task::Ending { status: "failed", say: "not connected to IONEXA".into(), steps: 0 },
            (Err(e), _, _) | (_, _, Err(e)) => screen_task::Ending { status: "failed", say: e, steps: 0 },
        };

        if let Some(o) = overlay {
            let _ = o.close();
        }
        SCREEN_BUSY.store(false, Ordering::SeqCst);
        let report = shared.lock().unwrap().agent.screen_ended(&command_id, &task, ending.status, &ending.say, ending.steps);
        send(&shared, vec![report]);
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
        }
        changed(&app);
    });
}

#[tauri::command]
async fn refuse(app: AppHandle, state: State<'_, Shared>, id: String) -> Result<(), String> {
    let report = state.lock().unwrap().agent.refuse(&id);
    send(&state, report.into_iter().collect());
    changed(&app);
    Ok(())
}

#[tauri::command]
async fn stop_all(app: AppHandle, state: State<'_, Shared>) -> Result<(), String> {
    let reports = state.lock().unwrap().agent.stop_all();
    send(&state, reports);
    changed(&app);
    Ok(())
}

#[tauri::command]
fn resume(app: AppHandle, state: State<'_, Shared>) {
    state.lock().unwrap().agent.resume();
    changed(&app);
}

#[tauri::command]
fn disconnect(app: AppHandle, state: State<'_, Shared>) {
    if let Some(e) = keyring_entry() {
        let _ = e.delete_credential();
    }
    let mut inner = state.lock().unwrap();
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
    let path = state.lock().unwrap().log_path.clone();
    let text = std::fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<String> = text.lines().map(str::to_string).collect();
    lines[lines.len().saturating_sub(200)..].to_vec()
}

/// The loop: finish a waiting pairing, then ask IONEXA for commands.
/// Outbound HTTPS only; no port is opened on this computer (plan §3).
fn run_loop(app: AppHandle, shared: Shared) {
    let mut tick: u64 = 0;
    std::thread::spawn(move || loop {
        std::thread::sleep(POLL_EVERY);
        tick += 1;

        let (c, token, pairing) = {
            let inner = shared.lock().unwrap();
            (client(&inner), inner.token.clone(), inner.pairing.clone())
        };
        let Ok(c) = c else { continue };

        if token.is_none() {
            let every = shared.lock().unwrap().pair_every_ticks.max(1);
            if tick % every != 0 {
                continue;
            }
            if let Some((_, secret)) = pairing {
                match c.pair_poll(&secret) {
                    Ok(PairState::Paired { token, account, .. }) => {
                        if let Some(e) = keyring_entry() {
                            let _ = e.set_password(&token);
                        }
                        let mut inner = shared.lock().unwrap();
                        inner.token = Some(token);
                        inner.pairing = None;
                        inner.config.account = account;
                        inner.error = None;
                        save(&inner);
                        drop(inner);
                        changed(&app);
                    }
                    Ok(PairState::Expired) => {
                        shared.lock().unwrap().pairing = None;
                        changed(&app);
                    }
                    Ok(PairState::Waiting) => {}
                    Err(e) => shared.lock().unwrap().error = Some(format!("{e:?}")),
                }
            }
            continue;
        }

        let token = token.unwrap();
        match c.poll(&token) {
            Ok(commands) if commands.is_empty() => {}
            Ok(commands) => {
                let reports: Vec<Report> = {
                    let mut inner = shared.lock().unwrap();
                    commands.into_iter().map(|cmd| inner.agent.receive(cmd)).collect()
                };
                let needs_press = reports.iter().any(|r| r.status == "awaiting_approval");
                send(&shared, reports);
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
                // Disconnected at ionexa.ai, or 30 days idle: pair again.
                if let Some(e) = keyring_entry() {
                    let _ = e.delete_credential();
                }
                let mut inner = shared.lock().unwrap();
                inner.token = None;
                inner.config.account = None;
                save(&inner);
                drop(inner);
                changed(&app);
            }
            Err(e) => shared.lock().unwrap().error = Some(format!("{e:?}")),
        }
    });
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_config_dir().expect("a config folder");
            let config_path = dir.join("config.json");
            let log_path = dir.join("actions.log");
            let config: Config = std::fs::read_to_string(&config_path)
                .ok()
                .and_then(|t| serde_json::from_str(&t).ok())
                .unwrap_or_default();
            let mut roots = Roots::new();
            for f in &config.folders {
                // A folder that is gone, or is denied now, is dropped, not trusted.
                let _ = roots.allow(f);
            }
            let token = keyring_entry().and_then(|e| e.get_password().ok());
            let shared: Shared = Arc::new(Mutex::new(Inner {
                agent: Agent::new(roots, Some(ActionLog::at(&log_path))),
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
            status, pair_start, add_folder, remove_folder, approve, refuse, stop_all, resume, disconnect, activity, stop_screen
        ])
        .run(tauri::generate_context!())
        .expect("IOWork could not start");
}
