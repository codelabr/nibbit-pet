//! The reminder ladder, as a pure state machine.
//!
//! `step` is handed everything it needs to know about the world (`Inputs`) and
//! hands back what the frog should do (`Cue`s). It never reads a clock and
//! never calls the system, which is the whole point: "a day with the frog" from
//! the UX document is a test that runs in milliseconds (`tests` below), and a
//! rule nobody can test is a rule nobody can trust to leave people alone.
//!
//! The ladder (UX section 4, architecture section 4):
//!
//! ```text
//! Warmup ─15 min─▶ Sitting ─due─▶ Due ─pause─▶ Nudge 1 ─gap+pause─▶ Nudge 2 ─gap─▶ Nudge 3 ─30 min─▶ Sitting
//!                                  │  └─40 min, no pause─▶ Nudge 1 (silent)
//!                                  └◀── quiet starts ◀── Nudge *  ──flick──▶ Snoozed ─n min─▶ Due
//! away ≥ 3 min, back ─▶ Sitting from 0 + Reward       slept / day over while away ─▶ Warmup
//! ```
//!
//! Sitting is counted while quiet as well: a meeting is still sitting. Quiet
//! only stops the frog from *doing* anything about it.

use super::clock::{work_day, Millis, MINUTE, SECOND};
use super::days::Today;
use super::presence::Presence;
use chrono::{NaiveDate, NaiveDateTime, Timelike};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The first stretch of a session, when the frog never nudges.
pub const WARMUP: Millis = 15 * MINUTE;
/// Away this long is a break.
pub const BREAK: Millis = 3 * MINUTE;
/// How long somebody has to have been away before an update is put in.
pub const UPDATE_AWAY: Millis = 3 * MINUTE;
/// Sitting this little before going away is not rewarded: a break from what?
/// Stops two-minute sittings between coffees farming the pond.
pub const MIN_SAT_FOR_REWARD: Millis = 10 * MINUTE;
/// Due this long with no pause at all: a silent first rung, while typing.
pub const FOCUS_WAIT: Millis = 40 * MINUTE;
/// How long the top rung (or a first rung that cannot climb) lasts.
pub const GIVE_UP_AFTER: Millis = 30 * MINUTE;
/// No input for this long is a natural pause. Real time, never sped up.
pub const PAUSE_REAL_MS: u64 = 3_000;
/// The window in use changed within this long: also a pause. Real time.
pub const SWITCH_REAL_MS: u64 = 2_000;
/// The hello waits for a touch this recent (real ms): somebody at the machine
/// right now, not a screen nobody is looking at (UX 13).
pub const GREET_TOUCH: u64 = 2_000;
/// A slot that saw a reminder flicked away this many days running is nudged
/// later, by `BACKOFF_EXTRA`.
pub const BACKOFF_DAYS: u8 = 3;
pub const BACKOFF_EXTRA: Millis = 15 * MINUTE;
/// The longest a single tick may add to the sitting clock. A tick is a second;
/// anything longer is a stall, and a sleep is caught as `Slept` first.
const MAX_TICK: Millis = 5 * SECOND;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    #[default]
    Light,
    Medium,
    Diligent,
}

impl Level {
    pub fn parse(s: &str) -> Self {
        match s {
            "medium" => Self::Medium,
            "diligent" => Self::Diligent,
            _ => Self::Light,
        }
    }
    /// Sitting this long is due.
    pub fn due_after(self) -> Millis {
        match self {
            Self::Light => 50 * MINUTE,
            Self::Medium => 45 * MINUTE,
            Self::Diligent => 40 * MINUTE,
        }
    }
    /// Between rungs.
    pub fn gap(self) -> Millis {
        match self {
            Self::Light => 10 * MINUTE,
            Self::Medium => 8 * MINUTE,
            Self::Diligent => 6 * MINUTE,
        }
    }
    /// The most times a day the frog goes up onto a window.
    pub fn max_perches(self) -> u32 {
        match self {
            Self::Light => 4,
            Self::Medium => 6,
            Self::Diligent => 8,
        }
    }
    /// Flicked away: back after this long.
    pub fn snooze(self) -> Millis {
        match self {
            Self::Light => 25 * MINUTE,
            Self::Medium => 20 * MINUTE,
            Self::Diligent => 15 * MINUTE,
        }
    }
}

/// Why the frog is keeping quiet, strongest first. The order is the order a
/// hover caption chooses in when several hold at once (UX section 10).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Quiet {
    /// A microphone or camera is in use.
    Call,
    /// The system's presentation mode.
    Presenting,
    /// Something fullscreen on any monitor.
    Fullscreen,
    /// The system's do-not-disturb.
    Focus,
    /// A video is playing.
    Video,
    /// "Quiet for 1 hour" from the tray.
    User,
    /// The big pond is open.
    Pond,
    /// The first fifteen minutes.
    Warmup,
}

impl Quiet {
    pub fn key(self) -> &'static str {
        match self {
            Self::Call => "call",
            Self::Presenting => "presenting",
            Self::Fullscreen => "fullscreen",
            Self::Focus => "focus",
            Self::Video => "video",
            Self::User => "user",
            Self::Pond => "pond",
            Self::Warmup => "warmup",
        }
    }
}

/// What the quiet watcher read, two seconds ago at most.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Signals {
    pub call: bool,
    pub presenting: bool,
    pub fullscreen: bool,
    pub focus: bool,
    pub video: bool,
    /// Something is playing and did not say what (risk R1): holds a break
    /// back like a video, but is no reason to be quiet.
    pub playing: bool,
    pub pond: bool,
}

impl Signals {
    fn strongest(&self) -> Option<Quiet> {
        [
            (self.call, Quiet::Call),
            (self.presenting, Quiet::Presenting),
            (self.fullscreen, Quiet::Fullscreen),
            (self.focus, Quiet::Focus),
            (self.video, Quiet::Video),
            (self.pond, Quiet::Pond),
        ]
        .into_iter()
        .find(|(on, _)| *on)
        .map(|(_, q)| q)
    }
}

pub struct Inputs {
    /// Care time.
    pub now: Millis,
    /// Local wall time, at the clock's speed.
    pub wall: NaiveDateTime,
    pub presence: Presence,
    /// Real milliseconds since the last touch: for the pause, which is never
    /// sped up.
    pub idle_real: u64,
    /// Real milliseconds since the window in use last changed.
    pub switched_real: u64,
    pub signals: Signals,
    pub level: Level,
    /// The "remind me to move" setting.
    pub enabled: bool,
    /// Care milliseconds per real one (1 outside development).
    pub speed: f64,
    /// The first greeting waits: for the settings window to close (a new
    /// install opens it, and a frog talking behind it is talking to nobody),
    /// and for the overlay to be listening at all.
    pub settings_open: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "phase", rename_all = "lowercase")]
pub enum Phase {
    Warmup,
    Sitting,
    Due { since: Millis },
    Nudge { rung: u8, since: Millis },
    Snoozed { until: Millis },
}

/// A line for the speech bubble, by key. The overlay holds the words, in
/// twenty languages; `n` is which time this is, so it can pick the long or
/// the short set, or say nothing.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Line {
    pub key: &'static str,
    pub n: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Prompted,
    Unprompted,
}

/// What the frog should do. Sent to the overlay as the `care` event.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "cue", rename_all = "camelCase")]
pub enum Cue {
    /// Rung 1. `quiet`: the silent version, for somebody focused.
    Stretch {
        quiet: bool,
        line: Option<Line>,
    },
    /// Rung 2: up onto the window in use. `mod.rs` adds where that is.
    #[serde(rename = "perch")]
    PerchOnActive {
        line: Option<Line>,
    },
    /// Rung 3.
    Doze,
    /// Stop reminding: home to the leaf, eyes open.
    Release,
    /// Back from a break. `minutes` is how long it was.
    Reward {
        kind: Kind,
        minutes: u32,
    },
    Say {
        line: Line,
    },
    /// An occasion's one line (`newyear.greet`, `tet.greet`), let out at the
    /// first natural gap with nothing being asked, through the same quiet
    /// gate as a reminder; or Leaf Hop's, right after a reward (`river`).
    /// The bubble takes the mouse: a click opens the pond, at the river mouth
    /// for `river`. `gesture`: past the first few, the frog only bounces
    /// towards the edge and says nothing.
    Invite {
        key: String,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        river: bool,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        gesture: bool,
    },
    /// The lunar new year in the corner pond: the blossom branch, and the
    /// frog holding a red envelope. Sent by `garden`, never by the machine.
    Festive {
        blossom: bool,
        envelope: bool,
    },
    /// Changes in what a hover caption would say.
    #[serde(rename_all = "camelCase")]
    Status {
        breaks_today: u32,
        quiet: Option<Quiet>,
        quiet_until: Option<String>,
    },
}

/// For the journal. Times only and kinds only: never a window, never an app.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "e", rename_all = "lowercase")]
pub enum Event {
    Due,
    Nudge {
        rung: u8,
    },
    Snooze,
    Break {
        prompted: bool,
        minutes: u32,
    },
    Quiet {
        reason: Option<Quiet>,
    },
    /// A working day closed; `days.rs` writes it down.
    Day {
        #[serde(skip)]
        today: Box<Today>,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Resting {
    /// Care time of the last touch.
    pub since: Millis,
    /// The frog had asked (the clock was past due) when they went.
    pub prompted: bool,
    pub day: NaiveDate,
}

/// What the overlay needs to draw the frog as it should be right now, after a
/// reload. Sitting minutes only while reminding, for `hover.sitting`.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub phase: &'static str,
    pub rung: u8,
    pub resting: bool,
    pub quiet: Option<Quiet>,
    pub breaks_today: u32,
    pub quiet_until: Option<String>,
    pub minutes: Option<u32>,
}

/// The part of the machine that outlives a restart (`care.json`): an update
/// applied while somebody is away must still reward the break they took.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Saved {
    pub today: Today,
    pub said: BTreeMap<String, u32>,
    pub quiet_until: Option<NaiveDateTime>,
    pub backoff: BTreeMap<u8, u8>,
    pub greeted: bool,
    pub session: Option<Session>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    /// When this was written, in wall time.
    pub at: NaiveDateTime,
    pub sat: Millis,
    pub extra: Millis,
    pub nudging: bool,
    /// Wall time of the last touch, if they were away.
    pub away_since: Option<NaiveDateTime>,
    pub prompted: bool,
}

/// A saved session older than this is not resumed.
pub const RESUME_WITHIN: Millis = 20 * MINUTE;

pub struct Machine {
    pub phase: Phase,
    /// Care time sat since the last break.
    pub sat: Millis,
    /// Added to the due threshold after the ladder gave up, so it does not
    /// start over on the next tick.
    extra: Millis,
    pub resting: Option<Resting>,
    pub today: Today,
    /// How many times each line family has actually been shown.
    pub said: BTreeMap<String, u32>,
    pub quiet_until: Option<NaiveDateTime>,
    /// Hour of the day → days running a reminder was flicked away in it.
    pub backoff: BTreeMap<u8, u8>,
    pub greeted: bool,
    /// The two hellos went out this run. Not saved: if the overlay could not
    /// show them, `greeted` stays false and the next run tries again.
    greet_sent: bool,
    level: Level,
    last_now: Option<Millis>,
    last_quiet: Option<Quiet>,
    last_status: Option<Cue>,
    events: Vec<(NaiveDateTime, Event)>,
    /// An occasion's line waiting for a gap. Not saved: `garden` offers it
    /// again on the next run if it was never said.
    occasion: Option<String>,
}

impl Machine {
    pub fn new(day: NaiveDate) -> Self {
        Self {
            phase: Phase::Warmup,
            sat: 0,
            extra: 0,
            resting: None,
            today: Today::new(day),
            said: BTreeMap::new(),
            quiet_until: None,
            backoff: BTreeMap::new(),
            greeted: false,
            greet_sent: false,
            level: Level::Light,
            last_now: None,
            last_quiet: None,
            last_status: None,
            events: Vec::new(),
            occasion: None,
        }
    }

    /// Back from `care.json`. `now` and `wall` are this moment; a session saved
    /// recently on the same working day is picked up where it was.
    pub fn restore(saved: Saved, now: Millis, wall: NaiveDateTime) -> Self {
        let day = work_day(wall);
        let mut m = Self::new(day);
        m.said = saved.said;
        m.quiet_until = saved.quiet_until;
        m.backoff = saved.backoff;
        m.greeted = saved.greeted;
        if saved.today.day == Some(day) {
            m.today = saved.today;
        } else if saved.today.day.is_some() {
            // The day closed while the app was not running.
            m.events.push((
                wall,
                Event::Day {
                    today: Box::new(saved.today),
                },
            ));
        }
        if let Some(s) = saved.session {
            let gap = (wall - s.at).num_milliseconds();
            let fresh = (0..RESUME_WITHIN as i64).contains(&gap) && work_day(s.at) == day;
            if fresh {
                m.sat = s.sat;
                m.extra = s.extra;
                m.phase = if s.sat >= WARMUP {
                    Phase::Sitting
                } else {
                    Phase::Warmup
                };
                if let Some(away) = s.away_since {
                    let ago = (wall - away).num_milliseconds().max(0) as Millis;
                    m.resting = Some(Resting {
                        since: now.saturating_sub(ago),
                        prompted: s.prompted,
                        day,
                    });
                }
            }
        }
        m
    }

    pub fn saved(&self, now: Millis, wall: NaiveDateTime) -> Saved {
        let away_since = self
            .resting
            .map(|r| wall - chrono::TimeDelta::milliseconds(now.saturating_sub(r.since) as i64));
        Saved {
            today: self.today.clone(),
            said: self.said.clone(),
            quiet_until: self.quiet_until,
            backoff: self.backoff.clone(),
            greeted: self.greeted,
            session: Some(Session {
                at: wall,
                sat: self.sat,
                extra: self.extra,
                nudging: self.nudging(),
                away_since,
                prompted: self.resting.is_some_and(|r| r.prompted),
            }),
        }
    }

    /// What happened since the last call, for the journal.
    pub fn take_events(&mut self) -> Vec<(NaiveDateTime, Event)> {
        std::mem::take(&mut self.events)
    }

    pub fn nudging(&self) -> bool {
        matches!(self.phase, Phase::Nudge { .. })
    }

    /// An update may be swapped in now: away for at least [`UPDATE_AWAY`] and
    /// nothing being asked. The break itself is saved first, so the build that
    /// takes over still rewards it.
    pub fn may_update(&self, now: Millis) -> bool {
        !self.nudging()
            && self
                .resting
                .is_some_and(|r| now.saturating_sub(r.since) >= UPDATE_AWAY)
    }

    fn threshold(&self, wall: NaiveDateTime) -> Millis {
        let hour = wall.hour() as u8;
        let backoff = if self.backoff.get(&hour).copied().unwrap_or(0) >= BACKOFF_DAYS {
            BACKOFF_EXTRA
        } else {
            0
        };
        self.level.due_after() + backoff + self.extra
    }

    /// Care milliseconds until the next reminder is due, as things stand.
    pub fn due_in(&self, wall: NaiveDateTime) -> Millis {
        self.threshold(wall).saturating_sub(self.sat)
    }

    /// The strongest reason to keep quiet right now, the frog's own included.
    pub fn quiet(&self, signals: &Signals, wall: NaiveDateTime) -> Option<Quiet> {
        let user = self.quiet_until.is_some_and(|u| wall < u);
        let own = [
            (user, Quiet::User),
            (self.phase == Phase::Warmup, Quiet::Warmup),
        ];
        let mut all: Vec<Quiet> = own.iter().filter(|(on, _)| *on).map(|(_, q)| *q).collect();
        all.extend(signals.strongest());
        all.into_iter().min()
    }

    /// Lines for a gesture family: the long sentence `long` times, then a
    /// short one until `short`, then nothing but the gesture.
    fn line(
        &self,
        family: &str,
        keys: (&'static str, Option<&'static str>),
        long: u32,
        short: u32,
    ) -> Option<Line> {
        let shown = self.said.get(family).copied().unwrap_or(0);
        let n = shown + 1;
        if shown < long {
            Some(Line { key: keys.0, n })
        } else if shown < short {
            keys.1.map(|key| Line { key, n })
        } else {
            None
        }
    }

    /// The overlay is listening (again): a hello it never showed may go out
    /// again. One sent before the page loaded went nowhere.
    pub fn overlay_ready(&mut self) {
        if !self.greeted {
            self.greet_sent = false;
        }
    }

    /// The overlay showed a line with this key.
    pub fn said(&mut self, key: &str) {
        if key == "hello2" {
            self.greeted = true;
        }
        let family = key.split('.').next().unwrap_or(key).to_string();
        *self.said.entry(family).or_insert(0) += 1;
    }

    /// "Explain yourself again from the start", in the settings.
    pub fn reset_teaching(&mut self) {
        self.said.clear();
        // "From the start" includes the hello: the setting is there for the
        // next person to use this machine.
        self.greeted = false;
        self.greet_sent = false;
    }

    /// The first meeting: two lines, at the first touch with nothing in the
    /// way (UX 13). Warming up is not in the way — it is quiet about
    /// reminding, not about saying hello.
    fn greet(&mut self, i: &Inputs, out: &mut Vec<Cue>) {
        if self.greeted || self.greet_sent || i.settings_open || !i.enabled {
            return;
        }
        let touched = matches!(i.presence, Presence::Present { .. }) && i.idle_real < GREET_TOUCH;
        let quiet = self.quiet(&i.signals, i.wall);
        if !touched || quiet.is_some_and(|q| q != Quiet::Warmup) {
            return;
        }
        self.greet_sent = true;
        out.push(Cue::Say {
            line: Line {
                key: "hello1",
                n: 1,
            },
        });
        out.push(Cue::Say {
            line: Line {
                key: "hello2",
                n: 1,
            },
        });
    }

    /// "Quiet for 1 hour" from the tray, or `None` to wake the frog.
    /// Holds an occasion's line until the next natural gap.
    pub fn offer(&mut self, key: &str) {
        self.occasion = Some(key.to_string());
    }

    pub fn set_quiet_until(&mut self, until: Option<NaiveDateTime>) {
        self.quiet_until = until;
    }

    fn release(&mut self, out: &mut Vec<Cue>) {
        if self.nudging() {
            out.push(Cue::Release);
        }
    }

    fn fresh_session(&mut self) {
        self.phase = Phase::Warmup;
        self.sat = 0;
        self.extra = 0;
        self.resting = None;
    }

    fn close_day(&mut self, wall: NaiveDateTime, day: NaiveDate) {
        let closed = std::mem::replace(&mut self.today, Today::new(day));
        for h in 0..24u8 {
            let bit = 1u32 << h;
            let e = self.backoff.entry(h).or_insert(0);
            if closed.flick_hours & bit != 0 {
                *e = (*e + 1).min(9);
            } else if closed.break_hours & bit != 0 {
                *e = e.saturating_sub(1);
            }
        }
        self.backoff.retain(|_, v| *v > 0);
        self.events.push((
            wall,
            Event::Day {
                today: Box::new(closed),
            },
        ));
    }

    /// The reminder was thrown away: later, then.
    pub fn flicked(&mut self, now: Millis, wall: NaiveDateTime) -> Vec<Cue> {
        let mut out = Vec::new();
        if !self.nudging() {
            return out;
        }
        out.push(Cue::Release);
        self.phase = Phase::Snoozed {
            until: now + self.level.snooze(),
        };
        self.today.snoozes += 1;
        self.today.flick_hours |= 1 << wall.hour();
        self.events.push((wall, Event::Snooze));
        if let Some(line) = self.line("snooze", ("snooze", None), 3, 3) {
            out.push(Cue::Say { line });
        }
        out
    }

    fn nudge(&mut self, rung: u8, now: Millis, wall: NaiveDateTime) {
        self.phase = Phase::Nudge { rung, since: now };
        self.events.push((wall, Event::Nudge { rung }));
        match rung {
            1 => self.today.nudges += 1,
            2 => self.today.perches += 1,
            _ => {}
        }
    }

    /// The ladder gave up: back to sitting, and due again a whole period on.
    fn give_up(&mut self, out: &mut Vec<Cue>, wall: NaiveDateTime) {
        self.release(out);
        self.phase = Phase::Sitting;
        // threshold() == sat + due_after from here.
        let base = self.threshold(wall) - self.extra;
        self.extra = (self.sat + self.level.due_after()).saturating_sub(base);
    }

    pub fn step(&mut self, i: &Inputs) -> Vec<Cue> {
        let mut out = Vec::new();
        self.level = i.level;
        let dt = match self.last_now {
            // The cap is real time: at 60x one ordinary tick is a care minute.
            Some(last) => i
                .now
                .saturating_sub(last)
                .min((MAX_TICK as f64 * i.speed.max(1.0)) as Millis),
            None => 0,
        };
        self.last_now = Some(i.now);
        let day = work_day(i.wall);
        if self.quiet_until.is_some_and(|u| i.wall >= u) {
            self.quiet_until = None;
        }

        // ── the machine slept: no reward, and a new session
        if i.presence == Presence::Slept {
            self.release(&mut out);
            if Some(day) != self.today.day {
                self.close_day(i.wall, day);
            }
            self.fresh_session();
            self.status(i, &mut out);
            return out;
        }

        let watching = i.signals.video || i.signals.playing;
        let away = matches!(i.presence, Presence::Away { .. }) && !watching;
        // ── a day turned while somebody was at the machine: new counters,
        // same session. While away, the return decides (below).
        if Some(day) != self.today.day && self.resting.is_none() && !away {
            self.close_day(i.wall, day);
        }

        if away {
            if self.resting.is_none() {
                let Presence::Away { since } = i.presence else {
                    unreachable!()
                };
                self.resting = Some(Resting {
                    since,
                    prompted: !matches!(self.phase, Phase::Warmup | Phase::Sitting),
                    day: self.today.day.unwrap_or(day),
                });
            }
            self.count_quiet(i, dt);
            self.status(i, &mut out);
            return out;
        }

        // ── back
        if let Some(r) = self.resting.take() {
            let length = i.now.saturating_sub(r.since);
            if r.day != day {
                // Away across 4 am: a new day, not a break.
                self.release(&mut out);
                if Some(day) != self.today.day {
                    self.close_day(i.wall, day);
                }
                self.fresh_session();
            } else if length >= BREAK {
                self.take_break(&mut out, i, r, length);
            }
            // Shorter than a break: nothing happened, the clock keeps going.
        }

        // ── sitting
        self.sat += dt;
        self.today.sat(i.wall, dt, self.sat);
        self.count_quiet(i, dt);

        if !i.enabled {
            // Switched off: nothing is asked, and anything being asked stops.
            // Sitting is still counted, so switching back on is honest.
            self.release(&mut out);
            if self.phase != Phase::Warmup || self.sat >= WARMUP {
                self.phase = Phase::Sitting;
            }
            self.status(i, &mut out);
            return out;
        }

        let quiet = self.quiet(&i.signals, i.wall);
        let pause = i.idle_real >= PAUSE_REAL_MS || i.switched_real <= SWITCH_REAL_MS;
        let now = i.now;
        // An occasion is said only where a reminder could have been: nothing
        // being asked, nothing quiet, a natural gap.
        if matches!(self.phase, Phase::Warmup | Phase::Sitting) && quiet.is_none() && pause {
            if let Some(key) = self.occasion.take() {
                out.push(Cue::Invite {
                    key,
                    river: false,
                    gesture: false,
                });
            }
        }
        match self.phase {
            Phase::Warmup => {
                if self.sat >= WARMUP {
                    self.phase = Phase::Sitting;
                }
            }
            Phase::Sitting => {
                if self.sat >= self.threshold(i.wall) {
                    self.phase = Phase::Due { since: now };
                    self.events.push((i.wall, Event::Due));
                }
            }
            Phase::Due { since } => {
                if quiet.is_some() {
                    // Waiting starts again when the quiet ends.
                    self.phase = Phase::Due { since: now };
                } else if pause {
                    self.nudge(1, now, i.wall);
                    let line = self.line("move", ("move.long", Some("move.short")), 3, 6);
                    out.push(Cue::Stretch { quiet: false, line });
                } else if now.saturating_sub(since) >= FOCUS_WAIT {
                    self.nudge(1, now, i.wall);
                    out.push(Cue::Stretch {
                        quiet: true,
                        line: None,
                    });
                }
            }
            Phase::Nudge { rung, since } => {
                let held = now.saturating_sub(since);
                if quiet.is_some() {
                    out.push(Cue::Release);
                    self.phase = Phase::Due { since: now };
                } else if rung == 1 {
                    let can_climb = self.today.perches < self.level.max_perches();
                    if can_climb && held >= self.level.gap() && pause {
                        self.nudge(2, now, i.wall);
                        let line = self.line("perch", ("perch.long", None), 3, 3);
                        out.push(Cue::PerchOnActive { line });
                    } else if held >= GIVE_UP_AFTER {
                        self.give_up(&mut out, i.wall);
                    }
                } else if rung == 2 {
                    if held >= self.level.gap() {
                        self.nudge(3, now, i.wall);
                        out.push(Cue::Doze);
                    }
                } else if held >= GIVE_UP_AFTER {
                    self.give_up(&mut out, i.wall);
                }
            }
            Phase::Snoozed { until } => {
                if now >= until {
                    self.phase = Phase::Due { since: now };
                }
            }
        }
        self.greet(i, &mut out);
        self.status(i, &mut out);
        out
    }

    fn take_break(&mut self, out: &mut Vec<Cue>, i: &Inputs, r: Resting, length: Millis) {
        self.release(out);
        let earned = r.prompted || self.sat >= MIN_SAT_FOR_REWARD;
        self.phase = Phase::Sitting;
        self.sat = 0;
        self.extra = 0;
        if !earned {
            return;
        }
        let minutes = (length / MINUTE) as u32;
        self.today.took_break(i.wall, r.prompted, length);
        self.events.push((
            i.wall,
            Event::Break {
                prompted: r.prompted,
                minutes,
            },
        ));
        out.push(Cue::Reward {
            kind: if r.prompted {
                Kind::Prompted
            } else {
                Kind::Unprompted
            },
            minutes,
        });
    }

    fn count_quiet(&mut self, i: &Inputs, dt: Millis) {
        let q = self.quiet(&i.signals, i.wall);
        if let Some(q) = q.filter(|q| *q != Quiet::Warmup) {
            *self.today.quiet.entry(q.key().to_string()).or_insert(0) += dt;
        }
        if q != self.last_quiet {
            self.last_quiet = q;
            self.events.push((i.wall, Event::Quiet { reason: q }));
        }
    }

    fn status(&mut self, i: &Inputs, out: &mut Vec<Cue>) {
        let cue = Cue::Status {
            breaks_today: self.today.breaks,
            quiet: self.quiet(&i.signals, i.wall),
            quiet_until: self.quiet_until.map(|u| u.format("%H:%M").to_string()),
        };
        if self.last_status.as_ref() != Some(&cue) {
            self.last_status = Some(cue.clone());
            out.push(cue);
        }
    }

    pub fn snapshot(&self, signals: &Signals, wall: NaiveDateTime) -> Snapshot {
        let (phase, rung) = match self.phase {
            Phase::Warmup => ("warmup", 0),
            Phase::Sitting => ("sitting", 0),
            Phase::Due { .. } => ("due", 0),
            Phase::Nudge { rung, .. } => ("nudge", rung),
            Phase::Snoozed { .. } => ("snoozed", 0),
        };
        Snapshot {
            phase,
            rung,
            resting: self.resting.is_some(),
            quiet: self.quiet(signals, wall),
            breaks_today: self.today.breaks,
            quiet_until: self.quiet_until.map(|u| u.format("%H:%M").to_string()),
            minutes: self.nudging().then_some((self.sat / MINUTE) as u32),
        }
    }

    /// Straight to due, for the developer's tray item.
    pub fn force_due(&mut self, now: Millis) {
        self.sat = self.sat.max(WARMUP);
        self.extra = 0;
        self.phase = Phase::Due { since: now };
    }
}

#[cfg(test)]
#[path = "machine_tests.rs"]
mod tests;
