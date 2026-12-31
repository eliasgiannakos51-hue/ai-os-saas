//! HOW BUSY THIS COMPUTER IS (the owner, 2026-12-31: processor and memory on
//! the Assistant's screen, as in his pictures). A browser cannot read either;
//! this app can, so it sends five numbers with a poll, not more often than
//! `EVERY`: processor, memory used and there is, disk free and there is.
//!
//! NUMBERS ONLY. No program's name, no process list, no file: sysinfo is built
//! with nothing but `system` and `disk`, and only their totals are read.
//!
//! No graphics card: neither macOS nor Windows gives its load to an ordinary
//! program, and a number nobody measured is not shown.

use serde::Serialize;
use std::time::{Duration, Instant};
use sysinfo::{Disks, System};

/// Not more often than this, whatever the poll does.
pub const EVERY: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Load {
    /// 0–100, the whole processor, since the reading before.
    pub cpu: u8,
    pub memory_used_mb: u64,
    pub memory_total_mb: u64,
    pub disk_free_gb: u64,
    pub disk_total_gb: u64,
}

pub struct Meter {
    system: System,
    last: Option<Instant>,
}

impl Default for Meter {
    fn default() -> Self {
        Self::new()
    }
}

impl Meter {
    /// The processor's load is a difference between two readings, so the first is taken here.
    pub fn new() -> Self {
        let mut system = System::new();
        system.refresh_cpu_usage();
        Meter { system, last: None }
    }

    /// A reading when one is due, `None` in between.
    pub fn read_if_due(&mut self) -> Option<Load> {
        self.read_at(Instant::now())
    }

    fn read_at(&mut self, now: Instant) -> Option<Load> {
        if self.last.is_some_and(|l| now.duration_since(l) < EVERY) {
            return None;
        }
        self.last = Some(now);
        self.system.refresh_cpu_usage();
        self.system.refresh_memory();
        let (disk_free_gb, disk_total_gb) = main_disk();
        Some(Load {
            cpu: self.system.global_cpu_usage().clamp(0.0, 100.0).round() as u8,
            memory_used_mb: self.system.used_memory() / 1_048_576,
            memory_total_mb: self.system.total_memory() / 1_048_576,
            disk_free_gb,
            disk_total_gb,
        })
    }
}

/// The disk the system is on, in the gigabytes a disk is sold in. (0, 0) when it cannot be told.
fn main_disk() -> (u64, u64) {
    let root = if cfg!(windows) { "C:\\" } else { "/" };
    let disks = Disks::new_with_refreshed_list();
    let list = disks.list();
    let one = list
        .iter()
        .find(|d| d.mount_point().to_string_lossy() == root)
        .or_else(|| list.iter().max_by_key(|d| d.total_space()));
    one.map_or((0, 0), |d| (d.available_space() / 1_000_000_000, d.total_space() / 1_000_000_000))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_reads_real_numbers_and_not_too_often() {
        let mut m = Meter::new();
        let from = Instant::now();
        let a = m.read_at(from).expect("the first is due");
        assert!(a.cpu <= 100);
        assert!(a.memory_total_mb > 0 && a.memory_used_mb <= a.memory_total_mb, "{a:?}");
        assert!(a.disk_free_gb <= a.disk_total_gb, "{a:?}");
        assert_eq!(m.read_at(from + Duration::from_secs(14)), None);
        assert!(m.read_at(from + Duration::from_secs(15)).is_some());
    }

    /// What leaves this computer, word for word: five numbers and nothing else.
    #[test]
    fn five_numbers_leave_and_nothing_else() {
        let load = Load { cpu: 12, memory_used_mb: 8000, memory_total_mb: 16384, disk_free_gb: 200, disk_total_gb: 494 };
        assert_eq!(
            serde_json::to_string(&load).unwrap(),
            r#"{"cpu":12,"memoryUsedMb":8000,"memoryTotalMb":16384,"diskFreeGb":200,"diskTotalGb":494}"#
        );
    }
}
