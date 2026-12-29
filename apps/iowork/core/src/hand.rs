//! HAND CONTROL: the person's own hand, seen by the camera, moving the
//! pointer and clicking (the owner, 2026-12-29, after the «Jarvis» videos:
//! «να κουνάει τα χέρια και να λειτουργεί ο υπολογιστής»).
//!
//! This is the person's input, like a mouse — not IOWork deciding anything —
//! so it does not go through `guard` or the approval list. What it may do is
//! fixed here and small: move the pointer, press and release the left
//! button, scroll. It never types, so a password field stays the person's
//! keyboard's alone. The hand is read in the app's own window
//! (desktop/ui/hands.js, with the same gesture rules as IONEXA's
//! src/lib/assistant/gestures.ts); this file only places what it says.
//!
//! The session switches itself OFF after `IDLE_OFF_SECS` without a hand,
//! and while an IOWork screen task holds the mouse, a hand is ignored:
//! two drivers on one pointer would fight.

/// No hand for this long and hand control turns itself off.
pub const IDLE_OFF_SECS: u64 = 300;
/// The fastest a pointer move is accepted (about 60 a second).
pub const MIN_MOVE_MS: u64 = 15;

/// Where on the screen a hand's point (0..1 across the camera's useful
/// area, already mirrored) lands: `origin` and `size` are the main
/// screen's, in the mouse's own units (points on a Mac, pixels elsewhere).
pub fn place(x: f64, y: f64, origin: (i32, i32), size: (u32, u32)) -> (i32, i32) {
    let cx = if x.is_finite() { x.clamp(0.0, 1.0) } else { 0.5 };
    let cy = if y.is_finite() { y.clamp(0.0, 1.0) } else { 0.5 };
    let w = size.0.max(1) as f64 - 1.0;
    let h = size.1.max(1) as f64 - 1.0;
    (origin.0 + (cx * w).round() as i32, origin.1 + (cy * h).round() as i32)
}

/// What the app may do with one event from the hand window.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Do,
    /// Hand control is off: nothing happens.
    Off,
    /// IOWork itself is using the mouse right now.
    Busy,
    /// Too soon after the last move; dropped, the next one will come.
    TooSoon,
}

#[derive(Debug, Default)]
pub struct HandSession {
    on: bool,
    last_hand_ms: u64,
    last_move_ms: u64,
    button_down: bool,
}

impl HandSession {
    pub fn is_on(&self) -> bool {
        self.on
    }
    pub fn button_down(&self) -> bool {
        self.button_down
    }
    /// Turned on or off by a press in IOWork's own window.
    pub fn set(&mut self, on: bool, now_ms: u64) {
        self.on = on;
        self.last_hand_ms = now_ms;
        if !on {
            self.button_down = false;
        }
    }
    /// The idle switch: true when it has just turned itself off.
    pub fn expire(&mut self, now_ms: u64) -> bool {
        if self.on && now_ms.saturating_sub(self.last_hand_ms) >= IDLE_OFF_SECS * 1000 {
            self.set(false, now_ms);
            return true;
        }
        false
    }
    pub fn moved(&mut self, now_ms: u64, screen_busy: bool) -> Verdict {
        if !self.on {
            return Verdict::Off;
        }
        if screen_busy {
            return Verdict::Busy;
        }
        self.last_hand_ms = now_ms;
        if now_ms.saturating_sub(self.last_move_ms) < MIN_MOVE_MS {
            return Verdict::TooSoon;
        }
        self.last_move_ms = now_ms;
        Verdict::Do
    }
    /// A pinch (down) or its release (up). A release always goes through
    /// when the button is down, so a pinch can never leave it held.
    pub fn button(&mut self, down: bool, now_ms: u64, screen_busy: bool) -> Verdict {
        if !down && self.button_down {
            self.button_down = false;
            return Verdict::Do;
        }
        if !self.on {
            return Verdict::Off;
        }
        if screen_busy {
            return Verdict::Busy;
        }
        self.last_hand_ms = now_ms;
        if down == self.button_down {
            return Verdict::TooSoon;
        }
        self.button_down = down;
        Verdict::Do
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_the_corners_and_the_middle() {
        assert_eq!(place(0.0, 0.0, (0, 0), (1440, 900)), (0, 0));
        assert_eq!(place(1.0, 1.0, (0, 0), (1440, 900)), (1439, 899));
        assert_eq!(place(0.5, 0.5, (100, 50), (1001, 801)), (600, 450));
    }

    #[test]
    fn a_wild_point_stays_on_the_screen() {
        assert_eq!(place(-3.0, 7.0, (0, 0), (100, 100)), (0, 99));
        assert_eq!(place(f64::NAN, f64::INFINITY, (0, 0), (101, 101)), (50, 50));
    }

    #[test]
    fn nothing_happens_while_off() {
        let mut s = HandSession::default();
        assert_eq!(s.moved(1000, false), Verdict::Off);
        assert_eq!(s.button(true, 1000, false), Verdict::Off);
    }

    #[test]
    fn iowork_holding_the_mouse_wins() {
        let mut s = HandSession::default();
        s.set(true, 0);
        assert_eq!(s.moved(100, true), Verdict::Busy);
        assert_eq!(s.button(true, 100, true), Verdict::Busy);
    }

    #[test]
    fn moves_are_paced() {
        let mut s = HandSession::default();
        s.set(true, 0);
        assert_eq!(s.moved(100, false), Verdict::Do);
        assert_eq!(s.moved(105, false), Verdict::TooSoon);
        assert_eq!(s.moved(116, false), Verdict::Do);
    }

    #[test]
    fn a_held_button_is_always_released() {
        let mut s = HandSession::default();
        s.set(true, 0);
        assert_eq!(s.button(true, 10, false), Verdict::Do);
        assert!(s.button_down());
        // even when IOWork took the mouse, or hand control was switched off
        assert_eq!(s.button(false, 20, true), Verdict::Do);
        assert!(!s.button_down());
        s.button(true, 30, false);
        s.set(false, 40);
        assert!(!s.button_down());
    }

    #[test]
    fn a_second_press_without_a_release_is_dropped() {
        let mut s = HandSession::default();
        s.set(true, 0);
        assert_eq!(s.button(true, 10, false), Verdict::Do);
        assert_eq!(s.button(true, 20, false), Verdict::TooSoon);
    }

    #[test]
    fn it_turns_itself_off_without_a_hand() {
        let mut s = HandSession::default();
        s.set(true, 0);
        assert!(!s.expire(IDLE_OFF_SECS * 1000 - 1));
        s.moved(10_000, false);
        assert!(!s.expire(IDLE_OFF_SECS * 1000 + 5_000));
        assert!(s.expire(IDLE_OFF_SECS * 1000 + 10_000));
        assert!(!s.is_on());
    }
}
