//! macOS: Core Graphics for the desktop (windows, displays, input), AppKit for
//! the overlay's own window. **No permission is asked for, ever** (architecture
//! 13): every reading that would need one — Focus, what is playing, the
//! microphone, the screen under the frog, the blocks inside a window — answers
//! "not known", and care treats that as not known rather than as no.
//!
//! **Units.** The rest of the app works in physical pixels from the primary
//! screen's top-left corner, y down, because that is what Windows hands out.
//! Core Graphics hands out *points* from the same corner, y down, and Tauri's
//! `PhysicalPosition` on macOS means points times the window's scale. So every
//! rectangle here is points times the primary screen's backing scale: one
//! system of units, the one the overlay is placed in.
//!
//! **Threads.** AppKit belongs to the main thread, and the 16ms loop is not on
//! it. Getters that need AppKit read a value the main thread last cached (and
//! ask it to refresh), and setters are posted to the main thread without
//! waiting — the loop never blocks on the main thread, so there is nothing for
//! a lock held elsewhere to deadlock against.
//!
//! **Ids.** A window is its `CGWindowID`, which is positive and stable for the
//! window's life (rule 8). The overlay is an `NSWindow` pointer instead,
//! because that is what the setters need; nothing compares the two, and
//! `ours` keeps every window of this process off the list anyway.

#![allow(dead_code)]

use super::{Caption, Notify, Playing, Rect, Seen};
use crate::desktop::Shared;
use dispatch2::DispatchQueue;
use objc2::rc::Retained;
use objc2::MainThreadMarker;
use objc2_app_kit::{
    NSScreen, NSWindow, NSWindowCollectionBehavior, NSWindowSharingType, NSWorkspace,
};
use objc2_core_foundation::{CFArray, CFBoolean, CFDictionary, CFNumber, CFRetained, CFString};
use objc2_core_graphics::{
    CGDisplayBounds, CGEvent, CGEventSource, CGEventSourceStateID, CGEventType,
    CGGetActiveDisplayList, CGMainDisplayID, CGRectMakeWithDictionaryRepresentation,
    CGWindowListCopyWindowInfo, CGWindowListOption,
};
use objc2_foundation::{NSFileManager, NSLocale, NSRect, NSString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, WebviewWindow};

// ── The primary screen, as the main thread last saw it ─────────────────────

#[derive(Clone, Copy)]
struct Screen {
    /// Backing scale: 2 on a Retina panel, 1 on most external ones.
    scale: f64,
    /// The work area (the screen minus the menu bar and the Dock), in the
    /// units described at the top.
    work: Rect,
}

static SCREEN: Mutex<Option<Screen>> = Mutex::new(None);
static REFRESHING: AtomicBool = AtomicBool::new(false);

/// `NSScreen.screens[0]` — the screen with the menu bar — and never
/// `NSScreen.main`, which follows the window in use and would have the frog
/// hopping between monitors every time somebody glanced at the other one.
fn read_screen(mtm: MainThreadMarker) -> Option<Screen> {
    let screens = NSScreen::screens(mtm);
    let first: Retained<NSScreen> = screens.firstObject()?;
    let scale = first.backingScaleFactor();
    let full: NSRect = first.frame();
    let vis: NSRect = first.visibleFrame();
    // AppKit counts y up from the bottom of the primary screen; flip it.
    let top = full.size.height - (vis.origin.y + vis.size.height);
    let px = |v: f64| (v * scale).round() as i32;
    Some(Screen {
        scale,
        work: Rect::new(
            px(vis.origin.x),
            px(top),
            px(vis.origin.x + vis.size.width),
            px(top + vis.size.height),
        ),
    })
}

/// The cached screen, and a request (one at a time) for a fresh one. On the
/// main thread itself it is read directly.
fn screen() -> Option<Screen> {
    if let Some(mtm) = MainThreadMarker::new() {
        let s = read_screen(mtm);
        *SCREEN.lock().unwrap() = s;
        return s;
    }
    // The cursor is read every 16ms and wants the scale each time; the screen
    // changes far less often than that, so it is asked about twice a second.
    static START: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    static NEXT_MS: AtomicU64 = AtomicU64::new(0);
    let now = START.get_or_init(Instant::now).elapsed().as_millis() as u64;
    let due = now >= NEXT_MS.load(Ordering::Relaxed);
    if due && !REFRESHING.swap(true, Ordering::AcqRel) {
        NEXT_MS.store(now + 500, Ordering::Relaxed);
        DispatchQueue::main().exec_async(|| {
            // Posted to the main queue, so this runs on the main thread.
            let mtm = unsafe { MainThreadMarker::new_unchecked() };
            *SCREEN.lock().unwrap() = read_screen(mtm);
            REFRESHING.store(false, Ordering::Release);
        });
    }
    *SCREEN.lock().unwrap()
}

fn scale() -> Option<f64> {
    screen().map(|s| s.scale)
}

fn rect_px(x: f64, y: f64, w: f64, h: f64, scale: f64) -> Rect {
    let px = |v: f64| (v * scale).round() as i32;
    Rect::new(px(x), px(y), px(x + w), px(y + h))
}

// ── Input ───────────────────────────────────────────────────────────────────

/// Seconds since any keyboard or mouse event in this login session. Readable
/// without the Accessibility permission, which watching the events would need.
fn idle_s() -> f64 {
    // kCGAnyInputEventType is ~0 in the C headers.
    CGEventSource::seconds_since_last_event_type(
        CGEventSourceStateID::CombinedSessionState,
        CGEventType(u32::MAX),
    )
}

pub fn idle_ms() -> u64 {
    let s = idle_s();
    if s.is_finite() && s > 0.0 {
        (s * 1000.0) as u64
    } else {
        0
    }
}

static LAST_IDLE: AtomicU64 = AtomicU64::new(u64::MAX);
static STAMP: AtomicU32 = AtomicU32::new(0);

/// A number that changes whenever there has been input, which is all the
/// caller asks of it. Windows hands one out; here it is counted: the idle time
/// going *down* means something happened since the last look.
pub fn input_stamp() -> u32 {
    let now = idle_ms();
    let before = LAST_IDLE.swap(now, Ordering::Relaxed);
    if now < before {
        STAMP.fetch_add(1, Ordering::Relaxed);
    }
    STAMP.load(Ordering::Relaxed)
}

pub fn cursor() -> Option<(i32, i32)> {
    let s = scale()?;
    let event = CGEvent::new(None)?;
    let p = CGEvent::location(Some(&event));
    Some(((p.x * s).round() as i32, (p.y * s).round() as i32))
}

// ── Windows on screen ───────────────────────────────────────────────────────

/// One entry of the window list, as much of it as is read without the Screen
/// Recording permission: no titles, which this app never wanted anyway.
struct Info {
    id: u32,
    pid: i64,
    layer: i64,
    alpha: f64,
    onscreen: bool,
    /// Points, from the primary screen's top-left corner.
    bounds: (f64, f64, f64, f64),
}

fn number(
    d: &CFDictionary<CFString, objc2_core_foundation::CFType>,
    key: &CFString,
) -> Option<f64> {
    let v = d.get(key)?;
    let n = v.downcast_ref::<CFNumber>()?;
    n.as_f64().or_else(|| n.as_i64().map(|i| i as f64))
}

fn info_of(d: &CFDictionary<CFString, objc2_core_foundation::CFType>) -> Option<Info> {
    use objc2_core_graphics::{
        kCGWindowAlpha, kCGWindowBounds, kCGWindowIsOnscreen, kCGWindowLayer, kCGWindowNumber,
        kCGWindowOwnerPID,
    };
    let (k_num, k_pid, k_layer, k_alpha, k_on, k_bounds) = unsafe {
        (
            kCGWindowNumber,
            kCGWindowOwnerPID,
            kCGWindowLayer,
            kCGWindowAlpha,
            kCGWindowIsOnscreen,
            kCGWindowBounds,
        )
    };
    let id = number(d, k_num)? as u32;
    let pid = number(d, k_pid)? as i64;
    let layer = number(d, k_layer).unwrap_or(0.0) as i64;
    let alpha = number(d, k_alpha).unwrap_or(1.0);
    let onscreen = d
        .get(k_on)
        .and_then(|v| v.downcast_ref::<CFBoolean>().map(|b| b.as_bool()))
        .unwrap_or(false);
    let b = d.get(k_bounds)?;
    let bd = b.downcast_ref::<CFDictionary>()?;
    let mut r = objc2_core_foundation::CGRect::default();
    if !unsafe { CGRectMakeWithDictionaryRepresentation(Some(bd), &mut r) } {
        return None;
    }
    Some(Info {
        id,
        pid,
        layer,
        alpha,
        onscreen,
        bounds: (r.origin.x, r.origin.y, r.size.width, r.size.height),
    })
}

fn list(option: CGWindowListOption, relative: u32) -> Vec<Info> {
    let Some(array) = CGWindowListCopyWindowInfo(option, relative) else {
        return Vec::new();
    };
    // An array of dictionaries from string keys to CF values, by contract.
    let array: CFRetained<CFArray<CFDictionary<CFString, objc2_core_foundation::CFType>>> =
        unsafe { CFRetained::cast_unchecked(array) };
    array.iter().filter_map(|d| info_of(&d)).collect()
}

fn info(id: isize) -> Option<Info> {
    let id = u32::try_from(id).ok()?;
    list(CGWindowListOption::OptionIncludingWindow, id)
        .into_iter()
        .find(|i| i.id == id)
}

fn own_pid() -> i64 {
    std::process::id() as i64
}

/// A window people work in: layer 0 (not the menu bar, the Dock, a menu or
/// a notification), visible, and not this app's.
fn is_window(i: &Info) -> bool {
    i.layer == 0 && i.alpha > 0.01 && i.pid != own_pid()
}

fn frame(i: &Info, s: f64) -> Rect {
    let (x, y, w, h) = i.bounds;
    rect_px(x, y, w, h, s)
}

pub fn window_frame(raw: isize) -> Option<Rect> {
    let s = scale()?;
    let i = info(raw)?;
    i.onscreen.then(|| frame(&i, s))
}

/// The traffic lights are on the *left*, so "left of the buttons" — where the
/// frog sits on Windows — would put it off the window. Saying nothing about
/// them puts the frog near the right end of the title bar instead, which is
/// where it sits on a window that draws its own on Windows. A window is never
/// "maximised" in the Windows sense here: green is full screen, its own Space.
pub fn caption(raw: isize) -> Option<Caption> {
    info(raw)?;
    Some(Caption {
        buttons: None,
        zoomed: false,
    })
}

pub fn lookable(raw: isize) -> bool {
    info(raw).is_some_and(|i| i.onscreen && is_window(&i))
}

pub fn ours(raw: isize) -> bool {
    info(raw).is_some_and(|i| i.pid == own_pid())
}

/// Front to back, which is the order the list comes in.
pub fn windows_on_screen(_overlay: isize) -> Vec<Seen> {
    let Some(s) = screen() else {
        return Vec::new();
    };
    let opts = CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements;
    list(opts, 0)
        .into_iter()
        .filter(is_window)
        .filter_map(|i| {
            let f = frame(&i, s.scale);
            (f.width() >= 2 && f.height() >= 2).then_some(Seen {
                id: i.id as isize,
                frame: f,
                // Zoomed to fill the work area: the nearest thing to maximised.
                zoomed: f == s.work,
            })
        })
        .collect()
}

/// The frontmost window of the frontmost app.
pub fn foreground() -> isize {
    let ws = NSWorkspace::sharedWorkspace();
    let Some(app) = ws.frontmostApplication() else {
        return 0;
    };
    let pid = app.processIdentifier() as i64;
    let opts = CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements;
    list(opts, 0)
        .into_iter()
        .find(|i| i.pid == pid && i.layer == 0)
        .map_or(0, |i| i.id as isize)
}

// ── Displays ────────────────────────────────────────────────────────────────

pub fn work_area() -> Option<Rect> {
    screen().map(|s| s.work)
}

/// Which display is the main one. A display id survives being unplugged and
/// plugged back in, which is what tells two monitors of one size apart.
pub fn primary_name() -> Option<String> {
    Some(format!("display-{}", CGMainDisplayID()))
}

/// Every display's bounds, the primary first.
pub fn monitors() -> Vec<Rect> {
    let Some(s) = scale() else {
        return Vec::new();
    };
    let mut ids = [0u32; 16];
    let mut count = 0u32;
    let err = unsafe { CGGetActiveDisplayList(ids.len() as u32, ids.as_mut_ptr(), &mut count) };
    if err.0 != 0 {
        return Vec::new();
    }
    let main = CGMainDisplayID();
    let mut ids: Vec<u32> = ids[..count as usize].to_vec();
    ids.sort_by_key(|&d| d != main);
    ids.into_iter()
        .map(|d| {
            let b = CGDisplayBounds(d);
            rect_px(b.origin.x, b.origin.y, b.size.width, b.size.height, s)
        })
        .collect()
}

/// The window in use covers a whole display: a full-screen app, a slideshow,
/// a film. Same test as on Windows.
pub fn fullscreen(_overlay: isize, primary_only: bool) -> bool {
    let fg = foreground();
    if fg == 0 {
        return false;
    }
    let Some(r) = window_frame(fg) else {
        return false;
    };
    let screens = monitors();
    let take = if primary_only { 1 } else { screens.len() };
    screens
        .iter()
        .take(take)
        .any(|m| r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom)
}

// ── The overlay window's own style ──────────────────────────────────────────

pub fn overlay_handle(w: &WebviewWindow) -> Option<isize> {
    w.ns_window().ok().map(|p| p as isize).filter(|&p| p != 0)
}

/// On the main thread, without waiting for it. The pointer is the overlay's
/// `NSWindow`, which lives as long as the app.
fn on_window(raw: isize, f: impl FnOnce(&NSWindow) + Send + 'static) {
    if raw == 0 {
        return;
    }
    DispatchQueue::main().exec_async(move || {
        let w = unsafe { &*(raw as *const NSWindow) };
        f(w);
    });
}

/// Tracked rather than asked, because asking would mean waiting on the main
/// thread. Starts false: the overlay is configured `visible: false`.
static SHOWN: AtomicBool = AtomicBool::new(false);

/// Above ordinary windows, on every Space, never in the window cycle, and
/// clicked through until the frog is under the pointer. A floating window and
/// not a status-level one: a status-level overlay sits over menus.
pub fn prepare_overlay(raw: isize) {
    on_window(raw, |w| {
        w.setLevel(3); // NSFloatingWindowLevel
        w.setCollectionBehavior(
            NSWindowCollectionBehavior::CanJoinAllSpaces
                | NSWindowCollectionBehavior::Stationary
                | NSWindowCollectionBehavior::IgnoresCycle
                | NSWindowCollectionBehavior::FullScreenAuxiliary,
        );
        w.setHasShadow(false);
        w.setIgnoresMouseEvents(true);
    });
}

pub fn set_click_through(raw: isize, through: bool) {
    static LAST: AtomicU32 = AtomicU32::new(2);
    // The loop calls this every tick; only a change goes to the main thread.
    if LAST.swap(through as u32, Ordering::Relaxed) == through as u32 {
        return;
    }
    on_window(raw, move |w| w.setIgnoresMouseEvents(through));
}

/// Shown without being made key: ordering front regardless of activation is
/// what keeps the focus where somebody was typing.
pub fn show_overlay(raw: isize, on: bool) {
    SHOWN.store(on, Ordering::Relaxed);
    on_window(raw, move |w| {
        if on {
            w.orderFrontRegardless();
        } else {
            w.orderOut(None);
        }
    });
}

pub fn overlay_visible(_raw: isize) -> bool {
    SHOWN.load(Ordering::Relaxed)
}

pub fn raise_overlay(raw: isize) {
    if SHOWN.load(Ordering::Relaxed) {
        on_window(raw, |w| w.orderFrontRegardless());
    }
}

/// Left out of screenshots and shared screens. Recent macOS versions let a
/// capture through anyway for some recorders; it is the most there is.
pub fn exclude_from_capture(raw: isize, on: bool) -> bool {
    let kind = if on {
        NSWindowSharingType::None
    } else {
        NSWindowSharingType::ReadOnly
    };
    on_window(raw, move |w| w.setSharingType(kind));
    raw != 0
}

/// Would need Screen Recording: the frog lands, the edge does not dent.
pub fn grab(
    _overlay: isize,
    _left: i32,
    _top: i32,
    _w: i32,
    _h: i32,
    _keep_excluded: bool,
) -> Option<Vec<u8>> {
    None
}

/// Would need Accessibility: only window edges, no blocks inside them.
pub fn watch_blocks(_app: AppHandle, _shared: Arc<Shared>) {}

// ── The quiet signals ───────────────────────────────────────────────────────

pub fn com_init() {}

/// Focus is not readable without asking; full screen is caught separately.
pub fn notify_state() -> Option<Notify> {
    None
}

/// Would need the microphone and camera permissions to ask about either.
pub fn capture_in_use() -> Option<bool> {
    None
}

/// MediaRemote is private and closed to apps outside Apple's.
pub struct Media;
impl Media {
    pub fn new() -> Option<Self> {
        None
    }
    pub fn playing(&self) -> Option<Playing> {
        None
    }
}

/// The region in the system's settings, for Tết and the hemisphere.
///
/// `countryCode` and not its replacement `regionCode`, which only exists from
/// macOS 14: sent to macOS 12 or 13 it is an unrecognised selector and the app
/// dies at start.
#[allow(deprecated)]
pub fn region() -> Option<String> {
    let locale = NSLocale::currentLocale();
    let code: Retained<NSString> = locale.countryCode()?;
    let s = code.to_string();
    (s.len() == 2).then(|| s.to_uppercase())
}

/// Never a Store package on this system.
pub fn packaged() -> bool {
    false
}

/// Only a Windows Store package has one; `packaged()` is false here.
pub fn startup_task(_want: Option<bool>) -> Result<bool, String> {
    Err("no startup task outside a Windows package".into())
}

// ── Updating ────────────────────────────────────────────────────────────────

/// The `.app` this process runs from, when it runs from one.
pub fn bundle() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    bundle_of(&exe)
}

/// `/Applications/Nibbit Pet.app/Contents/MacOS/nibbit-pet` → the `.app`.
pub fn bundle_of(exe: &Path) -> Option<PathBuf> {
    let app = exe.parent()?.parent()?.parent()?;
    (app.extension()? == "app").then(|| app.to_path_buf())
}

/// Where the app cannot replace itself: straight out of the mounted dmg, or
/// moved by Gatekeeper into a read-only copy because it was opened from where
/// it was downloaded ("App Translocation"). Both are cured by dragging the app
/// into Applications, and the settings say so.
pub fn cannot_update_here(app: &Path) -> bool {
    let s = app.to_string_lossy();
    s.starts_with("/Volumes/") || s.contains("/AppTranslocation/")
}

/// The Applications folder by the name Finder is showing it under, which is
/// not "Applications" in most languages.
pub fn applications_name() -> String {
    let fm = NSFileManager::defaultManager();
    fm.displayNameAtPath(&NSString::from_str("/Applications"))
        .to_string()
}

/// The new build's half of the handshake is a file, since macOS has no named
/// events: the old build makes up a name, the new one creates the file, and
/// the old one watches for it.
fn ready_path(name: &str) -> PathBuf {
    let safe: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    std::env::temp_dir().join(format!("{safe}.ready"))
}

pub struct ReadyEvent {
    path: PathBuf,
}

impl ReadyEvent {
    pub fn create(name: &str) -> Option<Self> {
        let path = ready_path(name);
        let _ = std::fs::remove_file(&path);
        Some(Self { path })
    }
    pub fn wait(&self, ms: u32) -> bool {
        let until = Instant::now() + Duration::from_millis(ms as u64);
        while Instant::now() < until {
            if self.path.exists() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        self.path.exists()
    }
}

impl Drop for ReadyEvent {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

pub fn signal_ready(name: &str) -> bool {
    std::fs::write(ready_path(name), b"up").is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_bundle_is_three_folders_up() {
        assert_eq!(
            bundle_of(Path::new(
                "/Applications/Nibbit Pet.app/Contents/MacOS/nibbit-pet"
            )),
            Some(PathBuf::from("/Applications/Nibbit Pet.app"))
        );
        assert_eq!(bundle_of(Path::new("/usr/local/bin/nibbit-pet")), None);
    }

    #[test]
    fn a_dmg_and_a_translocated_copy_cannot_update() {
        assert!(cannot_update_here(Path::new(
            "/Volumes/Nibbit Pet/Nibbit Pet.app"
        )));
        assert!(cannot_update_here(Path::new(
            "/private/var/folders/x/AppTranslocation/ABC/d/Nibbit Pet.app"
        )));
        assert!(!cannot_update_here(Path::new(
            "/Applications/Nibbit Pet.app"
        )));
    }

    #[test]
    fn the_ready_file_comes_and_goes() {
        let name = format!("Local\\NibbitPet-test-{}", std::process::id());
        let e = ReadyEvent::create(&name).unwrap();
        assert!(!e.wait(50));
        assert!(signal_ready(&name));
        assert!(e.wait(50));
        drop(e);
        assert!(!ready_path(&name).exists());
    }

    /// Reads the real desktop: run by hand on a Mac.
    #[test]
    #[ignore]
    fn what_this_mac_says() {
        println!("work area: {:?}", work_area());
        println!("monitors: {:?}", monitors());
        println!("idle: {} ms, cursor {:?}", idle_ms(), cursor());
        println!("region: {:?}, apps: {}", region(), applications_name());
        for w in windows_on_screen(0).iter().take(10) {
            println!("  {} {:?} zoomed={}", w.id, w.frame, w.zoomed);
        }
        println!("foreground: {}", foreground());
    }
}
