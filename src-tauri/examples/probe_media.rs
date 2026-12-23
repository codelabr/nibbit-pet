//! Plan M1-02 / risk R1: what does the Global System Media Transport Controls
//! session report for each player?
//!
//! Prints every media session Windows knows about every two seconds, when the
//! list changes: the app id, whether it is playing, and the PlaybackType
//! (Music, Video, Image, or Unknown). Play in turn: YouTube in a browser,
//! Netflix in a browser, the Spotify app, Spotify in a browser, VLC. The
//! question is whether a browser playing a video says "Video" or "Unknown".
//!
//!     cargo run --example probe_media [seconds]
//!
//! The probe prints the app id so you can tell the rows apart. The app itself
//! never stores or logs it (architecture, section 6): it reads only
//! "playing, and is it a video".

#[cfg(windows)]
fn main() {
    use std::time::{Duration, Instant};
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Media::MediaPlaybackType;

    fn status(s: Status) -> &'static str {
        match s {
            Status::Playing => "playing",
            Status::Paused => "paused",
            Status::Stopped => "stopped",
            Status::Closed => "closed",
            Status::Opened => "opened",
            Status::Changing => "changing",
            _ => "?",
        }
    }
    fn kind(t: MediaPlaybackType) -> &'static str {
        match t {
            MediaPlaybackType::Music => "Music",
            MediaPlaybackType::Video => "Video",
            MediaPlaybackType::Image => "Image",
            _ => "Unknown",
        }
    }

    let seconds: u64 = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(600);
    let manager = match Manager::RequestAsync().and_then(|op| op.join()) {
        Ok(m) => m,
        Err(e) => {
            eprintln!("no media session manager: {e}");
            return;
        }
    };
    let start = Instant::now();
    let mut last = String::new();
    while start.elapsed() < Duration::from_secs(seconds) {
        let mut rows = Vec::new();
        if let Ok(sessions) = manager.GetSessions() {
            for s in sessions {
                let app = s
                    .SourceAppUserModelId()
                    .map(|h| h.to_string())
                    .unwrap_or_default();
                let info = s.GetPlaybackInfo().ok();
                let st = info
                    .as_ref()
                    .and_then(|i| i.PlaybackStatus().ok())
                    .map(status)
                    .unwrap_or("?");
                // PlaybackType is an IReference<MediaPlaybackType>: absent means
                // the app never said, which is its own answer.
                let ty = info
                    .as_ref()
                    .and_then(|i| i.PlaybackType().ok())
                    .and_then(|r| r.Value().ok())
                    .map(kind)
                    .unwrap_or("not given");
                rows.push(format!("  {app:<60} {st:<9} {ty}"));
            }
        }
        let now = if rows.is_empty() {
            "  (no sessions)".to_string()
        } else {
            rows.join("\n")
        };
        if now != last {
            println!("{:>5}s", start.elapsed().as_secs());
            println!("{now}");
            last = now;
        }
        std::thread::sleep(Duration::from_secs(2));
    }
}

#[cfg(not(windows))]
fn main() {
    eprintln!("probe_media is a Windows probe");
}
