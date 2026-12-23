//! The data folder's format, and moving it forward.
//!
//! Every file carries `"v"`. This runs before anything else reads the folder:
//!
//! - **Older**: the whole folder is copied to `backups/<app version>-<date>/`
//!   first (the three newest backups are kept), then each file is brought up a
//!   version at a time. Running it twice gives the same result, so a crash in
//!   the middle is finished by the next start.
//! - **Newer**: a file says a version this build has never heard of — somebody
//!   went back to an older build. Nothing is written for the rest of the run
//!   (`store::set_read_only`): an old build must not overwrite what it cannot
//!   read the whole of. The frog still runs, from what it can read.
//!
//! Version 1 is the first with a `"v"`; a file without one is version 0, which
//! is what 0.1.0 wrote.

use crate::store;
use chrono::NaiveDate;
use serde_json::Value;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// The data format this build reads and writes.
pub const DATA_VERSION: u32 = 1;

/// Backups kept.
pub const KEEP_BACKUPS: usize = 3;

/// The files that carry a `"v"` of their own. The line files (`days.jsonl`,
/// the journal, `pond.jsonl`) carry one per line and are read leniently.
const FILES: &[&str] = &[
    "settings.json",
    "care.json",
    "pond.json",
    "play.json",
    "update.json",
];

#[derive(Debug, PartialEq)]
pub enum Outcome {
    /// Nothing there yet: a first run.
    Fresh,
    Current,
    Upgraded {
        from: u32,
        backup: PathBuf,
    },
    /// Written by a newer build; this run writes nothing.
    Newer {
        found: u32,
    },
}

fn version_of(file: &Path) -> Option<u32> {
    let text = fs::read_to_string(file).ok()?;
    let v = match serde_json::from_str::<Value>(&text) {
        Ok(Value::Object(o)) => o.get("v").and_then(Value::as_u64).unwrap_or(0) as u32,
        // A file that is not JSON at all is read as defaults and rewritten
        // in the current format; it is not "newer".
        _ => 0,
    };
    Some(v)
}

pub fn run(dir: &Path, app_version: &str, today: NaiveDate) -> Outcome {
    let found: Vec<(&str, u32)> = FILES
        .iter()
        .filter_map(|name| version_of(&dir.join(name)).map(|v| (*name, v)))
        .collect();
    if found.is_empty() {
        return Outcome::Fresh;
    }
    let newest = found.iter().map(|(_, v)| *v).max().unwrap_or(0);
    if newest > DATA_VERSION {
        store::set_read_only(true);
        return Outcome::Newer { found: newest };
    }
    let oldest = found.iter().map(|(_, v)| *v).min().unwrap_or(0);
    if oldest == DATA_VERSION {
        return Outcome::Current;
    }
    let backup = dir
        .join("backups")
        .join(format!("{app_version}-{}", today.format("%Y-%m-%d")));
    // Already there means a previous attempt got this far: keep that copy,
    // which is the one taken before anything was touched.
    if !backup.exists() && copy_dir(dir, &backup).is_err() {
        // No backup, no upgrade: run on what can be read, write nothing.
        store::set_read_only(true);
        return Outcome::Newer { found: oldest };
    }
    prune_backups(&dir.join("backups"));
    for (name, v) in &found {
        if *v < DATA_VERSION {
            let _ = upgrade(&dir.join(name), *v);
        }
    }
    Outcome::Upgraded {
        from: oldest,
        backup,
    }
}

/// One file, step by step to `DATA_VERSION`.
fn upgrade(file: &Path, from: u32) -> io::Result<()> {
    let text = fs::read_to_string(file)?;
    let mut value = match serde_json::from_str::<Value>(&text) {
        Ok(Value::Object(o)) => Value::Object(o),
        _ => Value::Object(Default::default()),
    };
    let mut v = from;
    while v < DATA_VERSION {
        value = step(file, v, value);
        v += 1;
    }
    if let Some(o) = value.as_object_mut() {
        o.insert("v".into(), Value::from(DATA_VERSION));
    }
    store::save(file, &value)
}

/// What changes from version `v` to `v + 1`. Nothing yet beyond the `"v"`
/// itself: 0.1.0's settings are read as they are, new fields default.
fn step(_file: &Path, _v: u32, value: Value) -> Value {
    value
}

fn copy_dir(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let name = entry.file_name();
        if name == "backups" || name.to_string_lossy().ends_with(".tmp") {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            copy_dir(&path, &to.join(&name))?;
        } else {
            fs::copy(&path, to.join(&name))?;
        }
    }
    Ok(())
}

fn prune_backups(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut all: Vec<(std::time::SystemTime, PathBuf)> = entries
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| {
            let t = e
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(std::time::UNIX_EPOCH);
            (t, e.path())
        })
        .collect();
    all.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    for (_, old) in all.into_iter().skip(KEEP_BACKUPS) {
        let _ = fs::remove_dir_all(old);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nibbit-mig-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fixture(dir: &Path) {
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/data/0.1.0");
        copy_dir(&src, dir).unwrap();
    }

    fn day() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 12, 23).unwrap()
    }

    #[test]
    fn an_empty_folder_is_a_first_run() {
        let dir = temp("fresh");
        assert_eq!(run(&dir, "0.2.0", day()), Outcome::Fresh);
    }

    #[test]
    fn version_0_1_0_is_backed_up_and_upgraded_and_a_rerun_changes_nothing() {
        let dir = temp("upgrade");
        fixture(&dir);
        let before = fs::read_to_string(dir.join("settings.json")).unwrap();
        let out = run(&dir, "0.2.0", day());
        let Outcome::Upgraded { from: 0, backup } = out else {
            panic!("{out:?}")
        };
        assert_eq!(
            fs::read_to_string(backup.join("settings.json")).unwrap(),
            before
        );
        let after = fs::read_to_string(dir.join("settings.json")).unwrap();
        let v: Value = serde_json::from_str(&after).unwrap();
        assert_eq!(v["v"], 1);
        assert_eq!(
            v["fart"],
            serde_json::from_str::<Value>(&before).unwrap()["fart"]
        );
        // The settings read back as they were.
        let s: crate::settings::Settings = store::load(&dir.join("settings.json"));
        let old: crate::settings::Settings = store::lenient(&before);
        assert_eq!(s.fart, old.fart);
        assert_eq!(s.theme, old.theme);
        // Again: nothing to do, nothing changed.
        assert_eq!(run(&dir, "0.2.0", day()), Outcome::Current);
        assert_eq!(
            fs::read_to_string(dir.join("settings.json")).unwrap(),
            after
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn data_from_a_newer_build_is_not_written_one_byte() {
        let dir = temp("newer");
        fs::write(dir.join("settings.json"), r#"{"v": 7, "shown": true}"#).unwrap();
        fs::write(dir.join("care.json"), r#"{"v": 1}"#).unwrap();
        let out = run(&dir, "0.2.0", day());
        assert_eq!(out, Outcome::Newer { found: 7 });
        assert!(store::read_only());
        // Anything that tries to save now fails, and the files stay as they were.
        let s = crate::settings::Settings::default();
        assert!(store::save(&dir.join("settings.json"), &s).is_err());
        assert_eq!(
            fs::read_to_string(dir.join("settings.json")).unwrap(),
            r#"{"v": 7, "shown": true}"#
        );
        assert!(!dir.join("backups").exists());
        store::set_read_only(false);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn three_backups_are_kept() {
        let dir = temp("prune");
        for (i, name) in ["0.1.0-a", "0.2.0-b", "0.3.0-c", "0.4.0-d"]
            .iter()
            .enumerate()
        {
            let b = dir.join("backups").join(name);
            fs::create_dir_all(&b).unwrap();
            fs::write(b.join("x"), "x").unwrap();
            // Distinct modification times, oldest first.
            std::thread::sleep(std::time::Duration::from_millis(if i == 0 {
                0
            } else {
                20
            }));
            fs::write(b.join("y"), "y").unwrap();
        }
        prune_backups(&dir.join("backups"));
        let mut left: Vec<String> = fs::read_dir(dir.join("backups"))
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        left.sort();
        assert_eq!(left, vec!["0.2.0-b", "0.3.0-c", "0.4.0-d"]);
        let _ = fs::remove_dir_all(&dir);
    }
}
