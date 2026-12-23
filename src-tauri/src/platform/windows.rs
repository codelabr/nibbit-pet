//! Windows: Win32 for the desktop and the overlay's own style, UI Automation
//! for the blocks inside the window in use (`blocks.rs`).

use super::{Caption, Notify, Playing, Rect, Seen};
use std::time::Duration;
use tauri::{AppHandle, WebviewWindow};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, POINT, RECT},
    Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CAPTION_BUTTON_BOUNDS, DWMWA_CLOAKED,
        DWMWA_EXTENDED_FRAME_BOUNDS,
    },
    UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
    UI::WindowsAndMessaging::*,
};

use crate::desktop::Shared;
use std::sync::Arc;

fn hwnd(raw: isize) -> HWND {
    raw as HWND
}

fn rect(r: RECT) -> Rect {
    Rect::new(r.left, r.top, r.right, r.bottom)
}

const ZERO: RECT = RECT {
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
};

fn class_of(h: HWND) -> String {
    let mut buf = [0u16; 128];
    let n = unsafe { GetClassNameW(h, buf.as_mut_ptr(), buf.len() as i32) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

/// A window's title, for the diagnostic test only. Never logged by the app.
#[cfg(test)]
pub fn title_of(raw: isize) -> String {
    let mut buf = [0u16; 80];
    let n = unsafe { GetWindowTextW(hwnd(raw), buf.as_mut_ptr(), buf.len() as i32) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

// ── Input ───────────────────────────────────────────────────────────────────

/// The tick of the last mouse or keyboard input anywhere in the session.
/// Changes whenever there is input; nothing about the input is read.
pub fn input_stamp() -> u32 {
    let mut info = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    if unsafe { GetLastInputInfo(&mut info) } != 0 {
        info.dwTime
    } else {
        0
    }
}

/// Real milliseconds since the last mouse or keyboard input.
pub fn idle_ms() -> u64 {
    let stamp = input_stamp();
    if stamp == 0 {
        return 0;
    }
    // Both are GetTickCount values; wrapping_sub survives the 49.7-day wrap.
    unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount() }.wrapping_sub(stamp)
        as u64
}

pub fn cursor() -> Option<(i32, i32)> {
    let mut p = POINT { x: 0, y: 0 };
    (unsafe { GetCursorPos(&mut p) } != 0).then_some((p.x, p.y))
}

// ── Windows on screen ───────────────────────────────────────────────────────

/// The rectangle a person sees, without the invisible resize borders that
/// `GetWindowRect` includes on Windows 10 and 11 (about 7px each side). With
/// those, the frog stood a few pixels above every title bar.
fn frame_of(h: HWND) -> Option<Rect> {
    let mut r = ZERO;
    let ok = unsafe {
        DwmGetWindowAttribute(
            h,
            DWMWA_EXTENDED_FRAME_BOUNDS as _,
            &mut r as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
    } == 0;
    if ok {
        return Some(rect(r));
    }
    let ok = unsafe { GetWindowRect(h, &mut r) } != 0;
    ok.then_some(rect(r))
}

/// The frame of a window that still exists, is visible and is not minimised.
pub fn window_frame(raw: isize) -> Option<Rect> {
    let h = hwnd(raw);
    let alive = unsafe { IsWindow(h) != 0 && IsWindowVisible(h) != 0 && IsIconic(h) == 0 };
    if alive {
        frame_of(h)
    } else {
        None
    }
}

/// The caption buttons of a window and whether it is maximised (rung 2).
///
/// `DWMWA_CAPTION_BUTTON_BOUNDS` answers in the window's own coordinates,
/// measured from the corner of `GetWindowRect` — which, maximised, sits about
/// 8px off the screen on every side — so it is moved by that rectangle and not
/// by the visible frame. An empty answer is "the system does not know", which
/// is what a window drawing its own title bar can give.
pub fn caption(raw: isize) -> Option<Caption> {
    let h = hwnd(raw);
    let mut outer = ZERO;
    if unsafe { GetWindowRect(h, &mut outer) } == 0 {
        return None;
    }
    let mut b = ZERO;
    let ok = unsafe {
        DwmGetWindowAttribute(
            h,
            DWMWA_CAPTION_BUTTON_BOUNDS as _,
            &mut b as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        )
    } == 0;
    let buttons = (ok && b.right > b.left && b.bottom > b.top).then(|| {
        Rect::new(
            outer.left + b.left,
            outer.top + b.top,
            outer.left + b.right,
            outer.top + b.bottom,
        )
    });
    Some(Caption {
        buttons,
        zoomed: unsafe { IsZoomed(h) } != 0,
    })
}

/// Whether a window is one `windows_on_screen` would count, so that the window
/// in use is only looked into when its blocks could ever reach the list.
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
pub fn ours(raw: isize) -> bool {
    let mut pid: u32 = 0;
    unsafe { GetWindowThreadProcessId(hwnd(raw), &mut pid) };
    pid == std::process::id()
}

/// Hidden by DWM rather than by the app: a suspended Store app, or a window on
/// another virtual desktop. `IsWindowVisible` says yes to both.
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

/// Every window a person would call a window, top of the z-order first.
pub fn windows_on_screen(overlay: isize) -> Vec<Seen> {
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
        if SHELL_CLASSES.contains(&class_of(h).as_str()) {
            continue;
        }
        let Some(frame) = frame_of(h) else { continue };
        if frame.width() < 2 || frame.height() < 2 {
            continue;
        }
        let zoomed = unsafe { IsZoomed(h) } != 0;
        out.push(Seen {
            id: h as isize,
            frame,
            zoomed,
        });
    }
    out
}

/// The window in use, as its top-level root.
pub fn foreground() -> isize {
    let fg = unsafe { GetForegroundWindow() };
    if fg.is_null() {
        return 0;
    }
    let root = unsafe { GetAncestor(fg, GA_ROOT) };
    if root.is_null() {
        fg as isize
    } else {
        root as isize
    }
}

// ── Monitors ────────────────────────────────────────────────────────────────

/// The primary monitor's work area: the screen minus the taskbar.
pub fn work_area() -> Option<Rect> {
    let mut r = ZERO;
    let ok = unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, &mut r as *mut RECT as *mut _, 0) };
    (ok != 0).then_some(rect(r))
}

/// The primary monitor's device name (`\\.\DISPLAY1`), which is what tells
/// two monitors of the same size apart: the primary is always at 0,0 on
/// Windows, so swapping it for another of the same size moves no rectangle.
pub fn primary_name() -> Option<String> {
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITORINFOEXW, MONITOR_DEFAULTTOPRIMARY,
    };
    unsafe {
        let m = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
        if m.is_null() {
            return None;
        }
        let mut info: MONITORINFOEXW = std::mem::zeroed();
        info.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(m, &mut info as *mut MONITORINFOEXW as *mut MONITORINFO) == 0 {
            return None;
        }
        let n = info
            .szDevice
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(info.szDevice.len());
        Some(String::from_utf16_lossy(&info.szDevice[..n]))
    }
}

/// Every monitor's full bounds, the primary first.
pub fn monitors() -> Vec<Rect> {
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO,
    };
    const MONITORINFOF_PRIMARY: u32 = 1;
    unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> i32 {
        let list = &mut *(data as *mut Vec<(bool, Rect)>);
        let mut info: MONITORINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(m, &mut info) != 0 {
            list.push((
                info.dwFlags & MONITORINFOF_PRIMARY != 0,
                rect(info.rcMonitor),
            ));
        }
        1
    }
    let mut list: Vec<(bool, Rect)> = Vec::new();
    unsafe {
        EnumDisplayMonitors(
            std::ptr::null_mut(),
            std::ptr::null(),
            Some(each),
            &mut list as *mut Vec<(bool, Rect)> as LPARAM,
        );
    }
    list.sort_by_key(|(primary, _)| !*primary);
    list.into_iter().map(|(_, r)| r).collect()
}

/// The window in use covers a whole monitor, taskbar and all: a film, a game,
/// a slideshow, a shared screen. Maximised windows stop at the taskbar and do
/// not count. `primary_only` is what hiding the frog uses; the quiet signals
/// look at every monitor (a slideshow sent to a projector).
pub fn fullscreen(overlay: isize, primary_only: bool) -> bool {
    unsafe {
        let fg = GetForegroundWindow();
        if fg.is_null() || fg as isize == overlay {
            return false;
        }
        let class = class_of(fg);
        if class == "Progman" || class == "WorkerW" {
            return false;
        }
        let mut r = ZERO;
        if GetWindowRect(fg, &mut r) == 0 {
            return false;
        }
        let r = rect(r);
        let screens = monitors();
        let take = if primary_only { 1 } else { screens.len() };
        screens.iter().take(take).any(|m| {
            r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
        })
    }
}

// ── The overlay window's own style ──────────────────────────────────────────

/// The overlay's HWND, which is what every function below takes.
pub fn overlay_handle(w: &WebviewWindow) -> Option<isize> {
    w.hwnd().ok().map(|h| h.0 as isize)
}

/// Made once, at startup, into a window that never takes the focus, never
/// appears in Alt+Tab, and can be clicked through.
///
/// Layered with full alpha is what makes `WS_EX_TRANSPARENT` pass clicks to
/// the window underneath; it must be given its alpha, or a layered window with
/// none set is not drawn at all.
pub fn prepare_overlay(raw: isize) {
    let h = hwnd(raw);
    unsafe {
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
        let ex = ex | WS_EX_LAYERED | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT;
        SetWindowLongPtrW(h, GWL_EXSTYLE, ex as isize);
        SetLayeredWindowAttributes(h, 0, 255, LWA_ALPHA);
    }
}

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

pub fn overlay_visible(raw: isize) -> bool {
    unsafe { IsWindowVisible(hwnd(raw)) != 0 }
}

/// Back to the top of the topmost band, without activating it. Another
/// always-on-top window that came up later sits above it until this runs.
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

const WDA_NONE: u32 = 0;
const WDA_EXCLUDEFROMCAPTURE: u32 = 0x11;

/// Left out of screenshots, recordings and shared screens, or put back.
/// False when this Windows is too old to do it.
pub fn exclude_from_capture(raw: isize, on: bool) -> bool {
    let mode = if on { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE };
    unsafe { SetWindowDisplayAffinity(hwnd(raw), mode) != 0 }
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
/// `keep_excluded` is for a call: the frog is already hidden from capture and
/// must stay so after the copy (`care::signals`).
///
/// The pixels live in memory for the length of one bounce and go nowhere else.
pub fn grab(
    overlay: isize,
    left: i32,
    top: i32,
    w: i32,
    h: i32,
    keep_excluded: bool,
) -> Option<Vec<u8>> {
    use windows_sys::Win32::Graphics::Gdi::*;
    if w <= 0 || h <= 0 || w > 2000 || h > 600 {
        return None;
    }
    if !exclude_from_capture(overlay, true) {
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
    }
    if !keep_excluded {
        exclude_from_capture(overlay, false);
    }
    out
}

/// How long the capture exclusion is given to reach the screen: two frames
/// at 60Hz. Measured by grabbing straight over the frog — at 0 it is in the
/// copy.
const GRAB_SETTLE_MS: u64 = 34;

// ── Blocks ──────────────────────────────────────────────────────────────────

/// Look into the window in use for blocks to stand on (UI Automation).
pub fn watch_blocks(app: AppHandle, shared: Arc<Shared>) {
    super::blocks::watch(app, shared);
}

// ── quiet signals ───────────────────────────────────────────────────────────
//
// Read from the signals thread every two seconds. Each answers one yes or no
// and keeps nothing: no application name is read further than it takes to
// decide, and none is ever returned.

/// For the signals thread: GSMTC is WinRT, and its calls need the thread in
/// the COM apartment. Multithreaded, because nothing here pumps messages.
pub fn com_init() {
    use ::windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
}

pub fn notify_state() -> Option<Notify> {
    use ::windows::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_ACCEPTS_NOTIFICATIONS, QUNS_APP, QUNS_BUSY,
        QUNS_NOT_PRESENT, QUNS_PRESENTATION_MODE, QUNS_QUIET_TIME, QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    let s = unsafe { SHQueryUserNotificationState() }.ok()?;
    Some(match s {
        QUNS_PRESENTATION_MODE => Notify::Presenting,
        QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_APP => Notify::Busy,
        QUNS_QUIET_TIME => Notify::QuietTime,
        QUNS_NOT_PRESENT => Notify::NotPresent,
        QUNS_ACCEPTS_NOTIFICATIONS => Notify::Accepts,
        _ => return None,
    })
}

/// Is any application using the microphone or the camera right now?
///
/// Windows keeps a record per application under ConsentStore, for the privacy
/// indicator in the taskbar: a `LastUsedTimeStop` of zero after a start means
/// "still using it". Desktop programs sit one level down, under `NonPackaged`.
/// A muted Teams call keeps the microphone open, and that is wanted: the call
/// is still on.
pub fn capture_in_use() -> Option<bool> {
    const BASE: &str =
        "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\";
    let mut known = false;
    for cap in ["microphone", "webcam"] {
        match reg::any_in_use(&format!("{BASE}{cap}")) {
            Some(true) => return Some(true),
            Some(false) => known = true,
            None => {}
        }
    }
    known.then_some(false)
}

mod reg {
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
        RRF_RT_REG_QWORD,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    struct Key(HKEY);
    impl Drop for Key {
        fn drop(&mut self) {
            unsafe { RegCloseKey(self.0) };
        }
    }

    fn open(parent: HKEY, path: &str) -> Option<Key> {
        let mut out: HKEY = std::ptr::null_mut();
        let w = wide(path);
        let r = unsafe { RegOpenKeyExW(parent, w.as_ptr(), 0, KEY_READ, &mut out) };
        (r == ERROR_SUCCESS).then_some(Key(out))
    }

    fn children(key: &Key) -> Vec<String> {
        let mut out = Vec::new();
        for i in 0.. {
            let mut buf = [0u16; 512];
            let mut len = buf.len() as u32;
            let r = unsafe {
                RegEnumKeyExW(
                    key.0,
                    i,
                    buf.as_mut_ptr(),
                    &mut len,
                    std::ptr::null(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if r != ERROR_SUCCESS {
                break;
            }
            out.push(String::from_utf16_lossy(&buf[..len as usize]));
        }
        out
    }

    fn qword(key: &Key, child: &str, value: &str) -> Option<u64> {
        let (c, v) = (wide(child), wide(value));
        let mut data = 0u64;
        let mut size = 8u32;
        let r = unsafe {
            RegGetValueW(
                key.0,
                c.as_ptr(),
                v.as_ptr(),
                RRF_RT_REG_QWORD,
                std::ptr::null_mut(),
                (&mut data as *mut u64).cast(),
                &mut size,
            )
        };
        (r == ERROR_SUCCESS).then_some(data)
    }

    fn running(key: &Key, child: &str) -> bool {
        let start = qword(key, child, "LastUsedTimeStart").unwrap_or(0);
        let stop = qword(key, child, "LastUsedTimeStop").unwrap_or(1);
        start != 0 && stop == 0
    }

    /// `None` when the key cannot be opened at all.
    pub fn any_in_use(path: &str) -> Option<bool> {
        let key = open(HKEY_CURRENT_USER, path)?;
        for child in children(&key) {
            if child == "NonPackaged" {
                if let Some(np) = open(key.0, "NonPackaged") {
                    if children(&np).iter().any(|c| running(&np, c)) {
                        return Some(true);
                    }
                }
            } else if running(&key, &child) {
                return Some(true);
            }
        }
        Some(false)
    }
}

/// Whatever is playing, through the media sessions Windows shows in its volume
/// flyout. Holds the session manager, so it is made once per thread.
pub struct Media {
    manager: ::windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager,
}

impl Media {
    pub fn new() -> Option<Self> {
        use ::windows::Media::Control::GlobalSystemMediaTransportControlsSessionManager as M;
        let manager = M::RequestAsync().and_then(|op| op.join()).ok()?;
        Some(Self { manager })
    }

    pub fn playing(&self) -> Option<Playing> {
        use ::windows::Media::Control::GlobalSystemMediaTransportControlsSessionPlaybackStatus as S;
        use ::windows::Media::MediaPlaybackType as T;
        let sessions = self.manager.GetSessions().ok()?;
        let mut best = Playing::Nothing;
        for s in sessions {
            let Ok(info) = s.GetPlaybackInfo() else {
                continue;
            };
            if info.PlaybackStatus().ok() != Some(S::Playing) {
                continue;
            }
            let kind = match info.PlaybackType().ok().and_then(|r| r.Value().ok()) {
                Some(T::Video) => Playing::Video,
                Some(T::Music) => Playing::Music,
                _ => Playing::Unknown,
            };
            best = best.min(kind);
        }
        Some(best)
    }
}

// ── Updating ────────────────────────────────────────────────────────────────

/// The region set in Windows, as two letters ("VN") or a UN M.49 number for
/// a region with no code of its own. Decides whose lunar new year is kept.
#[allow(dead_code)] // read by care at M2-06
pub fn region() -> Option<String> {
    use windows_sys::Win32::Globalization::GetUserDefaultGeoName;
    let mut buf = [0u16; 16];
    // SAFETY: the buffer and its length in UTF-16 units, as the call asks.
    let n = unsafe { GetUserDefaultGeoName(buf.as_mut_ptr(), buf.len() as i32) };
    // The count includes the terminating null.
    let n = usize::try_from(n).ok()?.checked_sub(1)?;
    let code = String::from_utf16_lossy(buf.get(..n)?);
    (!code.is_empty()).then_some(code)
}

/// Running from an MSIX package (the Store build). Its folder is read-only
/// and the Store updates it, so the app's own updater stays out of the way.
pub fn packaged() -> bool {
    use windows_sys::Win32::Foundation::APPMODEL_ERROR_NO_PACKAGE;
    use windows_sys::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
    let mut len = 0u32;
    let r = unsafe { GetCurrentPackageFullName(&mut len, std::ptr::null_mut()) };
    r != APPMODEL_ERROR_NO_PACKAGE
}

/// The id of the `windows.startupTask` in `store/AppxManifest.xml`.
const STARTUP_TASK: &str = "NibbitPetStartup";

/// Starting with Windows, for the Store build: its Run key is virtualised
/// inside the package and does nothing, so the package declares a startup
/// task instead (enabled at install, which is the default the portable exe
/// also has). `want` changes it; the answer is whether it is on now. Turned
/// off in Task Manager it is `DisabledByUser`, and only the person can turn it
/// back on there: asking returns false, and the switch shows the truth.
pub fn startup_task(want: Option<bool>) -> Result<bool, String> {
    use ::windows::core::HSTRING;
    use ::windows::ApplicationModel::{StartupTask, StartupTaskState as S};
    let e = |e: ::windows::core::Error| e.to_string();
    let task = StartupTask::GetAsync(&HSTRING::from(STARTUP_TASK))
        .and_then(|op| op.join())
        .map_err(e)?;
    let state = match want {
        Some(true) => task
            .RequestEnableAsync()
            .and_then(|op| op.join())
            .map_err(e)?,
        Some(false) => {
            task.Disable().map_err(e)?;
            task.State().map_err(e)?
        }
        None => task.State().map_err(e)?,
    };
    Ok(matches!(state, S::Enabled | S::EnabledByPolicy))
}

/// A named event the updated build sets once it is running properly. The
/// old build makes it before starting the new one, so the new one can never
/// set it before anyone is listening.
pub struct ReadyEvent(isize);

impl ReadyEvent {
    pub fn create(name: &str) -> Option<Self> {
        use windows_sys::Win32::System::Threading::CreateEventW;
        let wide: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
        let h = unsafe { CreateEventW(std::ptr::null(), 1, 0, wide.as_ptr()) };
        (!h.is_null()).then_some(Self(h as isize))
    }

    /// Whether it was set within `ms`.
    pub fn wait(&self, ms: u32) -> bool {
        use windows_sys::Win32::Foundation::WAIT_OBJECT_0;
        use windows_sys::Win32::System::Threading::WaitForSingleObject;
        unsafe { WaitForSingleObject(self.0 as _, ms) == WAIT_OBJECT_0 }
    }
}

impl Drop for ReadyEvent {
    fn drop(&mut self) {
        unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0 as _) };
    }
}

/// The new build's half: set the event the old build is waiting on.
pub fn signal_ready(name: &str) -> bool {
    use windows_sys::Win32::System::Threading::{OpenEventW, SetEvent, EVENT_MODIFY_STATE};
    let wide: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
    let h = unsafe { OpenEventW(EVENT_MODIFY_STATE, 0, wide.as_ptr()) };
    if h.is_null() {
        return false;
    }
    let ok = unsafe { SetEvent(h) } != 0;
    unsafe { windows_sys::Win32::Foundation::CloseHandle(h) };
    ok
}

#[cfg(test)]
mod region_tests {
    /// Every Windows install has a region; a CI runner's is usually "US".
    #[test]
    fn the_region_is_a_short_code() {
        let r = super::region().expect("Windows always has a region");
        assert!(
            (2..=3).contains(&r.len()) && r.chars().all(|c| c.is_ascii_alphanumeric()),
            "{r}"
        );
    }
}
