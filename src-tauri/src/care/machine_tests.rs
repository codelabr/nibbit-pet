//! One test per row of the transition table (architecture section 4), then
//! "a day with the frog" (UX section 3) and the ways a day goes wrong.
//!
//! `Sim` plays a person at a machine, one second per tick, at care speed 1:
//! typing (a touch every second), reading (a touch every twenty seconds, so a
//! pause comes round), away (no touch at all), with signals switched on and off
//! around them.

use super::*;
use crate::care::presence::AWAY_AFTER;

#[derive(Clone, Copy, PartialEq)]
enum Doing {
    Typing,
    Reading,
    Away,
}

struct Sim {
    m: Machine,
    now: Millis,
    start: NaiveDateTime,
    last_touch: Millis,
    last_switch: Millis,
    slept: bool,
    settings_open: bool,
    signals: Signals,
    level: Level,
    enabled: bool,
    log: Vec<(String, Cue)>,
}

fn at(s: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
}

impl Sim {
    fn new(start: &str) -> Self {
        let start = at(start);
        let mut m = Machine::new(work_day(start));
        // Every other test is about reminders; the hello has its own tests.
        m.greeted = true;
        Self {
            m,
            now: 0,
            start,
            last_touch: 0,
            last_switch: 0,
            slept: false,
            settings_open: false,
            signals: Signals::default(),
            level: Level::Light,
            enabled: true,
            log: Vec::new(),
        }
    }

    fn wall(&self) -> NaiveDateTime {
        super::super::clock::wall_after(self.start, self.now)
    }

    fn clock(&self) -> String {
        self.wall().format("%H:%M:%S").to_string()
    }

    fn tick(&mut self, doing: Doing) -> Vec<Cue> {
        self.now += SECOND;
        match doing {
            Doing::Typing => self.last_touch = self.now,
            Doing::Reading if (self.now / SECOND).is_multiple_of(20) => self.last_touch = self.now,
            _ => {}
        }
        let idle = self.now - self.last_touch;
        let presence = if std::mem::take(&mut self.slept) {
            Presence::Slept
        } else if idle >= AWAY_AFTER {
            Presence::Away {
                since: self.last_touch,
            }
        } else {
            Presence::Present { idle }
        };
        let i = Inputs {
            now: self.now,
            wall: self.wall(),
            presence,
            idle_real: idle,
            switched_real: self.now - self.last_switch,
            signals: self.signals,
            level: self.level,
            enabled: self.enabled,
            speed: 1.0,
            settings_open: self.settings_open,
        };
        let cues = self.m.step(&i);
        for c in &cues {
            if !matches!(c, Cue::Status { .. }) {
                self.log.push((self.clock(), c.clone()));
            }
        }
        cues.into_iter()
            .filter(|c| !matches!(c, Cue::Status { .. }))
            .collect()
    }

    /// Runs for `d`, returning every cue other than status.
    fn run(&mut self, d: Millis, doing: Doing) -> Vec<Cue> {
        let mut all = Vec::new();
        for _ in 0..d / SECOND {
            all.extend(self.tick(doing));
        }
        all
    }

    /// Runs until the first cue, or `d` passes. Returns it and when.
    fn until_cue(&mut self, d: Millis, doing: Doing) -> Option<(Millis, Cue)> {
        for _ in 0..d / SECOND {
            if let Some(c) = self.tick(doing).into_iter().next() {
                return Some((self.now, c));
            }
        }
        None
    }

    fn switch_window(&mut self) {
        self.last_switch = self.now;
    }

    fn sleep(&mut self, d: Millis) {
        self.now += d;
        self.slept = true;
    }

    /// Steps the minute counter until the phase is `Due`.
    fn reach_due(&mut self) {
        for _ in 0..(3 * 3600) {
            self.tick(Doing::Typing);
            if matches!(self.m.phase, Phase::Due { .. }) {
                return;
            }
        }
        panic!("never due");
    }
}

fn stretch(c: &Cue) -> bool {
    matches!(c, Cue::Stretch { .. })
}

// ── Warmup ────────────────────────────────────────────────────────────────

#[test]
fn warmup_lasts_fifteen_minutes_of_presence() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(14 * MINUTE, Doing::Typing);
    assert_eq!(s.m.phase, Phase::Warmup);
    assert_eq!(
        s.m.quiet(&Signals::default(), s.wall()),
        Some(Quiet::Warmup)
    );
    s.run(2 * MINUTE, Doing::Typing);
    assert_eq!(s.m.phase, Phase::Sitting);
}

// ── Sitting → Due → Nudge 1 ───────────────────────────────────────────────

#[test]
fn due_at_fifty_minutes_waits_for_a_pause() {
    let mut s = Sim::new("2026-12-22 08:30");
    let cues = s.run(52 * MINUTE, Doing::Typing);
    assert!(cues.is_empty(), "nothing while typing: {cues:?}");
    assert!(matches!(s.m.phase, Phase::Due { .. }));
    // A pause: the first touchless three seconds.
    let (_, c) = s.until_cue(MINUTE, Doing::Reading).expect("a stretch");
    assert_eq!(
        c,
        Cue::Stretch {
            quiet: false,
            line: Some(Line {
                key: "move.long",
                n: 1
            })
        }
    );
}

#[test]
fn switching_windows_is_a_pause() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    assert!(s.run(5 * MINUTE, Doing::Typing).is_empty());
    s.switch_window();
    let c = s.tick(Doing::Typing);
    assert!(c.iter().any(stretch), "{c:?}");
}

#[test]
fn forty_minutes_without_a_pause_is_a_silent_stretch_and_never_a_perch() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    let due = s.now;
    let (when, c) = s.until_cue(60 * MINUTE, Doing::Typing).unwrap();
    assert_eq!(when - due, FOCUS_WAIT);
    assert_eq!(
        c,
        Cue::Stretch {
            quiet: true,
            line: None
        }
    );
    // Two more hours of typing: no perch, ever; the ladder gives up instead.
    let cues = s.run(2 * 60 * MINUTE, Doing::Typing);
    assert!(!cues.iter().any(|c| matches!(c, Cue::PerchOnActive { .. })));
    assert!(cues.contains(&Cue::Release));
}

// ── Nudge 1 → 2 → 3 → give up ─────────────────────────────────────────────

#[test]
fn the_ladder_climbs_on_its_gaps_and_gives_up_after_thirty_minutes() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    let (t1, _) = s.until_cue(MINUTE, Doing::Reading).unwrap();
    let (t2, c2) = s.until_cue(20 * MINUTE, Doing::Reading).unwrap();
    assert!(matches!(
        c2,
        Cue::PerchOnActive {
            line: Some(Line {
                key: "perch.long",
                n: 1
            })
        }
    ));
    // Ten minutes, and the first pause after.
    assert!((10 * MINUTE..10 * MINUTE + 21 * SECOND).contains(&(t2 - t1)));
    let (t3, c3) = s.until_cue(20 * MINUTE, Doing::Reading).unwrap();
    assert_eq!(c3, Cue::Doze);
    assert_eq!(t3 - t2, 10 * MINUTE);
    let (t4, c4) = s.until_cue(40 * MINUTE, Doing::Reading).unwrap();
    assert_eq!(c4, Cue::Release);
    assert_eq!(t4 - t3, GIVE_UP_AFTER);
    // Sitting clock kept; the next reminder is a whole period away, not now.
    assert_eq!(s.m.phase, Phase::Sitting);
    assert!(s.run(49 * MINUTE, Doing::Reading).is_empty());
    let c = s.run(2 * MINUTE, Doing::Reading);
    assert!(c.iter().any(stretch), "{c:?}");
}

#[test]
fn the_window_perch_is_capped_per_day() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.level = Level::Light; // four a day
    s.m.today.perches = 4;
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    let cues = s.run(31 * MINUTE, Doing::Reading);
    assert!(!cues.iter().any(|c| matches!(c, Cue::PerchOnActive { .. })));
    assert_eq!(cues, vec![Cue::Release]);
}

// ── Flick ─────────────────────────────────────────────────────────────────

#[test]
fn a_flick_snoozes_and_says_so_three_times_at_most() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    let (now, wall) = (s.now, s.wall());
    let c = s.m.flicked(now, wall);
    assert_eq!(c[0], Cue::Release);
    assert_eq!(
        c[1],
        Cue::Say {
            line: Line {
                key: "snooze",
                n: 1
            }
        }
    );
    assert_eq!(s.m.today.snoozes, 1);
    // Light: 25 minutes, then due again and the next pause.
    assert!(s.run(25 * MINUTE - SECOND, Doing::Reading).is_empty());
    let (_, c) = s.until_cue(MINUTE, Doing::Reading).unwrap();
    assert!(stretch(&c));
    // After three shown, the flick is silent.
    for _ in 0..3 {
        s.m.said("snooze");
    }
    let (now, wall) = (s.now, s.wall());
    assert_eq!(s.m.flicked(now, wall), vec![Cue::Release]);
}

#[test]
fn a_flick_when_nothing_is_asked_is_just_a_throw() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(20 * MINUTE, Doing::Typing);
    let (now, wall) = (s.now, s.wall());
    assert!(s.m.flicked(now, wall).is_empty());
    assert_eq!(s.m.today.snoozes, 0);
}

// ── Quiet ─────────────────────────────────────────────────────────────────

#[test]
fn quiet_starting_mid_reminder_releases_and_waits_again() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    s.signals.call = true;
    let c = s.run(2 * SECOND, Doing::Reading);
    assert_eq!(c, vec![Cue::Release]);
    // An hour's call: nothing, and sitting goes on being counted.
    let sat = s.m.sat;
    assert!(s.run(60 * MINUTE, Doing::Reading).is_empty());
    assert!(s.m.sat >= sat + 59 * MINUTE);
    assert_eq!(
        s.m.today.quiet.get("call").copied().unwrap_or(0) / MINUTE,
        60
    );
    // Off the call: the first pause, not the silent version straight away.
    s.signals.call = false;
    let (_, c) = s.until_cue(MINUTE, Doing::Reading).unwrap();
    assert!(matches!(c, Cue::Stretch { quiet: false, .. }));
}

#[test]
fn quiet_ends_and_typing_waits_forty_minutes_from_then() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.signals.fullscreen = true;
    s.run(70 * MINUTE, Doing::Typing);
    s.signals.fullscreen = false;
    let start = s.now;
    let (when, c) = s.until_cue(60 * MINUTE, Doing::Typing).unwrap();
    assert_eq!(when - start, FOCUS_WAIT);
    assert!(matches!(c, Cue::Stretch { quiet: true, .. }));
}

#[test]
fn reasons_are_ranked() {
    let m = Machine::new(NaiveDate::from_ymd_opt(2026, 12, 22).unwrap());
    let all = Signals {
        call: true,
        presenting: true,
        fullscreen: true,
        focus: true,
        video: true,
        playing: true,
        pond: true,
    };
    let w = at("2026-12-22 10:00");
    assert_eq!(m.quiet(&all, w), Some(Quiet::Call));
    let video_only = Signals {
        video: true,
        ..Signals::default()
    };
    assert_eq!(m.quiet(&video_only, w), Some(Quiet::Video));
    // The frog's own warmup is the weakest reason there is.
    assert_eq!(m.quiet(&Signals::default(), w), Some(Quiet::Warmup));
}

#[test]
fn the_tray_quiet_hour_holds_and_then_lets_go() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    let until = s.wall() + chrono::TimeDelta::hours(1);
    s.m.set_quiet_until(Some(until));
    assert!(s.run(59 * MINUTE, Doing::Reading).is_empty());
    let c = s.run(2 * MINUTE, Doing::Reading);
    assert!(c.iter().any(stretch));
    assert_eq!(s.m.quiet_until, None);
}

#[test]
fn the_big_pond_open_blocks_nudges_and_not_breaks() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.signals.pond = true;
    assert!(s.run(10 * MINUTE, Doing::Reading).is_empty());
    s.run(5 * MINUTE, Doing::Away);
    let c = s.run(2 * SECOND, Doing::Typing);
    assert!(c.iter().any(|c| matches!(c, Cue::Reward { .. })), "{c:?}");
}

// ── Away and breaks ───────────────────────────────────────────────────────

#[test]
fn back_after_three_minutes_is_a_reminded_break() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    s.run(6 * MINUTE, Doing::Away);
    let c = s.run(2 * SECOND, Doing::Typing);
    assert_eq!(
        c,
        vec![
            Cue::Release,
            Cue::Reward {
                kind: Kind::Prompted,
                minutes: 6
            }
        ]
    );
    assert_eq!(s.m.phase, Phase::Sitting);
    assert!(s.m.sat < 5 * SECOND);
    assert_eq!(s.m.today.breaks, 1);
}

#[test]
fn back_within_three_minutes_changes_nothing() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(30 * MINUTE, Doing::Typing);
    let sat = s.m.sat;
    s.run(2 * MINUTE + 50 * SECOND, Doing::Away);
    let c = s.run(SECOND, Doing::Typing);
    assert!(c.is_empty(), "{c:?}");
    assert!(s.m.sat >= sat, "sitting kept");
    assert_eq!(s.m.today.breaks, 0);
}

#[test]
fn getting_up_before_being_asked_is_unprompted() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(35 * MINUTE, Doing::Typing);
    s.run(8 * MINUTE, Doing::Away);
    let c = s.run(SECOND, Doing::Typing);
    assert_eq!(
        c,
        vec![Cue::Reward {
            kind: Kind::Unprompted,
            minutes: 8
        }]
    );
    assert_eq!(s.m.today.unprompted, 1);
}

#[test]
fn a_few_minutes_at_the_desk_between_breaks_is_not_rewarded() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(5 * MINUTE, Doing::Typing);
    s.run(5 * MINUTE, Doing::Away);
    assert!(s.run(SECOND, Doing::Typing).is_empty());
    assert_eq!(s.m.today.breaks, 0);
    // But the sitting clock did start over: they were away.
    assert!(s.m.sat < 2 * SECOND);
}

#[test]
fn a_video_playing_is_not_a_break() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(30 * MINUTE, Doing::Typing);
    s.signals.video = true;
    s.run(20 * MINUTE, Doing::Away);
    s.signals.video = false;
    assert!(s.run(SECOND, Doing::Typing).is_empty());
    assert!(s.m.sat >= 49 * MINUTE, "watching is sitting");
}

#[test]
fn an_unknown_player_is_not_a_break_and_not_a_reason_to_be_quiet() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.signals.playing = true;
    s.run(30 * MINUTE, Doing::Typing);
    s.run(20 * MINUTE, Doing::Away);
    assert!(s.m.sat >= 49 * MINUTE, "watching a tab is sitting");
    // Due, and asked: an unknown player does not hold the reminder back.
    let (_, c) = s.until_cue(5 * MINUTE, Doing::Reading).expect("reminded");
    assert!(matches!(c, Cue::Stretch { .. }), "{c:?}");
}

#[test]
fn a_sleep_is_no_break_and_a_new_session() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    s.sleep(40 * MINUTE);
    let c = s.run(SECOND, Doing::Typing);
    assert_eq!(c, vec![Cue::Release]);
    assert_eq!(s.m.phase, Phase::Warmup);
    assert_eq!(s.m.today.breaks, 0);
}

#[test]
fn a_sleep_overnight_closes_the_day() {
    let mut s = Sim::new("2026-12-22 17:00");
    s.run(60 * MINUTE, Doing::Typing);
    s.m.take_events();
    s.sleep(15 * 60 * MINUTE); // to 09:00 tomorrow
    s.run(SECOND, Doing::Typing);
    let ev = s.m.take_events();
    let day = ev.iter().find_map(|(_, e)| match e {
        Event::Day { today } => Some(today.clone()),
        _ => None,
    });
    let day = day.expect("the day closed");
    assert_eq!(day.day.unwrap().to_string(), "2026-12-22");
    assert!(day.line().is_some());
    assert_eq!(s.m.today.day.unwrap().to_string(), "2026-12-23");
    assert_eq!(s.m.today.breaks, 0);
}

#[test]
fn away_across_four_am_is_a_new_day_and_no_reward() {
    let mut s = Sim::new("2026-12-23 02:00");
    s.run(60 * MINUTE, Doing::Typing);
    s.run(2 * 60 * MINUTE, Doing::Away); // to 05:00
    let c = s.run(SECOND, Doing::Typing);
    assert!(!c.iter().any(|c| matches!(c, Cue::Reward { .. })));
    assert_eq!(s.m.phase, Phase::Warmup);
    assert_eq!(s.m.today.day.unwrap().to_string(), "2026-12-23");
}

#[test]
fn working_through_four_am_rolls_the_counters_not_the_session() {
    let mut s = Sim::new("2026-12-23 03:30");
    s.run(40 * MINUTE, Doing::Typing);
    assert_eq!(s.m.today.day.unwrap().to_string(), "2026-12-23");
    assert_eq!(s.m.phase, Phase::Sitting);
    assert!(s.m.sat >= 39 * MINUTE);
}

// ── Level, teaching, disabled ─────────────────────────────────────────────

#[test]
fn each_level_has_its_own_due() {
    for (level, due) in [
        (Level::Light, 50),
        (Level::Medium, 45),
        (Level::Diligent, 40),
    ] {
        let mut s = Sim::new("2026-12-22 08:30");
        s.level = level;
        s.reach_due();
        assert_eq!(s.now / MINUTE, due, "{level:?}");
    }
}

#[test]
fn changing_level_mid_sitting_moves_the_due() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(42 * MINUTE, Doing::Typing);
    assert_eq!(s.m.phase, Phase::Sitting);
    s.level = Level::Diligent;
    s.tick(Doing::Typing);
    assert!(matches!(s.m.phase, Phase::Due { .. }));
}

#[test]
fn words_come_three_long_three_short_then_none() {
    let mut s = Sim::new("2026-12-22 08:30");
    let mut keys = Vec::new();
    for _ in 0..8 {
        s.reach_due();
        let (_, c) = s.until_cue(MINUTE, Doing::Reading).unwrap();
        let Cue::Stretch { line, .. } = c else {
            panic!("{c:?}")
        };
        if let Some(l) = &line {
            s.m.said(l.key);
        }
        keys.push(line.map(|l| l.key));
        // A break, to start over.
        s.run(4 * MINUTE, Doing::Away);
        s.run(SECOND, Doing::Typing);
    }
    assert_eq!(
        keys,
        vec![
            Some("move.long"),
            Some("move.long"),
            Some("move.long"),
            Some("move.short"),
            Some("move.short"),
            Some("move.short"),
            None,
            None
        ]
    );
    s.m.reset_teaching();
    assert!(s.m.said.is_empty());
}

#[test]
fn a_line_not_shown_is_not_counted() {
    let mut s = Sim::new("2026-12-22 08:30");
    for _ in 0..5 {
        s.reach_due();
        let (_, c) = s.until_cue(MINUTE, Doing::Reading).unwrap();
        // The overlay was hidden: never calls `said`.
        assert!(matches!(
            c,
            Cue::Stretch {
                line: Some(Line {
                    key: "move.long",
                    n: 1
                }),
                ..
            }
        ));
        s.run(4 * MINUTE, Doing::Away);
        s.run(SECOND, Doing::Typing);
    }
}

#[test]
fn switched_off_it_never_reminds_and_still_rewards_nothing() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.enabled = false;
    let c = s.run(3 * 60 * MINUTE, Doing::Reading);
    assert!(c.is_empty(), "{c:?}");
}

#[test]
fn switching_off_mid_reminder_releases() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    s.enabled = false;
    assert_eq!(s.run(2 * SECOND, Doing::Reading), vec![Cue::Release]);
}

// ── Backoff ───────────────────────────────────────────────────────────────

#[test]
fn three_days_of_flicks_in_one_hour_push_that_hour_back() {
    let mut s = Sim::new("2026-12-22 14:10");
    for _ in 0..3 {
        s.m.today.flick_hours |= 1 << 15;
        let next = s.m.today.day.unwrap().succ_opt().unwrap();
        let wall = next.and_hms_opt(9, 0, 0).unwrap();
        s.m.close_day(wall, next);
    }
    assert_eq!(s.m.backoff.get(&15), Some(&3));
    assert_eq!(s.m.threshold(at("2026-12-25 15:20")), 65 * MINUTE);
    assert_eq!(s.m.threshold(at("2026-12-25 14:20")), 50 * MINUTE);
    // A reminded break taken in that hour eases it back.
    s.m.today.break_hours |= 1 << 15;
    let next = s.m.today.day.unwrap().succ_opt().unwrap();
    s.m.close_day(next.and_hms_opt(9, 0, 0).unwrap(), next);
    assert_eq!(s.m.backoff.get(&15), Some(&2));
}

// ── Restart ───────────────────────────────────────────────────────────────

#[test]
fn an_update_while_away_still_rewards_the_break() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    s.run(4 * MINUTE, Doing::Away);
    let saved = s.m.saved(s.now, s.wall());
    // The new version starts a minute later, its care clock at the epoch.
    let wall = s.wall() + chrono::TimeDelta::minutes(1);
    let epoch = crate::care::clock::EPOCH;
    let mut m = Machine::restore(saved, epoch, wall);
    let r = m.resting.expect("still resting");
    assert!(r.prompted);
    let i = Inputs {
        now: epoch + SECOND,
        wall: wall + chrono::TimeDelta::seconds(1),
        presence: Presence::Present { idle: 0 },
        idle_real: 0,
        switched_real: 60_000,
        signals: Signals::default(),
        level: Level::Light,
        enabled: true,
        speed: 1.0,
        settings_open: false,
    };
    let c = m.step(&i);
    assert!(
        c.iter().any(|c| matches!(
            c,
            Cue::Reward {
                kind: Kind::Prompted,
                ..
            }
        )),
        "{c:?}"
    );
}

#[test]
fn an_old_session_is_not_resumed() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(40 * MINUTE, Doing::Typing);
    let saved = s.m.saved(s.now, s.wall());
    let m = Machine::restore(saved.clone(), 0, s.wall() + chrono::TimeDelta::hours(2));
    assert_eq!(m.phase, Phase::Warmup);
    assert_eq!(m.sat, 0);
    // The day's counters are kept all the same.
    assert_eq!(m.today, saved.today);
    let m = Machine::restore(saved, 0, s.wall() + chrono::TimeDelta::minutes(3));
    assert_eq!(m.phase, Phase::Sitting);
    assert!(m.sat >= 39 * MINUTE);
}

#[test]
fn a_day_that_closed_while_the_app_was_off_is_written_on_start() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(40 * MINUTE, Doing::Typing);
    let saved = s.m.saved(s.now, s.wall());
    let mut m = Machine::restore(saved, 0, at("2026-12-23 09:00"));
    let ev = m.take_events();
    assert!(ev.iter().any(|(_, e)| matches!(e, Event::Day { .. })));
    assert_eq!(m.today.day.unwrap().to_string(), "2026-12-23");
}

// ── A day with the frog (UX section 3) ────────────────────────────────────

#[test]
fn a_day_with_the_frog() {
    let mut s = Sim::new("2026-12-22 08:30");
    let said = |s: &mut Sim, c: &Cue| {
        if let Cue::Stretch { line: Some(l), .. }
        | Cue::PerchOnActive { line: Some(l) }
        | Cue::Say { line: l } = c
        {
            s.m.said(l.key);
        }
    };
    // 08:30–09:22 typing; nothing in the warmup, nothing while typing past due.
    assert!(s.run(52 * MINUTE, Doing::Typing).is_empty());
    // 09:22–09:24 still typing.
    assert!(s.run(2 * MINUTE, Doing::Typing).is_empty());
    // 09:24 a pause: stretch, with the long line, the first time.
    let (_, c) = s.until_cue(MINUTE, Doing::Reading).unwrap();
    assert!(matches!(
        c,
        Cue::Stretch {
            quiet: false,
            line: Some(Line {
                key: "move.long",
                n: 1
            })
        }
    ));
    said(&mut s, &c);
    // 09:34 still working: up onto the window.
    let (_, c) = s.until_cue(11 * MINUTE, Doing::Reading).unwrap();
    assert!(matches!(c, Cue::PerchOnActive { .. }));
    said(&mut s, &c);
    // 09:37 coffee, back 09:43: a reminded break, sitting from zero.
    s.run(3 * MINUTE, Doing::Reading);
    s.run(6 * MINUTE, Doing::Away);
    let c = s.run(SECOND, Doing::Typing);
    assert_eq!(
        c,
        vec![
            Cue::Release,
            Cue::Reward {
                kind: Kind::Prompted,
                minutes: 6
            }
        ]
    );
    // 10:30 an hour's call, then 11:31 the first pause after it.
    s.run(47 * MINUTE, Doing::Typing);
    s.signals.call = true;
    assert!(s.run(61 * MINUTE, Doing::Reading).is_empty());
    s.signals.call = false;
    let (_, c) = s.until_cue(MINUTE, Doing::Reading).unwrap();
    assert!(matches!(c, Cue::Stretch { quiet: false, .. }));
    // 11:32 lunch, before rung 2: a reminded break.
    s.run(45 * MINUTE, Doing::Away);
    let c = s.run(SECOND, Doing::Typing);
    assert!(c.contains(&Cue::Reward {
        kind: Kind::Prompted,
        minutes: 45
    }));
    // 12:17–14:40 work with breaks of their own... here: 35 minutes, then up.
    s.run(35 * MINUTE, Doing::Typing);
    s.run(8 * MINUTE, Doing::Away);
    let c = s.run(SECOND, Doing::Typing);
    assert_eq!(
        c,
        vec![Cue::Reward {
            kind: Kind::Unprompted,
            minutes: 8
        }]
    );
    // Due again, a flick: snoozed for 25 minutes.
    s.reach_due();
    let (_, c) = s.until_cue(MINUTE, Doing::Reading).unwrap();
    assert!(stretch(&c));
    let (now, wall) = (s.now, s.wall());
    let c = s.m.flicked(now, wall);
    assert!(c.contains(&Cue::Release));
    // A break; then 90 minutes of unbroken typing: a silent stretch, no perch.
    s.run(5 * MINUTE, Doing::Away);
    s.run(SECOND, Doing::Typing);
    let cues = s.run(90 * MINUTE + 5 * MINUTE, Doing::Typing);
    assert_eq!(
        cues,
        vec![Cue::Stretch {
            quiet: true,
            line: None
        }]
    );
    assert_eq!(s.m.today.breaks, 4);
    assert_eq!(s.m.today.unprompted, 1);
    assert_eq!(s.m.today.snoozes, 1);
    assert_eq!(s.m.today.perches, 1);
}

#[test]
fn flicked_again_and_again_never_gets_louder() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    for _ in 0..12 {
        let (_, c) = s.until_cue(30 * MINUTE, Doing::Reading).unwrap();
        assert!(stretch(&c), "only ever a stretch: {c:?}");
        let (now, wall) = (s.now, s.wall());
        s.m.flicked(now, wall);
    }
    assert_eq!(s.m.today.perches, 0);
}

#[test]
fn a_sleep_in_the_middle_of_rung_two() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    s.until_cue(20 * MINUTE, Doing::Reading).unwrap();
    assert!(matches!(s.m.phase, Phase::Nudge { rung: 2, .. }));
    s.sleep(30 * MINUTE);
    assert_eq!(s.run(SECOND, Doing::Typing), vec![Cue::Release]);
    // Due fifty minutes into the new session (the warmup is part of them),
    // and back at the first rung, not the second.
    assert!(s.run(49 * MINUTE, Doing::Reading).is_empty());
    let (_, c) = s.until_cue(3 * MINUTE, Doing::Reading).unwrap();
    assert!(stretch(&c));
}

#[test]
fn status_changes_are_sent_once() {
    let mut s = Sim::new("2026-12-22 08:30");
    let mut statuses = 0;
    for _ in 0..(20 * 60) {
        s.now += SECOND;
        s.last_touch = s.now;
        let i = Inputs {
            now: s.now,
            wall: s.wall(),
            presence: Presence::Present { idle: 0 },
            idle_real: 0,
            switched_real: 99_999,
            signals: Signals::default(),
            level: Level::Light,
            enabled: true,
            speed: 1.0,
            settings_open: false,
        };
        statuses +=
            s.m.step(&i)
                .iter()
                .filter(|c| matches!(c, Cue::Status { .. }))
                .count();
    }
    // Warmup at the start, then nothing to say once warmup ends.
    assert_eq!(statuses, 2);
}

/// At 60x one ordinary tick is a care minute, and all of it is sitting: the
/// cap on a tick is there for a stalled thread, and it is a real-time cap.
/// (It was a care-time cap once, and a sped-up warmup took four times as long.)
#[test]
fn a_fast_clock_counts_every_minute() {
    let start = at("2026-12-22 09:00");
    let mut m = Machine::new(work_day(start));
    for k in 0..=16u64 {
        let i = Inputs {
            now: k * MINUTE,
            wall: super::super::clock::wall_after(start, k * MINUTE),
            presence: Presence::Present { idle: 0 },
            idle_real: 0,
            switched_real: 60_000,
            signals: Signals::default(),
            level: Level::Light,
            enabled: true,
            speed: 60.0,
            settings_open: false,
        };
        m.step(&i);
    }
    assert_eq!(m.sat, 16 * MINUTE);
}

// ── the first meeting (UX 13)

fn new_frog(start: &str) -> Sim {
    let mut s = Sim::new(start);
    s.m.greeted = false;
    s
}

fn hellos(cues: &[Cue]) -> Vec<&'static str> {
    cues.iter()
        .filter_map(|c| match c {
            Cue::Say { line } if line.key.starts_with("hello") => Some(line.key),
            _ => None,
        })
        .collect()
}

/// Both lines, once, at the first touch — and again on the next run only if
/// the overlay never said the second one.
#[test]
fn says_hello_once_at_the_first_touch() {
    let mut s = new_frog("2026-12-22 09:00");
    assert_eq!(
        hellos(&s.run(5 * SECOND, Doing::Typing)),
        ["hello1", "hello2"]
    );
    assert!(hellos(&s.run(MINUTE, Doing::Typing)).is_empty());
    // The overlay reloaded before showing them: they go out again.
    s.m.overlay_ready();
    assert_eq!(
        hellos(&s.run(2 * SECOND, Doing::Typing)),
        ["hello1", "hello2"]
    );
    s.m.said("hello1");
    s.m.said("hello2");
    assert!(s.m.greeted);
    s.m.overlay_ready();
    assert!(hellos(&s.run(MINUTE, Doing::Typing)).is_empty());
}

#[test]
fn hello_waits_for_the_settings_window_and_for_a_call() {
    let mut s = new_frog("2026-12-22 09:00");
    s.settings_open = true;
    assert!(hellos(&s.run(30 * SECOND, Doing::Typing)).is_empty());
    s.settings_open = false;
    s.signals.call = true;
    assert!(hellos(&s.run(30 * SECOND, Doing::Typing)).is_empty());
    s.signals.call = false;
    assert_eq!(
        hellos(&s.run(3 * SECOND, Doing::Typing)),
        ["hello1", "hello2"]
    );
}

/// Nobody at the machine: a frog saying hello to an empty room has not met
/// anybody. Reading without touching anything for a while is the same.
#[test]
fn hello_waits_for_somebody_to_be_there() {
    let mut s = new_frog("2026-12-22 09:00");
    // The last touch was a few seconds before the frog started.
    s.now = 3 * SECOND;
    assert!(hellos(&s.run(10 * MINUTE, Doing::Away)).is_empty());
    assert_eq!(
        hellos(&s.run(3 * SECOND, Doing::Typing)),
        ["hello1", "hello2"]
    );
}

/// "Explain again from the start" is for the next person, so it says hello too.
#[test]
fn resetting_the_teaching_says_hello_again_and_talks_in_full() {
    let mut s = Sim::new("2026-12-22 08:00");
    for _ in 0..6 {
        s.m.said("move.long");
    }
    s.m.reset_teaching();
    assert_eq!(
        hellos(&s.run(3 * SECOND, Doing::Typing)),
        ["hello1", "hello2"]
    );
    s.reach_due();
    let cues = s.run(10 * SECOND, Doing::Reading);
    let stretch = cues.iter().find_map(|c| match c {
        Cue::Stretch { line, .. } => Some(line.clone()),
        _ => None,
    });
    assert_eq!(
        stretch,
        Some(Some(Line {
            key: "move.long",
            n: 1
        }))
    );
}

// ── Updating ──────────────────────────────────────────────────────────────

#[test]
fn an_update_waits_for_three_minutes_away_and_no_reminder() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.run(20 * MINUTE, Doing::Typing);
    assert!(!s.m.may_update(s.now), "at the desk");
    let left = s.now;
    // Away is only noticed after AWAY_AFTER; the three minutes count from the
    // last touch, not from when the absence was noticed.
    while s.now - left < UPDATE_AWAY - SECOND {
        s.tick(Doing::Away);
        assert!(!s.m.may_update(s.now), "too soon at {}", s.clock());
    }
    s.run(2 * SECOND, Doing::Away);
    assert!(s.m.may_update(s.now), "three minutes away");
    s.tick(Doing::Typing);
    assert!(!s.m.may_update(s.now), "back");
}

#[test]
fn an_update_is_not_put_in_while_a_reminder_is_out() {
    let mut s = Sim::new("2026-12-22 08:30");
    s.reach_due();
    s.until_cue(MINUTE, Doing::Reading).unwrap();
    assert!(s.m.nudging());
    s.run(10 * MINUTE, Doing::Away);
    assert!(!s.m.may_update(s.now));
}

#[test]
fn an_occasion_waits_for_a_gap_and_is_said_once() {
    let mut s = Sim::new("2027-01-02 09:00");
    s.run(20 * MINUTE, Doing::Typing);
    s.m.offer("newyear.greet");
    let invite = |c: &[Cue]| c.iter().filter(|c| matches!(c, Cue::Invite { .. })).count();
    assert_eq!(invite(&s.run(MINUTE, Doing::Typing)), 0, "not mid-sentence");
    s.signals.call = true;
    assert_eq!(
        invite(&s.run(2 * MINUTE, Doing::Reading)),
        0,
        "not in a call"
    );
    s.signals.call = false;
    let c = s.run(MINUTE, Doing::Reading);
    assert_eq!(
        c.iter()
            .filter(|c| **c
                == Cue::Invite {
                    key: "newyear.greet".into(),
                    river: false,
                    gesture: false,
                })
            .count(),
        1
    );
    assert_eq!(invite(&s.run(10 * MINUTE, Doing::Reading)), 0, "once");
}

#[test]
fn an_occasion_does_not_talk_over_a_reminder() {
    let mut s = Sim::new("2027-01-02 09:00");
    // Sit until a reminder is out.
    let first = s.until_cue(180 * MINUTE, Doing::Reading);
    assert!(matches!(first, Some((_, Cue::Stretch { .. }))), "{first:?}");
    s.m.offer("newyear.greet");
    let c = s.run(5 * MINUTE, Doing::Reading);
    assert!(!c.iter().any(|c| matches!(c, Cue::Invite { .. })), "{c:?}");
    // The break, and back: now it can be said.
    s.run(5 * MINUTE, Doing::Away);
    let c = s.run(2 * MINUTE, Doing::Reading);
    assert!(c.iter().any(|c| matches!(c, Cue::Reward { .. })));
    assert!(c.iter().any(|c| matches!(c, Cue::Invite { .. })), "{c:?}");
}
