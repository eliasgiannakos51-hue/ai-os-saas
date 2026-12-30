//! IOWORK CORE — the part of the desktop app that decides what is allowed.
//!
//! Run: cd apps/iowork/core && cargo test
//! Plan: docs/IOWORK-SECURITY-PLAN.md (rules 1–6, and §9 for the owner's
//! list of 2026-12-03).
//!
//! Everything here runs ON THE PERSON'S COMPUTER, so a compromised server
//! cannot talk the app out of its limits (plan §3): the server only asks for
//! one named operation at a time, and this crate answers.
//!
//! - `denylist`: the permanent list of keys, passwords and wallets that are
//!   never read, listed or shown (rule 4).
//! - `guard`: the allowed folders, and every path resolved against them on
//!   every operation — `..`, symlinks and letter case cannot leave (rule 1).
//! - `ops`: the operations, and the one door through which a change happens:
//!   an `ApprovedPlan`, which only a press in the app can make (rule 2), with
//!   deletion to an undo store and an undo that restores byte for byte (rule 3).
//! - `log`: what was asked, what was approved, what happened (plan §4).
//! - `apps`: opening and closing installed apps by name (§9), behind the
//!   same approval as every change.
//! - `system`: settings (volume, dark mode, a settings page), install from
//!   the official catalogue, uninstall (never the system), restart after a
//!   countdown — §9, each a change behind the press.
//! - `screen`: one approved task on the screen — mouse, keyboard, looking —
//!   checked action by action (§9: never into a password field or a shell).

pub mod apps;
pub mod denylist;
pub mod guard;
pub mod hand;
pub mod wake;
pub mod log;
pub mod ops;
pub mod rename;
pub mod screen;
pub mod system;
