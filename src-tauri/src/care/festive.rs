//! The two new years (UX §9, "Năm mới"; architecture §10). Pure: the date,
//! the zone and the pond come in, changes and a plan come out.
//!
//! These sit beside the pond's rules rather than on the drawing side because
//! "greeted once", "rewound once" and "one red envelope a year" have to hold
//! while the overlay reloads and while the machine is off over Tết — and pure,
//! "off from the 28th to the 9th" is a test rather than a wait for next Tết.
//!
//! - **The solar new year**, for everybody: one greeting between 1 and 7
//!   January, in a natural gap like a reminder; none if the old year had no
//!   break, and none made up after the 7th. The first pond opening in January
//!   rewinds the old year; the first in the new year shows it receding.
//! - **The lunar new year**, where it is kept: from the last day of the old
//!   lunar year to the full moon (the 15th), a blossom branch, and the frog
//!   holding a red envelope until the pond is opened, when it gives a seed for
//!   that year's clump. Missed, nothing is taken away; there is simply no
//!   clump that year.
//!
//! Every year in the pond's records only goes up, so a clock put back greets
//! nobody twice.

use super::pond::{Change, Pond};
use super::tet_table::{self, TetZone};
use chrono::{Datelike, Days, NaiveDate};
use serde::Serialize;

/// The solar new year's greeting is offered until this day of January.
pub const GREET_UNTIL: u32 = 7;
/// The old year is rewound on the first pond opening up to this day of January.
#[allow(dead_code)] // read by the pond window (M2-15)
pub const REWIND_UNTIL: u32 = 31;
/// The festival runs to the full moon: the first day plus this many.
pub const TET_DAYS_AFTER: u64 = 14;

/// What the corner pond shows for the lunar new year.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Festive {
    pub blossom: bool,
    pub envelope: bool,
}

/// A greeting waiting for a natural gap.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Greeting {
    /// `newyear.greet`, for this year.
    NewYear(i32),
    /// `tet.greet`, for the lunar year beginning in this year.
    Tet(i32),
}

impl Greeting {
    pub fn key(&self) -> &'static str {
        match self {
            Greeting::NewYear(_) => "newyear.greet",
            Greeting::Tet(_) => "tet.greet",
        }
    }

    /// What is recorded once it has been said.
    pub fn said(&self) -> Change {
        match *self {
            Greeting::NewYear(year) => Change::NewYearGreeted { year },
            Greeting::Tet(year) => Change::TetGreeted { year },
        }
    }
}

/// Where the day stands.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Today {
    /// Bookkeeping to record now: greetings that lapsed, an envelope that
    /// became due or ran out.
    pub changes: Vec<Change>,
    pub festive: Festive,
    /// The greeting to offer at the next natural gap, if any.
    pub greeting: Option<Greeting>,
}

/// The festival of the lunar year beginning in `year`: its first day's eve to
/// the full moon.
pub fn tet_window(year: i32, zone: TetZone) -> Option<(NaiveDate, NaiveDate)> {
    let first = tet_table::first_day(year, zone)?;
    Some((first - Days::new(1), first + Days::new(TET_DAYS_AFTER)))
}

/// The lunar year whose festival `today` is in, if any.
pub fn tet_year(today: NaiveDate, zone: Option<TetZone>) -> Option<i32> {
    let zone = zone?;
    let (from, to) = tet_window(today.year(), zone)?;
    (from <= today && today <= to).then_some(today.year())
}

/// Where `today` stands. `old_year_breaks`: whether the year before had a
/// break in it (the day book knows; nothing is said about a year without).
pub fn today(p: &Pond, today: NaiveDate, zone: Option<TetZone>, old_year_breaks: bool) -> Today {
    let mut out = Today::default();
    let year = today.year();
    let january = today.month() == 1;

    if p.new_year.greeted < year {
        let in_time = january && today.day() <= GREET_UNTIL;
        if in_time && old_year_breaks && today >= p.born {
            out.greeting = Some(Greeting::NewYear(year));
        } else if !in_time || !old_year_breaks {
            // Too late, or nothing to look back on: not made up for.
            out.changes.push(Change::NewYearGreeted { year });
        }
    }

    match tet_year(today, zone) {
        Some(lunar) => {
            let given = p.tet.given >= lunar;
            out.festive = Festive {
                blossom: true,
                envelope: !given,
            };
            if !given && p.pending_tet != Some(lunar) {
                out.changes.push(Change::PendingTet { year: Some(lunar) });
            }
            if p.tet.greeted < lunar && out.greeting.is_none() {
                out.greeting = Some(Greeting::Tet(lunar));
            }
        }
        None => {
            // Past the full moon, or switched off: the envelope is put away.
            // Switched off *during* the festival keeps it pending, so switching
            // back on before the full moon still gives it.
            let still_on = p
                .pending_tet
                .zip(zone)
                .and_then(|(y, z)| tet_window(y, z))
                .is_some_and(|(_, to)| today <= to);
            if p.pending_tet.is_some() && !still_on && zone.is_some() {
                out.changes.push(Change::PendingTet { year: None });
            }
        }
    }
    out
}

/// What opening the big pond plays, in order, before anything else.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // read by the pond window (M2-15)
pub struct Opening {
    /// Rewind the old year, from its first day (or the pond's) to today.
    pub rewind: Option<(NaiveDate, NaiveDate)>,
    /// The old year recedes to the middle band.
    pub recede: Option<i32>,
    /// The heron's round, with the years it has been coming.
    pub heron_back: Option<u32>,
    /// The red envelope to open: the lunar year of its seed.
    pub envelope: Option<i32>,
    /// A month's seeds waiting to be sown.
    pub sow: Option<String>,
}

/// `zone`: the envelope is only opened while the festival is on here; one
/// pending from before Tết was switched off waits for it to be switched back on.
#[allow(dead_code)] // read by the pond window (M2-15)
pub fn opening(
    p: &Pond,
    today: NaiveDate,
    zone: Option<TetZone>,
    old_year_breaks: bool,
) -> Opening {
    let year = today.year();
    let old = year - 1;
    let old_start = NaiveDate::from_ymd_opt(old, 1, 1)
        .unwrap_or(p.born)
        .max(p.born);
    let rewind = (today.month() == 1
        && today.day() <= REWIND_UNTIL
        && p.new_year.rewound < old
        && old_year_breaks
        && p.born.year() <= old)
        .then_some((old_start, today));
    let recede =
        (p.new_year.receded < old && p.clumps.iter().any(|c| c.year() == old)).then_some(old);
    Opening {
        rewind,
        recede,
        heron_back: p.heron_back_due(today),
        envelope: p.pending_tet.filter(|y| tet_year(today, zone) == Some(*y)),
        sow: p.pending_plant.as_ref().map(|s| s.month.clone()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::care::pond::Change;
    use chrono::NaiveDateTime;

    fn ymd(y: i32, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, d).unwrap()
    }

    fn noon(d: NaiveDate) -> NaiveDateTime {
        d.and_hms_opt(12, 0, 0).unwrap()
    }

    /// A pond born in spring 2026 that has been through some of it.
    fn pond() -> Pond {
        Pond::new(1, ymd(2026, 4, 1))
    }

    fn apply(p: &mut Pond, day: NaiveDate, changes: &[Change]) {
        for c in changes {
            p.apply(noon(day), c);
        }
    }

    /// Runs the days in order the way the care loop would, saying a greeting
    /// the moment it is offered. Returns the days a greeting was said.
    fn live(
        p: &mut Pond,
        days: impl Iterator<Item = NaiveDate>,
        zone: Option<TetZone>,
    ) -> Vec<(NaiveDate, Greeting)> {
        let mut said = Vec::new();
        for d in days {
            let t = today(p, d, zone, true);
            apply(p, d, &t.changes);
            if let Some(g) = t.greeting {
                said.push((d, g));
                apply(p, d, &[g.said()]);
            }
        }
        said
    }

    fn span(from: NaiveDate, to: NaiveDate) -> impl Iterator<Item = NaiveDate> {
        from.iter_days().take_while(move |d| *d <= to)
    }

    #[test]
    fn the_solar_new_year_is_greeted_once_in_the_first_week() {
        let mut p = pond();
        let said = live(&mut p, span(ymd(2026, 12, 30), ymd(2027, 1, 10)), None);
        assert_eq!(said, vec![(ymd(2027, 1, 1), Greeting::NewYear(2027))]);
        // A clock put back to the 2nd greets nobody again.
        assert_eq!(today(&p, ymd(2027, 1, 2), None, true).greeting, None);
    }

    #[test]
    fn a_greeting_missed_by_the_seventh_is_not_made_up() {
        let mut p = pond();
        // Off from 31 December to the 8th.
        let t = today(&p, ymd(2027, 1, 8), None, true);
        assert_eq!(t.greeting, None);
        assert_eq!(t.changes, vec![Change::NewYearGreeted { year: 2027 }]);
        apply(&mut p, ymd(2027, 1, 8), &t.changes);
        assert_eq!(today(&p, ymd(2027, 1, 9), None, true), Today::default());
    }

    #[test]
    fn an_old_year_with_no_break_is_not_greeted_or_rewound() {
        let p = pond();
        let t = today(&p, ymd(2027, 1, 3), None, false);
        assert_eq!(t.greeting, None);
        assert_eq!(opening(&p, ymd(2027, 1, 3), None, false).rewind, None);
    }

    #[test]
    fn the_first_opening_in_january_rewinds_the_old_year_from_the_ponds_first_day() {
        let mut p = pond();
        let o = opening(&p, ymd(2027, 1, 12), None, true);
        assert_eq!(o.rewind, Some((ymd(2026, 4, 1), ymd(2027, 1, 12))));
        apply(&mut p, ymd(2027, 1, 12), &[Change::Rewound { year: 2026 }]);
        assert_eq!(
            opening(&p, ymd(2027, 1, 20), None, true).rewind,
            None,
            "once"
        );
        // February: no rewind, even for somebody who did not open it in January.
        assert_eq!(opening(&pond(), ymd(2027, 2, 1), None, true).rewind, None);
        // A pond born this year has no old year to rewind.
        assert_eq!(
            opening(&Pond::new(1, ymd(2027, 1, 2)), ymd(2027, 1, 5), None, true).rewind,
            None
        );
    }

    #[test]
    fn the_old_year_recedes_once_if_it_has_a_clump() {
        let mut p = pond();
        assert_eq!(
            opening(&p, ymd(2027, 3, 1), None, true).recede,
            None,
            "no clump, nothing to recede"
        );
        p.pending_plant = Some(crate::care::pond::Pending {
            month: "2026-11".into(),
            seeds: 4,
        });
        let c = p.sow(None).unwrap();
        apply(&mut p, ymd(2026, 12, 2), &[c]);
        assert_eq!(opening(&p, ymd(2027, 3, 1), None, true).recede, Some(2026));
        apply(&mut p, ymd(2027, 3, 1), &[Change::Receded { year: 2026 }]);
        assert_eq!(opening(&p, ymd(2027, 3, 2), None, true).recede, None);
    }

    #[test]
    fn tet_runs_from_the_eve_to_the_full_moon_in_each_calendar() {
        // 2030: Vietnam's first day is the 2nd, China's and Korea's the 3rd.
        assert_eq!(
            tet_window(2030, TetZone::Gmt7),
            Some((ymd(2030, 2, 1), ymd(2030, 2, 16)))
        );
        assert_eq!(
            tet_window(2030, TetZone::Gmt8),
            Some((ymd(2030, 2, 2), ymd(2030, 2, 17)))
        );
        assert_eq!(tet_year(ymd(2030, 2, 1), Some(TetZone::Gmt7)), Some(2030));
        assert_eq!(tet_year(ymd(2030, 2, 1), Some(TetZone::Gmt8)), None);
        assert_eq!(tet_year(ymd(2030, 2, 17), Some(TetZone::Gmt7)), None);
        assert_eq!(tet_year(ymd(2030, 2, 17), Some(TetZone::Gmt9)), Some(2030));
        assert_eq!(tet_year(ymd(2030, 2, 5), None), None, "not kept here");
    }

    #[test]
    fn tet_brings_a_branch_an_envelope_and_one_greeting() {
        // 2027 in Vietnam: the first day is 6 February.
        let mut p = pond();
        let zone = Some(TetZone::Gmt7);
        assert_eq!(
            today(&p, ymd(2027, 2, 4), zone, true).festive,
            Festive::default()
        );
        let said = live(&mut p, span(ymd(2027, 2, 4), ymd(2027, 2, 25)), zone);
        assert_eq!(said, vec![(ymd(2027, 2, 5), Greeting::Tet(2027))]);
        // Never opened: past the full moon the envelope is put away, and there
        // is no clump and nothing else for that year.
        assert_eq!(p.pending_tet, None);
        assert_eq!(p.tet.given, 0);
        assert_eq!(today(&p, ymd(2027, 2, 25), zone, true), Today::default());
    }

    #[test]
    fn off_from_the_28th_to_the_9th_still_gets_the_envelope() {
        let mut p = pond();
        let zone = Some(TetZone::Gmt7);
        // 28th of the last lunar month of 2026 is 4 February 2027; the 9th of
        // the first month is 14 February.
        let t = today(&p, ymd(2027, 2, 14), zone, true);
        assert_eq!(
            t.festive,
            Festive {
                blossom: true,
                envelope: true
            }
        );
        assert_eq!(t.greeting, Some(Greeting::Tet(2027)));
        apply(&mut p, ymd(2027, 2, 14), &t.changes);
        assert_eq!(
            opening(&p, ymd(2027, 2, 14), zone, true).envelope,
            Some(2027)
        );
        // Opened: the envelope gives a seed, the clump is sown, the frog no
        // longer holds anything — and the branch stays to the full moon.
        let sow = p.sow_tet(2027, None);
        apply(
            &mut p,
            ymd(2027, 2, 14),
            &[sow, Change::TetGiven { year: 2027 }],
        );
        assert_eq!(p.clumps.iter().filter(|c| c.tet == Some(2027)).count(), 1);
        let after = today(&p, ymd(2027, 2, 15), zone, true);
        assert_eq!(
            after.festive,
            Festive {
                blossom: true,
                envelope: false
            }
        );
        assert!(after.changes.is_empty());
    }

    #[test]
    fn off_through_the_full_moon_leaves_nothing_behind() {
        let p = pond();
        let t = today(&p, ymd(2027, 2, 22), Some(TetZone::Gmt7), true);
        assert_eq!(t.festive, Festive::default());
        assert_eq!(t.greeting, None);
        assert!(t
            .changes
            .iter()
            .all(|c| !matches!(c, Change::PendingTet { .. } | Change::TetGiven { .. })));
        assert_eq!(
            opening(&p, ymd(2027, 2, 22), Some(TetZone::Gmt7), true).envelope,
            None
        );
    }

    #[test]
    fn switching_it_off_mid_festival_keeps_the_envelope_for_later() {
        let mut p = pond();
        let zone = Some(TetZone::Gmt7);
        let t = today(&p, ymd(2027, 2, 7), zone, true);
        apply(&mut p, ymd(2027, 2, 7), &t.changes);
        assert_eq!(p.pending_tet, Some(2027));
        // Off: the branch and envelope go, the pending envelope stays.
        let off = today(&p, ymd(2027, 2, 8), None, true);
        assert_eq!(off.festive, Festive::default());
        assert!(off.changes.is_empty());
        assert_eq!(
            opening(&p, ymd(2027, 2, 8), None, true).envelope,
            None,
            "not opened while off"
        );
        // Back on before the full moon: it is still there.
        assert!(today(&p, ymd(2027, 2, 9), zone, true).festive.envelope);
    }
}
