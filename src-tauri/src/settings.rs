//! The preferences, kept by the Rust side and nowhere else.
//!
//! Two windows read them (the overlay and the settings page), and three of them
//! act outside any window at all — start with Windows, the global shortcut, and
//! whether the frog is shown — so the one copy lives here, in a JSON file in the
//! app's config folder, and every change is broadcast to both windows as a
//! `settings` event. A window never keeps its own copy beyond the last one it
//! was sent.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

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
    /// Remind me to get up and move. On for everybody: it is what the app is for.
    pub care_move: bool,
    /// light | medium | diligent: due after 50, 45 or 40 minutes.
    pub care_level: String,
    /// Invite me to play Leaf Hop after a break.
    pub hop_invite: bool,
    /// Fetch and put in new builds by itself. Off means no network at all.
    pub auto_update: bool,
    /// Keep the lunar new year: "auto" (from the region, then the language),
    /// "on" or "off".
    pub lunar_new_year: String,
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
            care_move: true,
            care_level: "light".into(),
            hop_invite: true,
            auto_update: true,
            lunar_new_year: "auto".into(),
        }
    }
}

const HABITS: [&str; 4] = ["off", "low", "normal", "high"];
const SIZES: [&str; 3] = ["small", "normal", "large"];
const THEMES: [&str; 3] = ["system", "paper", "night"];
const LEVELS: [&str; 3] = ["light", "medium", "diligent"];
/// The interface languages. The strings live in the pages (`src/shared/i18n`);
/// this list only says which tags are allowed, and must match `LANGS` there.
pub const LUNAR: [&str; 3] = ["auto", "on", "off"];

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
            self.lang = d.lang.clone();
        }
        if !LEVELS.contains(&self.care_level.as_str()) {
            self.care_level = d.care_level.clone();
        }
        if !LUNAR.contains(&self.lunar_new_year.as_str()) {
            self.lunar_new_year = d.lunar_new_year;
        }
        self
    }
}

pub fn path(dir: PathBuf) -> PathBuf {
    dir.join("settings.json")
}

/// The format of `settings.json` (see `migrate.rs`).
pub const VERSION: u32 = 1;

/// Read field by field: a hand edit that breaks one value keeps the others.
pub fn load(file: &Path) -> Settings {
    crate::store::load::<Settings>(file).sanitised()
}

pub fn save(file: &Path, settings: &Settings) {
    let Ok(mut value) = serde_json::to_value(settings) else {
        return;
    };
    if let Some(o) = value.as_object_mut() {
        o.insert("v".into(), serde_json::Value::from(VERSION));
    }
    let _ = crate::store::save(file, &value);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bad_level_goes_back_to_light_and_keeps_the_rest() {
        let s: Settings =
            crate::store::lenient(r#"{"careLevel": "extreme", "sound": true, "fart": 3}"#);
        let s = s.sanitised();
        assert_eq!(s.care_level, "light");
        assert!(s.sound);
        assert_eq!(s.fart, "normal");
        assert!(s.care_move);
    }

    #[test]
    fn the_lunar_new_year_is_auto_unless_said_otherwise() {
        let s: Settings = crate::store::lenient(r#"{"lunarNewYear": "off"}"#);
        assert_eq!(s.sanitised().lunar_new_year, "off");
        let s: Settings = crate::store::lenient(r#"{"lunarNewYear": "yes please"}"#);
        assert_eq!(s.sanitised().lunar_new_year, "auto");
        assert_eq!(Settings::default().lunar_new_year, "auto");
        assert!(Settings::default().auto_update);
    }
}
