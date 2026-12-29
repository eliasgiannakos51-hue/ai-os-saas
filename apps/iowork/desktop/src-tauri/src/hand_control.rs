//! HAND CONTROL ON THIS COMPUTER: the small «Χέρια» window reads one hand
//! from the camera (ui/hands.js) and sends what it saw here; this module
//! moves the real pointer, presses the left button and scrolls.
//!
//! What may happen is iowork_core::hand's: only while the person has turned
//! it on with a press in IOWork's own window, never while an IOWork screen
//! task holds the mouse (SCREEN_BUSY), off by itself after five minutes
//! without a hand, and a held button is always released. It never types.
//! An open palm stops every IOWork task, like the overlay's Stop.
//!
//! The camera picture never leaves the hands window: only a point (two
//! numbers) and «pressed / released» reach this file.

use crate::{changed, lock, send, Shared, OVERLAY_STOP, SCREEN_BUSY};
use enigo::{Axis, Button, Coordinate, Direction, Enigo, Mouse, Settings};
use iowork_core::hand::{place, HandSession, Verdict};
use std::sync::atomic::Ordering;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, Window};

/// The hands window's label: the only window whose hand events count.
pub const HANDS_WINDOW: &str = "hands";

struct Pointer {
    session: HandSession,
    enigo: Option<Enigo>,
    origin: (i32, i32),
    size: (u32, u32),
}

static POINTER: Mutex<Option<Pointer>> = Mutex::new(None);

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// The main screen in the mouse's own units: points on a Mac, pixels elsewhere.
fn main_screen(app: &AppHandle) -> ((i32, i32), (u32, u32)) {
    match app.primary_monitor() {
        Ok(Some(m)) => {
            let (pos, size) = (m.position(), m.size());
            #[cfg(target_os = "macos")]
            {
                let s = m.scale_factor().max(1.0);
                return (((pos.x as f64 / s) as i32, (pos.y as f64 / s) as i32), ((size.width as f64 / s) as u32, (size.height as f64 / s) as u32));
            }
            #[cfg(not(target_os = "macos"))]
            ((pos.x, pos.y), (size.width, size.height))
        }
        _ => ((0, 0), (1440, 900)),
    }
}

fn with<R>(f: impl FnOnce(&mut Pointer) -> R) -> Option<R> {
    let mut slot = POINTER.lock().ok()?;
    slot.as_mut().map(f)
}

fn busy() -> bool {
    SCREEN_BUSY.load(Ordering::SeqCst)
}

/// Bottom right of the main screen, above the Dock.
fn hands_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(w) = app.get_webview_window(HANDS_WINDOW) {
        let _ = w.show();
        return Some(w);
    }
    let ((ox, oy), (w, h)) = main_screen(app);
    WebviewWindowBuilder::new(app, HANDS_WINDOW, WebviewUrl::App("hands.html".into()))
        .title("IOWork")
        .inner_size(260.0, 230.0)
        .position((ox + w as i32 - 280) as f64, (oy + h as i32 - 330) as f64)
        .always_on_top(true)
        .resizable(false)
        .skip_taskbar(true)
        .focused(false)
        .build()
        .ok()
}

/// «Χέρια» in IOWork's own window: on opens the hands window and the
/// camera in it; off closes them and lets go of the mouse.
#[tauri::command]
pub fn hand_mode(app: AppHandle, window: Window, on: bool) -> Result<bool, String> {
    // Turned on from IOWork's main window, or off from either window.
    if on && window.label() != "main" {
        return Err("hand control is turned on from IOWork's own window".into());
    }
    if on {
        crate::hands::mouse_ready()?;
        let (origin, size) = main_screen(&app);
        let enigo = Enigo::new(&Settings::default()).map_err(|e| format!("the mouse is not available: {e}"))?;
        let mut session = HandSession::default();
        session.set(true, now_ms());
        *POINTER.lock().map_err(|_| "busy")? = Some(Pointer { session, enigo: Some(enigo), origin, size });
        hands_window(&app).ok_or("the hands window did not open")?;
    } else {
        release_and_forget();
        if let Some(w) = app.get_webview_window(HANDS_WINDOW) {
            let _ = w.close();
        }
    }
    let _ = app.emit_to("main", "hand-mode", on);
    Ok(on)
}

fn release_and_forget() {
    if let Ok(mut slot) = POINTER.lock() {
        if let Some(p) = slot.as_mut() {
            if p.session.button_down() {
                if let Some(e) = p.enigo.as_mut() {
                    let _ = e.button(Button::Left, Direction::Release);
                }
            }
            p.session.set(false, now_ms());
        }
        *slot = None;
    }
}

fn from_hands(window: &Window) -> Result<(), String> {
    if window.label() == HANDS_WINDOW { Ok(()) } else { Err("not the hands window".into()) }
}

/// Where the hand points, 0..1 across and down (already mirrored).
#[tauri::command]
pub fn hand_move(app: AppHandle, window: Window, x: f64, y: f64) -> Result<(), String> {
    from_hands(&window)?;
    let expired = with(|p| p.session.expire(now_ms())).unwrap_or(false);
    if expired {
        let _ = hand_mode(app, window, false);
        return Ok(());
    }
    with(|p| {
        if p.session.moved(now_ms(), busy()) == Verdict::Do {
            let (px, py) = place(x, y, p.origin, p.size);
            if let Some(e) = p.enigo.as_mut() {
                let _ = e.move_mouse(px, py, Coordinate::Abs);
            }
        }
    });
    Ok(())
}

/// A pinch (down) or letting go (up): the left button, so a held pinch drags.
#[tauri::command]
pub fn hand_button(window: Window, down: bool) -> Result<(), String> {
    from_hands(&window)?;
    with(|p| {
        if p.session.button(down, now_ms(), busy()) == Verdict::Do {
            if let Some(e) = p.enigo.as_mut() {
                let _ = e.button(Button::Left, if down { Direction::Press } else { Direction::Release });
            }
        }
    });
    Ok(())
}

/// Two fingers up or down: a few lines of scrolling.
#[tauri::command]
pub fn hand_scroll(window: Window, lines: i32) -> Result<(), String> {
    from_hands(&window)?;
    with(|p| {
        if p.session.moved(now_ms(), busy()) == Verdict::Do {
            if let Some(e) = p.enigo.as_mut() {
                let _ = e.scroll(lines.clamp(-10, 10), Axis::Vertical);
            }
        }
    });
    Ok(())
}

/// An open palm, held: every IOWork task stops, as the overlay's Stop does.
#[tauri::command]
pub async fn hand_stop(app: AppHandle, window: Window, state: State<'_, Shared>) -> Result<(), String> {
    from_hands(&window)?;
    OVERLAY_STOP.store(true, Ordering::SeqCst);
    with(|p| {
        if p.session.button_down() {
            p.session.button(false, now_ms(), false);
            if let Some(e) = p.enigo.as_mut() {
                let _ = e.button(Button::Left, Direction::Release);
            }
        }
    });
    let reports = lock(&state).agent.stop_all();
    send(&state, reports);
    changed(&app);
    Ok(())
}
