//! Is somebody at the machine?
//!
//! From one number the system already keeps — when the mouse or keyboard was
//! last touched — and two clocks. Nothing about the input itself is read.
//!
//! - **Present**: touched within the last two minutes.
//! - **Away**: not touched for two minutes, counted *from the last touch*, not
//!   from when that was noticed. A locked screen is this too: input on the
//!   secure desktop never reaches the session's last-input time.
//! - **Slept**: the machine itself was asleep. Two ways to see it, because
//!   which clock keeps running through a sleep differs between machines: the
//!   wall clock jumped further than the monotonic one, or one tick of a loop
//!   that runs every second took more than a minute. A sleep is never a break
//!   (nobody is rewarded for closing a lid) and starts the day over if it
//!   crossed 4 am.

use super::clock::{Millis, MINUTE};

/// No input for this long is away. In care time, so a fast test can be away.
pub const AWAY_AFTER: Millis = 2 * MINUTE;

/// A one-second tick that took longer than this was a sleep. Real time.
pub const SLEEP_GAP_MS: u64 = 60_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Presence {
    /// `idle` in care time since the last touch.
    Present { idle: Millis },
    /// Gone since `since` (care time).
    Away { since: Millis },
    /// The machine slept between the last tick and this one.
    Slept,
}

#[derive(Default)]
pub struct Watch {
    last: Option<(u64, i64)>,
}

impl Watch {
    /// `mono_ms` and `wall_ms` are the two real clocks, read together;
    /// `idle_real` is real milliseconds since the last touch; `now` is care
    /// time and `speed` what turns one into the other.
    pub fn observe(
        &mut self,
        mono_ms: u64,
        wall_ms: i64,
        idle_real: u64,
        now: Millis,
        speed: f64,
    ) -> Presence {
        let slept = match self.last {
            Some((m, w)) => {
                let dm = mono_ms.saturating_sub(m);
                let dw = wall_ms - w;
                dm > SLEEP_GAP_MS || dw - dm as i64 > SLEEP_GAP_MS as i64
            }
            None => false,
        };
        self.last = Some((mono_ms, wall_ms));
        if slept {
            return Presence::Slept;
        }
        let idle = (idle_real as f64 * speed) as Millis;
        if idle >= AWAY_AFTER {
            Presence::Away {
                since: now.saturating_sub(idle),
            }
        } else {
            Presence::Present { idle }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn away_counts_from_the_last_touch() {
        let mut w = Watch::default();
        let now = 60 * MINUTE;
        // Untouched for 2.5 minutes: gone since 2.5 minutes ago, not since now.
        let p = w.observe(1_000, 1_000, 150_000, now, 1.0);
        assert_eq!(
            p,
            Presence::Away {
                since: now - 150_000
            }
        );
        let p = w.observe(2_000, 2_000, 100_000, now + 1_000, 1.0);
        assert_eq!(p, Presence::Present { idle: 100_000 });
    }

    #[test]
    fn a_tick_that_lasted_minutes_is_a_sleep() {
        let mut w = Watch::default();
        w.observe(1_000, 1_000, 0, 0, 1.0);
        // Monotonic clock ran through the sleep.
        assert_eq!(
            w.observe(1_000 + 3_600_000, 1_000 + 3_600_000, 0, 1, 1.0),
            Presence::Slept
        );
        // Monotonic clock stopped through it; the wall clock did not.
        assert_eq!(
            w.observe(3_602_000, 3_601_000 + 7_200_000, 0, 2, 1.0),
            Presence::Slept
        );
        // And an ordinary second afterwards is not.
        assert!(matches!(
            w.observe(3_603_000, 3_602_000 + 7_200_000, 0, 3, 1.0),
            Presence::Present { .. }
        ));
    }

    #[test]
    fn a_fast_clock_is_away_sooner() {
        let mut w = Watch::default();
        // Three real seconds at speed 60 are three care minutes.
        assert!(matches!(
            w.observe(0, 0, 3_000, 10 * MINUTE, 60.0),
            Presence::Away { .. }
        ));
    }
}
