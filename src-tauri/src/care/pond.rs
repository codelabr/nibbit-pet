//! The pond's rules (architecture §10, UX §9). Pure: no clock, no files.
//!
//! The pond grows from breaks and nothing else. There is no function here that
//! takes "time passing": no tick ever moves a plant, so a pond that does not
//! wither and a flower that stays open all week are true by construction, not
//! by a check somewhere.
//!
//! Every change is a [`Change`], and the state only ever moves by applying
//! one. The rules *decide* changes; `apply` *does* them. That split is what
//! makes `pond.jsonl` worth keeping: replaying its changes from `Born` gives
//! exactly `pond.json` back, and the rewind bar can stop anywhere in between.
//!
//! The dice are a small PCG seeded from the pond's own seed and the number of
//! the break being rolled for, so the same run of breaks always grows the same
//! pond — which is what makes it testable, and what makes the rewind bar show
//! the pond that was actually seen.

use super::days::DayLine;
use chrono::{Datelike, Days, Months, NaiveDate, NaiveDateTime};
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;

pub type Id = u32;

/// Plants growing at once round the home leaf: left, behind, right.
pub const SLOTS: usize = 3;
/// A plant's stages: bud, full bud, half open, in bloom.
pub const BLOOM: u8 = 4;
/// What a dried seed pod sheds.
pub const SEEDS: (u8, u8) = (1, 3);

// The weekly guests' thresholds, side by side so they can be tuned together.
/// Dragonfly: breaks taken without being asked, in the week.
pub const DRAGONFLY_UNPROMPTED: u32 = 3;
/// Butterfly: one break at least this long, in minutes.
pub const BUTTERFLY_MINUTES: u32 = 15;
/// Fish: days with a break.
pub const FISH_DAYS: u32 = 4;
/// Firefly: days with a break at or after 16:00.
pub const FIREFLY_DAYS: u32 = 2;
/// Rare guests by the count of breaks.
pub const TURTLE_AT: u32 = 100;
pub const KINGFISHER_AT: u32 = 500;
/// The bank's things, each grows to this many stages and then holds.
pub const BANK_STAGES: usize = 3;

/// The bank, one new thing for each month with a break, in this order.
pub const BANK: [BankKind; 12] = [
    BankKind::Reeds,
    BankKind::Stone,
    BankKind::Willow,
    BankKind::Cattail,
    BankKind::Bridge,
    BankKind::Pebbles,
    BankKind::Duckweed,
    BankKind::WaterLily,
    BankKind::Fern,
    BankKind::Driftwood,
    BankKind::SteppingStones,
    BankKind::Bamboo,
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BankKind {
    Reeds,
    Stone,
    Willow,
    Cattail,
    Bridge,
    Pebbles,
    Duckweed,
    WaterLily,
    Fern,
    Driftwood,
    SteppingStones,
    Bamboo,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GuestKind {
    Dragonfly,
    Butterfly,
    Fish,
    Snail,
    Firefly,
    Tadpole,
    Turtle,
    Kingfisher,
    Heron,
}

/// The numbers a guest's caption needs, so the caption never reads the day
/// book again.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Why {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub count: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub minutes: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub days: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plant {
    pub id: Id,
    pub slot: u8,
    pub stage: u8,
    pub born: NaiveDateTime,
    /// When it reached each stage: the rewind bar draws from this.
    pub log: Vec<(NaiveDateTime, u8)>,
}

impl Plant {
    fn bloomed(&self) -> Option<NaiveDateTime> {
        self.log.iter().find(|(_, s)| *s >= BLOOM).map(|(t, _)| *t)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pod {
    pub id: Id,
    /// Picked.
    pub at: NaiveDateTime,
    pub bloomed: Option<NaiveDateTime>,
    pub seeds: u8,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pouch {
    /// "2026-12".
    pub month: String,
    pub seeds: u32,
    /// Breaks taken this month: a month with one adds to the bank.
    #[serde(default)]
    pub breaks: u32,
}

/// Seeds waiting to be sown: a month's, or a lunar new year's.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pending {
    pub month: String,
    pub seeds: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Clump {
    /// The month it holds the seeds of; None for a lunar new year's clump.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub month: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tet: Option<i32>,
    #[serde(default)]
    pub seeds: u32,
    /// Where in its year's band, 0..1 each way: not pixels, and not the whole
    /// pond, so it draws right on any screen and as its year recedes.
    pub x: f32,
    pub y: f32,
    /// The seed its shape grows from: leaves, stalks, flowers.
    pub shape: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bank {
    pub kind: BankKind,
    pub month: String,
    /// Months that grew it a stage; at most `BANK_STAGES - 1`.
    #[serde(default)]
    pub grown: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Guest {
    pub id: Id,
    pub kind: GuestKind,
    /// The Monday of the week it came for. Its year is the band it lives in.
    pub week: NaiveDate,
    pub why: Why,
    /// Introduced in the big pond ("we have a new guest!"); never twice.
    #[serde(default)]
    pub seen: bool,
    pub born: NaiveDateTime,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct NewYear {
    pub greeted: i32,
    pub rewound: i32,
    pub receded: i32,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Tet {
    pub greeted: i32,
    pub given: i32,
}

/// `pond.json`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pond {
    pub seed: u32,
    /// The day the pond began. The heron counts from here.
    pub born: NaiveDate,
    pub breaks: u32,
    pub next_id: Id,
    pub plants: Vec<Plant>,
    pub pods: Vec<Pod>,
    pub pouch: Pouch,
    pub clumps: Vec<Clump>,
    pub pending_plant: Option<Pending>,
    pub new_year: NewYear,
    pub heron_back: i32,
    pub tet: Tet,
    pub pending_tet: Option<i32>,
    pub bank: Vec<Bank>,
    pub guests: Vec<Guest>,
    /// The Monday of the last week summed up.
    pub weeks_done: NaiveDate,
}

/// One change to the pond: a line of `pond.jsonl` beside its time.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Change {
    Born {
        seed: u32,
        born: NaiveDate,
    },
    /// The log was lost and the pond was not: it starts again from here, so a
    /// replay still ends at the pond as it is.
    Restore {
        pond: Box<Pond>,
    },
    /// A break was taken; how long, in minutes.
    Break {
        prompted: bool,
        minutes: u32,
    },
    Sprout {
        plant: Id,
        slot: u8,
        stage: u8,
    },
    Grow {
        plant: Id,
        to: u8,
    },
    Harvest {
        plant: Id,
        pod: Id,
        seeds: u8,
    },
    /// A new month's pouch is opened; the old month is over.
    Pouch {
        month: String,
    },
    PendingPlant {
        month: String,
        seeds: u32,
    },
    /// A clump sown: the pending month's, or a lunar new year's.
    Sow {
        clump: Clump,
    },
    BankAdd {
        kind: BankKind,
        month: String,
    },
    BankGrow {
        kind: BankKind,
        month: String,
    },
    Guest {
        guest: Guest,
    },
    WeekDone {
        week: NaiveDate,
    },
    Seen {
        guests: Vec<Id>,
    },
    NewYearGreeted {
        year: i32,
    },
    Rewound {
        year: i32,
    },
    Receded {
        year: i32,
    },
    HeronBack {
        year: i32,
    },
    TetGreeted {
        year: i32,
    },
    PendingTet {
        year: Option<i32>,
    },
    TetGiven {
        year: i32,
    },
}

/// What the frog acts out after a break: a step of a plant.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "step",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum PondStep {
    Sprout { plant: Id, slot: u8, stage: u8 },
    Grow { plant: Id, to: u8 },
    Harvest { plant: Id, pod: Id, seeds: u8 },
}

impl Change {
    pub fn step(&self) -> Option<PondStep> {
        match *self {
            Change::Sprout { plant, slot, stage } => Some(PondStep::Sprout { plant, slot, stage }),
            Change::Grow { plant, to } => Some(PondStep::Grow { plant, to }),
            Change::Harvest { plant, pod, seeds } => Some(PondStep::Harvest { plant, pod, seeds }),
            _ => None,
        }
    }
}

pub fn month_of(day: NaiveDate) -> String {
    day.format("%Y-%m").to_string()
}

pub fn monday_of(day: NaiveDate) -> NaiveDate {
    day - Days::new(u64::from(day.weekday().num_days_from_monday()))
}

impl Pond {
    /// An empty pond, born today. Empty even for somebody with weeks of day
    /// book behind them: the pond starts the day it is first seen (22/12/2026).
    pub fn new(seed: u32, born: NaiveDate) -> Self {
        Self {
            seed,
            born,
            breaks: 0,
            next_id: 1,
            plants: Vec::new(),
            pods: Vec::new(),
            pouch: Pouch {
                month: month_of(born),
                seeds: 0,
                breaks: 0,
            },
            clumps: Vec::new(),
            pending_plant: None,
            new_year: NewYear::default(),
            heron_back: 0,
            tet: Tet::default(),
            pending_tet: None,
            bank: Vec::new(),
            guests: Vec::new(),
            // The week before the pond began counts as summed up.
            weeks_done: monday_of(born) - Days::new(7),
        }
    }

    /// The state after a `Born` (or a `Restore`) and then every change in
    /// order: what
    /// `pond.jsonl` is replayed with.
    pub fn replay<'a>(
        changes: impl IntoIterator<Item = &'a (NaiveDateTime, Change)>,
    ) -> Option<Self> {
        let mut it = changes.into_iter();
        let mut p = match it.next()? {
            (_, Change::Born { seed, born }) => Pond::new(*seed, *born),
            (_, Change::Restore { pond }) => (**pond).clone(),
            _ => return None,
        };
        for (t, c) in it {
            p.apply(*t, c);
        }
        Some(p)
    }

    /// Does one change. Nothing here decides anything: every choice was made
    /// when the change was made, so this is safe to run again on replay.
    pub fn apply(&mut self, t: NaiveDateTime, c: &Change) {
        match c {
            Change::Born { seed, born } => *self = Pond::new(*seed, *born),
            Change::Restore { pond } => *self = (**pond).clone(),
            Change::Break { .. } => {
                self.breaks += 1;
                self.pouch.breaks += 1;
            }
            Change::Sprout { plant, slot, stage } => {
                self.plants.push(Plant {
                    id: *plant,
                    slot: *slot,
                    stage: *stage,
                    born: t,
                    log: vec![(t, *stage)],
                });
                self.next_id = self.next_id.max(plant + 1);
            }
            Change::Grow { plant, to } => {
                if let Some(p) = self.plants.iter_mut().find(|p| p.id == *plant) {
                    p.stage = *to;
                    p.log.push((t, *to));
                }
            }
            Change::Harvest { plant, pod, seeds } => {
                let bloomed = self
                    .plants
                    .iter()
                    .find(|p| p.id == *plant)
                    .and_then(Plant::bloomed);
                self.plants.retain(|p| p.id != *plant);
                self.pods.push(Pod {
                    id: *pod,
                    at: t,
                    bloomed,
                    seeds: *seeds,
                });
                self.pouch.seeds += u32::from(*seeds);
                self.next_id = self.next_id.max(pod + 1);
            }
            Change::Pouch { month } => {
                self.pouch = Pouch {
                    month: month.clone(),
                    seeds: 0,
                    breaks: 0,
                };
            }
            Change::PendingPlant { month, seeds } => {
                self.pending_plant = Some(Pending {
                    month: month.clone(),
                    seeds: *seeds,
                });
            }
            Change::Sow { clump } => {
                if clump.month.is_some()
                    && clump.month == self.pending_plant.as_ref().map(|p| p.month.clone())
                {
                    self.pending_plant = None;
                }
                self.clumps.push(clump.clone());
            }
            Change::BankAdd { kind, month } => self.bank.push(Bank {
                kind: *kind,
                month: month.clone(),
                grown: Vec::new(),
            }),
            Change::BankGrow { kind, month } => {
                if let Some(b) = self.bank.iter_mut().find(|b| b.kind == *kind) {
                    b.grown.push(month.clone());
                }
            }
            Change::Guest { guest } => {
                self.next_id = self.next_id.max(guest.id + 1);
                self.guests.push(guest.clone());
            }
            Change::WeekDone { week } => self.weeks_done = self.weeks_done.max(*week),
            Change::Seen { guests } => {
                for g in self.guests.iter_mut().filter(|g| guests.contains(&g.id)) {
                    g.seen = true;
                }
            }
            Change::NewYearGreeted { year } => {
                self.new_year.greeted = self.new_year.greeted.max(*year)
            }
            Change::Rewound { year } => self.new_year.rewound = self.new_year.rewound.max(*year),
            Change::Receded { year } => self.new_year.receded = self.new_year.receded.max(*year),
            Change::HeronBack { year } => self.heron_back = self.heron_back.max(*year),
            Change::TetGreeted { year } => self.tet.greeted = self.tet.greeted.max(*year),
            Change::PendingTet { year } => self.pending_tet = *year,
            Change::TetGiven { year } => {
                self.tet.given = self.tet.given.max(*year);
                self.pending_tet = None;
            }
        }
    }

    fn dice(&self, stream: u64, salt: u64) -> Rng {
        Rng::new(u64::from(self.seed) ^ salt, stream)
    }

    /// Something has bloomed here before: until then every break grows the
    /// bud, so the first day's two breaks open the first flower (UX §9).
    fn ever_bloomed(&self) -> bool {
        !self.pods.is_empty() || self.plants.iter().any(|p| p.stage >= BLOOM)
    }

    /// The bud planted at the first greeting, a stage ahead: two breaks and the
    /// first flower is open the same day. Only into a pond nothing has
    /// happened in yet.
    pub fn first_bud(&self) -> Option<Change> {
        let untouched = self.breaks == 0 && self.plants.is_empty() && self.pods.is_empty();
        untouched.then_some(Change::Sprout {
            plant: self.next_id,
            slot: 1,
            stage: 2,
        })
    }

    /// A break. One step of a plant, two when nobody asked for it, then any
    /// rare guest the count has reached. A new month is opened first if the
    /// break is the first of one.
    pub fn on_break(&self, at: NaiveDateTime, prompted: bool, minutes: u32) -> Vec<Change> {
        let mut p = self.clone();
        let mut out = Vec::new();
        let take = |p: &mut Pond, out: &mut Vec<Change>, c: Change| {
            p.apply(at, &c);
            out.push(c);
        };
        for c in p.new_month(at.date()) {
            take(&mut p, &mut out, c);
        }
        take(&mut p, &mut out, Change::Break { prompted, minutes });
        // The break's own dice: the Nth break always rolls the same.
        let mut rng = p.dice(0, u64::from(p.breaks));
        for _ in 0..if prompted { 1 } else { 2 } {
            let c = p.one_step(&mut rng);
            take(&mut p, &mut out, c);
        }
        for c in p.rare(at) {
            take(&mut p, &mut out, c);
        }
        out
    }

    fn one_step(&self, rng: &mut Rng) -> Change {
        let room = self.plants.len() < SLOTS;
        // The bud furthest on, the older of two at the same stage.
        let growing = self
            .plants
            .iter()
            .filter(|p| p.stage < BLOOM)
            .max_by_key(|p| (p.stage, Reverse(p.born), Reverse(p.id)));
        match (room, growing) {
            (true, None) => self.sprout(),
            (true, Some(_)) if self.ever_bloomed() && rng.chance(1, 3) => self.sprout(),
            (_, Some(g)) => Change::Grow {
                plant: g.id,
                to: g.stage + 1,
            },
            (false, None) => {
                // All three in bloom: pick the one open longest.
                let oldest = self
                    .plants
                    .iter()
                    .min_by_key(|p| (p.bloomed(), p.id))
                    .expect("no room means three plants");
                Change::Harvest {
                    plant: oldest.id,
                    pod: self.next_id,
                    seeds: SEEDS.0 + rng.below(u32::from(SEEDS.1 - SEEDS.0 + 1)) as u8,
                }
            }
        }
    }

    fn sprout(&self) -> Change {
        let slot = (0..SLOTS as u8)
            .find(|s| self.plants.iter().all(|p| p.slot != *s))
            .unwrap_or(0);
        Change::Sprout {
            plant: self.next_id,
            slot,
            stage: 1,
        }
    }

    /// The milestone guests a break can bring: the turtle at the 100th, the
    /// kingfisher at the 500th, the heron on the pond's first birthday.
    fn rare(&self, at: NaiveDateTime) -> Vec<Change> {
        let day = at.date();
        let mut kinds = Vec::new();
        if self.breaks == TURTLE_AT {
            kinds.push((
                GuestKind::Turtle,
                Why {
                    count: Some(TURTLE_AT),
                    ..Why::default()
                },
            ));
        }
        if self.breaks == KINGFISHER_AT {
            kinds.push((
                GuestKind::Kingfisher,
                Why {
                    count: Some(KINGFISHER_AT),
                    ..Why::default()
                },
            ));
        }
        if self
            .born
            .checked_add_months(Months::new(12))
            .is_some_and(|d| day >= d)
        {
            kinds.push((
                GuestKind::Heron,
                Why {
                    days: Some((day - self.born).num_days() as u32),
                    ..Why::default()
                },
            ));
        }
        let mut next = self.next_id;
        kinds
            .into_iter()
            .filter(|(k, _)| self.guests.iter().all(|g| g.kind != *k))
            .map(|(kind, why)| {
                next += 1;
                Change::Guest {
                    guest: Guest {
                        id: next - 1,
                        kind,
                        week: monday_of(day),
                        why,
                        seen: false,
                        born: at,
                    },
                }
            })
            .collect()
    }

    /// On the pond's second birthday and every one after, the heron flies a
    /// round and stands on the near bank for the day: the number of years, if
    /// today is such a day and it has not flown yet this year. A birthday the
    /// pond is not opened on is not made up for.
    pub fn heron_back_due(&self, today: NaiveDate) -> Option<u32> {
        if self.guests.iter().all(|g| g.kind != GuestKind::Heron) {
            return None;
        }
        let years = today.year() - self.born.year();
        let birthday = self
            .born
            .checked_add_months(Months::new(12 * years.max(0) as u32))?;
        (years >= 2 && today == birthday && self.heron_back < today.year()).then_some(years as u32)
    }

    /// The first time anything runs in a new month: last month's seeds wait to
    /// be sown, and a month with a break adds to the bank, or grows it.
    /// Nothing for a month that is not new, including a clock put back.
    pub fn new_month(&self, today: NaiveDate) -> Vec<Change> {
        let month = month_of(today);
        if month <= self.pouch.month {
            return Vec::new();
        }
        let mut out = Vec::new();
        // Seeds nobody came to sow: the frog sows them, where it likes.
        if let Some(pending) = &self.pending_plant {
            out.push(Change::Sow {
                clump: self.place(Some(pending.month.clone()), None, pending.seeds, None),
            });
        }
        let old = &self.pouch;
        if old.seeds > 0 {
            out.push(Change::PendingPlant {
                month: old.month.clone(),
                seeds: old.seeds,
            });
        }
        if old.breaks > 0 {
            out.extend(self.bank_step(&old.month));
        }
        out.push(Change::Pouch { month });
        out
    }

    fn bank_step(&self, month: &str) -> Option<Change> {
        if let Some(kind) = BANK.get(self.bank.len()) {
            return Some(Change::BankAdd {
                kind: *kind,
                month: month.to_string(),
            });
        }
        // All twelve there: the next in line grows a stage, round and round,
        // until every one has its three.
        self.bank
            .iter()
            .filter(|b| b.grown.len() + 1 < BANK_STAGES)
            .min_by_key(|b| (b.grown.len(), BANK.iter().position(|k| *k == b.kind)))
            .map(|b| Change::BankGrow {
                kind: b.kind,
                month: month.to_string(),
            })
    }

    /// Sows the waiting month's clump at (x, y) in its year's band, or where
    /// the frog likes if `at` is None.
    pub fn sow(&self, at: Option<(f32, f32)>) -> Option<Change> {
        let pending = self.pending_plant.as_ref()?;
        Some(Change::Sow {
            clump: self.place(Some(pending.month.clone()), None, pending.seeds, at),
        })
    }

    /// Sows a lunar new year's clump.
    pub fn sow_tet(&self, year: i32, at: Option<(f32, f32)>) -> Change {
        Change::Sow {
            clump: self.place(None, Some(year), 0, at),
        }
    }

    fn place(
        &self,
        month: Option<String>,
        tet: Option<i32>,
        seeds: u32,
        at: Option<(f32, f32)>,
    ) -> Clump {
        let year = month
            .as_deref()
            .and_then(|m| m.get(..4)?.parse().ok())
            .or(tet)
            .unwrap_or(0);
        let salt = u64::from(year as u32) << 8
            ^ month
                .as_deref()
                .and_then(|m| m.get(5..)?.parse::<u64>().ok())
                .unwrap_or(13);
        let mut rng = self.dice(2, salt);
        let shape = rng.next_u32();
        let (x, y) = at
            .map(|(x, y)| (x.clamp(0.0, 1.0), y.clamp(0.0, 1.0)))
            .unwrap_or_else(|| self.pick_spot(year, &mut rng));
        Clump {
            month,
            tet,
            seeds,
            x,
            y,
            shape,
        }
    }

    /// The frog's choice: of a dozen spots, the one furthest from the clumps
    /// already in that year's band.
    fn pick_spot(&self, year: i32, rng: &mut Rng) -> (f32, f32) {
        let same_year: Vec<(f32, f32)> = self
            .clumps
            .iter()
            .filter(|c| c.year() == year)
            .map(|c| (c.x, c.y))
            .collect();
        let mut best = (0.5, 0.5);
        let mut room = -1.0f32;
        for _ in 0..12 {
            let spot = (0.12 + rng.unit() * 0.76, 0.2 + rng.unit() * 0.6);
            let gap = same_year
                .iter()
                .map(|(x, y)| (x - spot.0).hypot(y - spot.1))
                .fold(f32::MAX, f32::min);
            if gap > room {
                room = gap;
                best = spot;
            }
        }
        best
    }

    /// Every week finished since the last one summed up, each to at most one
    /// guest. `days` is the day book; a week with no break brings nobody.
    pub fn new_weeks(&self, today: NaiveDate, days: &[DayLine]) -> Vec<Change> {
        let mut p = self.clone();
        let mut out = Vec::new();
        let this_week = monday_of(today);
        let mut week = p.weeks_done + Days::new(7);
        while week < this_week {
            let end = week + Days::new(7);
            let lines: Vec<&DayLine> = days
                .iter()
                .filter(|d| d.day >= week && d.day < end && d.day >= p.born)
                .collect();
            if let Some(guest) = p.weekly_guest(week, &lines) {
                let c = Change::Guest { guest };
                p.apply(week.and_hms_opt(0, 0, 0).unwrap_or_default(), &c);
                out.push(c);
            }
            let c = Change::WeekDone { week };
            p.apply(week.and_hms_opt(0, 0, 0).unwrap_or_default(), &c);
            out.push(c);
            week = end;
        }
        out
    }

    fn weekly_guest(&self, week: NaiveDate, days: &[&DayLine]) -> Option<Guest> {
        let breaks: u32 = days.iter().map(|d| d.breaks).sum();
        if breaks == 0 {
            return None;
        }
        let count = |f: &dyn Fn(&DayLine) -> bool| days.iter().filter(|d| f(d)).count() as u32;
        let unprompted: u32 = days.iter().map(|d| d.unprompted).sum();
        let longest = days.iter().map(|d| d.long_break).max().unwrap_or(0);
        let break_days = count(&|d| d.breaks > 0);
        let both = count(&|d| d.morning_and_afternoon());
        let late = count(&|d| d.late_breaks > 0);
        let mut fits: Vec<(GuestKind, Why)> = Vec::new();
        let why = Why::default;
        if unprompted >= DRAGONFLY_UNPROMPTED {
            fits.push((
                GuestKind::Dragonfly,
                Why {
                    count: Some(unprompted),
                    ..why()
                },
            ));
        }
        if longest >= BUTTERFLY_MINUTES {
            fits.push((
                GuestKind::Butterfly,
                Why {
                    minutes: Some(longest),
                    ..why()
                },
            ));
        }
        if break_days >= FISH_DAYS {
            fits.push((
                GuestKind::Fish,
                Why {
                    days: Some(break_days),
                    ..why()
                },
            ));
        }
        if both >= 1 {
            fits.push((
                GuestKind::Snail,
                Why {
                    days: Some(both),
                    ..why()
                },
            ));
        }
        if late >= FIREFLY_DAYS {
            fits.push((
                GuestKind::Firefly,
                Why {
                    days: Some(late),
                    ..why()
                },
            ));
        }
        let (kind, why) = if fits.is_empty() {
            (
                GuestKind::Tadpole,
                Why {
                    count: Some(breaks),
                    ..why()
                },
            )
        } else {
            // The kind the pond has fewest of, so it fills out; a tie by dice.
            let have = |k: GuestKind| self.guests.iter().filter(|g| g.kind == k).count();
            let fewest = fits.iter().map(|(k, _)| have(*k)).min().unwrap_or(0);
            fits.retain(|(k, _)| have(*k) == fewest);
            let mut rng = self.dice(1, week.num_days_from_ce() as u64);
            fits.swap_remove(rng.below(fits.len() as u32) as usize)
        };
        Some(Guest {
            id: self.next_id,
            kind,
            week,
            why,
            seen: false,
            born: (week + Days::new(7))
                .and_hms_opt(4, 0, 0)
                .unwrap_or_default(),
        })
    }
}

impl Clump {
    /// The year whose band it lives in: its month's, or its new year's.
    pub fn year(&self) -> i32 {
        self.tet
            .or_else(|| self.month.as_deref()?.get(..4)?.parse().ok())
            .unwrap_or(0)
    }
}

/// PCG32 (O'Neill, 2014): a few lines, no dependency, and the same numbers on
/// every machine for ever, which a library's generator does not promise.
pub struct Rng {
    state: u64,
    inc: u64,
}

impl Rng {
    pub fn new(seed: u64, stream: u64) -> Self {
        let mut r = Self {
            state: 0,
            inc: (stream << 1) | 1,
        };
        r.next_u32();
        r.state = r.state.wrapping_add(seed);
        r.next_u32();
        r
    }

    pub fn next_u32(&mut self) -> u32 {
        let old = self.state;
        self.state = old.wrapping_mul(6364136223846793005).wrapping_add(self.inc);
        let shifted = (((old >> 18) ^ old) >> 27) as u32;
        shifted.rotate_right((old >> 59) as u32)
    }

    /// 0..n.
    pub fn below(&mut self, n: u32) -> u32 {
        ((u64::from(self.next_u32()) * u64::from(n)) >> 32) as u32
    }

    /// True a times in b.
    pub fn chance(&mut self, a: u32, b: u32) -> bool {
        self.below(b) < a
    }

    /// 0..1.
    pub fn unit(&mut self) -> f32 {
        (self.next_u32() >> 8) as f32 / (1u32 << 24) as f32
    }
}

#[cfg(test)]
#[path = "pond_tests.rs"]
mod tests;
