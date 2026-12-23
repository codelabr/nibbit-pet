//! Leaf Hop's ticket and records (architecture §9, "Nhảy lá"; UX "Vé chơi").
//!
//! The rule "to play, take a break" is a care rule like every other reward,
//! so it lives here, pure and tested, and not in a webview that can reload
//! halfway through a round. A counted break issues a ticket worth `TICKET_S`
//! seconds of play. A new ticket *replaces* the old one rather than adding to
//! it, and it lapses at the next reminder's due time whether or not it was
//! used: the game can never add more than two minutes of sitting per break.
//!
//! The clock starts at the first round, not at the break, so somebody can go
//! back to work for a while and still play. From then on the ticket ends at
//! `TICKET_S` seconds played or at `until`, whichever comes first.
//!
//! `play.json` is kept apart from the pond on purpose: the pond changes for
//! nothing the game does, and the rewind bar has nothing about it.

use chrono::{NaiveDate, NaiveDateTime};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// Seconds of play one break buys.
pub const TICKET_S: u32 = 120;
/// The invitation is spoken this many times, then only gestured.
pub const VOICED_INVITES: u32 = 3;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Ticket {
    /// When the break that issued it ended.
    pub from: Option<NaiveDateTime>,
    /// The next reminder's due time when it was issued: it lapses there.
    pub until: Option<NaiveDateTime>,
    /// The first round on it. `None` until somebody plays.
    pub started: Option<NaiveDateTime>,
    /// Seconds played on it.
    pub used: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Best {
    pub pads: u32,
    pub day: NaiveDate,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Play {
    pub ticket: Option<Ticket>,
    /// The record, where the bamboo pole stands.
    pub best: Option<Best>,
    /// Stone skipping's record: bounces. Played any time, no ticket.
    pub skips: u32,
    /// Spoken invitations so far (teaching: voiced the first few times).
    pub invited: u32,
    /// Rounds ever played; the first three get the how-to line.
    pub rounds: u32,
}

/// What a break did to the game.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Issued {
    /// Say so with a line, or only with a gesture.
    pub voiced: bool,
}

/// What the pond is told about the game when it opens or asks.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// Seconds of play left now; 0 with no ticket.
    pub left: u32,
    /// The ticket has been started (its clock runs on rounds, not on time).
    pub started: bool,
    pub best: Option<Best>,
    pub skips: u32,
    pub rounds: u32,
}

impl Play {
    /// A counted break ended at `wall`, and the next reminder is due at
    /// `until`. Nothing when invitations are switched off: no ticket, no
    /// invitation (the record and the stones stay).
    pub fn on_break(
        &mut self,
        wall: NaiveDateTime,
        until: NaiveDateTime,
        on: bool,
    ) -> Option<Issued> {
        if !on {
            return None;
        }
        self.ticket = Some(Ticket {
            from: Some(wall),
            until: Some(until),
            started: None,
            used: 0,
        });
        Some(Issued {
            voiced: self.invited < VOICED_INVITES,
        })
    }

    /// The invitation went out with its line.
    pub fn invited(&mut self) {
        self.invited += 1;
    }

    /// Seconds of play left at `wall`.
    pub fn left(&self, wall: NaiveDateTime) -> u32 {
        let Some(t) = &self.ticket else { return 0 };
        if t.until.is_some_and(|u| wall >= u) {
            return 0;
        }
        TICKET_S.saturating_sub(t.used)
    }

    /// A round begins. Starts the ticket's clock the first time; `false`, and
    /// nothing changes, when there is nothing left to play on.
    pub fn start(&mut self, wall: NaiveDateTime) -> bool {
        if self.left(wall) == 0 {
            self.drop_spent(wall);
            return false;
        }
        if let Some(t) = &mut self.ticket {
            t.started.get_or_insert(wall);
        }
        self.rounds += 1;
        true
    }

    /// `seconds` of a round were played. Counted even past the end of the
    /// ticket: a round under way when it runs out is finished, and its time
    /// is still sitting time.
    pub fn played(&mut self, seconds: u32, wall: NaiveDateTime) {
        if let Some(t) = &mut self.ticket {
            t.used = t.used.saturating_add(seconds).min(TICKET_S);
        }
        self.drop_spent(wall);
    }

    /// A round ended on `pads` leaves. True when that is a new record —
    /// recorded whether or not the ticket ran out during the round.
    pub fn round(&mut self, pads: u32, day: NaiveDate) -> bool {
        let beat = self.best.as_ref().is_none_or(|b| pads > b.pads);
        if beat && pads > 0 {
            self.best = Some(Best { pads, day });
            true
        } else {
            false
        }
    }

    /// A stone sank after `bounces`. True when that is a new record.
    pub fn skipped(&mut self, bounces: u32) -> bool {
        if bounces > self.skips {
            self.skips = bounces;
            true
        } else {
            false
        }
    }

    pub fn status(&self, wall: NaiveDateTime) -> Status {
        Status {
            left: self.left(wall),
            started: self.ticket.as_ref().is_some_and(|t| t.started.is_some()),
            best: self.best.clone(),
            skips: self.skips,
            rounds: self.rounds,
        }
    }

    /// A ticket that is used up or out of time is gone, so `play.json` never
    /// shows one that looks usable.
    fn drop_spent(&mut self, wall: NaiveDateTime) {
        if self.ticket.is_some() && self.left(wall) == 0 {
            self.ticket = None;
        }
    }
}

pub fn path(dir: &Path) -> PathBuf {
    dir.join("play.json")
}

pub fn load(dir: &Path) -> Play {
    crate::store::load::<Play>(&path(dir))
}

pub fn save(dir: &Path, play: &Play) -> std::io::Result<()> {
    let mut value = serde_json::to_value(play).map_err(std::io::Error::other)?;
    if let Some(o) = value.as_object_mut() {
        o.insert("v".into(), serde_json::Value::from(1));
    }
    crate::store::save(&path(dir), &value)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(h: u32, m: u32, s: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2027, 3, 3)
            .unwrap()
            .and_hms_opt(h, m, s)
            .unwrap()
    }
    fn day() -> NaiveDate {
        NaiveDate::from_ymd_opt(2027, 3, 3).unwrap()
    }

    #[test]
    fn one_break_gives_exactly_one_ticket_of_two_minutes() {
        let mut p = Play::default();
        assert_eq!(p.left(at(9, 0, 0)), 0);
        let issued = p.on_break(at(9, 0, 0), at(9, 50, 0), true);
        assert_eq!(issued, Some(Issued { voiced: true }));
        assert_eq!(p.left(at(9, 0, 0)), 120);
        // Unplayed, it does not tick down.
        assert_eq!(p.left(at(9, 30, 0)), 120);
        assert!(p.start(at(9, 30, 0)));
        p.played(45, at(9, 30, 45));
        assert_eq!(p.left(at(9, 30, 45)), 75);
        p.played(80, at(9, 32, 10));
        assert_eq!(p.left(at(9, 32, 10)), 0);
        assert!(!p.start(at(9, 32, 11)), "nothing left to start a round on");
        assert_eq!(p.ticket, None, "a spent ticket is dropped");
    }

    #[test]
    fn three_breaks_unplayed_are_still_two_minutes() {
        let mut p = Play::default();
        for h in [9, 10, 11] {
            p.on_break(at(h, 0, 0), at(h, 50, 0), true);
        }
        assert_eq!(p.left(at(11, 1, 0)), 120);
        // And a ticket part used is replaced, not topped up.
        p.start(at(11, 2, 0));
        p.played(40, at(11, 2, 40));
        p.on_break(at(12, 0, 0), at(12, 50, 0), true);
        assert_eq!(p.left(at(12, 0, 0)), 120);
    }

    #[test]
    fn a_ticket_lapses_at_the_next_reminder_even_unplayed() {
        let mut p = Play::default();
        p.on_break(at(9, 0, 0), at(9, 50, 0), true);
        assert_eq!(p.left(at(9, 49, 59)), 120);
        assert_eq!(p.left(at(9, 50, 0)), 0);
        assert!(!p.start(at(9, 50, 1)));
        // Started, it still ends there.
        p.on_break(at(10, 0, 0), at(10, 50, 0), true);
        assert!(p.start(at(10, 49, 30)));
        assert_eq!(p.left(at(10, 50, 0)), 0);
    }

    #[test]
    fn a_round_cut_off_by_the_ticket_is_still_recorded() {
        let mut p = Play::default();
        p.on_break(at(9, 0, 0), at(9, 50, 0), true);
        assert!(p.start(at(9, 49, 0)));
        // The ticket ran out mid-round; the round still counts.
        p.played(90, at(9, 50, 30));
        assert_eq!(p.left(at(9, 50, 30)), 0);
        assert!(p.round(17, day()));
        assert_eq!(p.best.as_ref().map(|b| b.pads), Some(17));
        assert!(!p.round(12, day()), "a shorter round is no record");
        assert!(!p.round(17, day()), "an equal one neither");
        assert!(p.round(18, day()));
    }

    #[test]
    fn invitations_off_means_no_ticket_and_no_invitation() {
        let mut p = Play::default();
        assert_eq!(p.on_break(at(9, 0, 0), at(9, 50, 0), false), None);
        assert_eq!(p.left(at(9, 0, 0)), 0);
        assert!(!p.start(at(9, 1, 0)));
        // The record and the stones are kept.
        p.best = Some(Best {
            pads: 9,
            day: day(),
        });
        p.on_break(at(10, 0, 0), at(10, 50, 0), false);
        assert_eq!(p.best.as_ref().map(|b| b.pads), Some(9));
    }

    #[test]
    fn the_invitation_is_voiced_three_times_then_gestured() {
        let mut p = Play::default();
        for n in 0..5 {
            let issued = p.on_break(at(9 + n, 0, 0), at(9 + n, 50, 0), true).unwrap();
            assert_eq!(issued.voiced, n < 3, "invitation {n}");
            if issued.voiced {
                p.invited();
            }
        }
    }

    #[test]
    fn playing_time_never_reaches_beyond_a_ticket() {
        let mut p = Play::default();
        p.on_break(at(9, 0, 0), at(9, 50, 0), true);
        p.start(at(9, 1, 0));
        p.played(u32::MAX, at(9, 1, 1));
        assert_eq!(p.left(at(9, 1, 1)), 0);
        // Time played after a ticket is gone changes nothing.
        p.played(30, at(9, 2, 0));
        assert_eq!(p.ticket, None);
    }

    #[test]
    fn stones_keep_their_own_record() {
        let mut p = Play::default();
        assert!(p.skipped(3));
        assert!(!p.skipped(2));
        assert!(p.skipped(6));
        assert_eq!(p.skips, 6);
    }

    #[test]
    fn round_trip() {
        let dir = std::env::temp_dir().join(format!("nibbit-play-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let mut p = Play::default();
        p.on_break(at(9, 0, 0), at(9, 50, 0), true);
        p.start(at(9, 5, 0));
        p.played(20, at(9, 5, 20));
        p.round(11, day());
        p.skipped(4);
        save(&dir, &p).unwrap();
        assert_eq!(load(&dir), p);
        // A damaged file reads as an empty game rather than failing.
        std::fs::write(path(&dir), "{not json").unwrap();
        assert_eq!(load(&dir), Play::default());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
