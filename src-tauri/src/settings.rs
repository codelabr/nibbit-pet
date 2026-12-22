//! The preferences, kept by the Rust side and nowhere else.
//!
//! Two windows read them (the overlay and the settings page), and three of them
//! act outside any window at all — start with Windows, the global shortcut, and
//! whether the frog is shown — so the one copy lives here, in a JSON file in the
//! app's config folder, and every change is broadcast to both windows as a
//! `settings` event. A window never keeps its own copy beyond the last one it
//! was sent.

use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// The frog is on screen. The tray and the shortcut both flip this one flag.
    pub shown: bool,
    /// Off until asked for: a desktop that croaks at somebody uninvited is a
    /// desktop they uninstall the frog from.
    pub sound: bool,
    /// off | low | normal | high — the same four steps as the web app.
    pub fart: String,
    pub fly: String,
    /// small | normal | large.
    pub size: String,
    /// The lily pad in the bottom-right corner, above the taskbar.
    pub pond: bool,
    /// Sit on the big blocks inside the window in use (a toolbar, a page, a
    /// card), found through UI Automation — not only on window edges.
    pub blocks: bool,
    /// system | paper | night.
    pub theme: String,
    /// One of `LANGS`: a BCP 47 tag, the same one the pages put on `<html lang>`.
    pub lang: String,
    /// Get out of the way of films, games and slideshows.
    pub hide_fullscreen: bool,
    /// Tauri accelerator syntax, e.g. `Ctrl+Alt+F`. Empty means none.
    pub hotkey: String,
    /// Mirrors the registry entry the autostart plugin writes; the registry is
    /// the truth and this is re-read from it at startup.
    pub autostart: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            shown: true,
            sound: false,
            fart: "normal".into(),
            fly: "normal".into(),
            size: "normal".into(),
            pond: true,
            blocks: true,
            theme: "system".into(),
            lang: "en".into(),
            hide_fullscreen: true,
            hotkey: "Ctrl+Alt+F".into(),
            autostart: false,
        }
    }
}

const HABITS: [&str; 4] = ["off", "low", "normal", "high"];
const SIZES: [&str; 3] = ["small", "normal", "large"];
const THEMES: [&str; 3] = ["system", "paper", "night"];
/// The interface languages. The strings live in the pages (`src/shared/i18n`);
/// this list only says which tags are allowed, and must match `LANGS` there.
pub const LANGS: [&str; 20] = [
    "en", "vi", "es", "fr", "de", "pt", "it", "nl", "pl", "ru", "uk", "tr", "ar", "hi", "id", "th",
    "zh-Hans", "zh-Hant", "ja", "ko",
];

impl Settings {
    /// Anything a hand-edited file could put out of range goes back to default,
    /// field by field — one typo must not cost somebody every other choice.
    pub fn sanitised(mut self) -> Self {
        let d = Settings::default();
        if !HABITS.contains(&self.fart.as_str()) {
            self.fart = d.fart.clone();
        }
        if !HABITS.contains(&self.fly.as_str()) {
            self.fly = d.fly.clone();
        }
        if !SIZES.contains(&self.size.as_str()) {
            self.size = d.size.clone();
        }
        if !THEMES.contains(&self.theme.as_str()) {
            self.theme = d.theme.clone();
        }
        if !LANGS.contains(&self.lang.as_str()) {
            self.lang = d.lang;
        }
        self
    }
}

pub fn path(dir: PathBuf) -> PathBuf {
    dir.join("settings.json")
}

pub fn load(file: &PathBuf) -> Settings {
    fs::read_to_string(file)
        .ok()
        .and_then(|text| serde_json::from_str::<Settings>(&text).ok())
        .unwrap_or_default()
        .sanitised()
}

pub fn save(file: &PathBuf, settings: &Settings) {
    if let Some(dir) = file.parent() {
        let _ = fs::create_dir_all(dir);
    }
    // Written beside and renamed over, so a crash mid-write leaves the old file
    // rather than half of a new one.
    let tmp = file.with_extension("json.tmp");
    if let Ok(text) = serde_json::to_string_pretty(settings) {
        if fs::write(&tmp, text).is_ok() {
            let _ = fs::rename(&tmp, file);
        }
    }
}
