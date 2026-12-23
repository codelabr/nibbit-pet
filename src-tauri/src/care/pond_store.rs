//! `pond.json` and `pond.jsonl` (architecture §9, §10).
//!
//! `pond.jsonl` is every change the pond ever went through, one per line,
//! only ever appended to; `pond.json` is where those changes lead, kept so the
//! pond opens without replaying years. The log is the truth: a change is
//! written to it *before* the state file, so after a crash between the two the
//! replay is one change ahead and wins.
//!
//! The pond is never a reason the app does not open:
//!
//! - log good → replayed (and `pond.json` rewritten if it disagrees);
//! - log gone or unreadable, `pond.json` good → kept, and the log starts again
//!   from a `Restore` of it;
//! - both gone → a new pond from today, and the journal says so.
//!
//! A line that does not parse is skipped rather than fatal: the likely one is
//! the last, half-written when the power went.

use super::pond::{Change, Pond};
use crate::store;
use chrono::{NaiveDate, NaiveDateTime};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

pub fn state_path(dir: &Path) -> PathBuf {
    dir.join("pond.json")
}

pub fn log_path(dir: &Path) -> PathBuf {
    dir.join("pond.jsonl")
}

/// How the pond was found when the app started.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Found {
    /// Replayed from the log.
    Log,
    /// The log was lost; kept from `pond.json`.
    State,
    /// Nothing there: a first run of a build with a pond (or both files lost).
    New,
}

pub struct PondStore {
    dir: PathBuf,
    pub pond: Pond,
}

impl PondStore {
    /// The log as written, oldest first: for what `pond.json` does not keep.
    pub fn history(&self) -> Vec<(NaiveDateTime, Change)> {
        read_log(&self.dir)
    }
}

/// One log line: the change with its time and the format version beside it.
pub fn line(t: NaiveDateTime, change: &Change) -> Option<String> {
    let mut v = serde_json::to_value(change).ok()?;
    let obj = v.as_object_mut()?;
    obj.insert("v".into(), Value::from(1));
    obj.insert(
        "t".into(),
        Value::from(t.format("%Y-%m-%dT%H:%M:%S").to_string()),
    );
    serde_json::to_string(&v).ok()
}

fn parse(text: &str) -> Option<(NaiveDateTime, Change)> {
    let mut v: Value = serde_json::from_str(text).ok()?;
    let obj = v.as_object_mut()?;
    let t = obj.remove("t")?;
    obj.remove("v");
    let t = NaiveDateTime::parse_from_str(t.as_str()?, "%Y-%m-%dT%H:%M:%S").ok()?;
    Some((t, serde_json::from_value(v).ok()?))
}

/// Every readable line of the log, in order.
pub fn read_log(dir: &Path) -> Vec<(NaiveDateTime, Change)> {
    fs::read_to_string(log_path(dir))
        .map(|text| text.lines().filter_map(parse).collect())
        .unwrap_or_default()
}

fn read_state(dir: &Path) -> Option<Pond> {
    let text = fs::read_to_string(state_path(dir)).ok()?;
    let mut v: Value = serde_json::from_str(&text).ok()?;
    v.as_object_mut()?.remove("v");
    serde_json::from_value(v).ok()
}

impl PondStore {
    /// Opens the pond in `dir`, making one born `today` with `seed` if there
    /// is none. Never fails: see the module comment.
    pub fn open(dir: &Path, today: NaiveDate, seed: u32) -> (Self, Found) {
        let log = read_log(dir);
        let state = read_state(dir);
        let mut store = Self {
            dir: dir.to_path_buf(),
            pond: Pond::new(seed, today),
        };
        if let Some(replayed) = Pond::replay(&log) {
            let found = Found::Log;
            if state.as_ref() != Some(&replayed) {
                store.pond = replayed;
                store.save_state();
            } else {
                store.pond = replayed;
            }
            return (store, found);
        }
        let now = today.and_hms_opt(0, 0, 0).unwrap_or_default();
        // A log with no usable first line is no log: start it again beside
        // what is kept, so the next replay has something to start from.
        let _ = fs::remove_file(log_path(dir));
        if let Some(kept) = state {
            store.pond = kept.clone();
            store.append(
                now,
                &Change::Restore {
                    pond: Box::new(kept),
                },
            );
            return (store, Found::State);
        }
        store.record(now, vec![Change::Born { seed, born: today }]);
        (store, Found::New)
    }

    /// Writes the changes down, then does them. The log first: see the
    /// module comment.
    pub fn record(&mut self, t: NaiveDateTime, changes: Vec<Change>) -> Vec<Change> {
        if changes.is_empty() {
            return changes;
        }
        for c in &changes {
            self.append(t, c);
            self.pond.apply(t, c);
        }
        self.save_state();
        changes
    }

    fn append(&self, t: NaiveDateTime, change: &Change) {
        if let Some(text) = line(t, change) {
            if let Err(e) = store::append_line(&log_path(&self.dir), &text) {
                crate::log(&format!("pond.jsonl: {e}"));
            }
        }
    }

    fn save_state(&self) {
        let Ok(mut v) = serde_json::to_value(&self.pond) else {
            return;
        };
        if let Some(o) = v.as_object_mut() {
            o.insert("v".into(), Value::from(crate::migrate::DATA_VERSION));
        }
        if let Err(e) = store::save(&state_path(&self.dir), &v) {
            crate::log(&format!("pond.json: {e}"));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn ymd(y: i32, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, d).unwrap()
    }

    fn at(d: u32, h: u32) -> NaiveDateTime {
        ymd(2027, 1, d).and_hms_opt(h, 0, 0).unwrap()
    }

    fn scratch() -> PathBuf {
        static N: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "nib-pond-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A pond with some history: a bud, a fortnight of breaks.
    fn grown(dir: &Path) -> Pond {
        let (mut s, found) = PondStore::open(dir, ymd(2027, 1, 4), 42);
        assert_eq!(found, Found::New);
        let bud = s.pond.first_bud().unwrap();
        s.record(at(4, 9), vec![bud]);
        for d in 4..18 {
            for h in [10, 14, 16] {
                let c = s.pond.on_break(at(d, h), h != 14, 6);
                s.record(at(d, h), c);
            }
        }
        s.pond
    }

    #[test]
    fn the_log_replays_to_the_state_file() {
        let dir = scratch();
        let pond = grown(&dir);
        assert!(pond.breaks == 42 && !pond.pods.is_empty());
        let replayed = Pond::replay(&read_log(&dir)).unwrap();
        assert_eq!(replayed, pond);
        assert_eq!(read_state(&dir), Some(pond.clone()));
        // Every line carries its time and format.
        let text = fs::read_to_string(log_path(&dir)).unwrap();
        assert!(text
            .lines()
            .all(|l| l.contains(r#""v":1"#) && l.contains(r#""t":"2027-01-"#)));
        let (again, found) = PondStore::open(&dir, ymd(2027, 3, 1), 7);
        assert_eq!(found, Found::Log);
        assert_eq!(
            again.pond, pond,
            "opening later changes nothing, seed included"
        );
    }

    #[test]
    fn a_crash_between_the_two_files_is_won_by_the_log() {
        let dir = scratch();
        grown(&dir);
        let behind = read_state(&dir).unwrap();
        // One more change reached the log and not the state file.
        let c = behind.on_break(at(20, 10), false, 5);
        for change in &c {
            store::append_line(&log_path(&dir), &line(at(20, 10), change).unwrap()).unwrap();
        }
        let (s, found) = PondStore::open(&dir, ymd(2027, 1, 21), 1);
        assert_eq!(found, Found::Log);
        assert_eq!(s.pond.breaks, behind.breaks + 1);
        assert_eq!(read_state(&dir), Some(s.pond.clone()), "rewritten");
    }

    #[test]
    fn a_torn_last_line_costs_only_itself() {
        let dir = scratch();
        let pond = grown(&dir);
        let mut text = fs::read_to_string(log_path(&dir)).unwrap();
        text.push_str(r#"{"op":"grow","plant":3,"#);
        fs::write(log_path(&dir), text).unwrap();
        let (s, _) = PondStore::open(&dir, ymd(2027, 1, 21), 1);
        assert_eq!(s.pond, pond);
    }

    #[test]
    fn a_lost_log_starts_again_from_the_state_file() {
        let dir = scratch();
        let pond = grown(&dir);
        fs::write(log_path(&dir), "not json\n").unwrap();
        let (mut s, found) = PondStore::open(&dir, ymd(2027, 1, 21), 1);
        assert_eq!(found, Found::State);
        assert_eq!(s.pond, pond);
        let c = s.pond.on_break(at(21, 10), true, 5);
        s.record(at(21, 10), c);
        assert_eq!(Pond::replay(&read_log(&dir)), Some(s.pond.clone()));
    }

    #[test]
    fn both_lost_is_a_new_pond_not_a_failure() {
        let dir = scratch();
        grown(&dir);
        fs::write(log_path(&dir), "{").unwrap();
        fs::write(state_path(&dir), "{").unwrap();
        let (s, found) = PondStore::open(&dir, ymd(2027, 2, 1), 9);
        assert_eq!(found, Found::New);
        assert_eq!(s.pond, Pond::new(9, ymd(2027, 2, 1)));
    }

    /// A 0.2.0 data folder: weeks of day book, no pond. The pond is born
    /// today and empty: the history it did not see brings no guests and no
    /// clumps (22/12/2026).
    #[test]
    fn a_folder_from_0_2_0_opens_to_an_empty_pond_born_today() {
        let dir = scratch();
        fs::write(dir.join("settings.json"), r#"{"v":1,"shown":true}"#).unwrap();
        fs::write(dir.join("care.json"), r#"{"v":1,"greeted":true}"#).unwrap();
        let mut book = String::new();
        for d in 1..=28 {
            book.push_str(&format!(
                r#"{{"v":1,"day":"2027-02-{d:02}","active":300,"breaks":6,"unprompted":3,"longBreak":20,"lateBreaks":1}}"#
            ));
            book.push('\n');
        }
        fs::write(dir.join("days.jsonl"), &book).unwrap();
        let today = ymd(2027, 3, 3);
        let (s, found) = PondStore::open(&dir, today, 5);
        assert_eq!(found, Found::New);
        let p = &s.pond;
        assert_eq!(p.born, today);
        assert!(
            p.plants.is_empty() && p.guests.is_empty() && p.clumps.is_empty() && p.bank.is_empty()
        );
        let days = super::super::days::read(&dir.join("days.jsonl"));
        assert_eq!(days.len(), 28);
        assert!(p
            .new_weeks(today, &days)
            .iter()
            .all(|c| matches!(c, Change::WeekDone { .. })));
        assert!(p.new_month(today).is_empty());
    }
}
