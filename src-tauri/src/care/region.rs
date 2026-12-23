//! Who keeps the lunar new year, and in which time zone (architecture,
//! "Ai ăn Tết âm lịch"). Pure: the region and the language come in.
//!
//! The region set in the system says it best (VN → GMT+7, KR → GMT+9, the
//! Chinese-speaking places → GMT+8). Where the region keeps no lunar new year,
//! the app's language is asked (vi, zh, ko), which is what catches somebody
//! from Hanoi working abroad on a machine set to their new country. Guessed
//! wrong, the setting overrides it: `auto` (the default), `on` or `off`.

use super::tet_table::TetZone;
use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lunar {
    Auto,
    On,
    Off,
}

impl Lunar {
    pub fn parse(s: &str) -> Self {
        match s {
            "on" => Lunar::On,
            "off" => Lunar::Off,
            _ => Lunar::Auto,
        }
    }
}

/// Why the answer is what it is: the settings window says it in small print
/// under the "Lunar new year" row while it is on Auto.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "by", content = "code", rename_all = "camelCase")]
pub enum Reason {
    /// The system's region, e.g. "VN".
    Region(String),
    /// The app's language, e.g. "vi".
    Language(String),
    /// Neither keeps it (Auto), or the setting says so (On / Off).
    Setting,
}

fn by_region(region: &str) -> Option<TetZone> {
    match region.to_ascii_uppercase().as_str() {
        "VN" => Some(TetZone::Gmt7),
        "KR" => Some(TetZone::Gmt9),
        "CN" | "TW" | "HK" | "MO" | "SG" | "MY" => Some(TetZone::Gmt8),
        _ => None,
    }
}

fn by_language(lang: &str) -> Option<TetZone> {
    match lang.split(['-', '_']).next().unwrap_or("") {
        "vi" => Some(TetZone::Gmt7),
        "ko" => Some(TetZone::Gmt9),
        "zh" => Some(TetZone::Gmt8),
        _ => None,
    }
}

/// Whether the lunar new year is kept here, in which zone, and why.
pub fn tet_zone(setting: Lunar, region: Option<&str>, lang: &str) -> (Option<TetZone>, Reason) {
    if setting == Lunar::Off {
        return (None, Reason::Setting);
    }
    if let Some((zone, code)) = region.and_then(|r| by_region(r).map(|z| (z, r))) {
        return (Some(zone), Reason::Region(code.to_ascii_uppercase()));
    }
    if let Some(zone) = by_language(lang) {
        return (Some(zone), Reason::Language(lang.to_string()));
    }
    match setting {
        // Switched on where nothing says whose calendar: China's, the one most
        // people keeping the festival abroad follow.
        Lunar::On => (Some(TetZone::Gmt8), Reason::Setting),
        _ => (None, Reason::Setting),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use TetZone::*;

    #[test]
    fn the_region_first_then_the_language_then_the_setting() {
        let z = |s, r, l| tet_zone(s, r, l);
        assert_eq!(
            z(Lunar::Auto, Some("VN"), "en"),
            (Some(Gmt7), Reason::Region("VN".into()))
        );
        assert_eq!(
            z(Lunar::Auto, Some("kr"), "en"),
            (Some(Gmt9), Reason::Region("KR".into()))
        );
        assert_eq!(z(Lunar::Auto, Some("SG"), "en").0, Some(Gmt8));
        // Somebody from Hanoi in Germany, using the app in Vietnamese.
        assert_eq!(
            z(Lunar::Auto, Some("DE"), "vi"),
            (Some(Gmt7), Reason::Language("vi".into()))
        );
        assert_eq!(z(Lunar::Auto, Some("US"), "zh-Hant").0, Some(Gmt8));
        assert_eq!(z(Lunar::Auto, None, "ko").0, Some(Gmt9));
        assert_eq!(z(Lunar::Auto, Some("FR"), "fr"), (None, Reason::Setting));
        // On where nothing says whose: China's calendar.
        assert_eq!(
            z(Lunar::On, Some("FR"), "fr"),
            (Some(Gmt8), Reason::Setting)
        );
        // On still follows the region where it says something.
        assert_eq!(z(Lunar::On, Some("VN"), "fr").0, Some(Gmt7));
        assert_eq!(z(Lunar::Off, Some("VN"), "vi"), (None, Reason::Setting));
        assert_eq!(Lunar::parse("nonsense"), Lunar::Auto);
    }
}
