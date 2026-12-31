//! IOWORK AGENT — between IONEXA and the safety core.
//!
//! Run: cd apps/iowork/agent && cargo test
//!
//! - `wire`: a command as IONEXA sends it (src/lib/iowork/commands.ts) →
//!   one `iowork_core::ops::Op`, with folder labels turned back into paths
//!   on this computer. Anything it cannot read is refused, never guessed.
//! - `agent`: what happens to it. Reading runs at once; every change waits
//!   in a queue until the person presses Approve in the desktop app. "Stop
//!   everything" refuses the whole queue and refuses new commands until the
//!   person resumes.
//! - `screen_task`: one approved screen task, run look by look, every
//!   action checked by iowork_core::screen first.
//! - `load`: how busy the computer is, five numbers for the Assistant's
//!   screen; nothing about what is running.
//! - `client`: the HTTPS calls — pairing, polling, reporting. Outbound
//!   only; no port is opened on this computer (plan §3).

pub mod agent;
pub mod client;
pub mod download;
pub mod load;
pub mod screen_task;
pub mod wire;
