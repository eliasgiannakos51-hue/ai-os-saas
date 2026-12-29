//! THE EYES AND HANDS on this computer: the main screen captured, the
//! mouse and keyboard driven, and what the system says about the keyboard.
//!
//! Nothing here decides anything. iowork_agent::screen_task::run calls it
//! only for actions iowork_core::screen::ScreenSession::check let through.
//!
//! Coordinates: the model sees the screenshot shrunk to at most SHOT_WIDTH
//! pixels wide, and answers in those pixels. They are mapped to the
//! monitor's own coordinates (macOS points, Windows pixels — what the
//! mouse uses on each) by the ratio of the two sizes.
//!
//! macOS asks the person once for Screen Recording and Accessibility; until
//! they allow both in System Settings, capturing or moving fails and the
//! task says so.

use base64::Engine;
use enigo::{Axis, Button, Coordinate, Direction, Enigo, Key, Keyboard, Mouse, Settings};
use image::{imageops::FilterType, DynamicImage, ImageEncoder};
use iowork_agent::screen_task::{Hands, Shot};
use iowork_core::screen::{check_keys, Action, MouseButton, ScreenContext};
use std::time::Duration;

const SHOT_WIDTH: u32 = 1280;
const JPEG_QUALITY: u8 = 70;

pub struct RealHands {
    enigo: Enigo,
    /// The monitor's origin and size, in mouse coordinates.
    origin: (i32, i32),
    size: (u32, u32),
}

impl RealHands {
    pub fn new() -> Result<Self, String> {
        let enigo = Enigo::new(&Settings::default()).map_err(|e| format!("keyboard and mouse are not available: {e}"))?;
        Ok(Self { enigo, origin: (0, 0), size: (1, 1) })
    }

    fn to_real(&self, x: i32, y: i32, shot: &Shot) -> (i32, i32) {
        let rx = self.origin.0 + (x as f64 * self.size.0 as f64 / shot.width.max(1) as f64).round() as i32;
        let ry = self.origin.1 + (y as f64 * self.size.1 as f64 / shot.height.max(1) as f64).round() as i32;
        (rx, ry)
    }

    fn to_shot(&self, rx: i32, ry: i32, shot: &Shot) -> (i32, i32) {
        let x = ((rx - self.origin.0) as f64 * shot.width as f64 / self.size.0.max(1) as f64).round() as i32;
        let y = ((ry - self.origin.1) as f64 * shot.height as f64 / self.size.1.max(1) as f64).round() as i32;
        (x, y)
    }
}

fn key_of(name: &str) -> Option<Key> {
    Some(match name {
        "ctrl" => Key::Control,
        "shift" => Key::Shift,
        "alt" => Key::Alt,
        "meta" => Key::Meta,
        "enter" => Key::Return,
        "tab" => Key::Tab,
        "escape" => Key::Escape,
        "backspace" => Key::Backspace,
        "delete" => Key::Delete,
        "space" => Key::Space,
        "up" => Key::UpArrow,
        "down" => Key::DownArrow,
        "left" => Key::LeftArrow,
        "right" => Key::RightArrow,
        "home" => Key::Home,
        "end" => Key::End,
        "pageup" => Key::PageUp,
        "pagedown" => Key::PageDown,
        "f1" => Key::F1, "f2" => Key::F2, "f3" => Key::F3, "f4" => Key::F4, "f5" => Key::F5, "f6" => Key::F6,
        "f7" => Key::F7, "f8" => Key::F8, "f9" => Key::F9, "f10" => Key::F10, "f11" => Key::F11, "f12" => Key::F12,
        other if other.chars().count() == 1 => Key::Unicode(other.chars().next()?),
        _ => return None,
    })
}

#[cfg(target_os = "macos")]
#[link(name = "Carbon", kind = "framework")]
extern "C" {
    fn IsSecureEventInputEnabled() -> bool;
}

// The two Mac permissions a screen task needs, asked for BEFORE the first
// look (2026-12-06): without Screen Recording, macOS hands back only the
// wallpaper — no error — and the model would click at nothing.
#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}
#[cfg(target_os = "macos")]
#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
}

/// Ok when this Mac lets IOWork see the screen and use the mouse and
/// keyboard; otherwise asks once and says where to allow it.
pub fn permissions_ready() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        if !unsafe { CGPreflightScreenCaptureAccess() } {
            unsafe { CGRequestScreenCaptureAccess() };
            show_screen_recording_settings();
            return Err(SCREEN_RECORDING_HOW.into());
        }
        if !unsafe { AXIsProcessTrusted() } {
            let _ = std::process::Command::new("/usr/bin/open").arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility").status();
            return Err("allow IOWork in System Settings → Privacy & Security → Accessibility, then try again (Ρυθμίσεις συστήματος → Απόρρητο και ασφάλεια → Προσβασιμότητα)".into());
        }
    }
    Ok(())
}

/// Ok when this Mac lets IOWork use the mouse — all that hand control
/// needs (it never looks at the screen); otherwise opens the page to allow it.
pub fn mouse_ready() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        if !unsafe { AXIsProcessTrusted() } {
            let _ = std::process::Command::new("/usr/bin/open").arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility").status();
            return Err("allow IOWork in System Settings → Privacy & Security → Accessibility, then turn Hands on again (Ρυθμίσεις συστήματος → Απόρρητο και ασφάλεια → Προσβασιμότητα)".into());
        }
    }
    Ok(())
}

/// What a step says when the Mac has not let IOWork see the screen. IOWork
/// opens that page of the settings itself, and starts again by itself once
/// the switch is on (watch_screen_permission in main.rs) — so the person
/// only turns one switch.
pub const SCREEN_RECORDING_HOW: &str = "Το Mac δεν έχει δώσει ακόμα στο IOWork άδεια να βλέπει την οθόνη. Άνοιξε τον διακόπτη του IOWork στις Ρυθμίσεις συστήματος → Απόρρητο και ασφάλεια → Εγγραφή οθόνης (η σελίδα άνοιξε μόνη της)· αν είναι ήδη ανοιχτός, κλείσ' τον και άνοιξέ τον ξανά. Το IOWork ξεκινά μόνο του ξανά και μετά ξαναστέλνεις την εντολή. (Mac: System Settings → Privacy & Security → Screen Recording → IOWork on.)";

/// The Screen Recording page of the settings, at most once in ten minutes.
pub fn show_screen_recording_settings() {
    #[cfg(target_os = "macos")]
    {
        use std::sync::atomic::{AtomicU64, Ordering};
        static LAST: AtomicU64 = AtomicU64::new(0);
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        if now.saturating_sub(LAST.load(Ordering::SeqCst)) >= 600 {
            LAST.store(now, Ordering::SeqCst);
            let _ = std::process::Command::new("/usr/bin/open").arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture").status();
        }
    }
}

/// Can this process see the screen (always true elsewhere)?
pub fn screen_ok() -> bool {
    #[cfg(target_os = "macos")]
    {
        return unsafe { CGPreflightScreenCaptureAccess() };
    }
    #[allow(unreachable_code)]
    true
}

/// Both of the Mac's permissions are on (always true elsewhere).
pub fn permissions_granted() -> bool {
    #[cfg(target_os = "macos")]
    {
        return unsafe { CGPreflightScreenCaptureAccess() && AXIsProcessTrusted() };
    }
    #[allow(unreachable_code)]
    true
}

/// Right after connecting, once: the Mac's own two questions — Screen
/// Recording and Accessibility — so they are answered while the person is
/// setting up, not in the middle of a long job (screen_png and
/// permissions_ready still ask again if one was refused).
pub fn ask_mac_permissions() {
    #[cfg(target_os = "macos")]
    {
        if !unsafe { CGPreflightScreenCaptureAccess() } {
            unsafe { CGRequestScreenCaptureAccess() };
        }
        if !unsafe { AXIsProcessTrusted() } {
            let _ = std::process::Command::new("/usr/bin/open").arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility").status();
        }
    }
}

/// Does a password field have the keyboard right now?
fn password_field() -> bool {
    #[cfg(target_os = "macos")]
    {
        // Secure Input: on while any password field (or a terminal set to
        // secure keyboard entry) has the keyboard.
        return unsafe { IsSecureEventInputEnabled() };
    }
    #[cfg(windows)]
    {
        // The focused control's own "is password" flag (UI Automation).
        // If it cannot be read, assume a password field: refusing to type
        // is the safe side.
        return uiautomation::UIAutomation::new()
            .and_then(|a| a.get_focused_element())
            .and_then(|e| e.is_password())
            .unwrap_or(true);
    }
    #[allow(unreachable_code)]
    false
}

/// Everything SystemLauncher does, plus the screen: the eyes for a saved
/// screenshot (core ops.rs Op::Screenshot) live here, with xcap.
pub struct DesktopLauncher;

impl iowork_core::apps::Launcher for DesktopLauncher {
    fn open(&self, n: &str) -> Result<(), iowork_core::guard::Refusal> { iowork_core::apps::SystemLauncher.open(n) }
    fn quit(&self, n: &str) -> Result<(), iowork_core::guard::Refusal> { iowork_core::apps::SystemLauncher.quit(n) }
    fn set(&self, s: &iowork_core::system::Setting) -> Result<(), iowork_core::guard::Refusal> { iowork_core::apps::SystemLauncher.set(s) }
    fn open_settings(&self, p: &str) -> Result<(), iowork_core::guard::Refusal> { iowork_core::apps::SystemLauncher.open_settings(p) }
    fn install(&self, i: &str) -> Result<(), iowork_core::guard::Refusal> { iowork_core::apps::SystemLauncher.install(i) }
    fn uninstall(&self, i: &str) -> Result<(), iowork_core::guard::Refusal> { iowork_core::apps::SystemLauncher.uninstall(i) }
    fn open_folder(&self, p: &std::path::Path) -> Result<(), iowork_core::guard::Refusal> { iowork_core::apps::SystemLauncher.open_folder(p) }
    fn open_url(&self, u: &str) -> Result<(), iowork_core::guard::Refusal> { iowork_core::apps::SystemLauncher.open_url(u) }
    fn screenshot_png(&self) -> Result<Vec<u8>, iowork_core::guard::Refusal> {
        let io = |e: String| iowork_core::guard::Refusal::Io(e);
        #[cfg(target_os = "macos")]
        if !unsafe { CGPreflightScreenCaptureAccess() } {
            unsafe { CGRequestScreenCaptureAccess() };
            show_screen_recording_settings();
            return Err(io(SCREEN_RECORDING_HOW.into()));
        }
        let monitors = xcap::Monitor::all().map_err(|e| io(e.to_string()))?;
        let m = monitors.iter().find(|m| m.is_primary().unwrap_or(false)).or_else(|| monitors.first()).ok_or_else(|| io("no screen found".into()))?;
        let img = m.capture_image().map_err(|e| io(format!("{e} (on a Mac: allow IOWork in System Settings → Privacy → Screen Recording)")))?;
        let mut bytes = Vec::new();
        image::codecs::png::PngEncoder::new(&mut bytes)
            .write_image(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
            .map_err(|e| io(e.to_string()))?;
        Ok(bytes)
    }
}

impl Hands for RealHands {
    fn capture(&mut self) -> Result<Shot, String> {
        let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
        let m = monitors
            .iter()
            .find(|m| m.is_primary().unwrap_or(false))
            .or_else(|| monitors.first())
            .ok_or("no screen found")?;
        self.origin = (m.x().unwrap_or(0), m.y().unwrap_or(0));
        self.size = (m.width().map_err(|e| e.to_string())?, m.height().map_err(|e| e.to_string())?);
        let img = m.capture_image().map_err(|e| format!("{e} (on a Mac: allow IOWork in System Settings → Privacy → Screen Recording)"))?;
        let img = DynamicImage::ImageRgba8(img);
        let w = SHOT_WIDTH.min(img.width());
        let h = ((img.height() as f64) * (w as f64) / (img.width() as f64)).round() as u32;
        let small = img.resize_exact(w, h, FilterType::Triangle).to_rgb8();
        let mut bytes = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut bytes, JPEG_QUALITY)
            .encode_image(&small)
            .map_err(|e| e.to_string())?;
        Ok(Shot { jpeg_base64: base64::engine::general_purpose::STANDARD.encode(bytes), width: w as i32, height: h as i32 })
    }

    fn context(&mut self, shot: &Shot) -> ScreenContext {
        let front = active_win_pos_rs::get_active_window().ok();
        let front_app = front.as_ref().map(|w| w.app_name.clone());
        let front_title = front.map(|w| w.title);
        ScreenContext { password_field: password_field(), front_app, front_title, pointer: self.pointer(shot), screen: (shot.width, shot.height) }
    }

    fn pointer(&mut self, shot: &Shot) -> Option<(i32, i32)> {
        self.enigo.location().ok().map(|(x, y)| self.to_shot(x, y, shot))
    }

    fn perform(&mut self, action: &Action, shot: &Shot) -> Result<(), String> {
        let e = |r: Result<(), enigo::InputError>| r.map_err(|e| format!("{e} (on a Mac: allow IOWork in System Settings → Privacy → Accessibility)"));
        match action {
            Action::Screenshot => {}
            Action::Wait { ms } => std::thread::sleep(Duration::from_millis(*ms as u64)),
            Action::Move { x, y } => {
                let (rx, ry) = self.to_real(*x, *y, shot);
                e(self.enigo.move_mouse(rx, ry, Coordinate::Abs))?;
            }
            Action::Click { x, y, button, double } => {
                let (rx, ry) = self.to_real(*x, *y, shot);
                e(self.enigo.move_mouse(rx, ry, Coordinate::Abs))?;
                std::thread::sleep(Duration::from_millis(60));
                let b = match button { MouseButton::Left => Button::Left, MouseButton::Right => Button::Right, MouseButton::Middle => Button::Middle };
                e(self.enigo.button(b, Direction::Click))?;
                if *double {
                    std::thread::sleep(Duration::from_millis(80));
                    e(self.enigo.button(b, Direction::Click))?;
                }
            }
            Action::Scroll { x, y, dx, dy } => {
                let (rx, ry) = self.to_real(*x, *y, shot);
                e(self.enigo.move_mouse(rx, ry, Coordinate::Abs))?;
                if *dy != 0 {
                    e(self.enigo.scroll(*dy, Axis::Vertical))?;
                }
                if *dx != 0 {
                    e(self.enigo.scroll(*dx, Axis::Horizontal))?;
                }
            }
            Action::Type { text } => e(self.enigo.text(text))?,
            Action::Keys { keys } => {
                // Checked again here: only named keys, never a denied combination.
                let names = check_keys(keys).map_err(|r| format!("{r:?}"))?;
                let parsed: Vec<Key> = names.iter().filter_map(|k| key_of(k)).collect();
                if parsed.len() != names.len() {
                    return Err("a key this computer cannot press".into());
                }
                let (last, mods) = parsed.split_last().ok_or("no keys")?;
                // Whatever happens, every modifier pressed is let go again:
                // a ⌘ or Ctrl left held down would turn the person's next
                // keystrokes into shortcuts (2026-12-06 review).
                let mut held = 0;
                let mut r = Ok(());
                for m in mods {
                    r = self.enigo.key(*m, Direction::Press);
                    if r.is_err() {
                        break;
                    }
                    held += 1;
                }
                if r.is_ok() {
                    r = self.enigo.key(*last, Direction::Click);
                }
                for m in mods[..held].iter().rev() {
                    let _ = self.enigo.key(*m, Direction::Release);
                }
                e(r)?;
            }
        }
        // Let the screen catch up before the next look.
        std::thread::sleep(Duration::from_millis(350));
        Ok(())
    }
}
