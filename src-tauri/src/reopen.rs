//! No WebGL, no frog: close, and open again a little later.
//!
//! The first time an unknown, unsigned exe is started, an antivirus may look it
//! over by putting a library of its own into everything it starts (AVG and
//! Avast, `snxhk.dll`). WebView2's graphics process refuses the library and
//! goes without graphics, and then there is no WebGL for as long as that browser
//! process lives: asking again from the page is no use, a new process is. By
//! the next start, some seconds later, the antivirus has made up its mind.
//!
//! So: three tries, further and further apart, and then it lets it be. A
//! computer that really has no WebGL must not have an app that keeps closing
//! and opening. The count is on the command line and not in a file, so the next
//! ordinary start begins from the beginning.

use crate::{care::Care, platform, update::Started};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

/// How long after the frog could not be drawn to open again, by how many times
/// that has been done. The first is long enough for the antivirus, short enough
/// that somebody who has just started it for the first time is still looking.
const WAITS: [Duration; 3] = [
    Duration::from_secs(20),
    Duration::from_secs(45),
    Duration::from_secs(120),
];
/// Not under somebody's hands: it waits for them to have been still this long,
const STILL_MS: u64 = 3_000;
/// but not for ever, or a busy first minute has no frog in it.
const STILL_WITHIN: Duration = Duration::from_secs(40);
/// How long the new process waits for the old one's browser to be gone.
const GONE_WITHIN: Duration = Duration::from_secs(15);

/// What the process before this one left on the command line.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Again {
    /// `--again 2`: how many times in a row it has been opened again.
    pub times: usize,
    /// `--settings`: the settings window was open, so it is opened again too.
    pub settings: bool,
}

impl Again {
    pub fn parse<I: IntoIterator<Item = String>>(args: I) -> Self {
        let mut out = Self::default();
        let mut args = args.into_iter();
        while let Some(a) = args.next() {
            match a.as_str() {
                "--again" => out.times = args.next().and_then(|n| n.parse().ok()).unwrap_or(0),
                "--settings" => out.settings = true,
                _ => {}
            }
        }
        out
    }

    fn next(self, settings: bool) -> Vec<String> {
        let mut args = vec!["--again".to_string(), (self.times + 1).to_string()];
        if settings {
            args.push("--settings".into());
        }
        args
    }
}

fn wait_after(times: usize) -> Option<Duration> {
    let wait = WAITS.get(times).copied();
    // For trying it out without sitting through the real ones.
    #[cfg(debug_assertions)]
    if let Some(s) = std::env::var("NIBBIT_REOPEN_SECS")
        .ok()
        .and_then(|s| s.parse().ok())
    {
        return wait.map(|_| Duration::from_secs(s));
    }
    wait
}

/// The file the browser process holds for as long as it lives.
fn browser_lock(data: &Path, identifier: &str) -> PathBuf {
    data.join(identifier).join("EBWebView").join("lockfile")
}

/// Before anything of ours is made. Opened again, it waits for the old browser
/// process to be gone: a window made while that is still there joins it, and it
/// is the very one that has no graphics.
pub fn before_start(identifier: &str) {
    if Again::parse(std::env::args()).times == 0 {
        return;
    }
    let Some(data) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) else {
        std::thread::sleep(Duration::from_secs(2));
        return;
    };
    let lock = browser_lock(&data, identifier);
    let since = Instant::now();
    while lock.exists() && since.elapsed() < GONE_WITHIN {
        std::thread::sleep(Duration::from_millis(100));
    }
    crate::log(&format!(
        "reopen: the old browser was gone after {} ms",
        since.elapsed().as_millis()
    ));
}

/// The overlay could not draw the frog.
#[tauri::command]
pub fn frog_failed(app: AppHandle) {
    static ASKED: AtomicBool = AtomicBool::new(false);
    // Under `tauri dev` the page comes from a server this process owns.
    if tauri::is_dev() || ASKED.swap(true, Ordering::SeqCst) {
        return;
    }
    let again = Again::parse(std::env::args());
    let Some(wait) = wait_after(again.times) else {
        crate::log("reopen: still no WebGL, letting it be");
        return;
    };
    crate::log(&format!(
        "reopen: no WebGL, opening again in {} s (try {})",
        wait.as_secs(),
        again.times + 1
    ));
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        let since = Instant::now();
        while platform::idle_ms() < STILL_MS && since.elapsed() < STILL_WITHIN {
            std::thread::sleep(Duration::from_millis(250));
        }
        reopen(&app, again);
    });
}

fn reopen(app: &AppHandle, again: Again) {
    // An update is changing places with this process already.
    if crate::stepped_aside() {
        return;
    }
    let exe = match std::env::current_exe() {
        Ok(exe) => exe,
        Err(e) => {
            crate::log(&format!("reopen: {e}"));
            return;
        }
    };
    let settings = app.get_webview_window("settings").is_some();
    let care = app.state::<Arc<Care>>().inner().clone();
    // Written down, and then nothing more from this process: the next one reads it.
    care.save();
    care.hand_over(true);
    crate::step_aside(app, true);
    let mut cmd = std::process::Command::new(exe);
    cmd.args(again.next(settings));
    // Still the build that replaced another, with an old exe to clear away.
    if let Some(from) = Started::parse(std::env::args()).updated_from {
        cmd.args(["--updated-from", &from]);
    }
    match cmd.spawn() {
        Ok(_) => app.exit(0),
        Err(e) => {
            crate::log(&format!("reopen: could not start again: {e}"));
            care.hand_over(false);
            crate::step_aside(app, false);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> Again {
        Again::parse(args.iter().map(|a| a.to_string()))
    }

    #[test]
    fn an_ordinary_start_begins_from_the_beginning() {
        assert_eq!(parse(&["nibbit-pet.exe", "--autostart"]), Again::default());
        assert_eq!(parse(&["nibbit-pet.exe", "--again", "x"]), Again::default());
        assert_eq!(parse(&["nibbit-pet.exe", "--again"]), Again::default());
    }

    #[test]
    fn each_start_hands_the_count_on_and_it_stops() {
        let mut again = Again::default();
        let mut tries = 0;
        while wait_after(again.times).is_some() {
            tries += 1;
            assert!(tries < 10, "never stops");
            again = Again::parse(again.next(tries == 2));
            assert_eq!(again.times, tries);
            assert_eq!(again.settings, tries == 2);
        }
        assert_eq!(tries, WAITS.len());
        assert!(WAITS.windows(2).all(|w| w[0] < w[1]));
    }

    #[test]
    fn the_updaters_words_are_not_ours() {
        let args = Again::default().next(true);
        assert_eq!(Started::parse(args), Started::default());
    }
}
