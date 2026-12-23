//! Plan M1-01 / risk R3: does locking the machine leave the "last input" time
//! standing still?
//!
//! Prints, once a second, how long ago the last mouse or keyboard input was.
//! Run it, lock the machine (Win+L) for two minutes, type a wrong password a
//! few times, then unlock and read the column: if "idle" kept climbing through
//! the lock screen, a locked machine reads as "away" on its own and no session
//! notification is needed.
//!
//!     cargo run --example probe_idle
//!
//! Nothing about the input is read — only the moment it happened.

#[cfg(windows)]
fn main() {
    use std::time::{Duration, Instant};
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    let start = Instant::now();
    let seconds: u64 = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(600);
    println!("t(s)\tidle(ms)");
    while start.elapsed() < Duration::from_secs(seconds) {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        let idle = if unsafe { GetLastInputInfo(&mut info) } != 0 {
            // Both are GetTickCount values; wrapping_sub survives the 49.7-day wrap.
            unsafe { GetTickCount() }.wrapping_sub(info.dwTime)
        } else {
            u32::MAX
        };
        println!("{}\t{}", start.elapsed().as_secs(), idle);
        std::thread::sleep(Duration::from_secs(1));
    }
}

#[cfg(not(windows))]
fn main() {
    eprintln!("probe_idle is a Windows probe");
}
