//! `care.json`: what the frog remembers between runs.
//!
//! How many times each line has been shown (it talks less as it is understood),
//! the running day, the tray's "quiet until", whether it has said hello, which
//! hours of the day have learned to wait, and the session in progress — so an
//! update applied while somebody is out still rewards the break they took.
//!
//! Written every five minutes and on anything that matters, through a
//! temporary file. Read field by field: one bad value keeps the rest.

use super::machine::Saved;
use crate::store;
use std::path::{Path, PathBuf};

/// The format of `care.json`. Raised by `migrate.rs` when it changes.
pub const VERSION: u32 = 1;

pub fn path(dir: &Path) -> PathBuf {
    dir.join("care.json")
}

/// The `"v"` beside the fields is ignored on the way in (`migrate.rs` has read
/// it already). Not a flattened wrapper: serde's flatten cannot read the
/// number keys of `backoff` back.
pub fn load(dir: &Path) -> Saved {
    store::load::<Saved>(&path(dir))
}

pub fn save(dir: &Path, saved: &Saved) -> std::io::Result<()> {
    let mut value = serde_json::to_value(saved).map_err(std::io::Error::other)?;
    if let Some(o) = value.as_object_mut() {
        o.insert("v".into(), serde_json::Value::from(VERSION));
    }
    store::save(&path(dir), &value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::care::clock::MINUTE;
    use chrono::NaiveDate;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nibbit-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn round_trip() {
        let dir = temp("care-rt");
        let mut s = Saved::default();
        s.said.insert("move".into(), 4);
        s.greeted = true;
        s.today.day = NaiveDate::from_ymd_opt(2026, 12, 22);
        s.today.active = 30 * MINUTE;
        s.backoff.insert(15, 2);
        save(&dir, &s).unwrap();
        let text = std::fs::read_to_string(path(&dir)).unwrap();
        assert!(text.contains("\"v\": 1"));
        assert_eq!(load(&dir), s);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_broken_field_does_not_lose_the_others() {
        let dir = temp("care-broken");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            path(&dir),
            r#"{"v": 1, "said": {"move": 5, "perch": "lots"}, "greeted": true,
                "today": {"day": "2026-12-22", "breaks": 3, "active": -4},
                "quietUntil": "tomorrow", "backoff": {"15": 2}}"#,
        )
        .unwrap();
        let s = load(&dir);
        assert!(s.greeted);
        assert_eq!(s.said.get("move"), Some(&5));
        assert_eq!(s.said.get("perch"), None);
        assert_eq!(s.today.breaks, 3);
        assert_eq!(s.today.active, 0);
        assert_eq!(s.today.day, NaiveDate::from_ymd_opt(2026, 12, 22));
        assert_eq!(s.quiet_until, None);
        assert_eq!(s.backoff.get(&15), Some(&2));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn no_file_is_a_first_run() {
        let dir = temp("care-none");
        assert_eq!(load(&dir), Saved::default());
    }
}
