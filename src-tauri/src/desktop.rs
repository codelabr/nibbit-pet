//! The Windows desktop, seen as things a frog can sit on.
//!
//! This is `platforms.ts` from the web app with the DOM swapped for Win32: on a
//! page the sheets are `.g-card`s, here they are the top edges of the windows
//! on screen. Like that file it only *reads* — the one thing it writes is the
//! overlay's own extended style, to let clicks through everywhere except the
//! frog.
//!
//! Everything runs on one background thread, on a 16ms tick:
//!
//! - **every tick**: where the cursor is, and whether it is over the frog. The
//!   overlay covers the whole work area, so it must be click-through except
//!   for a frog-sized box — and a click-through window receives no mouse
//!   events at all, so the cursor has to be watched from out here.
//! - **every tick while perched**: the rectangle of the one window the frog is
//!   sitting on, so dragging that window carries the frog smoothly.
//! - **every 100ms**: the full list of platforms.
//! - **every 250ms**: whether something has gone fullscreen.
//! - **every second**: whether the work area moved (taskbar, resolution, DPI).
//!
//! Coordinates sent to the page are CSS pixels relative to the overlay's
//! top-left corner, which is the pet's own frame (rule 35 of the web app: the
//! world is measured in CSS pixels).

use serde::Serialize;
use std::sync::{
    atomic::{AtomicBool, AtomicIsize, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

#[cfg(windows)]
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, POINT, RECT},
    Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
    UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
    UI::WindowsAndMessaging::*,
};

/// The frog's grab box, in the overlay's CSS pixels — the units the page sent
/// it in. The cursor is turned into the same units at the moment of the test,
/// so a box sent before the work area was first measured (the page loads
/// before the watcher's first tick) is not thrown away, and a change of
/// display scaling needs no resend.
#[derive(Clone, Copy, Debug, Default)]
pub struct Hit {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

impl Hit {
    /// Inside the ellipse the box is drawn as (`border-radius: 50%` in
    /// overlay.css). Tested as a rectangle, the four corners would take a click
    /// meant for the window underneath and hand it to an empty page.
    pub fn contains(&self, x: f64, y: f64) -> bool {
        let rx = (self.right - self.left) / 2.0;
        let ry = (self.bottom - self.top) / 2.0;
        if rx <= 0.0 || ry <= 0.0 {
            return false;
        }
        let dx = (x - (self.left + rx)) / rx;
        let dy = (y - (self.top + ry)) / ry;
        dx * dx + dy * dy <= 1.0
    }
}

/// The primary monitor's work area — the screen minus the taskbar — in
/// physical pixels, and the scale that turns those into CSS pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Area {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    pub scale: f64,
}

impl Area {
    pub(crate) fn css_x(&self, x: i32) -> f64 {
        (x - self.left) as f64 / self.scale
    }
    pub(crate) fn css_y(&self, y: i32) -> f64 {
        (y - self.top) as f64 / self.scale
    }
}

/// What the commands write and the watcher reads.
pub struct Shared {
    pub overlay: AtomicIsize,
    pub hit: Mutex<Option<Hit>>,
    /// The lily pad's grab ellipse, while there is a pad to grab.
    pub pad_hit: Mutex<Option<Hit>>,
    pub dragging: AtomicBool,
    /// The window being ridden, as an HWND, or 0.
    pub perch: AtomicIsize,
    pub area: Mutex<Option<Area>>,
    /// Something on the primary monitor is fullscreen right now.
    pub fullscreen: AtomicBool,
    /// The blocks inside the window in use, as `blocks.rs` last found them.
    pub blocks: Mutex<Option<Blocks>>,
    /// The setting: look inside the window in use at all.
    pub blocks_on: AtomicBool,
}

/// One block inside a window — a toolbar, a page, a card — in physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Block {
    /// Negative, so it can never be a window's HWND (see `blocks.rs`).
    pub id: i64,
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    /// How far below the window's top the viewport holding this block starts.
    /// A page scrolled up under a browser's toolbar still reports rectangles
    /// there, and an edge above this line is behind the toolbar. Kept relative
    /// to the window so that dragging the window does not invalidate it.
    pub clip_dy: i32,
    /// The same at the bottom: how far above the window's bottom that viewport
    /// ends. A long page reports a bottom edge far below the window, and a
    /// floor nobody can see is not a floor.
    pub clip_bottom_dy: i32,
    /// Which of the two edges this block offers. A line already offered by a
    /// bigger block — a page and the pane it sits in share a bottom, a card's
    /// bottom is often the next card's top — is offered once.
    pub has_top: bool,
    pub has_bottom: bool,
}

/// Which edge of a block a platform is.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Side {
    /// Stood on from outside, like a window's top edge.
    Top,
    /// Stood on from inside: feet on the bottom border, body in the box.
    Bottom,
}

/// A block's top edge has the block's own id, which is always odd (see
/// `blocks::id_of`); its bottom edge has the even number next to it. Both
/// negative, so the sign still says "a block" and the parity says which edge.
pub fn edge_id(block: i64, side: Side) -> i64 {
    match side {
        Side::Top => block,
        Side::Bottom => block - 1,
    }
}

/// The block an edge id belongs to, and which edge of it.
pub fn block_of(edge: i64) -> (i64, Side) {
    if edge % 2 == 0 {
        (edge + 1, Side::Bottom)
    } else {
        (edge, Side::Top)
    }
}

/// The blocks of one window.
#[derive(Clone, Debug)]
pub struct Blocks {
    pub hwnd: isize,
    pub list: Vec<Block>,
}

impl Shared {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            overlay: AtomicIsize::new(0),
            hit: Mutex::new(None),
            pad_hit: Mutex::new(None),
            dragging: AtomicBool::new(false),
            perch: AtomicIsize::new(0),
            area: Mutex::new(None),
            fullscreen: AtomicBool::new(false),
            blocks: Mutex::new(None),
            blocks_on: AtomicBool::new(true),
        })
    }
}

/// One window's top edge, in CSS pixels relative to the overlay.
///
/// `segs` are the stretches of that edge nobody else's window is lying on: a
/// window half under another has a top edge with a hole in it, and a frog
/// standing in the hole would be standing on nothing anybody can see.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Plat {
    pub id: i64,
    pub left: f64,
    pub right: f64,
    pub top: f64,
    pub segs: Vec<[f64; 2]>,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Edge {
    pub id: i64,
    pub left: f64,
    pub right: f64,
    pub top: f64,
}

#[derive(Clone, Serialize)]
struct Cursor {
    x: f64,
    y: f64,
}

// ── Win32 ───────────────────────────────────────────────────────────────────

#[cfg(windows)]
fn hwnd(raw: isize) -> HWND {
    raw as HWND
}

#[cfg(windows)]
fn class_of(h: HWND) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(h, buf.as_mut_ptr(), buf.len() as i32) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

#[cfg(all(windows, test))]
fn title_of(raw: isize) -> String {
    let mut buf = [0u16; 80];
    let n = unsafe { GetWindowTextW(hwnd(raw), buf.as_mut_ptr(), buf.len() as i32) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

/// The rectangle a person sees, without the invisible resize borders that
/// `GetWindowRect` includes on Windows 10 and 11 (about 7px each side). With
/// those, the frog stood a few pixels above every title bar.
#[cfg(windows)]
fn frame_of(h: HWND) -> Option<RECT> {
    let mut r = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    let ok = unsafe {
        DwmGetWindowAttribute(
            h,
            DWMWA_EXTENDED_FRAME_BOUNDS as _,
            &mut r as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
    } == 0;
    if ok {
        return Some(r);
    }
    let ok = unsafe { GetWindowRect(h, &mut r) } != 0;
    ok.then_some(r)
}

/// `frame_of` for a window named by its raw HWND, for `blocks.rs`.
#[cfg(windows)]
pub fn frame_of_raw(raw: isize) -> Option<RECT> {
    frame_of(hwnd(raw))
}

/// Whether a window is one `windows_on_screen` would count, so that the window
/// in use is only looked into when its blocks could ever reach the list.
#[cfg(windows)]
pub fn lookable(raw: isize) -> bool {
    let h = hwnd(raw);
    unsafe {
        if IsWindowVisible(h) == 0 || IsIconic(h) != 0 {
            return false;
        }
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
        if ex & WS_EX_TOOLWINDOW != 0 || ex & WS_EX_TRANSPARENT != 0 {
            return false;
        }
    }
    !cloaked(h) && !SHELL_CLASSES.contains(&class_of(h).as_str())
}

/// One of this app's own windows: the overlay, the settings window, anything
/// tao makes. UI Automation must never be pointed at these — see `blocks.rs`.
#[cfg(windows)]
pub fn ours(raw: isize) -> bool {
    let mut pid: u32 = 0;
    unsafe { GetWindowThreadProcessId(hwnd(raw), &mut pid) };
    pid == std::process::id()
}

/// Hidden by DWM rather than by the app: a suspended Store app, or a window on
/// another virtual desktop. `IsWindowVisible` says yes to both.
#[cfg(windows)]
fn cloaked(h: HWND) -> bool {
    let mut value: u32 = 0;
    let hr = unsafe {
        DwmGetWindowAttribute(
            h,
            DWMWA_CLOAKED as _,
            &mut value as *mut u32 as *mut _,
            std::mem::size_of::<u32>() as u32,
        )
    };
    hr == 0 && value != 0
}

/// The shell's own surfaces, which are drawn as windows and are not windows
/// anybody thinks of as one.
const SHELL_CLASSES: &[&str] = &[
    "Progman",
    "WorkerW",
    "Shell_TrayWnd",
    "Shell_SecondaryTrayWnd",
    "Windows.UI.Core.CoreWindow",
    "XamlExplorerHostIslandWindow",
    "TopLevelWindowForOverflowXamlIsland",
];

#[cfg(windows)]
struct Seen {
    h: HWND,
    frame: RECT,
    zoomed: bool,
}

/// Every window a person would call a window, top of the z-order first.
#[cfg(windows)]
fn windows_on_screen(overlay: isize) -> Vec<Seen> {
    unsafe extern "system" fn collect(h: HWND, data: LPARAM) -> i32 {
        let list = &mut *(data as *mut Vec<HWND>);
        list.push(h);
        1
    }
    let mut all: Vec<HWND> = Vec::with_capacity(256);
    unsafe {
        EnumWindows(Some(collect), &mut all as *mut Vec<HWND> as LPARAM);
    }

    let mut out = Vec::new();
    for h in all {
        if h as isize == overlay {
            continue;
        }
        unsafe {
            if IsWindowVisible(h) == 0 || IsIconic(h) != 0 {
                continue;
            }
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
            // Tool windows are tooltips, menus and palettes; transparent ones
            // are other overlays like this one. Neither is a surface.
            if ex & WS_EX_TOOLWINDOW != 0 || ex & WS_EX_TRANSPARENT != 0 {
                continue;
            }
            if GetWindowTextLengthW(h) == 0 {
                continue;
            }
        }
        if cloaked(h) {
            continue;
        }
        let class = class_of(h);
        if SHELL_CLASSES.contains(&class.as_str()) {
            continue;
        }
        let Some(frame) = frame_of(h) else { continue };
        if frame.right - frame.left < 2 || frame.bottom - frame.top < 2 {
            continue;
        }
        let zoomed = unsafe { IsZoomed(h) } != 0;
        out.push(Seen { h, frame, zoomed });
    }
    out
}

/// Take `[cut_l, cut_r]` out of every interval in `segs`.
fn subtract(segs: &mut Vec<[i32; 2]>, cut_l: i32, cut_r: i32) {
    let mut next = Vec::with_capacity(segs.len() + 1);
    for &[l, r] in segs.iter() {
        if cut_r <= l || cut_l >= r {
            next.push([l, r]);
            continue;
        }
        if cut_l > l {
            next.push([l, cut_l]);
        }
        if cut_r < r {
            next.push([cut_r, r]);
        }
    }
    *segs = next;
}

/// One edge of a block as a platform: clipped to its window and to the
/// viewport it belongs to, minus whatever window is lying across it.
///
/// Both edges are one-way floors like everything else: landed on from above.
/// For a bottom edge "from above" is from inside the box, so a frog reaches one
/// by being dropped into the box or by hopping down into it from higher up.
#[cfg(windows)]
fn block_plat(
    b: &Block,
    side: Side,
    f: &RECT,
    above: &[RECT],
    area: &Area,
    min_seg: i32,
) -> Option<Plat> {
    let (top, offered) = match side {
        Side::Top => (b.top, b.has_top),
        Side::Bottom => (b.bottom, b.has_bottom),
    };
    if !offered {
        return None;
    }
    let view_top = f.top + b.clip_dy;
    let view_bottom = f.bottom - b.clip_bottom_dy;
    // Within a few pixels of the window's own top is the window's edge again,
    // and within a few of its bottom is the window's frame, not a floor.
    let below_edge = f.top + (12.0 * area.scale) as i32;
    let above_floor = view_bottom.min(f.bottom - (8.0 * area.scale) as i32);
    if top < view_top || top <= below_edge || top >= above_floor {
        return None;
    }
    // A floor needs a room over it: one so close under the toolbar that the
    // frog would be standing with its head in somebody's address bar is not.
    if side == Side::Bottom && top - view_top < (24.0 * area.scale) as i32 {
        return None;
    }
    if top <= area.top + 8 || top >= area.bottom - 8 {
        return None;
    }
    let mut segs = vec![[
        b.left.max(f.left).max(area.left),
        b.right.min(f.right).min(area.right),
    ]];
    for c in above {
        if c.top <= top && c.bottom > top {
            subtract(&mut segs, c.left, c.right);
        }
    }
    let segs: Vec<[f64; 2]> = segs
        .into_iter()
        .filter(|[l, r]| r - l >= min_seg)
        .map(|[l, r]| [area.css_x(l), area.css_x(r)])
        .collect();
    (!segs.is_empty()).then(|| Plat {
        id: edge_id(b.id, side),
        left: area.css_x(b.left),
        right: area.css_x(b.right),
        top: area.css_y(top),
        segs,
    })
}

/// The platforms: each window's top edge, minus what is lying on it — and the
/// blocks inside the window in use, treated exactly the same way.
#[cfg(windows)]
fn scan(overlay: isize, area: &Area, blocks: Option<&Blocks>) -> Vec<Plat> {
    let seen = windows_on_screen(overlay);
    let min_seg = (40.0 * area.scale) as i32;
    let mut above: Vec<RECT> = Vec::new();
    let mut out = Vec::new();
    for w in &seen {
        let f = w.frame;
        // Inside a maximised window too: it has no edge of its own to offer,
        // but a page or a toolbar inside it does.
        if let Some(bs) = blocks.filter(|bs| bs.hwnd == w.h as isize) {
            for b in &bs.list {
                for side in [Side::Top, Side::Bottom] {
                    if let Some(p) = block_plat(b, side, &f, &above, area, min_seg) {
                        out.push(p);
                    }
                }
            }
        }
        // Maximised windows and anything pressed against the top of the screen
        // have no ledge to offer: their top edge *is* the top of the screen.
        let ledge = !w.zoomed && f.top > area.top + 8 && f.top < area.bottom - 8;
        if ledge {
            let mut segs = vec![[f.left.max(area.left), f.right.min(area.right)]];
            for c in &above {
                // A window above covers the line only if it spans it; one whose
                // bottom sits exactly on this top edge is resting on it, not over it.
                if c.top <= f.top && c.bottom > f.top {
                    subtract(&mut segs, c.left, c.right);
                }
            }
            let segs: Vec<[f64; 2]> = segs
                .into_iter()
                .filter(|[l, r]| r - l >= min_seg)
                .map(|[l, r]| [area.css_x(l), area.css_x(r)])
                .collect();
            if !segs.is_empty() {
                out.push(Plat {
                    id: w.h as isize as i64,
                    left: area.css_x(f.left),
                    right: area.css_x(f.right),
                    top: area.css_y(f.top),
                    segs,
                });
            }
        }
        above.push(f);
    }
    out
}

/// A copy of a strip of the screen, *without* the overlay in it, as RGBA rows
/// top to bottom — what is under the frog, so the page can draw it bending.
///
/// A plain copy of the screen has the overlay in it, flag or no flag: DWM hands
/// back the composed desktop. So the overlay is excluded from capture for the
/// length of one copy and put back at once. Left excluded, the frog would be
/// missing from every screenshot, recording and screen share the user makes,
/// which is not a price for a landing effect. The exclusion takes a composed
/// frame to apply, hence the wait. On a Windows too old for
/// `WDA_EXCLUDEFROMCAPTURE` this returns None rather than copy the frog into
/// its own dent.
///
/// The pixels live in memory for the length of one bounce and go nowhere else.
#[cfg(windows)]
pub fn grab(overlay: isize, left: i32, top: i32, w: i32, h: i32) -> Option<Vec<u8>> {
    use windows_sys::Win32::Graphics::Gdi::*;
    const WDA_NONE: u32 = 0;
    const WDA_EXCLUDEFROMCAPTURE: u32 = 0x11;
    if w <= 0 || h <= 0 || w > 2000 || h > 600 {
        return None;
    }
    let ov = hwnd(overlay);
    if unsafe { SetWindowDisplayAffinity(ov, WDA_EXCLUDEFROMCAPTURE) } == 0 {
        return None;
    }
    std::thread::sleep(Duration::from_millis(GRAB_SETTLE_MS));
    let mut out = None;
    unsafe {
        let screen = GetDC(std::ptr::null_mut());
        let mem = CreateCompatibleDC(screen);
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, bmp as _);
        let copied = BitBlt(mem, 0, 0, w, h, screen, left, top, SRCCOPY) != 0;
        SelectObject(mem, old);
        if copied {
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            info.bmiHeader.biWidth = w;
            info.bmiHeader.biHeight = -h; // top-down
            info.bmiHeader.biPlanes = 1;
            info.bmiHeader.biBitCount = 32;
            info.bmiHeader.biCompression = BI_RGB;
            let mut px = vec![0u8; (w * h * 4) as usize];
            let rows = GetDIBits(
                mem,
                bmp,
                0,
                h as u32,
                px.as_mut_ptr() as *mut _,
                &mut info,
                DIB_RGB_COLORS,
            );
            if rows == h {
                for p in px.as_chunks_mut::<4>().0 {
                    p.swap(0, 2); // BGRA -> RGBA
                    p[3] = 255;
                }
                out = Some(px);
            }
        }
        DeleteObject(bmp as _);
        DeleteDC(mem);
        ReleaseDC(std::ptr::null_mut(), screen);
        SetWindowDisplayAffinity(ov, WDA_NONE);
    }
    out
}

/// How long the capture exclusion is given to reach the screen: two frames
/// at 60Hz. Measured by grabbing straight over the frog — at 0 it is in the
/// copy.
#[cfg(windows)]
const GRAB_SETTLE_MS: u64 = 34;

#[cfg(windows)]
pub fn work_area() -> Option<(i32, i32, i32, i32)> {
    let mut r = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };
    let ok = unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut r as *mut RECT as *mut _, 0) };
    (ok != 0).then_some((r.left, r.top, r.right, r.bottom))
}

/// A window covering the whole primary monitor, taskbar and all, has the
/// focus: a film, a game, a slideshow, a shared screen. Maximised windows stop
/// at the taskbar and do not count.
#[cfg(windows)]
fn fullscreen_now(overlay: isize) -> bool {
    unsafe {
        let fg = GetForegroundWindow();
        if fg.is_null() || fg as isize == overlay {
            return false;
        }
        let class = class_of(fg);
        if class == "Progman" || class == "WorkerW" {
            return false;
        }
        let mut r = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        if GetWindowRect(fg, &mut r) == 0 {
            return false;
        }
        let cx = GetSystemMetrics(SM_CXSCREEN);
        let cy = GetSystemMetrics(SM_CYSCREEN);
        r.left <= 0 && r.top <= 0 && r.right >= cx && r.bottom >= cy
    }
}

// ── The overlay window's own style ──────────────────────────────────────────

/// Made once, at startup, into a window that never takes the focus, never
/// appears in Alt+Tab, and can be clicked through.
///
/// Layered with full alpha is what makes `WS_EX_TRANSPARENT` pass clicks to
/// the window underneath; it must be given its alpha, or a layered window with
/// none set is not drawn at all.
#[cfg(windows)]
pub fn prepare_overlay(raw: isize) {
    let h = hwnd(raw);
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
        let ex = ex | WS_EX_LAYERED | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT;
        SetWindowLongPtrW(h, GWL_EXSTYLE, ex as isize);
        SetLayeredWindowAttributes(h, 0, 255, LWA_ALPHA);
    }
}

#[cfg(windows)]
pub fn set_click_through(raw: isize, through: bool) {
    let h = hwnd(raw);
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
        let next = if through {
            ex | WS_EX_TRANSPARENT
        } else {
            ex & !WS_EX_TRANSPARENT
        };
        if next != ex {
            SetWindowLongPtrW(h, GWL_EXSTYLE, next as isize);
        }
    }
}

/// Shown without being activated. `ShowWindow(SW_SHOW)` would take the focus
/// away from whatever somebody was typing into, every time the frog came back
/// from a fullscreen film.
#[cfg(windows)]
pub fn show_overlay(raw: isize, on: bool) {
    let h = hwnd(raw);
    unsafe {
        if on {
            ShowWindow(h, SW_SHOWNOACTIVATE);
            raise_overlay(raw);
        } else {
            ShowWindow(h, SW_HIDE);
        }
    }
}

#[cfg(windows)]
pub fn overlay_visible(raw: isize) -> bool {
    unsafe { IsWindowVisible(hwnd(raw)) != 0 }
}

/// Back to the top of the topmost band, without activating it. Another
/// always-on-top window that came up later sits above it until this runs.
#[cfg(windows)]
pub fn raise_overlay(raw: isize) {
    unsafe {
        SetWindowPos(
            hwnd(raw),
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
        );
    }
}

// ── The watcher ─────────────────────────────────────────────────────────────

/// Called when the fullscreen state changes, so visibility can be worked out
/// again with the settings in hand.
pub type OnFullscreen = Box<dyn Fn(&AppHandle) + Send>;

#[cfg(windows)]
pub fn watch(app: AppHandle, shared: Arc<Shared>, on_fullscreen: OnFullscreen) {
    std::thread::spawn(move || {
        let tick = Duration::from_millis(16);
        let mut n: u64 = 0;
        let mut last_cursor = POINT {
            x: i32::MIN,
            y: i32::MIN,
        };
        let mut last_input: u32 = 0;
        let mut last_stir = Instant::now();
        let mut last_plats: Vec<Plat> = Vec::new();
        let mut last_edge: Option<Edge> = None;

        loop {
            let started = Instant::now();
            n += 1;
            let overlay = shared.overlay.load(Ordering::Relaxed);
            if overlay == 0 {
                std::thread::sleep(tick);
                continue;
            }

            // Work area and scale: once a second, and first thing.
            if n % 60 == 1 {
                if let Some(next) = measure_area(&app) {
                    let mut guard = shared.area.lock().unwrap();
                    if *guard != Some(next) {
                        *guard = Some(next);
                        drop(guard);
                        place_overlay(&app, &next);
                        let _ = app.emit_to("overlay", "area", ());
                    }
                }
            }
            let Some(area) = *shared.area.lock().unwrap() else {
                std::thread::sleep(tick);
                continue;
            };

            // ── cursor, and whether it is over the frog
            let mut p = POINT { x: 0, y: 0 };
            if unsafe { GetCursorPos(&mut p) } != 0 {
                let dragging = shared.dragging.load(Ordering::Relaxed);
                let (cx, cy) = (area.css_x(p.x), area.css_y(p.y));
                let over =
                    |m: &Mutex<Option<Hit>>| m.lock().unwrap().is_some_and(|h| h.contains(cx, cy));
                // Over the frog or over its leaf: both can be picked up.
                let inside = dragging || over(&shared.hit) || over(&shared.pad_hit);
                // Applied every tick, not only when `inside` changes. It is one
                // read of the style and usually no write, and it means nothing
                // else that rewrites the overlay's style (hiding it, tao
                // updating its own flags) can leave it stuck the wrong way
                // round until the cursor happens to cross the frog's edge.
                set_click_through(overlay, !inside);
                // 30 a second is plenty for a head following a pointer.
                if (p.x != last_cursor.x || p.y != last_cursor.y) && n.is_multiple_of(2) {
                    last_cursor = p;
                    last_stir = Instant::now();
                    let _ = app.emit_to(
                        "overlay",
                        "cursor",
                        Cursor {
                            x: area.css_x(p.x),
                            y: area.css_y(p.y),
                        },
                    );
                }
            }

            // ── any input at all, which is what keeps the frog awake
            let mut info = LASTINPUTINFO {
                cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
                dwTime: 0,
            };
            if unsafe { GetLastInputInfo(&mut info) } != 0 && info.dwTime != last_input {
                last_input = info.dwTime;
                if last_stir.elapsed() > Duration::from_millis(500) {
                    last_stir = Instant::now();
                    let _ = app.emit_to("overlay", "stir", ());
                }
            }

            // ── the window being ridden, every tick
            // A negative perch is a block, and `blocks.rs` rides those.
            let perch = shared.perch.load(Ordering::Relaxed);
            if perch > 0 {
                let h = hwnd(perch);
                let alive =
                    unsafe { IsWindow(h) != 0 && IsWindowVisible(h) != 0 && IsIconic(h) == 0 };
                let edge = if alive {
                    frame_of(h).map(|f| Edge {
                        id: perch as i64,
                        left: area.css_x(f.left),
                        right: area.css_x(f.right),
                        top: area.css_y(f.top),
                    })
                } else {
                    None
                };
                if edge != last_edge {
                    let _ = app.emit_to("overlay", "perch", edge.clone());
                    last_edge = edge;
                }
            } else {
                last_edge = None;
            }

            // ── the full list
            if n.is_multiple_of(6) {
                let blocks = shared.blocks.lock().unwrap().clone();
                let plats = scan(overlay, &area, blocks.as_ref());
                // And once a second even if nothing changed: an event sent
                // before the page was listening is gone, and a page that has
                // just loaded (at startup, or after a reload) would otherwise
                // see no windows at all until one of them happened to move.
                if plats != last_plats || n.is_multiple_of(60) {
                    let _ = app.emit_to("overlay", "platforms", &plats);
                    last_plats = plats;
                }
            }

            // ── fullscreen
            if n.is_multiple_of(15) {
                let now = fullscreen_now(overlay);
                if shared.fullscreen.swap(now, Ordering::Relaxed) != now {
                    on_fullscreen(&app);
                }
            }

            // ── back on top, now and then
            if n.is_multiple_of(180) && overlay_visible(overlay) {
                raise_overlay(overlay);
            }

            let spent = started.elapsed();
            if spent < tick {
                std::thread::sleep(tick - spent);
            }
        }
    });
}

#[cfg(windows)]
fn measure_area(app: &AppHandle) -> Option<Area> {
    let (left, top, right, bottom) = work_area()?;
    // The overlay's own scale, which is the one its page lays out with, and
    // never a guess: this used to fall back to 1.0 when the question failed,
    // and one failed answer was enough to store a scale a quarter out at 125%.
    // The frog went on being drawn where it was, but every cursor position was
    // converted wrongly from then on, so the press never landed on it again.
    // A failed measurement now keeps the last good one (`None` here).
    let scale = app.get_webview_window("overlay")?.scale_factor().ok()?;
    if !(scale.is_finite() && scale >= 0.5) {
        return None;
    }
    Some(Area {
        left,
        top,
        right,
        bottom,
        scale,
    })
}

#[cfg(windows)]
fn place_overlay(app: &AppHandle, area: &Area) {
    if let Some(w) = app.get_webview_window("overlay") {
        let _ = w.set_position(tauri::PhysicalPosition::new(area.left, area.top));
        let _ = w.set_size(tauri::PhysicalSize::new(
            (area.right - area.left) as u32,
            (area.bottom - area.top) as u32,
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::subtract;

    #[test]
    fn a_window_lying_across_an_edge_cuts_a_hole_in_it() {
        let mut segs = vec![[0, 100]];
        subtract(&mut segs, 30, 60);
        assert_eq!(segs, vec![[0, 30], [60, 100]]);
    }

    #[test]
    fn a_cover_past_either_end_trims_rather_than_splits() {
        let mut segs = vec![[0, 100]];
        subtract(&mut segs, -10, 20);
        subtract(&mut segs, 90, 200);
        assert_eq!(segs, vec![[20, 90]]);
    }

    #[test]
    fn a_cover_wider_than_the_edge_takes_all_of_it() {
        let mut segs = vec![[10, 50]];
        subtract(&mut segs, 0, 60);
        assert!(segs.is_empty());
    }

    /// Not a test so much as a window onto the real desktop: prints what the
    /// frog would see right now. `cargo test -- --ignored --nocapture platforms`
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn platforms_on_this_desktop() {
        let (left, top, right, bottom) = super::work_area().expect("work area");
        let area = super::Area {
            left,
            top,
            right,
            bottom,
            scale: 1.0,
        };
        println!("work area (physical): {left},{top} – {right},{bottom}");
        for w in super::windows_on_screen(0) {
            let f = w.frame;
            println!(
                "seen {:>10} zoomed {} frame {},{} – {},{}  {}",
                w.h as isize,
                w.zoomed,
                f.left,
                f.top,
                f.right,
                f.bottom,
                super::title_of(w.h as isize)
            );
        }
        for p in super::scan(0, &area, None) {
            println!(
                "{:>10}  top {:>6.0}  x {:>6.0}..{:<6.0}  {} | segs {:?}",
                p.id,
                p.top,
                p.left,
                p.right,
                super::title_of(p.id as isize),
                p.segs
            );
        }
        println!("fullscreen now: {}", super::fullscreen_now(0));
    }

    #[cfg(windows)]
    fn rect(left: i32, top: i32, right: i32, bottom: i32) -> windows_sys::Win32::Foundation::RECT {
        windows_sys::Win32::Foundation::RECT {
            left,
            top,
            right,
            bottom,
        }
    }

    #[cfg(windows)]
    fn block(top: i32, clip_dy: i32) -> super::Block {
        super::Block {
            id: -7,
            left: 100,
            top,
            right: 700,
            bottom: top + 200,
            clip_dy,
            clip_bottom_dy: 0,
            has_top: true,
            has_bottom: true,
        }
    }

    #[cfg(windows)]
    use super::Side::{Bottom, Top};

    #[cfg(windows)]
    const AREA: super::Area = super::Area {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1020,
        scale: 1.0,
    };

    #[cfg(windows)]
    #[test]
    fn a_block_is_a_ledge_clipped_to_its_window() {
        let frame = rect(200, 100, 600, 900);
        let p = super::block_plat(&block(300, 0), Top, &frame, &[], &AREA, 40).expect("a ledge");
        assert_eq!(p.id, -7);
        assert_eq!(p.top, 300.0);
        assert_eq!(p.segs, vec![[200.0, 600.0]]);
    }

    #[cfg(windows)]
    #[test]
    fn a_block_scrolled_up_under_the_toolbar_is_not_a_ledge() {
        let frame = rect(0, 100, 1000, 900);
        // The page starts 80px down the window; this block's top is 30px above that.
        assert!(super::block_plat(&block(150, 80), Top, &frame, &[], &AREA, 40).is_none());
        assert!(super::block_plat(&block(190, 80), Top, &frame, &[], &AREA, 40).is_some());
    }

    #[cfg(windows)]
    #[test]
    fn a_block_at_the_window_edge_is_the_window_edge() {
        let frame = rect(0, 100, 1000, 900);
        assert!(super::block_plat(&block(105, 0), Top, &frame, &[], &AREA, 40).is_none());
    }

    #[cfg(windows)]
    #[test]
    fn a_window_lying_across_a_block_cuts_it() {
        let frame = rect(0, 100, 1000, 900);
        let over = rect(300, 50, 500, 400);
        let p =
            super::block_plat(&block(300, 0), Top, &frame, &[over], &AREA, 40).expect("a ledge");
        assert_eq!(p.segs, vec![[100.0, 300.0], [500.0, 700.0]]);
    }

    #[cfg(windows)]
    #[test]
    fn a_block_offers_its_bottom_edge_as_a_second_ledge() {
        let frame = rect(0, 100, 1000, 900);
        let p = super::block_plat(&block(300, 0), Bottom, &frame, &[], &AREA, 40).expect("a floor");
        assert_eq!(p.top, 500.0);
        assert_eq!(p.id, -8);
        assert_eq!(super::block_of(p.id), (-7, Bottom));
        assert_eq!(super::block_of(-7), (-7, Top));
    }

    #[cfg(windows)]
    #[test]
    fn a_bottom_edge_below_the_viewport_is_not_a_floor() {
        let frame = rect(0, 100, 1000, 900);
        // The page ends 60px above the window's bottom (a status bar under it);
        // this block runs 20px past it.
        let mut b = block(660, 0);
        b.clip_bottom_dy = 60;
        assert!(super::block_plat(&b, Bottom, &frame, &[], &AREA, 40).is_none());
        b.top = 500;
        b.bottom = 700;
        assert!(super::block_plat(&b, Bottom, &frame, &[], &AREA, 40).is_some());
        // And against the window's own frame: that is the window, not a floor.
        let mut b = block(500, 0);
        b.bottom = 896;
        assert!(super::block_plat(&b, Bottom, &frame, &[], &AREA, 40).is_none());
    }

    #[cfg(windows)]
    #[test]
    fn an_edge_another_block_already_offers_is_not_offered_twice() {
        let frame = rect(0, 100, 1000, 900);
        let mut b = block(300, 0);
        b.has_bottom = false;
        assert!(super::block_plat(&b, Bottom, &frame, &[], &AREA, 40).is_none());
        assert!(super::block_plat(&b, Top, &frame, &[], &AREA, 40).is_some());
    }

    #[test]
    fn touching_is_not_covering() {
        let mut segs = vec![[10, 50]];
        subtract(&mut segs, 50, 80);
        subtract(&mut segs, -20, 10);
        assert_eq!(segs, vec![[10, 50]]);
    }
}
