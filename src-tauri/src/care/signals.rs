//! The quiet signals: is somebody in a call, presenting, in a full-screen game,
//! in Focus, watching a video.
//!
//! A thread of its own, every two seconds, with COM: the media sessions are
//! WinRT, and a slow answer from any of these must never hold up the 16ms loop
//! that moves the frog or the UI thread (the UI Automation deadlock taught
//! that, rule 9). What it reads goes into `Care::signals`, which the care
//! thread picks up on its next tick.
//!
//! Nothing it reads is kept but the answer. The media sessions and the privacy
//! store both know *which* program is playing or listening, and that is read
//! only as far as "is one": no name is returned, stored or logged.

use super::machine::Signals;
use super::Care;
use crate::desktop::Shared;
use crate::platform::{self, Media, Notify, Playing};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;
use tauri::AppHandle;

const EVERY: Duration = Duration::from_secs(2);

/// One round of readings, before they mean anything.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Readings {
    pub notify: Option<Notify>,
    /// A full-screen window on any monitor, not only the frog's.
    pub fullscreen_any: bool,
    pub capture: Option<bool>,
    pub playing: Option<Playing>,
}

/// What the readings mean for the frog. `pond` is not read here: the overlay
/// says when the big pond is open, and it is carried over untouched.
pub fn combine(r: &Readings, pond: bool) -> Signals {
    Signals {
        call: r.capture == Some(true),
        presenting: r.notify == Some(Notify::Presenting),
        fullscreen: r.notify == Some(Notify::Busy) || r.fullscreen_any,
        focus: r.notify == Some(Notify::QuietTime),
        video: r.playing == Some(Playing::Video),
        // Playing, kind not given (a browser, mostly: risk R1). Not a reason
        // to be quiet, since it may well be music, but not a break either:
        // somebody watching a tab with their hands off the keys has not left.
        playing: r.playing == Some(Playing::Unknown),
        pond,
    }
}

/// The reasons that changed, for the log. Names of signals only.
fn changes(a: &Signals, b: &Signals) -> Vec<String> {
    let pairs = [
        ("call", a.call, b.call),
        ("presenting", a.presenting, b.presenting),
        ("fullscreen", a.fullscreen, b.fullscreen),
        ("focus", a.focus, b.focus),
        ("video", a.video, b.video),
        ("playing", a.playing, b.playing),
    ];
    pairs
        .iter()
        .filter(|(_, x, y)| x != y)
        .map(|(n, _, y)| format!("{n} {}", if *y { "on" } else { "off" }))
        .collect()
}

pub fn start(app: AppHandle, shared: Arc<Shared>, care: Arc<Care>) {
    std::thread::spawn(move || {
        platform::com_init();
        // Made once: asking Windows for the session manager is the slow part.
        // If it cannot be had, "playing" is simply never known.
        let media = Media::new();
        loop {
            let overlay = shared.overlay.load(Ordering::Relaxed);
            let r = Readings {
                notify: platform::notify_state(),
                fullscreen_any: overlay != 0 && platform::fullscreen(overlay, false),
                capture: platform::capture_in_use(),
                playing: media.as_ref().and_then(Media::playing),
            };
            let (before, after) = {
                let mut s = care.signals.lock().unwrap();
                let before = *s;
                *s = combine(&r, before.pond);
                #[cfg(debug_assertions)]
                fake(&mut s);
                (before, *s)
            };
            let changed = changes(&before, &after);
            if !changed.is_empty() {
                crate::log(&format!("quiet: {}", changed.join(", ")));
            }
            // In a call, the frog is kept out of anything shared or recorded:
            // the other people did not install a frog. Only then, because a
            // window excluded from capture is also missing from screenshots
            // somebody takes on purpose.
            //
            // On the UI thread, which owns the window: the display affinity is
            // the window's, and is set where its messages are handled.
            if before.call != after.call && overlay != 0 {
                let on = after.call;
                let shared = shared.clone();
                let _ = app.run_on_main_thread(move || {
                    let ok = platform::exclude_from_capture(overlay, on);
                    shared
                        .hidden_from_capture
                        .store(on && ok, Ordering::Relaxed);
                    crate::log(&format!(
                        "capture: {} ({})",
                        if on { "hidden" } else { "shown" },
                        if ok { "ok" } else { "refused" }
                    ));
                });
            }
            std::thread::sleep(EVERY);
        }
    });
}

/// Development builds: `NIBBIT_QUIET_FILE` names a file holding signal names
/// (`call, video, focus` …), each switched on as long as it is listed. A call
/// or a slideshow cannot be staged from a test session, and a person sitting
/// down to check each line of the "do not disturb" matrix should not need one.
#[cfg(debug_assertions)]
fn fake(s: &mut Signals) {
    let Some(file) = std::env::var_os("NIBBIT_QUIET_FILE") else {
        return;
    };
    let text = std::fs::read_to_string(file).unwrap_or_default();
    // The pond is carried over from round to round, so with a fake file it
    // follows the file entirely, or it would stay on once it had been listed.
    s.pond = false;
    for word in text.split([',', ' ', '\n', '\r']).filter(|w| !w.is_empty()) {
        match word {
            "call" => s.call = true,
            "presenting" => s.presenting = true,
            "fullscreen" => s.fullscreen = true,
            "focus" => s.focus = true,
            "video" => s.video = true,
            "playing" => s.playing = true,
            "pond" => s.pond = true,
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_reading_means_one_thing() {
        let base = Readings {
            notify: Some(Notify::Accepts),
            fullscreen_any: false,
            capture: Some(false),
            playing: Some(Playing::Nothing),
        };
        assert_eq!(combine(&base, false), Signals::default());

        let call = combine(
            &Readings {
                capture: Some(true),
                ..base
            },
            false,
        );
        assert!(call.call);

        let slides = combine(
            &Readings {
                notify: Some(Notify::Presenting),
                ..base
            },
            false,
        );
        assert!(slides.presenting && !slides.fullscreen);

        let game = combine(
            &Readings {
                notify: Some(Notify::Busy),
                ..base
            },
            false,
        );
        assert!(game.fullscreen);

        let other_screen = combine(
            &Readings {
                fullscreen_any: true,
                ..base
            },
            false,
        );
        assert!(other_screen.fullscreen);

        let focus = combine(
            &Readings {
                notify: Some(Notify::QuietTime),
                ..base
            },
            false,
        );
        assert!(focus.focus);
    }

    #[test]
    fn an_unknown_player_holds_a_break_but_does_not_hush_the_frog() {
        let r = Readings {
            playing: Some(Playing::Unknown),
            ..Default::default()
        };
        let s = combine(&r, false);
        assert!(s.playing && !s.video);
        let r = Readings {
            playing: Some(Playing::Video),
            ..Default::default()
        };
        assert!(combine(&r, false).video);
        let r = Readings {
            playing: Some(Playing::Music),
            ..Default::default()
        };
        assert_eq!(combine(&r, false), Signals::default());
    }

    #[test]
    fn nothing_known_is_nothing_on() {
        assert_eq!(combine(&Readings::default(), false), Signals::default());
    }

    #[test]
    fn the_pond_is_carried_over() {
        assert!(combine(&Readings::default(), true).pond);
    }

    #[test]
    fn the_log_names_signals_and_nothing_else() {
        let a = Signals::default();
        let b = Signals {
            call: true,
            video: true,
            ..a
        };
        assert_eq!(changes(&a, &b), vec!["call on", "video on"]);
        assert!(changes(&b, &b).is_empty());
    }

    /// What this machine says right now. `cargo test quiet_signals_now -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn quiet_signals_now() {
        platform::com_init();
        let media = Media::new();
        println!("media manager: {}", media.is_some());
        let r = Readings {
            notify: platform::notify_state(),
            fullscreen_any: false,
            capture: platform::capture_in_use(),
            playing: media.as_ref().and_then(Media::playing),
        };
        println!("{r:?}");
        println!("{:?}", combine(&r, false));
    }
}
