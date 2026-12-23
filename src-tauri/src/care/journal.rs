//! The event journal: `journal/YYYY-MM.jsonl`, one event per line, only ever
//! appended to, kept ninety days.
//!
//! What is in a line is a time and a kind — due, nudge, snooze, break, quiet,
//! day — and never a window title, an application or anything somebody typed.
//! That is a sentence the settings window can say out loud, so it has to stay
//! true here.

use super::machine::Event;
use crate::store;
use chrono::{Datelike, NaiveDate, NaiveDateTime, TimeDelta};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

/// Days of events kept.
pub const KEEP_DAYS: i64 = 90;

pub fn dir(data: &Path) -> PathBuf {
    data.join("journal")
}

pub fn file_for(data: &Path, day: NaiveDate) -> PathBuf {
    dir(data).join(format!("{:04}-{:02}.jsonl", day.year(), day.month()))
}

/// One line, as written.
pub fn line(t: NaiveDateTime, event: &Event) -> Option<String> {
    let mut v = serde_json::to_value(event).ok()?;
    let obj = v.as_object_mut()?;
    obj.insert("v".into(), Value::from(1));
    obj.insert(
        "t".into(),
        Value::from(t.format("%Y-%m-%dT%H:%M:%S").to_string()),
    );
    serde_json::to_string(&v).ok()
}

pub fn append(data: &Path, t: NaiveDateTime, event: &Event) -> std::io::Result<()> {
    let Some(text) = line(t, event) else {
        return Ok(());
    };
    store::append_line(&file_for(data, t.date()), &text)
}

/// Drops month files whose last day is more than `KEEP_DAYS` before `today`.
pub fn prune(data: &Path, today: NaiveDate) {
    if store::read_only() {
        return;
    }
    let Ok(entries) = fs::read_dir(dir(data)) else {
        return;
    };
    let cutoff = today - TimeDelta::days(KEEP_DAYS);
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(stem) = name.strip_suffix(".jsonl") else {
            continue;
        };
        let Ok(first) = NaiveDate::parse_from_str(&format!("{stem}-01"), "%Y-%m-%d") else {
            continue;
        };
        let last = first
            .checked_add_months(chrono::Months::new(1))
            .and_then(|d| d.pred_opt())
            .unwrap_or(first);
        if last < cutoff {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// Every event in one month's file, as raw JSON. A broken line is skipped.
#[cfg(test)]
pub fn read_month(data: &Path, day: NaiveDate) -> Vec<Value> {
    let Ok(text) = fs::read_to_string(file_for(data, day)) else {
        return Vec::new();
    };
    text.lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nibbit-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn at(s: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
    }

    #[test]
    fn a_line_is_a_time_and_a_kind() {
        let l = line(at("2026-12-22 09:24"), &Event::Nudge { rung: 1 }).unwrap();
        assert_eq!(
            l,
            r#"{"e":"nudge","rung":1,"t":"2026-12-22T09:24:00","v":1}"#
        );
    }

    #[test]
    fn a_new_month_is_a_new_file_and_a_broken_line_costs_only_itself() {
        let data = temp("journal");
        append(&data, at("2026-12-31 23:00"), &Event::Due).unwrap();
        store::append_line(&file_for(&data, at("2026-12-31 23:00").date()), "{oops").unwrap();
        append(&data, at("2026-12-31 23:10"), &Event::Snooze).unwrap();
        append(&data, at("2027-01-01 09:00"), &Event::Due).unwrap();
        assert_eq!(read_month(&data, at("2026-12-01 00:00").date()).len(), 2);
        assert_eq!(read_month(&data, at("2027-01-05 00:00").date()).len(), 1);
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn ninety_days_are_kept() {
        let data = temp("journal-prune");
        append(&data, at("2026-08-10 10:00"), &Event::Due).unwrap();
        append(&data, at("2026-09-10 10:00"), &Event::Due).unwrap();
        append(&data, at("2026-12-10 10:00"), &Event::Due).unwrap();
        // 2026-12-22 minus 90 days is 2026-09-23: August goes, September stays.
        prune(&data, at("2026-12-22 10:00").date());
        let mut left: Vec<String> = fs::read_dir(dir(&data))
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        left.sort();
        assert_eq!(left, vec!["2026-09.jsonl", "2026-12.jsonl"]);
        let _ = fs::remove_dir_all(&data);
    }
}
