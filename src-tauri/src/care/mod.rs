//! Taking care of the person at the desk: when to remind them to get up, and
//! what a break is worth.
//!
//! The rules are pure (`machine.rs`) and the clocks are in `clock.rs`; this file
//! wires them to the app. One thread, once a second: read presence and the
//! quiet signals, step the machine, send what it says to the overlay as `care`
//! events, write the journal, and save `care.json` every few minutes and after
//! anything that matters.
//!
//! The overlay can reload at any moment (a new frog size rebuilds it, Vite
//! reloads it in development), so it never holds the truth: on load it calls
//! `care_ready` and is sent a `care-snapshot` of where the frog should be.

pub mod clock;
pub mod days;
pub mod festive;
pub mod garden;
pub mod journal;
pub mod machine;
pub mod play;
#[allow(dead_code)] // the overlay's half reads the rest (M2-07..)
pub mod pond;
pub mod pond_store;
pub mod presence;
pub mod region;
pub mod signals;
pub mod state;
pub mod tet_table;

use crate::desktop::{now_ms, Edge, Shared, Shelf};
use crate::platform;
use clock::Clock;
use garden::{Garden, Part};
use machine::{Cue, Event, Inputs, Level, Machine, Signals};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// What a break did for Leaf Hop, for the loop to pass on.
enum Hop {
    /// Nothing: invitations are off.
    None,
    /// The pond is open: it is told, and opens the river mouth itself.
    Pond,
    /// The invitation went into the cues.
    Invited,
}

/// Saved at least this often (real time), and after every break or snooze.
const SAVE_EVERY: Duration = Duration::from_secs(5 * 60);

pub struct Care {
    pub machine: Mutex<Machine>,
    pub clock: Clock,
    /// What the quiet watcher last read, plus whether the big pond is open.
    pub signals: Mutex<Signals>,
    enabled: AtomicBool,
    level: AtomicU8,
    dir: PathBuf,
    dirty: AtomicBool,
    /// An update is taking over: the new build owns the data files now, and
    /// this one must not write over what it writes.
    handed_over: AtomicBool,
    /// The overlay has called `care_ready` at least once.
    ready: AtomicBool,
    /// The pond. Locked after `machine` whenever both are held.
    pub garden: Mutex<Garden>,
    /// Whose lunar new year and why, for the settings window.
    lunar: Mutex<Lunar>,
    /// Leaf Hop's ticket and records. Locked after `machine`.
    play: Mutex<play::Play>,
    /// "Leaf Hop invites" in the settings: off, no ticket and no invitation.
    hop_on: AtomicBool,
    /// The invitation was clicked: the pond opens at the river mouth.
    river_next: AtomicBool,
}

/// What the settings window says under "Lunar New Year". The region goes no
/// further than this machine's own settings window.
#[derive(Clone, Debug, Serialize)]
pub struct Lunar {
    pub on: bool,
    #[serde(flatten)]
    pub why: region::Reason,
    pub region: Option<String>,
}

impl Care {
    pub fn new(dir: PathBuf, enabled: bool, level: Level) -> Arc<Self> {
        let clock = Clock::from_env();
        let saved = state::load(&dir);
        let machine = Machine::restore(saved, clock.now(), clock.wall());
        // Read back from pond.json when there is one; only a new pond uses it.
        let seed = (now_ms() as u32) ^ std::process::id().rotate_left(16);
        let garden = Garden::open(&dir, clock::work_day(clock.wall()), clock.wall(), seed);
        let play = play::load(&dir);
        Arc::new(Self {
            machine: Mutex::new(machine),
            clock,
            signals: Mutex::new(Signals::default()),
            enabled: AtomicBool::new(enabled),
            level: AtomicU8::new(level as u8),
            dir,
            dirty: AtomicBool::new(true),
            handed_over: AtomicBool::new(false),
            ready: AtomicBool::new(false),
            garden: Mutex::new(garden),
            lunar: Mutex::new(Lunar {
                on: false,
                why: region::Reason::Setting,
                region: None,
            }),
            play: Mutex::new(play),
            hop_on: AtomicBool::new(true),
            river_next: AtomicBool::new(false),
        })
    }

    /// Whose lunar new year, if any: the setting, then the region Windows is
    /// set to, then the language. Logged with the reason, never the region
    /// itself unless it decided.
    pub fn set_lunar(&self, setting: &str, lang: &str) {
        let region = platform::region();
        let (zone, why) = region::tet_zone(region::Lunar::parse(setting), region.as_deref(), lang);
        crate::log(&format!("lunar new year: {zone:?} ({why:?})"));
        {
            let mut g = self.garden.lock().unwrap();
            g.set_zone(zone);
            g.resend();
        }
        *self.lunar.lock().unwrap() = Lunar {
            on: zone.is_some(),
            why,
            region,
        };
    }

    pub fn lunar(&self) -> Lunar {
        self.lunar.lock().unwrap().clone()
    }

    pub fn set_settings(&self, enabled: bool, level: Level) {
        self.enabled.store(enabled, Ordering::Relaxed);
        self.level.store(level as u8, Ordering::Relaxed);
    }

    pub fn set_hop(&self, on: bool) {
        self.hop_on.store(on, Ordering::Relaxed);
    }

    fn level(&self) -> Level {
        match self.level.load(Ordering::Relaxed) {
            1 => Level::Medium,
            2 => Level::Diligent,
            _ => Level::Light,
        }
    }

    pub fn mark_dirty(&self) {
        self.dirty.store(true, Ordering::Relaxed);
    }

    pub fn save(&self) {
        if self.handed_over.load(Ordering::SeqCst) {
            return;
        }
        let saved = {
            let m = self.machine.lock().unwrap();
            m.saved(self.clock.now(), self.clock.wall())
        };
        if state::save(&self.dir, &saved).is_ok() {
            self.dirty.store(false, Ordering::Relaxed);
        }
    }

    /// Writes what the machine has to say for the record.
    fn record(&self, events: Vec<(chrono::NaiveDateTime, Event)>) {
        for (t, e) in events {
            if let Event::Day { today } = &e {
                if let Some(line) = today.line() {
                    let _ = days::append(&days::path(&self.dir), &line);
                }
                journal::prune(&self.dir, clock::work_day(t));
                self.mark_dirty();
            }
            if matches!(e, Event::Break { .. } | Event::Snooze) {
                self.mark_dirty();
            }
            let _ = journal::append(&self.dir, t, &e);
        }
    }

    /// The overlay is listening: from now on cues reach it.
    pub fn overlay_ready(&self) {
        self.ready.store(true, Ordering::Relaxed);
        self.machine.lock().unwrap().overlay_ready();
        // A reloaded overlay has forgotten the blossom.
        self.garden.lock().unwrap().resend();
    }

    /// The pond's part in this tick: what each reward grew, then the day's
    /// roll. Adds a festive cue when that changed, and hands a new year's
    /// greeting to the machine to say at the next gap.
    fn tend(&self, cues: &mut Vec<Cue>, wall: chrono::NaiveDateTime) -> Vec<Option<Part>> {
        if self.handed_over.load(Ordering::SeqCst) {
            return Vec::new();
        }
        let mut g = self.garden.lock().unwrap();
        let parts = g.on_cues(cues, wall);
        let dir = &self.dir;
        let (festive, greeting) =
            g.daily(wall, clock::work_day(wall), || days::read(&days::path(dir)));
        drop(g);
        if let Some(f) = festive {
            cues.push(Cue::Festive {
                blossom: f.blossom,
                envelope: f.envelope,
            });
        }
        if let Some(gr) = greeting {
            self.machine.lock().unwrap().offer(gr.key());
        }
        parts
    }

    pub fn snapshot(&self) -> machine::Snapshot {
        let signals = *self.signals.lock().unwrap();
        self.machine
            .lock()
            .unwrap()
            .snapshot(&signals, self.clock.wall())
    }

    /// The settings window's "this week": the last seven working days, today
    /// included. Breaks and reminders only, never sitting time.
    /// What the corner pond holds now.
    pub fn corner(&self) -> garden::Corner {
        let today = clock::work_day(self.clock.wall());
        self.garden.lock().unwrap().corner(today)
    }

    /// The big pond: what it opens with, and its log for the rewind bar.
    pub fn pond_snapshot(&self) -> garden::Snapshot {
        let today = clock::work_day(self.clock.wall());
        self.garden.lock().unwrap().snapshot(today)
    }

    pub fn pond_history(&self) -> Vec<garden::Frame> {
        self.garden.lock().unwrap().history()
    }

    /// Sows the month's seeds, or the lunar new year's, at a spot in the band
    /// (0..1 each way), or where the frog likes. False when there was nothing
    /// to sow: the pond had already been asked.
    pub fn pond_plant(&self, at: Option<(f32, f32)>, tet: bool) -> bool {
        let wall = self.clock.wall();
        let mut g = self.garden.lock().unwrap();
        let done = if tet {
            g.plant_tet(at, wall)
        } else {
            g.plant(at, wall)
        };
        drop(g);
        self.mark_dirty();
        done
    }

    pub fn pond_seen(&self, guests: Vec<pond::Id>) {
        self.garden.lock().unwrap().seen(guests, self.clock.wall());
    }

    pub fn pond_done(&self, what: garden::Done, year: i32) {
        self.garden
            .lock()
            .unwrap()
            .done(what, year, self.clock.wall());
    }

    /// The big pond is open: a reason for quiet, like a call (architecture §4).
    pub fn set_pond_open(&self, open: bool) {
        self.signals.lock().unwrap().pond = open;
        self.mark_dirty();
    }

    // ── Leaf Hop (architecture §9) ──

    /// A reward went out: issue a ticket, lasting until the next reminder,
    /// and invite — right after the reward, unless something is keeping the
    /// frog quiet (the ticket is issued anyway) or the pond is open (then the
    /// pond is told instead).
    fn on_reward(&self, cues: &mut Vec<Cue>, wall: chrono::NaiveDateTime) -> Hop {
        if self.handed_over.load(Ordering::SeqCst)
            || !cues.iter().any(|c| matches!(c, Cue::Reward { .. }))
        {
            return Hop::None;
        }
        let signals = *self.signals.lock().unwrap();
        let (due_in, quiet) = {
            let m = self.machine.lock().unwrap();
            (m.due_in(wall), m.quiet(&signals, wall))
        };
        let until = wall + chrono::TimeDelta::milliseconds(due_in as i64);
        let issued =
            self.play
                .lock()
                .unwrap()
                .on_break(wall, until, self.hop_on.load(Ordering::Relaxed));
        let Some(issued) = issued else {
            return Hop::None;
        };
        self.save_play();
        if signals.pond {
            return Hop::Pond;
        }
        if quiet.is_some_and(|q| q != machine::Quiet::Warmup) {
            return Hop::None;
        }
        cues.push(Cue::Invite {
            key: "game.invite".into(),
            river: true,
            gesture: !issued.voiced,
        });
        Hop::Invited
    }

    fn save_play(&self) {
        if self.handed_over.load(Ordering::SeqCst) {
            return;
        }
        let p = self.play.lock().unwrap().clone();
        let _ = play::save(&self.dir, &p);
    }

    /// What the pond needs to know about the game, and whether it was opened
    /// by the invitation (asked once: the flag is taken).
    pub fn hop_status(&self) -> HopStatus {
        let wall = self.clock.wall();
        HopStatus {
            status: self.play.lock().unwrap().status(wall),
            on: self.hop_on.load(Ordering::Relaxed),
            river: self.river_next.swap(false, Ordering::Relaxed),
        }
    }

    /// The invitation was clicked.
    pub fn open_river(&self) {
        self.river_next.store(true, Ordering::Relaxed);
    }

    /// A round begins; false when there is no ticket to play on.
    pub fn hop_start(&self) -> bool {
        let started = self.play.lock().unwrap().start(self.clock.wall());
        self.save_play();
        started
    }

    /// Seconds played since the last report. Sitting time, never a break; it
    /// goes into the day's line as `play`.
    pub fn hop_played(&self, seconds: u32) {
        let seconds = seconds.min(play::TICKET_S);
        self.machine.lock().unwrap().today.play += u64::from(seconds);
        self.play.lock().unwrap().played(seconds, self.clock.wall());
        self.save_play();
        self.mark_dirty();
    }

    /// A round ended on `pads` leaves; true for a new record.
    pub fn hop_round(&self, pads: u32) -> bool {
        let day = clock::work_day(self.clock.wall());
        let record = self.play.lock().unwrap().round(pads, day);
        self.save_play();
        record
    }

    /// A skipped stone sank after `bounces`; true for a new record.
    pub fn skip_best(&self, bounces: u32) -> bool {
        let record = self.play.lock().unwrap().skipped(bounces);
        if record {
            self.save_play();
        }
        record
    }

    pub fn week(&self) -> Week {
        let today = self.machine.lock().unwrap().today.clone();
        let day = today
            .day
            .unwrap_or_else(|| clock::work_day(self.clock.wall()));
        let from = day - chrono::TimeDelta::days(6);
        let mut w = Week {
            breaks: today.breaks,
            unprompted: today.unprompted,
            nudges: today.nudges,
        };
        for d in days::read(&days::path(&self.dir)) {
            if d.day >= from && d.day < day {
                w.breaks += d.breaks;
                w.unprompted += d.unprompted;
                w.nudges += d.nudges;
            }
        }
        w
    }

    /// The reminder was flicked away.
    pub fn flicked(&self) -> Vec<Cue> {
        let cues = {
            let mut m = self.machine.lock().unwrap();
            let cues = m.flicked(self.clock.now(), self.clock.wall());
            let events = m.take_events();
            drop(m);
            self.record(events);
            cues
        };
        self.mark_dirty();
        cues
    }

    /// The overlay really showed the line with this key.
    pub fn said(&self, key: &str) {
        self.machine.lock().unwrap().said(key);
        if key == "game.invite" {
            self.play.lock().unwrap().invited();
            self.save_play();
        }
        if !self.handed_over.load(Ordering::SeqCst) {
            self.garden.lock().unwrap().said(key, self.clock.wall());
        }
        self.mark_dirty();
    }

    /// The tray's "Quiet for 1 hour" (`Some(60)`), or "Wake the frog" (`None`).
    /// Quiet from the user is the one kind the frog sleeps through: a
    /// reminder in progress lets go, and the next waits for a natural gap
    /// after it ends.
    pub fn set_quiet_for(&self, minutes: Option<i64>) {
        let until = minutes.map(|m| self.clock.wall() + chrono::TimeDelta::minutes(m));
        self.machine.lock().unwrap().set_quiet_until(until);
        self.mark_dirty();
    }

    /// Whole minutes of quiet left, rounded up, for the tray's countdown;
    /// `None` when the frog is not being kept quiet.
    pub fn quiet_left(&self) -> Option<i64> {
        let until = self.machine.lock().unwrap().quiet_until?;
        minutes_left(until, self.clock.wall())
    }

    /// Stop (or, when an update did not come up, resume) writing the data
    /// files.
    pub fn hand_over(&self, on: bool) {
        self.handed_over.store(on, Ordering::SeqCst);
        if !on {
            self.mark_dirty();
        }
    }

    /// See [`Machine::may_update`].
    pub fn may_update(&self) -> bool {
        self.machine.lock().unwrap().may_update(self.clock.now())
    }

    pub fn reset_teaching(&self) {
        self.machine.lock().unwrap().reset_teaching();
        self.mark_dirty();
    }

    /// The developer's tray item: due now, to see a reminder without waiting.
    pub fn force_due(&self) {
        self.machine.lock().unwrap().force_due(self.clock.now());
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct HopStatus {
    #[serde(flatten)]
    pub status: play::Status,
    /// Invitations are on (the river mouth can open at all).
    pub on: bool,
    /// Opened by clicking the invitation: start at the river.
    pub river: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub struct Week {
    pub breaks: u32,
    pub unprompted: u32,
    pub nudges: u32,
}

/// Where rung 2 sits: the window's edge, the x to aim for, and how much
/// smaller to be there (architecture 7, "Chỗ ngồi trên cửa sổ đang dùng").
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Seat {
    pub edge: Edge,
    pub x: f64,
    pub shrink: f64,
}

/// The frog's centre, this far left of the caption buttons (CSS px): clear of
/// ─ ▢ ✕, and right of the search box most apps centre in the title bar.
const SEAT_FROM_BUTTONS: f64 = 140.0;
/// The width of a standard ─ ▢ ✕ group, when the system cannot say.
const CAPTION_GUESS: f64 = 138.0;
/// Maximised, it sits in the title bar and has to fit in it.
const ZOOMED_SHRINK: f64 = 0.85;

/// A cue as it goes to the overlay: rung 2 carries where to sit, and a
/// reward what it grew in the pond.
#[derive(Serialize)]
struct Outgoing<'a> {
    #[serde(flatten)]
    cue: &'a Cue,
    #[serde(flatten, skip_serializing_if = "Option::is_none")]
    seat: Option<Seat>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pond: Option<&'a Part>,
}

/// Sends cues to the overlay, the perch with the window in use attached.
/// `parts` lines up with `cues` and may be shorter.
pub fn send(app: &AppHandle, shared: &Shared, cues: &[Cue], parts: &[Option<Part>]) {
    for (i, cue) in cues.iter().enumerate() {
        let pond = parts.get(i).and_then(Option::as_ref);
        let seat = match cue {
            Cue::PerchOnActive { .. } => seat(shared),
            // Rung 3 stays where rung 2 sat; anything else ends the reminder.
            Cue::Doze
            | Cue::Status { .. }
            | Cue::Say { .. }
            | Cue::Stretch { .. }
            | Cue::Invite { .. }
            | Cue::Festive { .. } => None,
            Cue::Release | Cue::Reward { .. } => {
                *shared.shelf.lock().unwrap() = None;
                None
            }
        };
        let Ok(out) = serde_json::to_value(Outgoing { cue, seat, pond }) else {
            continue;
        };
        #[cfg(debug_assertions)]
        eprintln!("[care] {out}");
        let _ = app.emit_to("overlay", "care", out);
    }
}

/// Where to sit on the window in use, if the frog could. Maximised, that is
/// the bottom of the title bar, which only the caption buttons can tell: a
/// window that draws its own and says nothing gets no seat, and the overlay
/// stretches instead.
pub fn seat(shared: &Shared) -> Option<Seat> {
    let overlay = shared.overlay.load(Ordering::Relaxed);
    let area = (*shared.area.lock().unwrap())?;
    let fg = platform::foreground();
    if fg == 0 || fg == overlay || platform::ours(fg) || !platform::lookable(fg) {
        return None;
    }
    let f = platform::window_frame(fg)?;
    let cap = platform::caption(fg)?;
    let buttons_left = cap
        .buttons
        .map_or(area.css_x(f.right) - CAPTION_GUESS, |b| area.css_x(b.left));
    let x = buttons_left - SEAT_FROM_BUTTONS;
    let edge = |top: i32| Edge {
        id: fg as i64,
        left: area.css_x(f.left),
        right: area.css_x(f.right),
        top: area.css_y(top),
    };
    if cap.zoomed {
        let b = cap.buttons?;
        let dy = b.bottom - f.top;
        if dy <= 0 {
            return None;
        }
        *shared.shelf.lock().unwrap() = Some(Shelf {
            id: fg,
            dy,
            right: b.left,
        });
        Some(Seat {
            edge: edge(f.top + dy),
            x,
            shrink: ZOOMED_SHRINK,
        })
    } else {
        *shared.shelf.lock().unwrap() = None;
        Some(Seat {
            edge: edge(f.top),
            x,
            shrink: 1.0,
        })
    }
}

/// Real milliseconds since the last touch.
///
/// Development builds can be driven without anybody at the machine: with
/// `NIBBIT_IDLE_FILE` set, touching that file is the touch. Input injected from
/// another session does not reach the idle clock, so this is how a reminder is
/// tested unattended.
fn idle_real() -> u64 {
    #[cfg(debug_assertions)]
    if let Some(file) = std::env::var_os("NIBBIT_IDLE_FILE") {
        return std::fs::metadata(file)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .map_or(u64::MAX / 4, |d| d.as_millis() as u64);
    }
    platform::idle_ms()
}

pub fn start(app: AppHandle, shared: Arc<Shared>, care: Arc<Care>) {
    std::thread::spawn(move || {
        if care.clock.fast() {
            eprintln!("[care] clock running x{}", care.clock.speed());
        }
        let started = Instant::now();
        let mut watch = presence::Watch::default();
        let mut saved_at = Instant::now();
        loop {
            let tick = Instant::now();
            let now = care.clock.now();
            let wall = care.clock.wall();
            let real_wall = now_ms();
            let idle_real = idle_real();
            let presence = watch.observe(
                started.elapsed().as_millis() as u64,
                real_wall as i64,
                idle_real,
                now,
                care.clock.speed(),
            );
            let switched_at = shared.fg_changed_at.load(Ordering::Relaxed);
            let inputs = Inputs {
                now,
                wall,
                presence,
                idle_real,
                switched_real: real_wall.saturating_sub(switched_at),
                signals: *care.signals.lock().unwrap(),
                level: care.level(),
                enabled: care.enabled.load(Ordering::Relaxed),
                speed: care.clock.speed(),
                settings_open: app.get_webview_window("settings").is_some()
                    || !care.ready.load(Ordering::Relaxed),
            };
            let (mut cues, events) = {
                let mut m = care.machine.lock().unwrap();
                let cues = m.step(&inputs);
                (cues, m.take_events())
            };
            care.record(events);
            let parts = care.tend(&mut cues, wall);
            let hop = care.on_reward(&mut cues, wall);
            send(&app, &shared, &cues, &parts);
            if matches!(hop, Hop::Pond) {
                let _ = app.emit_to("pond", "hop", ());
            }

            if care.dirty.load(Ordering::Relaxed) || saved_at.elapsed() >= SAVE_EVERY {
                care.save();
                saved_at = Instant::now();
            }

            let spent = tick.elapsed();
            let second = Duration::from_millis(1000);
            if spent < second {
                std::thread::sleep(second - spent);
            }
        }
    });
}

/// Rounded up, so the tray says "1 min left" for the last minute rather than
/// "0", and `None` once it has run out.
fn minutes_left(until: chrono::NaiveDateTime, wall: chrono::NaiveDateTime) -> Option<i64> {
    let left = (until - wall).num_seconds();
    (left > 0).then(|| (left + 59) / 60)
}

#[cfg(test)]
mod quiet_tests {
    use super::minutes_left;
    use chrono::{NaiveDate, TimeDelta};

    #[test]
    fn the_countdown_rounds_up_and_ends_at_none() {
        let at = NaiveDate::from_ymd_opt(2026, 12, 23)
            .unwrap()
            .and_hms_opt(9, 0, 0)
            .unwrap();
        let until = at + TimeDelta::minutes(60);
        assert_eq!(minutes_left(until, at), Some(60));
        assert_eq!(minutes_left(until, at + TimeDelta::seconds(1)), Some(60));
        assert_eq!(minutes_left(until, at + TimeDelta::seconds(60)), Some(59));
        assert_eq!(minutes_left(until, until - TimeDelta::seconds(1)), Some(1));
        assert_eq!(minutes_left(until, until), None);
        assert_eq!(minutes_left(until, until + TimeDelta::minutes(5)), None);
    }
}

#[cfg(test)]
mod hop_tests {
    use super::*;
    use machine::Kind;

    fn care(name: &str) -> Arc<Care> {
        let dir = std::env::temp_dir().join(format!("nibbit-hop-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Care::new(dir, true, Level::Light)
    }
    fn reward() -> Vec<Cue> {
        vec![Cue::Reward {
            kind: Kind::Prompted,
            minutes: 6,
        }]
    }
    fn invites(c: &[Cue]) -> Vec<&Cue> {
        c.iter()
            .filter(|c| matches!(c, Cue::Invite { .. }))
            .collect()
    }

    #[test]
    fn a_reward_invites_to_the_river_and_issues_a_ticket() {
        let c = care("invite");
        let wall = c.clock.wall();
        let mut cues = reward();
        assert!(matches!(c.on_reward(&mut cues, wall), Hop::Invited));
        assert_eq!(
            invites(&cues),
            vec![&Cue::Invite {
                key: "game.invite".into(),
                river: true,
                gesture: false
            }]
        );
        assert!(matches!(cues[0], Cue::Reward { .. }), "after the reward");
        assert_eq!(c.hop_status().status.left, play::TICKET_S);
        // It lasts until the next reminder: the light level's 50 minutes.
        let until = c
            .play
            .lock()
            .unwrap()
            .ticket
            .clone()
            .unwrap()
            .until
            .unwrap();
        assert_eq!((until - wall).num_minutes(), 50);
        // Nothing else issues one.
        let mut none = vec![Cue::Doze];
        assert!(matches!(c.on_reward(&mut none, wall), Hop::None));
        assert!(invites(&none).is_empty());
    }

    #[test]
    fn a_reason_for_quiet_holds_the_invitation_but_still_issues_a_ticket() {
        let c = care("quiet");
        c.signals.lock().unwrap().call = true;
        let mut cues = reward();
        assert!(matches!(c.on_reward(&mut cues, c.clock.wall()), Hop::None));
        assert!(invites(&cues).is_empty());
        assert_eq!(c.hop_status().status.left, play::TICKET_S);
    }

    #[test]
    fn with_the_pond_open_the_pond_is_told_instead() {
        let c = care("pond");
        c.set_pond_open(true);
        let mut cues = reward();
        assert!(matches!(c.on_reward(&mut cues, c.clock.wall()), Hop::Pond));
        assert!(invites(&cues).is_empty());
        assert_eq!(c.hop_status().status.left, play::TICKET_S);
    }

    #[test]
    fn invitations_off_mean_no_ticket_and_no_invitation() {
        let c = care("off");
        c.set_hop(false);
        let mut cues = reward();
        assert!(matches!(c.on_reward(&mut cues, c.clock.wall()), Hop::None));
        assert!(invites(&cues).is_empty());
        assert_eq!(c.hop_status().status.left, 0);
        assert!(!c.hop_start());
    }

    #[test]
    fn the_fourth_invitation_is_a_gesture() {
        let c = care("teach");
        for n in 0..4 {
            let mut cues = reward();
            c.on_reward(&mut cues, c.clock.wall());
            let gesture = matches!(invites(&cues)[0], Cue::Invite { gesture: true, .. });
            assert_eq!(gesture, n >= 3, "invitation {n}");
            if !gesture {
                c.said("game.invite");
            }
        }
    }

    #[test]
    fn playing_is_sitting_time_and_never_a_break() {
        let c = care("sit");
        let mut cues = reward();
        c.on_reward(&mut cues, c.clock.wall());
        let before = c.machine.lock().unwrap().today.breaks;
        assert!(c.hop_start());
        c.hop_played(70);
        c.hop_played(70);
        let m = c.machine.lock().unwrap();
        assert_eq!(m.today.play, 140);
        assert_eq!(m.today.breaks, before);
        drop(m);
        assert_eq!(c.hop_status().status.left, 0);
    }

    #[test]
    fn the_river_flag_is_taken_once() {
        let c = care("river");
        c.open_river();
        assert!(c.hop_status().river);
        assert!(!c.hop_status().river);
    }
}
