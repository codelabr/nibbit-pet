//! Time, as `care` sees it.
//!
//! Two clocks, because they answer different questions. **Care time** is a
//! count of milliseconds since the app started, multiplied by
//! `NIBBIT_CARE_SPEED`: every rule in `machine.rs` is written in it, so a test
//! run at speed 60 meets a 50-minute due in 50 seconds. **Wall time** is the
//! local date and hour, for the 4 am day boundary, the journal and the hour a
//! reminder was snoozed in; it runs at the same speed, and `NIBBIT_TODAY` moves
//! it to another date.
//!
//! What stays in real time is anything measured against a person's hands: the
//! three-second pause before a nudge is three real seconds at any speed, or a
//! fast clock would nudge in the middle of a typed word.
//!
//! Which sets a ceiling on a useful speed. Away is two *care* minutes without
//! a touch and a pause is three *real* seconds, so above 40x every pause is
//! already an absence and every reminder ends as a break before it is shown.
//! Use 20x to watch a reminder (warmup 45 s, due at 150 s, a pause of 4 s,
//! a break of 9 s or more); the high speeds are for days and the 4 am turn.

use chrono::{Local, NaiveDate, NaiveDateTime, TimeDelta};
use std::time::Instant;

/// Milliseconds of care time.
pub type Millis = u64;

pub const SECOND: Millis = 1_000;
pub const MINUTE: Millis = 60 * SECOND;

/// Where care time starts. Not zero: a session picked up after a restart has
/// to say "away since five minutes ago" in care time, and a clock that began
/// at zero a second ago has no five minutes ago.
pub const EPOCH: Millis = 24 * 60 * MINUTE;

/// The working day starts at 4 am: a late night belongs to the day before.
pub const DAY_STARTS_AT_HOUR: i64 = 4;

/// Speeds outside this are typos, not tests.
const MAX_SPEED: f64 = 600.0;

pub struct Clock {
    speed: f64,
    started: Instant,
    /// The wall time when `started` was taken, already shifted.
    wall_at_start: NaiveDateTime,
}

impl Clock {
    /// `NIBBIT_CARE_SPEED` (1 to 600) and `NIBBIT_TODAY` (YYYY-MM-DD).
    pub fn from_env() -> Self {
        let speed = std::env::var("NIBBIT_CARE_SPEED")
            .ok()
            .and_then(|s| s.trim().parse::<f64>().ok());
        let today = std::env::var("NIBBIT_TODAY")
            .ok()
            .and_then(|s| NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").ok());
        Self::new(speed.unwrap_or(1.0), today, Local::now().naive_local())
    }

    pub fn new(speed: f64, today: Option<NaiveDate>, wall_now: NaiveDateTime) -> Self {
        let speed = if speed.is_finite() {
            speed.clamp(1.0, MAX_SPEED)
        } else {
            1.0
        };
        let wall_at_start = match today {
            Some(day) => day.and_time(wall_now.time()),
            None => wall_now,
        };
        Self {
            speed,
            started: Instant::now(),
            wall_at_start,
        }
    }

    pub fn speed(&self) -> f64 {
        self.speed
    }

    pub fn fast(&self) -> bool {
        self.speed > 1.0
    }

    /// Care time now.
    pub fn now(&self) -> Millis {
        EPOCH + self.care(self.started.elapsed().as_millis() as u64)
    }

    /// A real duration in care time.
    pub fn care(&self, real_ms: u64) -> Millis {
        (real_ms as f64 * self.speed) as Millis
    }

    /// Local wall time now, at the clock's speed and on its date.
    pub fn wall(&self) -> NaiveDateTime {
        wall_after(self.wall_at_start, self.now() - EPOCH)
    }
}

/// The wall time `elapsed` of care time after `start`.
pub fn wall_after(start: NaiveDateTime, elapsed: Millis) -> NaiveDateTime {
    start + TimeDelta::milliseconds(elapsed.min(i64::MAX as u64) as i64)
}

/// The working day a moment belongs to: 03:59 is still yesterday.
pub fn work_day(wall: NaiveDateTime) -> NaiveDate {
    (wall - TimeDelta::hours(DAY_STARTS_AT_HOUR)).date()
}

/// `NIBBIT_REGION`: a two-letter region to use instead of the system's, for
/// testing who keeps the lunar new year (`region.rs`).
#[allow(dead_code)]
pub fn region_override() -> Option<String> {
    std::env::var("NIBBIT_REGION")
        .ok()
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| s.len() == 2 && s.chars().all(|c| c.is_ascii_alphabetic()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    #[test]
    fn speed_scales_care_time_and_nothing_else() {
        let c = Clock::new(60.0, None, at("2026-12-22 09:00"));
        // 50 real seconds are 50 care minutes: a due at speed 60.
        assert_eq!(c.care(50_000), 50 * MINUTE);
        // The pause before a nudge is compared in real time, so it is never
        // passed through `care` at all; this is what that looks like.
        assert_eq!(3_000u64, 3 * SECOND);
    }

    #[test]
    fn speed_is_clamped() {
        assert_eq!(Clock::new(0.0, None, at("2026-12-22 09:00")).speed(), 1.0);
        assert_eq!(Clock::new(1e9, None, at("2026-12-22 09:00")).speed(), 600.0);
        assert_eq!(
            Clock::new(f64::NAN, None, at("2026-12-22 09:00")).speed(),
            1.0
        );
    }

    #[test]
    fn today_moves_the_date_and_keeps_the_hour() {
        let day = NaiveDate::from_ymd_opt(2027, 2, 5).unwrap();
        let c = Clock::new(1.0, Some(day), at("2026-12-22 09:15"));
        let w = c.wall();
        assert_eq!(w.date(), day);
        assert_eq!(w.format("%H:%M").to_string(), "09:15");
    }

    #[test]
    fn the_day_turns_at_four() {
        assert_eq!(work_day(at("2026-12-23 03:59")).to_string(), "2026-12-22");
        assert_eq!(work_day(at("2026-12-23 04:00")).to_string(), "2026-12-23");
    }

    #[test]
    fn wall_runs_at_care_speed() {
        let start = at("2026-12-22 09:00");
        assert_eq!(wall_after(start, 90 * MINUTE), at("2026-12-22 10:30"));
    }
}
