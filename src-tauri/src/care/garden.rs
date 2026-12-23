//! The pond, run alongside care: what a break grows, what a new day, week or
//! month brings, and the two new years (architecture §10).
//!
//! The machine knows nothing about the pond and stays that way: a reward
//! leaves it as `Cue::Reward`, and the steps it grew ride beside it to the
//! overlay (`Part`). Everything here is decided by the pure rules in `pond`
//! and `festive`; this only feeds them the day and writes down what they say.

use super::days::DayLine;
use super::festive::{self, Festive, Greeting};
use super::machine::{Cue, Kind};
use super::pond::{monday_of, Change, GuestKind, Id, Pond, PondStep, Why, BLOOM};
use super::pond_store::{Found, PondStore};
use super::tet_table::TetZone;
use chrono::{Datelike, NaiveDate, NaiveDateTime};
use serde::Serialize;
use std::path::Path;

/// What a reward carries for the corner pond.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Part {
    pub steps: Vec<PondStep>,
    /// This week's guest, come by for the reward (UX §9: "only just after a
    /// break").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guest: Option<GuestKind>,
}

/// What the corner pond holds (UX §9, "Ao ở góc màn hình"): the plants
/// growing in its three places, the three newest seed pods, and this week's
/// guest. Each carries what its caption says, so the caption never reads the
/// log.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Corner {
    pub plants: Vec<CornerPlant>,
    pub pods: Vec<CornerPod>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guest: Option<CornerGuest>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CornerPlant {
    pub id: Id,
    pub slot: u8,
    pub stage: u8,
    pub born: NaiveDateTime,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bloomed: Option<NaiveDateTime>,
    /// How long the break that opened it was, in minutes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minutes: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CornerPod {
    pub id: Id,
    pub at: NaiveDateTime,
    pub seeds: u8,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CornerGuest {
    pub kind: GuestKind,
    pub week: NaiveDate,
    pub why: Why,
}

/// The corner shows this many pods; the fourth goes to the pouch (UX §9).
pub const CORNER_PODS: usize = 3;

pub struct Garden {
    pub store: PondStore,
    zone: Option<TetZone>,
    /// The day the daily roll last ran for.
    rolled: Option<NaiveDate>,
    /// Whether last year had a break: read from the day book once a day.
    old_year_breaks: bool,
    /// The greeting offered to the machine, and the day: offered once a day
    /// at most, so one the overlay never showed is offered again tomorrow.
    offered: Option<(Greeting, NaiveDate)>,
    festive: Festive,
}

/// The year a clump belongs to: its month's, or its lunar new year's.
pub fn clump_year(c: &super::pond::Clump) -> Option<i32> {
    c.month
        .as_deref()
        .and_then(|m| m.get(..4)?.parse().ok())
        .or(c.tet)
}

/// A spot asked for by a click, kept inside its band.
fn clamp_unit((x, y): (f32, f32)) -> (f32, f32) {
    let f = |v: f32| {
        if v.is_finite() {
            v.clamp(0.0, 1.0)
        } else {
            0.5
        }
    };
    (f(x), f(y))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Done {
    Rewound,
    Receded,
    HeronBack,
}

/// `pond_snapshot`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub pond: Pond,
    pub today: NaiveDate,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rewind: Option<Rewind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recede: Option<i32>,
    /// Years since the pond began, on the day the heron comes back.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heron_back: Option<u32>,
    pub new_guests: Vec<Id>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rewind {
    pub year: i32,
    pub from: NaiveDate,
    pub to: NaiveDate,
}

/// One stop on the rewind bar: the pond at the end of the week starting `at`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub at: NaiveDate,
    pub pond: Pond,
}

impl Garden {
    /// Opens the pond. A pond made just now gets the first day's bud, a stage
    /// ahead, so the first flower opens within the first two breaks.
    ///
    /// `at` is the wall clock, and the bud is written down at it: its caption
    /// says when it came up, and "at midnight" for a bud planted after lunch
    /// is a caption that lies.
    pub fn open(dir: &Path, today: NaiveDate, at: NaiveDateTime, seed: u32) -> Self {
        let (mut store, found) = PondStore::open(dir, today, seed);
        if found == Found::New {
            if let Some(bud) = store.pond.first_bud() {
                store.record(at, vec![bud]);
            }
        }
        Self {
            store,
            zone: None,
            rolled: None,
            old_year_breaks: false,
            offered: None,
            festive: Festive::default(),
        }
    }

    pub fn set_zone(&mut self, zone: Option<TetZone>) {
        self.zone = zone;
    }

    /// Grows the pond for each reward among `cues`, in order; the parts line
    /// up with the cues (None for anything not a reward).
    pub fn on_cues(&mut self, cues: &[Cue], wall: NaiveDateTime) -> Vec<Option<Part>> {
        cues.iter()
            .map(|cue| {
                let Cue::Reward { kind, minutes } = cue else {
                    return None;
                };
                let prompted = *kind == Kind::Prompted;
                let changes = self.store.pond.on_break(wall, prompted, *minutes);
                let changes = self.store.record(wall, changes);
                Some(Part {
                    steps: changes.iter().filter_map(Change::step).collect(),
                    guest: self.visitor(wall.date()),
                })
            })
            .collect()
    }

    /// The newest guest earned last week or this one: who comes by.
    fn visitor(&self, today: NaiveDate) -> Option<GuestKind> {
        self.guest_of(today).map(|g| g.kind)
    }

    fn guest_of(&self, today: NaiveDate) -> Option<&super::pond::Guest> {
        let since = monday_of(today) - chrono::Days::new(7);
        self.store
            .pond
            .guests
            .iter()
            .filter(|g| g.week >= since)
            .max_by_key(|g| (g.born, g.id))
    }

    /// The corner as it stands. Reads the log once, for the length of the
    /// break that opened each flower: `pond.json` keeps when, not how long.
    pub fn corner(&self, today: NaiveDate) -> Corner {
        let pond = &self.store.pond;
        let mut opened = std::collections::HashMap::new();
        let mut last_break = None;
        for (_, c) in self.store.history() {
            match c {
                Change::Break { minutes, .. } => last_break = Some(minutes),
                Change::Grow { plant, to } if to >= BLOOM => {
                    if let Some(m) = last_break {
                        opened.insert(plant, m);
                    }
                }
                _ => {}
            }
        }
        let plants = pond
            .plants
            .iter()
            .map(|p| CornerPlant {
                id: p.id,
                slot: p.slot,
                stage: p.stage,
                born: p.born,
                bloomed: p.log.iter().find(|(_, s)| *s >= BLOOM).map(|(t, _)| *t),
                minutes: (p.stage >= BLOOM)
                    .then(|| opened.get(&p.id).copied())
                    .flatten(),
            })
            .collect();
        let mut pods: Vec<CornerPod> = pond
            .pods
            .iter()
            .map(|p| CornerPod {
                id: p.id,
                at: p.at,
                seeds: p.seeds,
            })
            .collect();
        pods.sort_by_key(|p| std::cmp::Reverse((p.at, p.id)));
        pods.truncate(CORNER_PODS);
        Corner {
            plants,
            pods,
            guest: self.guest_of(today).map(|g| CornerGuest {
                kind: g.kind,
                week: g.week,
                why: g.why.clone(),
            }),
        }
    }

    /// Once a work day (and whenever the zone changes): new weeks and months,
    /// and where the festivals stand. `days` is read only when it is needed.
    /// Returns the festive state if it changed, and a greeting to offer.
    pub fn daily(
        &mut self,
        wall: NaiveDateTime,
        today: NaiveDate,
        days: impl FnOnce() -> Vec<DayLine>,
    ) -> (Option<Festive>, Option<Greeting>) {
        if self.rolled != Some(today) {
            let book = days();
            let last_year = today.year() - 1;
            self.old_year_breaks = book
                .iter()
                .any(|d| d.day.year() == last_year && d.breaks > 0)
                || self
                    .store
                    .pond
                    .pods
                    .iter()
                    .any(|p| p.at.year() == last_year)
                || self
                    .store
                    .pond
                    .plants
                    .iter()
                    .any(|p| p.log.iter().any(|(t, _)| t.year() == last_year));
            let mut changes = self.store.pond.new_month(today);
            let mut ahead = self.store.pond.clone();
            for c in &changes {
                ahead.apply(wall, c);
            }
            changes.extend(ahead.new_weeks(today, &book));
            self.store.record(wall, changes);
            self.rolled = Some(today);
        }
        let now = festive::today(&self.store.pond, today, self.zone, self.old_year_breaks);
        self.store.record(wall, now.changes);
        let changed = (now.festive != self.festive).then_some(now.festive);
        self.festive = now.festive;
        let offer = now
            .greeting
            .filter(|g| self.offered.is_none_or(|(o, day)| o != *g || day != today));
        if let Some(g) = offer {
            self.offered = Some((g, today));
        }
        (changed, offer)
    }

    /// What the big pond opens with (architecture §10, "Sự kiện và lệnh"): the
    /// pond as it is, and the jobs waiting for it in the order the queue plays
    /// them — the year's rewind, the old year receding, the heron, the month's
    /// seeds, the envelope, the new guests.
    pub fn snapshot(&self, today: NaiveDate) -> Snapshot {
        let pond = &self.store.pond;
        let year = today.year();
        let last = year - 1;
        let rewind = (today.month() == 1 && pond.new_year.rewound < last && self.old_year_breaks)
            .then(|| Rewind {
                year: last,
                from: pond
                    .born
                    .max(NaiveDate::from_ymd_opt(last, 1, 1).unwrap_or(pond.born)),
                to: today,
            });
        let recede = (pond.new_year.receded < last
            && pond.clumps.iter().any(|c| clump_year(c) == Some(last)))
        .then_some(last);
        Snapshot {
            pond: pond.clone(),
            today,
            rewind,
            recede,
            heron_back: pond.heron_back_due(today),
            new_guests: pond
                .guests
                .iter()
                .filter(|g| !g.seen)
                .map(|g| g.id)
                .collect(),
        }
    }

    /// The pond's log, as the rewind bar plays it: the pond at the end of every
    /// week it has lived, and as it is now. A week is the grain because the
    /// bar is dragged, not read, and a week of a pond is at most a handful of
    /// steps of three plants.
    pub fn history(&self) -> Vec<Frame> {
        let log = self.store.history();
        let mut frames: Vec<Frame> = Vec::new();
        let mut it = log.iter();
        let Some(mut pond) = it
            .next()
            .and_then(|first| Pond::replay(std::iter::once(first)))
        else {
            return frames;
        };
        let mut week = log.first().map(|(t, _)| monday_of(t.date()));
        for (t, c) in it {
            let this = monday_of(t.date());
            if week.is_some_and(|w| this > w) {
                frames.push(Frame {
                    at: week.unwrap_or(this),
                    pond: pond.clone(),
                });
                week = Some(this);
            }
            pond.apply(*t, c);
        }
        frames.push(Frame {
            at: week.unwrap_or(pond.born),
            pond: self.store.pond.clone(),
        });
        frames
    }

    /// The big pond's answers. Each is a change written down like any other, so
    /// the rewind bar shows it and a replay arrives at the same pond.
    pub fn plant(&mut self, at: Option<(f32, f32)>, wall: NaiveDateTime) -> bool {
        match self.store.pond.sow(at.map(clamp_unit)) {
            Some(c) => {
                self.store.record(wall, vec![c]);
                true
            }
            None => false,
        }
    }

    pub fn plant_tet(&mut self, at: Option<(f32, f32)>, wall: NaiveDateTime) -> bool {
        let Some(year) = self.store.pond.pending_tet else {
            return false;
        };
        let sow = self.store.pond.sow_tet(year, at.map(clamp_unit));
        self.store.record(
            wall,
            vec![
                sow,
                Change::TetGiven { year },
                Change::PendingTet { year: None },
            ],
        );
        true
    }

    pub fn seen(&mut self, guests: Vec<Id>, wall: NaiveDateTime) {
        let fresh: Vec<Id> = guests
            .into_iter()
            .filter(|id| {
                self.store
                    .pond
                    .guests
                    .iter()
                    .any(|g| g.id == *id && !g.seen)
            })
            .collect();
        if !fresh.is_empty() {
            self.store
                .record(wall, vec![Change::Seen { guests: fresh }]);
        }
    }

    /// The rewind, the recession and the heron's lap, each done for `year`.
    /// Only ever forward: a year done once is not done again.
    pub fn done(&mut self, what: Done, year: i32, wall: NaiveDateTime) {
        let pond = &self.store.pond;
        let change = match what {
            Done::Rewound if pond.new_year.rewound < year => Change::Rewound { year },
            Done::Receded if pond.new_year.receded < year => Change::Receded { year },
            Done::HeronBack if pond.heron_back < year => Change::HeronBack { year },
            _ => return,
        };
        self.store.record(wall, vec![change]);
    }

    /// The overlay showed a line: if it was the greeting, it has been said.
    pub fn said(&mut self, key: &str, wall: NaiveDateTime) {
        if let Some((g, _)) = self.offered.filter(|(g, _)| g.key() == key) {
            self.store.record(wall, vec![g.said()]);
            self.offered = None;
        }
    }

    /// Forget the zone's festive state, so the next `daily` sends it again
    /// (the overlay reloaded, or the setting changed).
    pub fn resend(&mut self) {
        self.festive = Festive {
            blossom: !self.festive.blossom,
            envelope: !self.festive.envelope,
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::care::pond::{BankKind, Pond};
    use std::collections::BTreeMap;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn scratch() -> PathBuf {
        static N: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "nib-garden-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn line(day: NaiveDate, breaks: u32, unprompted: u32) -> DayLine {
        DayLine {
            v: 1,
            day,
            first: None,
            last: None,
            active: 300,
            longest: 60,
            breaks,
            unprompted,
            nudges: 0,
            snoozes: 0,
            long_break: 12,
            late_breaks: 0,
            quiet: BTreeMap::new(),
            play: 0,
            hours: (1 << 10) | (1 << 15),
        }
    }

    fn reward(kind: Kind) -> Cue {
        Cue::Reward { kind, minutes: 6 }
    }

    /// Days go by the way the care loop sees them: the daily roll each
    /// morning, some breaks, the day closed into the book, a greeting said as
    /// soon as it is offered.
    struct Life {
        g: Garden,
        book: Vec<DayLine>,
        festive: Vec<(NaiveDate, Festive)>,
        greetings: Vec<(NaiveDate, Greeting)>,
        steps: usize,
    }

    impl Life {
        fn new(dir: &Path, born: NaiveDate, zone: Option<TetZone>) -> Self {
            let mut g = Garden::open(dir, born, born.and_hms_opt(0, 0, 0).unwrap(), 77);
            g.set_zone(zone);
            Self {
                g,
                book: Vec::new(),
                festive: Vec::new(),
                greetings: Vec::new(),
                steps: 0,
            }
        }

        fn day(&mut self, day: NaiveDate, breaks: u32) {
            let morning = day.and_hms_opt(8, 0, 0).unwrap();
            let book = self.book.clone();
            let (f, greet) = self.g.daily(morning, day, || book);
            if let Some(f) = f {
                self.festive.push((day, f));
            }
            if let Some(gr) = greet {
                self.greetings.push((day, gr));
                self.g.said(gr.key(), morning);
            }
            for i in 0..breaks {
                let t = day.and_hms_opt(9 + i, 30, 0).unwrap();
                let kind = if i % 3 == 0 {
                    Kind::Unprompted
                } else {
                    Kind::Prompted
                };
                let parts = self.g.on_cues(&[reward(kind)], t);
                let part = parts[0].as_ref().unwrap();
                assert_eq!(
                    part.steps.len(),
                    if kind == Kind::Unprompted { 2 } else { 1 }
                );
                self.steps += part.steps.len();
            }
            if breaks > 0 {
                self.book.push(line(day, breaks, breaks.div_ceil(3)));
            }
        }

        fn weekdays(&mut self, from: NaiveDate, to: NaiveDate, breaks: u32) {
            for d in from.iter_days().take_while(|d| *d <= to) {
                let b = if d.weekday().num_days_from_monday() < 5 {
                    breaks
                } else {
                    0
                };
                self.day(d, b);
            }
        }
    }

    #[test]
    fn the_big_pond_sows_the_month_and_its_rewind_bar_has_every_week() {
        let dir = scratch();
        let mut life = Life::new(&dir, ymd(2027, 3, 1), None);
        life.weekdays(ymd(2027, 3, 1), ymd(2027, 4, 20), 4);
        // April opened March's pouch: its seeds wait to be sown.
        let snap = life.g.snapshot(ymd(2027, 4, 20));
        let pending = snap.pond.pending_plant.clone().expect("March's seeds");
        assert_eq!(pending.month, "2027-03");
        assert!(snap.rewind.is_none() && snap.recede.is_none());
        let wall = ymd(2027, 4, 20).and_hms_opt(18, 0, 0).unwrap();
        // A click outside the band is kept inside it.
        assert!(life.g.plant(Some((1.7, f32::NAN)), wall));
        assert!(!life.g.plant(None, wall), "nothing left to sow");
        let clump = life.g.snapshot(ymd(2027, 4, 20)).pond.clumps[0].clone();
        assert_eq!(clump.month.as_deref(), Some("2027-03"));
        assert_eq!((clump.x, clump.y), (1.0, 0.5));
        assert_eq!(clump_year(&clump), Some(2027));

        let frames = life.g.history();
        // Monday 1 March to the week of 19 April: eight weeks.
        assert_eq!(frames.len(), 8);
        assert!(frames.windows(2).all(|w| w[0].at < w[1].at));
        assert_eq!(frames.last().unwrap().pond, life.g.store.pond);
        // It only ever grows: the first week has fewer breaks than the last.
        assert!(frames[0].pond.breaks < frames[7].pond.breaks);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_new_year_rewinds_once_and_recedes_once() {
        let dir = scratch();
        let mut life = Life::new(&dir, ymd(2027, 3, 1), None);
        life.weekdays(ymd(2027, 3, 1), ymd(2027, 4, 9), 3);
        let wall = ymd(2027, 4, 9).and_hms_opt(18, 0, 0).unwrap();
        assert!(life.g.plant(None, wall));
        life.weekdays(ymd(2028, 1, 3), ymd(2028, 1, 4), 1);
        let snap = life.g.snapshot(ymd(2028, 1, 4));
        let rewind = snap.rewind.expect("January, and last year had breaks");
        assert_eq!(
            (rewind.year, rewind.from, rewind.to),
            (2027, ymd(2027, 3, 1), ymd(2028, 1, 4))
        );
        assert_eq!(snap.recede, Some(2027));
        let jan = ymd(2028, 1, 4).and_hms_opt(19, 0, 0).unwrap();
        life.g.done(Done::Rewound, 2027, jan);
        life.g.done(Done::Receded, 2027, jan);
        life.g.done(Done::Rewound, 2026, jan);
        let snap = life.g.snapshot(ymd(2028, 1, 4));
        assert!(snap.rewind.is_none() && snap.recede.is_none());
        assert_eq!(snap.pond.new_year.rewound, 2027, "never backwards");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_envelope_sows_a_tet_clump_once() {
        let dir = scratch();
        let mut life = Life::new(&dir, ymd(2027, 1, 25), Some(TetZone::Gmt7));
        life.weekdays(ymd(2027, 1, 25), ymd(2027, 2, 9), 2);
        assert_eq!(life.g.store.pond.pending_tet, Some(2027));
        let wall = ymd(2027, 2, 9).and_hms_opt(20, 0, 0).unwrap();
        assert!(life.g.plant_tet(Some((0.3, 0.6)), wall));
        assert!(!life.g.plant_tet(None, wall));
        let pond = &life.g.store.pond;
        assert_eq!(pond.tet.given, 2027);
        assert_eq!(pond.pending_tet, None);
        assert_eq!(
            pond.clumps.iter().filter(|c| c.tet == Some(2027)).count(),
            1
        );
        // The next morning the frog puts the envelope down; the branch stays.
        life.day(ymd(2027, 2, 10), 0);
        assert_eq!(
            life.festive.last().unwrap().1,
            Festive {
                blossom: true,
                envelope: false
            }
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_new_guest_is_introduced_once() {
        let dir = scratch();
        let mut life = Life::new(&dir, ymd(2027, 3, 1), None);
        life.weekdays(ymd(2027, 3, 1), ymd(2027, 3, 16), 4);
        let fresh = life.g.snapshot(ymd(2027, 3, 16)).new_guests;
        assert!(!fresh.is_empty(), "two weeks of breaks bring a guest");
        let wall = ymd(2027, 3, 16).and_hms_opt(20, 0, 0).unwrap();
        life.g.seen(fresh.clone(), wall);
        assert!(life.g.snapshot(ymd(2027, 3, 16)).new_guests.is_empty());
        let lines = life.g.store.history().len();
        life.g.seen(fresh, wall);
        assert_eq!(
            life.g.store.history().len(),
            lines,
            "seen twice writes nothing"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Not a check: grows a pond `NIBBIT_SAMPLE_YEARS` years old (2 unless
    /// set), ending on 31 December, into `NIBBIT_SAMPLE_OUT`, every month's
    /// seeds sown as they come — for looking at the big pond in the app and
    /// for its performance check (plan M2-22).
    /// `cargo test sample_pond -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn sample_pond() {
        let Ok(out) = std::env::var("NIBBIT_SAMPLE_OUT") else {
            return;
        };
        let years: i32 = std::env::var("NIBBIT_SAMPLE_YEARS")
            .ok()
            .and_then(|y| y.parse().ok())
            .unwrap_or(2);
        let dir = PathBuf::from(out);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let first = ymd(2027 - years + 1, 1, 4);
        let mut life = Life::new(&dir, first, Some(TetZone::Gmt7));
        let mut spot = 0.13_f32;
        for d in first.iter_days().take_while(|d| *d <= ymd(2027, 12, 31)) {
            let b = if d.weekday().num_days_from_monday() < 5 {
                3
            } else {
                0
            };
            life.day(d, b);
            let wall = d.and_hms_opt(19, 0, 0).unwrap();
            spot = (spot * 7.31 + 0.37).fract();
            if life.g.store.pond.pending_plant.is_some() {
                life.g.plant(Some((spot, (spot * 3.7).fract())), wall);
            }
            if life.g.store.pond.pending_tet.is_some() {
                life.g.plant_tet(Some(((spot * 5.3).fract(), 0.4)), wall);
            }
        }
        let pond = &life.g.store.pond;
        println!(
            "{} years: {} clumps, {} bank, {} guests, {} breaks",
            years,
            pond.clumps.len(),
            pond.bank.len(),
            pond.guests.len(),
            pond.breaks
        );
    }

    #[test]
    fn the_first_bud_came_up_when_the_pond_was_made() {
        let dir = scratch();
        let day = ymd(2027, 3, 10);
        let g = Garden::open(&dir, day, day.and_hms_opt(14, 40, 0).unwrap(), 5);
        let corner = g.corner(day);
        assert_eq!(corner.plants.len(), 1);
        assert_eq!(corner.plants[0].born, day.and_hms_opt(14, 40, 0).unwrap());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn ymd(y: i32, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, d).unwrap()
    }

    #[test]
    fn the_corner_tells_each_flower_its_break() {
        let dir = scratch();
        let born = ymd(2027, 3, 1);
        let mut g = Garden::open(&dir, born, born.and_hms_opt(0, 0, 0).unwrap(), 77);
        // The first day's bud, at stage 2: two prompted breaks open it.
        for (h, minutes) in [(9, 4), (11, 7)] {
            let t = born.and_hms_opt(h, 0, 0).unwrap();
            g.on_cues(
                &[Cue::Reward {
                    kind: Kind::Prompted,
                    minutes,
                }],
                t,
            );
        }
        let c = g.corner(born);
        let open: Vec<_> = c.plants.iter().filter(|p| p.stage >= BLOOM).collect();
        assert_eq!(open.len(), 1, "{c:?}");
        assert_eq!(
            open[0].minutes,
            Some(7),
            "the break that opened it, not the one before"
        );
        assert_eq!(open[0].bloomed, Some(born.and_hms_opt(11, 0, 0).unwrap()));
        assert!(c
            .plants
            .iter()
            .filter(|p| p.stage < BLOOM)
            .all(|p| p.minutes.is_none()));
        // A season of breaks: still three places and three pods at most,
        // newest first.
        let mut life = Life::new(&scratch(), born, None);
        life.weekdays(born, ymd(2027, 3, 26), 5);
        let c = life.g.corner(ymd(2027, 3, 26));
        assert!(c.plants.len() <= 3);
        assert_eq!(c.pods.len(), CORNER_PODS);
        assert!(c.pods.windows(2).all(|w| w[0].at >= w[1].at));
        assert!(c.guest.is_some(), "a guest came this week or last");
        let json = serde_json::to_value(&c).unwrap();
        assert!(json["plants"][0].get("slot").is_some());
        assert!(json["pods"][0].get("seeds").is_some());
    }

    #[test]
    fn a_hundred_breaks() {
        let dir = scratch();
        let mut life = Life::new(&dir, ymd(2027, 3, 1), None);
        assert_eq!(life.g.store.pond.plants.len(), 1, "the first day's bud");
        assert_eq!(life.g.store.pond.plants[0].stage, 2);
        // Five breaks a weekday: the hundredth on the 20th weekday.
        life.weekdays(ymd(2027, 3, 1), ymd(2027, 3, 26), 5);
        let p = &life.g.store.pond;
        assert_eq!(p.breaks, 100);
        assert_eq!(
            p.guests
                .iter()
                .filter(|g| g.kind == GuestKind::Turtle)
                .count(),
            1
        );
        assert!(
            p.guests
                .iter()
                .filter(|g| g.kind != GuestKind::Turtle)
                .count()
                >= 3,
            "a guest a week"
        );
        assert!(p.pods.len() >= 10, "flowers went round: {}", p.pods.len());
        assert!(p.plants.len() <= 3);
        // Two of each day's five were taken unprompted: two steps each.
        assert_eq!(life.steps, 100 + 20 * 2);
        // The day after the turtle, a reward brings a guest along.
        let parts = life.g.on_cues(
            &[reward(Kind::Prompted)],
            ymd(2027, 3, 29).and_hms_opt(10, 0, 0).unwrap(),
        );
        assert!(parts[0].as_ref().unwrap().guest.is_some());
        // Everything is in the log: a replay is the pond.
        let log = super::super::pond_store::read_log(&dir);
        assert_eq!(Pond::replay(&log).as_ref(), Some(&life.g.store.pond));
        // And reopening is the same pond, with no second bud.
        let again = Garden::open(
            &dir,
            ymd(2027, 4, 1),
            ymd(2027, 4, 1).and_hms_opt(0, 0, 0).unwrap(),
            1,
        );
        assert_eq!(again.store.pond, life.g.store.pond);
    }

    #[test]
    fn the_second_year() {
        let dir = scratch();
        let born = ymd(2027, 1, 4);
        let mut life = Life::new(&dir, born, Some(TetZone::Gmt7));
        // A break every weekday for two years and a bit.
        life.weekdays(born, ymd(2029, 1, 10), 1);
        let p = &life.g.store.pond;
        // Every month had a break: twelve things on the bank, then each grown.
        assert_eq!(p.bank.len(), 12);
        let reeds = p.bank.iter().find(|b| b.kind == BankKind::Reeds).unwrap();
        // Twenty-four months: twelve added, then each grown once in turn.
        assert!(p.bank.iter().all(|b| b.grown.len() == 1), "{:?}", p.bank);
        assert_eq!(reeds.month, "2027-01");
        assert_eq!(reeds.grown, vec!["2028-01".to_string()]);
        // The heron came at the first birthday and flies back on the second.
        assert!(p.guests.iter().any(|g| g.kind == GuestKind::Heron));
        assert_eq!(p.heron_back_due(ymd(2029, 1, 4)), Some(2));
        // The new year was greeted once a year, in its first week; Tết once
        // a lunar year, and never in 2027 before the pond had a new year.
        let ny: Vec<_> = life
            .greetings
            .iter()
            .filter(|(_, g)| matches!(g, Greeting::NewYear(_)))
            .collect();
        assert_eq!(ny.len(), 2, "{:?}", life.greetings);
        assert!(ny.iter().all(|(d, _)| d.month() == 1 && d.day() <= 7));
        let tet: Vec<_> = life
            .greetings
            .iter()
            .filter(|(_, g)| matches!(g, Greeting::Tet(_)))
            .collect();
        assert_eq!(
            tet.iter().map(|(_, g)| *g).collect::<Vec<_>>(),
            vec![Greeting::Tet(2027), Greeting::Tet(2028)]
        );
        // The envelope was held from the eve and put away after the full
        // moon, since nobody opened the pond; no Tết clump.
        assert_eq!(
            life.festive[0],
            (
                ymd(2027, 2, 5),
                Festive {
                    blossom: true,
                    envelope: true
                }
            )
        );
        assert!(life
            .festive
            .contains(&(ymd(2027, 2, 21), Festive::default())));
        assert!(p.clumps.iter().all(|c| c.tet.is_none()));
        assert_eq!(p.pending_tet, None);
        // Months unsown were sown by the frog: one clump a month, none twice.
        let mut months: Vec<&str> = p.clumps.iter().filter_map(|c| c.month.as_deref()).collect();
        let n = months.len();
        months.dedup();
        assert_eq!(months.len(), n);
        assert!(n >= 22, "{n}");
        assert_eq!(
            Pond::replay(&super::super::pond_store::read_log(&dir)).as_ref(),
            Some(p)
        );
    }

    #[test]
    fn a_greeting_never_shown_is_offered_again_the_next_day_only() {
        let dir = scratch();
        let mut g = Garden::open(
            &dir,
            ymd(2026, 11, 2),
            ymd(2026, 11, 2).and_hms_opt(0, 0, 0).unwrap(),
            3,
        );
        g.on_cues(
            &[reward(Kind::Prompted)],
            ymd(2026, 11, 2).and_hms_opt(10, 0, 0).unwrap(),
        );
        let book = vec![line(ymd(2026, 11, 2), 1, 0)];
        let at = |d| ymd(2027, 1, d).and_hms_opt(9, 0, 0).unwrap();
        let (_, first) = g.daily(at(2), ymd(2027, 1, 2), || book.clone());
        assert_eq!(first, Some(Greeting::NewYear(2027)));
        // Not said (the overlay was hidden): not offered again the same day…
        assert_eq!(g.daily(at(2), ymd(2027, 1, 2), || book.clone()).1, None);
        // …but the next.
        assert_eq!(
            g.daily(at(3), ymd(2027, 1, 3), || book.clone()).1,
            Some(Greeting::NewYear(2027))
        );
        g.said("newyear.greet", at(3));
        assert_eq!(g.daily(at(4), ymd(2027, 1, 4), || book.clone()).1, None);
        assert_eq!(g.store.pond.new_year.greeted, 2027);
    }
}
