//! Plan M1-03 / risk R2: does SHQueryUserNotificationState see Windows 11's
//! Focus and Do not disturb?
//!
//! Prints the state every two seconds, and a line whenever it changes. Run it,
//! then in turn: switch on Focus (Clock app or the notification centre), switch
//! on Do not disturb, start a PowerPoint slideshow, play a game full screen. If
//! Focus never moves it off "accepts notifications", v1 drops the Focus signal
//! and leans on "Quiet for 1 hour" in the tray, as the architecture says.
//!
//!     cargo run --example probe_quns [seconds]

#[cfg(windows)]
fn main() {
    use std::time::{Duration, Instant};
    use windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUERY_USER_NOTIFICATION_STATE, QUNS_ACCEPTS_NOTIFICATIONS,
        QUNS_APP, QUNS_BUSY, QUNS_NOT_PRESENT, QUNS_PRESENTATION_MODE, QUNS_QUIET_TIME,
        QUNS_RUNNING_D3D_FULL_SCREEN,
    };

    fn name(s: QUERY_USER_NOTIFICATION_STATE) -> &'static str {
        match s {
            QUNS_NOT_PRESENT => "not present (locked, screensaver, fast user switch)",
            QUNS_BUSY => "busy (full-screen app)",
            QUNS_RUNNING_D3D_FULL_SCREEN => "Direct3D full screen",
            QUNS_PRESENTATION_MODE => "presentation mode",
            QUNS_ACCEPTS_NOTIFICATIONS => "accepts notifications",
            QUNS_QUIET_TIME => "quiet time",
            QUNS_APP => "Windows Store app full screen",
            _ => "unknown",
        }
    }

    let seconds: u64 = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(600);
    let start = Instant::now();
    let mut last = None;
    while start.elapsed() < Duration::from_secs(seconds) {
        let now = unsafe { SHQueryUserNotificationState() };
        let line = match now {
            Ok(s) => format!("{} ({})", name(s), s.0),
            Err(e) => format!("error {e}"),
        };
        if last.as_ref() != Some(&line) {
            println!("{:>5}s  {line}", start.elapsed().as_secs());
            last = Some(line);
        }
        std::thread::sleep(Duration::from_secs(2));
    }
}

#[cfg(not(windows))]
fn main() {
    eprintln!("probe_quns is a Windows probe");
}
