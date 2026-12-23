//! Reading and writing the app's data files, the same way for every one.
//!
//! - **Written beside and renamed over**, so a crash mid-write leaves the old
//!   file rather than half of a new one.
//! - **Read field by field.** A hand-edited file with one bad value keeps every
//!   other value: the file is read as plain JSON, and each field is tried on top
//!   of the defaults and kept only if the whole still makes sense. Nested
//!   objects are walked the same way, so one bad counter in `today` does not
//!   cost the day.
//! - **Never written by an older version.** When the data folder was last
//!   written by a newer app (`migrate.rs` finds a `"v"` higher than this build
//!   knows), every write here is refused for the rest of the run: an old build
//!   must not overwrite files it cannot read the whole of.

use serde::{de::DeserializeOwned, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(not(test))]
static READ_ONLY: AtomicBool = AtomicBool::new(false);

// Per thread under test: each test runs on its own thread, and one test
// switching writes off must not fail another one writing at the same moment.
#[cfg(test)]
thread_local! {
    static READ_ONLY: AtomicBool = const { AtomicBool::new(false) };
}

pub fn set_read_only(on: bool) {
    #[cfg(not(test))]
    READ_ONLY.store(on, Ordering::Relaxed);
    #[cfg(test)]
    READ_ONLY.with(|f| f.store(on, Ordering::Relaxed));
}

pub fn read_only() -> bool {
    #[cfg(not(test))]
    return READ_ONLY.load(Ordering::Relaxed);
    #[cfg(test)]
    return READ_ONLY.with(|f| f.load(Ordering::Relaxed));
}

/// Writes `text` to `file` through a temporary file and a rename.
pub fn write_atomic(file: &Path, text: &str) -> io::Result<()> {
    if read_only() {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "data was written by a newer version",
        ));
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut tmp = file.as_os_str().to_owned();
    tmp.push(".tmp");
    fs::write(&tmp, text)?;
    fs::rename(&tmp, file)
}

/// Saves a value as pretty JSON.
pub fn save<T: Serialize>(file: &Path, value: &T) -> io::Result<()> {
    let text = serde_json::to_string_pretty(value).map_err(io::Error::other)?;
    write_atomic(file, &text)
}

/// Appends one line. For the journals, which are only ever added to.
pub fn append_line(file: &Path, line: &str) -> io::Result<()> {
    use std::io::Write;
    if read_only() {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "data was written by a newer version",
        ));
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut f = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(file)?;
    writeln!(f, "{line}")
}

/// Loads a value, falling back field by field to `T::default()`. A missing or
/// unreadable file is the default.
pub fn load<T: Serialize + DeserializeOwned + Default>(file: &Path) -> T {
    match fs::read_to_string(file) {
        Ok(text) => lenient(&text),
        Err(_) => T::default(),
    }
}

/// `load` for text already in hand.
pub fn lenient<T: Serialize + DeserializeOwned + Default>(text: &str) -> T {
    let Ok(Value::Object(found)) = serde_json::from_str::<Value>(text) else {
        return T::default();
    };
    // The happy path: the whole file is good.
    if let Ok(v) = serde_json::from_value::<T>(Value::Object(found.clone())) {
        return v;
    }
    let mut root = serde_json::to_value(T::default()).unwrap_or(Value::Object(Map::new()));
    let mut path = Vec::new();
    merge::<T>(&mut root, &mut path, &found);
    serde_json::from_value(root).unwrap_or_default()
}

fn merge<T: DeserializeOwned>(
    root: &mut Value,
    path: &mut Vec<String>,
    found: &Map<String, Value>,
) {
    for (key, value) in found {
        path.push(key.clone());
        let here = at(root, path);
        // Into objects key by key, empty ones included: a map of counters
        // with one bad entry keeps the good ones.
        let walk = matches!((&here, value), (Some(Value::Object(_)), Value::Object(_)));
        if walk {
            if let Value::Object(inner) = value {
                merge::<T>(root, path, inner);
            }
        } else {
            let old = set(root, path, value.clone());
            if serde_json::from_value::<T>(root.clone()).is_err() {
                match old {
                    Some(old) => {
                        set(root, path, old);
                    }
                    None => remove(root, path),
                }
            }
        }
        path.pop();
    }
}

fn at(root: &Value, path: &[String]) -> Option<Value> {
    let mut v = root;
    for k in path {
        v = v.get(k)?;
    }
    Some(v.clone())
}

fn set(root: &mut Value, path: &[String], value: Value) -> Option<Value> {
    let (last, parents) = path.split_last()?;
    let mut v = root;
    for k in parents {
        v = v
            .as_object_mut()?
            .entry(k.clone())
            .or_insert(Value::Object(Map::new()));
    }
    v.as_object_mut()?.insert(last.clone(), value)
}

fn remove(root: &mut Value, path: &[String]) {
    let Some((last, parents)) = path.split_last() else {
        return;
    };
    let mut v = root;
    for k in parents {
        match v.get_mut(k) {
            Some(next) => v = next,
            None => return,
        }
    }
    if let Some(m) = v.as_object_mut() {
        m.remove(last);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
    #[serde(default)]
    struct Inner {
        a: u32,
        b: String,
    }

    #[derive(Debug, Default, PartialEq, Serialize, Deserialize)]
    #[serde(default)]
    struct Outer {
        n: u32,
        flag: bool,
        inner: Inner,
    }

    #[test]
    fn one_bad_field_keeps_the_rest() {
        let got: Outer = lenient(r#"{"n": "twelve", "flag": true, "inner": {"a": 3, "b": 7}}"#);
        assert_eq!(
            got,
            Outer {
                n: 0,
                flag: true,
                inner: Inner {
                    a: 3,
                    b: String::new()
                }
            }
        );
    }

    #[test]
    fn not_json_is_the_default() {
        let got: Outer = lenient("{ this is not");
        assert_eq!(got, Outer::default());
        let got: Outer = lenient("[1, 2]");
        assert_eq!(got, Outer::default());
    }

    #[test]
    fn writes_are_refused_while_read_only() {
        let dir = std::env::temp_dir().join(format!("nibbit-store-{}", std::process::id()));
        let file = dir.join("x.json");
        set_read_only(true);
        assert!(write_atomic(&file, "{}").is_err());
        assert!(!file.exists());
        set_read_only(false);
        write_atomic(&file, "{}").unwrap();
        assert!(file.exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
