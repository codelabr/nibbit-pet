//! The day book: one line per working day in `days.jsonl`, kept for ever.
//!
//! The pond's weekly guests, monthly clumps and rare visitors are counted in
//! days, and the event journal only keeps ninety of them, so a day is folded
//! into one line when it closes (at 4 am, or on the first tick after a sleep
//! that crossed it). About 250 lines a year, under 40KB.
//!
//! `active` and `longest` — sitting time — are here only so the frog can time
//! its reminders. No screen and no line of the frog's ever shows them.

use super::clock::{Millis, MINUTE};
use chrono::{NaiveDate, NaiveDateTime, NaiveTime, Timelike};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

/// A day with less use than this is not written down.
pub const MIN_ACTIVE: Millis = 15 * MINUTE;

/// A break taken at or after this hour counts as late in the day (the firefly).
pub const LATE_HOUR: u32 = 16;

/// The running day, as the machine counts it. Saved in `care.json` every few
/// minutes, so a restart does not lose the morning.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Today {
    pub day: Option<NaiveDate>,
    pub first: Option<NaiveTime>,
    pub last: Option<NaiveTime>,
    /// Care milliseconds at the machine.
    pub active: Millis,
    /// The longest stretch of sitting, in care milliseconds.
    pub longest: Millis,
    pub breaks: u32,
    pub unprompted: u32,
    /// First-rung reminders.
    pub nudges: u32,
    /// Times the frog went up onto a window (rung 2): capped per day.
    pub perches: u32,
    pub snoozes: u32,
    /// The longest break, in care milliseconds.
    pub long_break: Millis,
    pub late_breaks: u32,
    /// Care milliseconds spent quiet, by reason.
    pub quiet: BTreeMap<String, Millis>,
    /// Seconds of Leaf Hop played.
    pub play: u64,
    /// Hours (bit per hour) a reminder was flicked away in, and hours a
    /// reminded break was taken in: what `backoff` learns from at day close.
    pub flick_hours: u32,
    pub break_hours: u32,
    /// Hours (bit per hour) any break was taken in, reminded or not: the
    /// snail comes for a week with a day of breaks both before and after noon.
    pub hours: u32,
}

impl Today {
    pub fn new(day: NaiveDate) -> Self {
        Self {
            day: Some(day),
            ..Self::default()
        }
    }

    /// Somebody was at the machine at `wall` for `dt`.
    pub fn sat(&mut self, wall: NaiveDateTime, dt: Millis, stretch: Millis) {
        let t = wall.time().with_nanosecond(0).unwrap_or(wall.time());
        if self.first.is_none() {
            self.first = Some(t);
        }
        self.last = Some(t);
        self.active += dt;
        self.longest = self.longest.max(stretch);
    }

    pub fn took_break(&mut self, wall: NaiveDateTime, prompted: bool, length: Millis) {
        self.breaks += 1;
        if !prompted {
            self.unprompted += 1;
        } else {
            self.break_hours |= 1 << wall.hour();
        }
        self.hours |= 1 << wall.hour();
        self.long_break = self.long_break.max(length);
        if wall.hour() >= LATE_HOUR {
            self.late_breaks += 1;
        }
    }

    pub fn line(&self) -> Option<DayLine> {
        let day = self.day?;
        if self.active < MIN_ACTIVE {
            return None;
        }
        let hm = |t: Option<NaiveTime>| t.map(|t| t.format("%H:%M").to_string());
        Some(DayLine {
            v: 1,
            day,
            first: hm(self.first),
            last: hm(self.last),
            active: (self.active / MINUTE) as u32,
            longest: (self.longest / MINUTE) as u32,
            breaks: self.breaks,
            unprompted: self.unprompted,
            nudges: self.nudges,
            snoozes: self.snoozes,
            long_break: (self.long_break / MINUTE) as u32,
            late_breaks: self.late_breaks,
            quiet: self
                .quiet
                .iter()
                .map(|(k, v)| (k.clone(), (v / MINUTE) as u32))
                .filter(|(_, v)| *v > 0)
                .collect(),
            play: self.play,
            hours: self.hours,
        })
    }
}

/// One line of `days.jsonl`. Minutes, except `play`, which is seconds.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayLine {
    #[serde(default = "one")]
    pub v: u32,
    pub day: NaiveDate,
    #[serde(default)]
    pub first: Option<String>,
    #[serde(default)]
    pub last: Option<String>,
    #[serde(default)]
    pub active: u32,
    #[serde(default)]
    pub longest: u32,
    #[serde(default)]
    pub breaks: u32,
    #[serde(default)]
    pub unprompted: u32,
    #[serde(default)]
    pub nudges: u32,
    #[serde(default)]
    pub snoozes: u32,
    #[serde(default)]
    pub long_break: u32,
    #[serde(default)]
    pub late_breaks: u32,
    #[serde(default)]
    pub quiet: BTreeMap<String, u32>,
    #[serde(default)]
    pub play: u64,
    /// Bit per hour a break was taken in. 0 in lines written before 0.3.0.
    #[serde(default)]
    pub hours: u32,
}

impl DayLine {
    /// A break before noon and one at or after it.
    pub fn morning_and_afternoon(&self) -> bool {
        let morning = (1u32 << 12) - 1;
        self.hours & morning != 0 && self.hours & !morning != 0
    }
}

fn one() -> u32 {
    1
}

pub fn path(dir: &Path) -> PathBuf {
    dir.join("days.jsonl")
}

/// Appends a closed day. A day already in the book is not written twice: the
/// close can be retried after a crash between writing and saving `care.json`.
pub fn append(file: &Path, line: &DayLine) -> std::io::Result<()> {
    if read(file).iter().any(|d| d.day == line.day) {
        return Ok(());
    }
    let text = serde_json::to_string(line).map_err(std::io::Error::other)?;
    crate::store::append_line(file, &text)
}

/// Every day in the book. A line that does not parse is skipped, not fatal:
/// one bad line must not cost the rest of the year.
pub fn read(file: &Path) -> Vec<DayLine> {
    let Ok(text) = fs::read_to_string(file) else {
        return Vec::new();
    };
    text.lines()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|l| serde_json::from_str::<DayLine>(l).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::OpenOptions;
    use std::io::Write;

    fn at(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    #[test]
    fn a_short_day_is_not_written() {
        let mut t = Today::new(NaiveDate::from_ymd_opt(2026, 12, 22).unwrap());
        t.sat(at("2026-12-22 09:00"), 10 * MINUTE, 10 * MINUTE);
        assert!(t.line().is_none());
        t.sat(at("2026-12-22 09:10"), 10 * MINUTE, 20 * MINUTE);
        let line = t.line().unwrap();
        assert_eq!(line.active, 20);
        assert_eq!(line.first.as_deref(), Some("09:00"));
        assert_eq!(line.last.as_deref(), Some("09:10"));
    }

    #[test]
    fn a_broken_line_costs_only_itself() {
        let dir = std::env::temp_dir().join(format!("nibbit-days-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let file = path(&dir);
        let mut t = Today::new(NaiveDate::from_ymd_opt(2026, 12, 21).unwrap());
        t.sat(at("2026-12-21 09:00"), 30 * MINUTE, 30 * MINUTE);
        append(&file, &t.line().unwrap()).unwrap();
        {
            let mut f = OpenOptions::new().append(true).open(&file).unwrap();
            writeln!(f, "{{\"day\": \"not a da").unwrap();
        }
        let mut t = Today::new(NaiveDate::from_ymd_opt(2026, 12, 22).unwrap());
        t.sat(at("2026-12-22 09:00"), 40 * MINUTE, 40 * MINUTE);
        let line = t.line().unwrap();
        append(&file, &line).unwrap();
        // Twice: the second is ignored.
        append(&file, &line).unwrap();
        let days = read(&file);
        assert_eq!(days.len(), 2);
        assert_eq!(days[1].active, 40);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn late_breaks_are_after_four_pm() {
        let mut t = Today::new(NaiveDate::from_ymd_opt(2026, 12, 22).unwrap());
        t.took_break(at("2026-12-22 15:59"), true, 5 * MINUTE);
        t.took_break(at("2026-12-22 16:00"), false, 9 * MINUTE);
        assert_eq!(t.late_breaks, 1);
        assert_eq!(t.unprompted, 1);
        assert_eq!(t.long_break, 9 * MINUTE);
        assert_eq!(t.break_hours, 1 << 15);
    }
}
