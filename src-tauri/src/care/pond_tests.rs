use super::*;
use std::collections::BTreeMap;

fn at(y: i32, m: u32, d: u32, h: u32, mi: u32) -> NaiveDateTime {
    NaiveDate::from_ymd_opt(y, m, d)
        .unwrap()
        .and_hms_opt(h, mi, 0)
        .unwrap()
}

fn ymd(y: i32, m: u32, d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, d).unwrap()
}

/// A pond and everything that ever happened to it, the way `pond_store` keeps
/// them.
struct World {
    pond: Pond,
    log: Vec<(NaiveDateTime, Change)>,
}

impl World {
    fn new(seed: u32, born: NaiveDate) -> Self {
        let t = born.and_hms_opt(9, 0, 0).unwrap();
        let mut w = Self {
            pond: Pond::new(seed, born),
            log: Vec::new(),
        };
        w.take(t, vec![Change::Born { seed, born }]);
        w
    }

    fn take(&mut self, t: NaiveDateTime, changes: Vec<Change>) -> Vec<Change> {
        for c in &changes {
            self.pond.apply(t, c);
            self.log.push((t, c.clone()));
        }
        changes
    }

    fn brk(&mut self, t: NaiveDateTime, prompted: bool) -> Vec<Change> {
        let c = self.pond.on_break(t, prompted, 5);
        self.take(t, c)
    }

    fn steps(changes: &[Change]) -> Vec<PondStep> {
        changes.iter().filter_map(Change::step).collect()
    }
}

/// A day in the book with the fields the guests read.
fn line(
    day: NaiveDate,
    breaks: u32,
    unprompted: u32,
    long_break: u32,
    late: u32,
    hours: u32,
) -> DayLine {
    DayLine {
        v: 1,
        day,
        first: Some("09:00".into()),
        last: Some("17:00".into()),
        active: 300,
        longest: 60,
        breaks,
        unprompted,
        nudges: 0,
        snoozes: 0,
        long_break,
        late_breaks: late,
        quiet: BTreeMap::new(),
        play: 0,
        hours,
    }
}

/// A working month of breaks: five a day on weekdays, one in three unasked.
fn month_of_breaks(w: &mut World, y: i32, m: u32) {
    let mut n = 0;
    for d in 1..=28 {
        let day = ymd(y, m, d);
        if day.weekday().num_days_from_monday() >= 5 {
            continue;
        }
        for h in [9, 11, 13, 15, 17] {
            n += 1;
            w.brk(at(y, m, d, h, 7), n % 3 != 0);
        }
    }
}

#[test]
fn the_same_seed_and_the_same_breaks_grow_the_same_pond() {
    let run = |seed| {
        let mut w = World::new(seed, ymd(2027, 1, 4));
        month_of_breaks(&mut w, 2027, 1);
        month_of_breaks(&mut w, 2027, 2);
        w.pond
    };
    assert_eq!(run(7), run(7));
    assert_ne!(run(7), run(8), "a different seed is a different pond");
}

#[test]
fn the_first_bud_flowers_after_two_breaks() {
    let mut w = World::new(1, ymd(2027, 1, 4));
    let bud = w
        .pond
        .first_bud()
        .expect("an untouched pond takes the first bud");
    w.take(at(2027, 1, 4, 9, 1), vec![bud]);
    assert_eq!(w.pond.plants[0].stage, 2);
    assert!(w.pond.first_bud().is_none(), "only once");
    for seed in 0..50 {
        let mut w = World::new(seed, ymd(2027, 1, 4));
        w.take(at(2027, 1, 4, 9, 1), vec![w.pond.first_bud().unwrap()]);
        w.brk(at(2027, 1, 4, 10, 0), true);
        w.brk(at(2027, 1, 4, 11, 0), true);
        assert_eq!(w.pond.plants[0].stage, BLOOM, "seed {seed}");
    }
}

#[test]
fn a_break_nobody_asked_for_is_two_steps() {
    let mut w = World::new(3, ymd(2027, 1, 4));
    assert_eq!(World::steps(&w.brk(at(2027, 1, 4, 10, 0), true)).len(), 1);
    assert_eq!(World::steps(&w.brk(at(2027, 1, 4, 11, 0), false)).len(), 2);
}

#[test]
fn never_more_than_three_plants_and_no_seed_lost() {
    let mut w = World::new(11, ymd(2027, 1, 4));
    let mut rng = Rng::new(99, 5);
    let mut t = at(2027, 1, 4, 9, 0);
    for _ in 0..400 {
        t += chrono::TimeDelta::minutes(30 + i64::from(rng.below(300)));
        let c = w.pond.new_month(t.date());
        w.take(t, c);
        w.brk(t, rng.chance(1, 3));
        let p = &w.pond;
        assert!(p.plants.len() <= SLOTS);
        let mut slots: Vec<u8> = p.plants.iter().map(|p| p.slot).collect();
        slots.sort();
        slots.dedup();
        assert_eq!(slots.len(), p.plants.len(), "two plants in one slot");
        assert!(p.plants.iter().all(|p| (1..=BLOOM).contains(&p.stage)));
    }
    let p = &w.pond;
    assert_eq!(p.breaks, 400);
    let shed: u32 = p.pods.iter().map(|p| u32::from(p.seeds)).sum();
    let sown: u32 = p.clumps.iter().map(|c| c.seeds).sum();
    assert_eq!(shed, sown, "every seed is in some month's clump");
    assert!(p
        .pods
        .iter()
        .all(|p| (SEEDS.0..=SEEDS.1).contains(&p.seeds)));
}

#[test]
fn time_alone_changes_nothing() {
    let mut w = World::new(5, ymd(2027, 1, 4));
    month_of_breaks(&mut w, 2027, 1);
    let before = w.pond.clone();
    // Days and days with no break: no new month yet, and a week with nothing in
    // the book brings nobody.
    assert!(w.pond.new_month(ymd(2027, 1, 31)).is_empty());
    let weeks = w.pond.new_weeks(ymd(2027, 1, 30), &[]);
    assert!(weeks.iter().all(|c| matches!(c, Change::WeekDone { .. })));
    w.take(at(2027, 1, 30, 9, 0), weeks);
    assert_eq!(w.pond.plants, before.plants);
    assert_eq!(w.pond.guests, before.guests);
}

#[test]
fn replaying_the_log_gives_the_pond_back() {
    let mut w = World::new(21, ymd(2027, 1, 4));
    w.take(at(2027, 1, 4, 9, 1), vec![w.pond.first_bud().unwrap()]);
    for m in 1..=3 {
        month_of_breaks(&mut w, 2027, m);
        let t = at(2027, m + 1, 1, 9, 0);
        let c = w.pond.new_month(t.date());
        w.take(t, c);
        let days: Vec<DayLine> = (1..=28)
            .map(|d| line(ymd(2027, m, d), 5, 2, 20, 1, 0b111_1000_0000))
            .collect();
        let c = w.pond.new_weeks(t.date(), &days);
        w.take(t, c);
    }
    assert!(!w.pond.clumps.is_empty() && !w.pond.guests.is_empty() && !w.pond.bank.is_empty());
    assert_eq!(Pond::replay(&w.log).as_ref(), Some(&w.pond));
    // Through JSON, the way the file holds it.
    let text: Vec<String> = w
        .log
        .iter()
        .map(|(t, c)| serde_json::to_string(&(t, c)).unwrap())
        .collect();
    let back: Vec<(NaiveDateTime, Change)> = text
        .iter()
        .map(|l| serde_json::from_str(l).unwrap())
        .collect();
    assert_eq!(Pond::replay(&back), Some(w.pond.clone()));
    let json = serde_json::to_string(&w.pond).unwrap();
    assert_eq!(serde_json::from_str::<Pond>(&json).unwrap(), w.pond);
}

#[test]
fn each_week_brings_the_guest_its_days_earned() {
    let p = Pond::new(1, ymd(2027, 1, 4));
    let wk = ymd(2027, 1, 4);
    let d = |i: u64| wk + Days::new(i);
    let guest = |days: Vec<DayLine>| {
        let c = p.new_weeks(ymd(2027, 1, 11), &days);
        c.into_iter().find_map(|c| match c {
            Change::Guest { guest } => Some((guest.kind, guest.why)),
            _ => None,
        })
    };
    assert_eq!(guest(vec![]), None, "no break, nobody");
    assert_eq!(guest(vec![line(d(0), 0, 0, 0, 0, 0)]), None);
    assert_eq!(
        guest(vec![line(d(0), 1, 0, 5, 0, 1 << 10)]),
        Some((
            GuestKind::Tadpole,
            Why {
                count: Some(1),
                ..Why::default()
            }
        ))
    );
    assert_eq!(
        guest(vec![line(d(0), 3, 3, 5, 0, 1 << 10)]).unwrap().0,
        GuestKind::Dragonfly
    );
    assert_eq!(
        guest(vec![line(d(1), 1, 0, 18, 0, 1 << 10)]),
        Some((
            GuestKind::Butterfly,
            Why {
                minutes: Some(18),
                ..Why::default()
            }
        ))
    );
    let four: Vec<DayLine> = (0..4).map(|i| line(d(i), 1, 0, 5, 0, 1 << 10)).collect();
    assert_eq!(guest(four).unwrap().0, GuestKind::Fish);
    assert_eq!(
        guest(vec![line(d(2), 2, 0, 5, 0, (1 << 9) | (1 << 14))])
            .unwrap()
            .0,
        GuestKind::Snail
    );
    let late: Vec<DayLine> = (0..2).map(|i| line(d(i), 1, 0, 5, 1, 1 << 17)).collect();
    assert_eq!(guest(late).unwrap().0, GuestKind::Firefly);
    // Lines before the pond began do not count.
    assert_eq!(guest(vec![line(ymd(2027, 1, 3), 9, 9, 30, 0, 0)]), None);
}

#[test]
fn a_week_that_earns_two_brings_the_one_the_pond_has_fewer_of() {
    let mut w = World::new(1, ymd(2027, 1, 4));
    let busy = |mon: NaiveDate| -> Vec<DayLine> {
        (0..5)
            .map(|i| line(mon + Days::new(i), 3, 1, 5, 0, 1 << 10))
            .collect()
    };
    let mut days = busy(ymd(2027, 1, 4));
    days.extend(busy(ymd(2027, 1, 11)));
    let c = w.pond.new_weeks(ymd(2027, 1, 18), &days);
    w.take(at(2027, 1, 18, 9, 0), c);
    let mut kinds: Vec<GuestKind> = w.pond.guests.iter().map(|g| g.kind).collect();
    kinds.sort();
    assert_eq!(kinds, vec![GuestKind::Dragonfly, GuestKind::Fish]);
}

#[test]
fn weeks_are_summed_up_once_and_the_clock_going_back_undoes_nothing() {
    let mut w = World::new(1, ymd(2027, 1, 4));
    let days = vec![line(ymd(2027, 1, 5), 2, 0, 5, 0, 1 << 10)];
    let c = w.pond.new_weeks(ymd(2027, 1, 20), &days);
    w.take(at(2027, 1, 20, 9, 0), c);
    assert_eq!(w.pond.guests.len(), 1);
    assert_eq!(w.pond.weeks_done, ymd(2027, 1, 11));
    assert!(
        w.pond.new_weeks(ymd(2027, 1, 20), &days).is_empty(),
        "twice is once"
    );
    assert!(
        w.pond.new_weeks(ymd(2026, 12, 1), &days).is_empty(),
        "clock back"
    );
    month_of_breaks(&mut w, 2027, 1);
    let c = w.pond.new_month(ymd(2027, 2, 2));
    w.take(at(2027, 2, 2, 9, 0), c);
    assert!(w.pond.new_month(ymd(2027, 1, 15)).is_empty(), "clock back");
    assert_eq!(w.pond.pouch.month, "2027-02");
}

#[test]
fn a_machine_off_for_the_first_week_of_a_month_still_gets_one_clump() {
    let mut w = World::new(4, ymd(2027, 1, 4));
    month_of_breaks(&mut w, 2027, 1);
    let jan_seeds = w.pond.pouch.seeds;
    assert!(jan_seeds > 0);
    // Off from the 29th to the 8th: the first break back opens February.
    w.brk(at(2027, 2, 8, 10, 0), true);
    assert_eq!(w.pond.clumps[0].seeds, jan_seeds, "January is done growing");
    month_of_breaks(&mut w, 2027, 2);
    w.brk(at(2027, 3, 1, 10, 0), true);
    let months: Vec<&str> = w
        .pond
        .clumps
        .iter()
        .filter_map(|c| c.month.as_deref())
        .collect();
    assert_eq!(months, vec!["2027-01", "2027-02", "2027-03"]);
    assert_eq!(
        w.pond.bank.iter().map(|b| b.kind).collect::<Vec<_>>(),
        vec![BankKind::Reeds, BankKind::Stone]
    );
}

#[test]
fn a_month_with_no_break_leaves_no_gap() {
    let mut w = World::new(4, ymd(2027, 1, 4));
    month_of_breaks(&mut w, 2027, 1);
    // Away through February; back in March.
    w.brk(at(2027, 3, 3, 10, 0), true);
    assert_eq!(
        w.pond.bank.len(),
        1,
        "February had no break: nothing for it"
    );
    let months: Vec<_> = w.pond.clumps.iter().map(|c| c.month.as_deref()).collect();
    assert_eq!(months, vec![Some("2027-01"), Some("2027-03")]);
}

#[test]
fn the_months_first_break_sows_its_clump_and_the_rest_only_grow_it() {
    let mut w = World::new(6, ymd(2026, 12, 23));
    assert_eq!(w.pond.month_clump(), None, "no break, no clump");
    w.brk(at(2026, 12, 23, 10, 0), true);
    let first = w.pond.clumps.clone();
    assert_eq!(first.len(), 1);
    assert_eq!(first[0].month.as_deref(), Some("2026-12"));
    for d in 24..=31 {
        w.brk(at(2026, 12, d, 10, 0), false);
        w.brk(at(2026, 12, d, 15, 0), false);
    }
    // The same clump in the same place; only its seeds have changed.
    let c = &w.pond.clumps[0];
    assert_eq!(w.pond.clumps.len(), 1);
    assert_eq!(
        (c.x, c.y, c.shape),
        (first[0].x, first[0].y, first[0].shape)
    );
    assert_eq!(c.seeds, w.pond.pouch.seeds);
    assert!(c.seeds > 0);
}

#[test]
fn a_month_begun_before_the_rule_gets_its_clump_with_the_seeds_it_has() {
    // The way a pond from before 23/12/2026 is: breaks and seeds, no clump.
    let mut w = World::new(6, ymd(2026, 12, 22));
    month_of_breaks(&mut w, 2026, 12);
    w.pond.clumps.clear();
    let seeds = w.pond.pouch.seeds;
    let Some(Change::Sow { clump }) = w.pond.month_clump() else {
        panic!("a clump is owed")
    };
    assert_eq!(
        (clump.month.as_deref(), clump.seeds),
        (Some("2026-12"), seeds)
    );
    // Or at the turn of the month, if nobody asked before then.
    let c = w.pond.new_month(ymd(2027, 1, 1));
    assert!(matches!(&c[0], Change::Sow { clump } if clump.month.as_deref() == Some("2026-12")));
}

#[test]
fn the_bank_fills_to_twelve_then_grows_each_to_three_stages_then_holds() {
    let mut w = World::new(2, ymd(2027, 1, 4));
    let mut day = ymd(2027, 1, 5);
    for _ in 0..40 {
        w.brk(day.and_hms_opt(10, 0, 0).unwrap(), true);
        day = day.checked_add_months(Months::new(1)).unwrap();
    }
    // 40 breaks in 40 months: 39 months closed.
    let p = &w.pond;
    assert_eq!(p.bank.len(), 12);
    assert_eq!(
        p.bank.iter().map(|b| b.kind).collect::<Vec<_>>(),
        BANK.to_vec()
    );
    assert!(
        p.bank.iter().all(|b| b.grown.len() + 1 == BANK_STAGES),
        "{:?}",
        p.bank
    );
    // Year two grows them in the same order: reeds first.
    assert_eq!(p.bank[0].grown[0], "2028-01");
}

#[test]
fn rare_guests_come_once_at_their_milestones() {
    let mut w = World::new(9, ymd(2027, 1, 4));
    let mut t = at(2027, 1, 4, 9, 0);
    for _ in 0..120 {
        t += chrono::TimeDelta::hours(3);
        w.brk(t, true);
    }
    let turtles: Vec<&Guest> = w
        .pond
        .guests
        .iter()
        .filter(|g| g.kind == GuestKind::Turtle)
        .collect();
    assert_eq!(turtles.len(), 1);
    assert_eq!(turtles[0].why.count, Some(100));
    assert!(w.pond.guests.iter().all(|g| g.kind != GuestKind::Heron));
    // The pond's first birthday: the heron, once.
    w.brk(at(2028, 1, 4, 10, 0), true);
    w.brk(at(2028, 1, 4, 11, 0), true);
    let herons = w
        .pond
        .guests
        .iter()
        .filter(|g| g.kind == GuestKind::Heron)
        .count();
    assert_eq!(herons, 1);
}

#[test]
fn ids_are_never_reused() {
    let mut w = World::new(17, ymd(2027, 1, 4));
    month_of_breaks(&mut w, 2027, 1);
    let days: Vec<DayLine> = (4..=28)
        .map(|d| line(ymd(2027, 1, d), 5, 1, 5, 0, 1 << 10))
        .collect();
    let c = w.pond.new_weeks(ymd(2027, 2, 1), &days);
    w.take(at(2027, 2, 1, 9, 0), c);
    month_of_breaks(&mut w, 2027, 2);
    let mut ids: Vec<Id> = w.pond.plants.iter().map(|p| p.id).collect();
    ids.extend(w.pond.pods.iter().map(|p| p.id));
    ids.extend(w.pond.guests.iter().map(|g| g.id));
    let n = ids.len();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), n);
}

#[test]
fn the_frog_sows_somewhere_inside_the_band_and_away_from_the_rest() {
    let mut p = Pond::new(3, ymd(2027, 1, 4));
    for m in 1..=12 {
        p.pouch.month = format!("2027-{m:02}");
        p.pouch.breaks = 5;
        let c = p.month_clump().unwrap();
        p.apply(at(2027, 12, 31, 9, 0), &c);
    }
    assert_eq!(p.clumps.len(), 12);
    for c in &p.clumps {
        assert!((0.0..=1.0).contains(&c.x) && (0.0..=1.0).contains(&c.y));
    }
    let closest = p
        .clumps
        .iter()
        .enumerate()
        .flat_map(|(i, a)| {
            p.clumps[i + 1..]
                .iter()
                .map(move |b| (a.x - b.x).hypot(a.y - b.y))
        })
        .fold(f32::MAX, f32::min);
    assert!(closest > 0.08, "two clumps on top of each other: {closest}");
    // Sown where the person clicked, kept inside the band.
    let Change::Sow { clump } = p.sow_tet(2028, Some((1.4, 0.25))) else {
        panic!()
    };
    assert_eq!((clump.x, clump.y), (1.0, 0.25));
    assert_eq!(clump.year(), 2028);
}

#[test]
fn the_heron_comes_back_on_each_later_birthday_once() {
    let mut w = World::new(1, ymd(2027, 3, 10));
    w.brk(at(2027, 3, 10, 10, 0), true);
    assert_eq!(
        w.pond.heron_back_due(ymd(2029, 3, 10)),
        None,
        "not here yet"
    );
    w.brk(at(2028, 3, 10, 10, 0), true);
    assert!(w.pond.guests.iter().any(|g| g.kind == GuestKind::Heron));
    assert_eq!(
        w.pond.heron_back_due(ymd(2028, 3, 10)),
        None,
        "the first birthday is its arrival"
    );
    assert_eq!(w.pond.heron_back_due(ymd(2029, 3, 9)), None);
    assert_eq!(w.pond.heron_back_due(ymd(2029, 3, 10)), Some(2));
    w.take(
        at(2029, 3, 10, 12, 0),
        vec![Change::HeronBack { year: 2029 }],
    );
    assert_eq!(w.pond.heron_back_due(ymd(2029, 3, 10)), None, "once a year");
    assert_eq!(w.pond.heron_back_due(ymd(2030, 3, 10)), Some(3));
    // Born on 29 February: the birthday is the 28th in other years.
    let mut leap = World::new(1, ymd(2028, 2, 29));
    leap.brk(at(2029, 3, 1, 10, 0), true);
    assert_eq!(leap.pond.heron_back_due(ymd(2030, 2, 28)), Some(2));
}
