//! The big blocks inside the window in use — a toolbar, a page, a card, a
//! picture — as more things a frog can sit on.
//!
//! `desktop.rs` sees windows from the outside, as rectangles; this sees *into*
//! one, through UI Automation, which is how a screen reader finds out what is
//! on screen. Only the window in use is looked into: reading an element tree
//! costs tens to hundreds of milliseconds, and a frog hops to where somebody is
//! looking far more often than anywhere else. When that window stops being the
//! one in use its blocks are dropped at once, and a frog sitting on one falls —
//! that was the choice, so that the blocks are always the ones in front.
//!
//! It runs on its own thread because a UI Automation call can block for as
//! long as the app on the other end takes to answer, and the 16ms watcher must
//! never wait on somebody else's program. It only ever reads where things are
//! and what kind they are — never their names, values or text.
//!
//! Two jobs, at two speeds:
//!
//! - **a scan**: every block worth standing on, written to `Shared::blocks`,
//!   which `desktop::scan` folds into the platform list as if each were one
//!   more window edge. Done when the window in use changes, and afterwards only
//!   after some input (a scroll, a click, a key) — a page nobody touches does
//!   not move, and a frog on an idle desktop should cost nothing.
//! - **a ride**: while the frog sits on a block, that one element is asked where
//!   it is every 33ms, so scrolling the page or dragging the window carries the
//!   frog rather than leaving it floating where the block used to be.
//!
//! A block's id is negative, so it can never be mistaken for a window's HWND:
//! the same `perch` channel names both, and the sign says which thread answers.

use crate::desktop::{block_of, Area, Block, Blocks, Edge, Shared, Side};
use std::collections::HashMap;
use std::sync::{atomic::Ordering, Arc};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use windows::core::Interface;
use windows::Win32::{
    Foundation::{HWND, RECT},
    System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, SAFEARRAY,
    },
    System::Ole::{
        SafeArrayAccessData, SafeArrayDestroy, SafeArrayGetUBound, SafeArrayUnaccessData,
    },
    System::Variant::VARIANT,
    UI::Accessibility::*,
};

/// Smaller than this is a button or a line of text, not a block (CSS px).
const MIN_W: f64 = 120.0;
const MIN_H: f64 = 40.0;
/// More than this and the frog spends its life hopping between ledges a
/// finger apart; the biggest are kept.
const MAX_BLOCKS: usize = 80;
/// A tree this large is not walked to the end: what is left is mostly rows.
const MAX_ELEMENTS: i32 = 6000;

/// The kinds of element that are drawn as a surface. Buttons, links, text,
/// list *items* and edit boxes are left out on purpose: they are what somebody
/// is about to click, and a frog sitting on the button you are aiming at is
/// not charming twice.
const KINDS: &[UIA_CONTROLTYPE_ID] = &[
    UIA_PaneControlTypeId,
    UIA_GroupControlTypeId,
    UIA_DocumentControlTypeId,
    UIA_ListControlTypeId,
    UIA_ImageControlTypeId,
    UIA_ToolBarControlTypeId,
    UIA_TableControlTypeId,
    UIA_DataGridControlTypeId,
    UIA_TreeControlTypeId,
    UIA_TabControlTypeId,
    UIA_CustomControlTypeId,
];

struct Uia {
    auto: IUIAutomation,
    cond: IUIAutomationCondition,
    cache: IUIAutomationCacheRequest,
}

impl Uia {
    unsafe fn new() -> windows::core::Result<Self> {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let auto: IUIAutomation = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)
            .or_else(|_| CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER))?;
        // A hung program must not hang this thread for the default 20 seconds.
        if let Ok(two) = auto.cast::<IUIAutomation2>() {
            let _ = two.SetConnectionTimeout(1500);
            let _ = two.SetTransactionTimeout(1500);
        }
        let mut kinds =
            auto.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(KINDS[0].0))?;
        for kind in &KINDS[1..] {
            let one =
                auto.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(kind.0))?;
            kinds = auto.CreateOrCondition(&kinds, &one)?;
        }
        let shown =
            auto.CreatePropertyCondition(UIA_IsOffscreenPropertyId, &VARIANT::from(false))?;
        let cond = auto.CreateAndCondition(&kinds, &shown)?;
        let cache = auto.CreateCacheRequest()?;
        cache.AddProperty(UIA_BoundingRectanglePropertyId)?;
        cache.AddProperty(UIA_ControlTypePropertyId)?;
        Ok(Self { auto, cond, cache })
    }
}

/// UI Automation's own name for an element, folded into a number JavaScript
/// can hold exactly (52 bits, so the even number below it — the block's bottom
/// edge, see `desktop::edge_id` — fits too), forced odd and made negative.
/// Stable for as long as the element exists, which is what lets a frog keep
/// riding one across scans.
unsafe fn id_of(el: &IUIAutomationElement) -> Option<i64> {
    let sa: *mut SAFEARRAY = el.GetRuntimeId().ok()?;
    if sa.is_null() {
        return None;
    }
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    if let Ok(upper) = SafeArrayGetUBound(sa, 1) {
        let mut data: *mut core::ffi::c_void = std::ptr::null_mut();
        if SafeArrayAccessData(sa, &mut data).is_ok() {
            let ints = std::slice::from_raw_parts(data as *const i32, (upper + 1).max(0) as usize);
            for v in ints {
                for b in v.to_le_bytes() {
                    hash ^= b as u64;
                    hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
                }
            }
            let _ = SafeArrayUnaccessData(sa);
        }
    }
    let _ = SafeArrayDestroy(sa);
    Some(-(((hash & 0x000f_ffff_ffff_ffff) | 1) as i64))
}

fn width(r: &RECT) -> i32 {
    r.right - r.left
}

/// Every block in window `h` worth standing on, with the element behind each
/// so a ridden one can be asked where it went.
unsafe fn find(
    uia: &Uia,
    h: isize,
    frame: RECT,
    area: &Area,
) -> windows::core::Result<(Vec<Block>, HashMap<i64, IUIAutomationElement>)> {
    let root = uia.auto.ElementFromHandle(HWND(h as *mut _))?;
    let found = root.FindAllBuildCache(TreeScope_Descendants, &uia.cond, &uia.cache)?;
    let n = found.Length()?.min(MAX_ELEMENTS);

    let min_w = (MIN_W * area.scale) as i32;
    let min_h = (MIN_H * area.scale) as i32;
    // The viewports: a page in a browser is a Document, and anything of it
    // scrolled up under the toolbar still reports a rectangle there. A block
    // whose top edge is above the viewport it belongs to has an edge nobody
    // can see.
    let mut docs: Vec<RECT> = Vec::new();
    let mut cands: Vec<(RECT, IUIAutomationElement)> = Vec::new();
    for i in 0..n {
        let Ok(el) = found.GetElement(i) else {
            continue;
        };
        let Ok(r) = el.CachedBoundingRectangle() else {
            continue;
        };
        if el.CachedControlType().ok() == Some(UIA_DocumentControlTypeId) {
            docs.push(r);
        }
        if width(&r) < min_w || r.bottom - r.top < min_h {
            continue;
        }
        // Clipped to the window, it still has to be a block.
        if r.right.min(frame.right) - r.left.max(frame.left) < min_w {
            continue;
        }
        cands.push((r, el));
    }

    // Biggest first, so of several elements sharing one ledge — a page and
    // the pane it sits in, a card and its picture — the widest is the one kept.
    cands.sort_by_key(|(r, _)| std::cmp::Reverse(width(r) as i64 * (r.bottom - r.top) as i64));
    let near = (3.0 * area.scale) as i32;
    let mut blocks: Vec<Block> = Vec::new();
    let mut held = HashMap::new();
    // Every line already offered, top or bottom, as (y, left, right). One line
    // is one line whichever block's edge it happens to be.
    let mut lines: Vec<(i32, i32, i32)> = Vec::new();
    for (r, el) in cands {
        if blocks.len() >= MAX_BLOCKS {
            break;
        }
        let taken = |y: i32, lines: &[(i32, i32, i32)]| {
            lines
                .iter()
                .any(|&(ly, l, rr)| (ly - y).abs() <= near && l < r.right && r.left < rr)
        };
        let has_top = !taken(r.top, &lines);
        let has_bottom = !taken(r.bottom, &lines);
        if !has_top && !has_bottom {
            continue;
        }
        let Some(id) = id_of(&el) else { continue };
        let cx = (r.left + r.right) / 2;
        let cy = (r.top + r.bottom) / 2;
        let view = docs
            .iter()
            .filter(|d| **d != r && d.left <= cx && cx <= d.right && d.top <= cy && cy <= d.bottom)
            .min_by_key(|d| width(d) as i64 * (d.bottom - d.top) as i64);
        let clip = view.map_or(frame.top, |d| d.top);
        let clip_bottom = view.map_or(frame.bottom, |d| d.bottom.min(frame.bottom));
        if has_top {
            lines.push((r.top, r.left, r.right));
        }
        if has_bottom {
            lines.push((r.bottom, r.left, r.right));
        }
        blocks.push(Block {
            id,
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            clip_dy: clip - frame.top,
            clip_bottom_dy: frame.bottom - clip_bottom,
            has_top,
            has_bottom,
        });
        held.insert(id, el);
    }
    Ok((blocks, held))
}

fn root_of(h: windows_sys::Win32::Foundation::HWND) -> isize {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetAncestor, GA_ROOT};
    let root = unsafe { GetAncestor(h, GA_ROOT) };
    if root.is_null() {
        h as isize
    } else {
        root as isize
    }
}

fn last_input() -> u32 {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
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

pub fn watch(app: AppHandle, shared: Arc<Shared>) {
    std::thread::spawn(move || {
        let uia = match unsafe { Uia::new() } {
            Ok(u) => u,
            Err(e) => {
                #[cfg(debug_assertions)]
                eprintln!("[nibbit-pet] UI Automation unavailable: {e}");
                let _ = e;
                return;
            }
        };
        let tick = Duration::from_millis(33);
        let mut window: isize = 0;
        let mut frame_seen: Option<RECT> = None;
        let mut held: HashMap<i64, IUIAutomationElement> = HashMap::new();
        let mut scanned_at = Instant::now() - Duration::from_secs(60);
        let mut scan_cost = Duration::ZERO;
        let mut input_seen: u32 = 0;
        let mut stale = true;
        let mut last_edge: Option<Edge> = None;

        loop {
            let started = Instant::now();
            let overlay = shared.overlay.load(Ordering::Relaxed);
            let area = *shared.area.lock().unwrap();
            let on = shared.blocks_on.load(Ordering::Relaxed)
                && overlay != 0
                && crate::desktop::overlay_visible(overlay);
            let Some(area) = area.filter(|_| on) else {
                if window != 0 {
                    window = 0;
                    held.clear();
                    *shared.blocks.lock().unwrap() = None;
                }
                std::thread::sleep(Duration::from_millis(250));
                continue;
            };

            // ── the window in use
            let fg = root_of(unsafe {
                windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow()
            });
            if fg != window {
                // Dropped before anything is looked at: the frog on a block of
                // the old window falls on the watcher's next list, not after
                // however long the new window takes to describe itself.
                window = fg;
                held.clear();
                frame_seen = None;
                *shared.blocks.lock().unwrap() = None;
                stale = true;
            }
            // Never our own windows. Describing the settings window means UI
            // Automation asking this process's UI thread about itself from
            // here, and inside UIA that can deadlock: the UI thread waits on a
            // lock this thread holds while this thread waits on the UI thread.
            // It did — the whole app froze, frog and leaf undraggable, the
            // first time somebody opened the settings from the menu and left
            // that window in front.
            let frame = if fg != 0
                && fg != overlay
                && !crate::desktop::ours(fg)
                && crate::desktop::lookable(fg)
            {
                crate::desktop::frame_of_raw(fg).map(|r| RECT {
                    left: r.left,
                    top: r.top,
                    right: r.right,
                    bottom: r.bottom,
                })
            } else {
                None
            };

            // ── rescan when something may have moved
            if let Some(frame) = frame {
                let input = last_input();
                if input != input_seen {
                    input_seen = input;
                    stale = true;
                }
                if frame_seen != Some(frame) {
                    frame_seen = Some(frame);
                    stale = true;
                }
                // Never more than a tenth of this thread's time on scanning,
                // however slow the window is to describe itself.
                let gap = Duration::from_millis(500).max(scan_cost * 10);
                if stale && scanned_at.elapsed() >= gap {
                    stale = false;
                    let t = Instant::now();
                    match unsafe { find(&uia, fg, frame, &area) } {
                        Ok((list, els)) => {
                            // The block being ridden keeps the position the
                            // ride last read, which is newer than the scan's.
                            held = els;
                            *shared.blocks.lock().unwrap() = Some(Blocks { hwnd: fg, list });
                        }
                        Err(_) => {
                            held.clear();
                            *shared.blocks.lock().unwrap() = None;
                        }
                    }
                    scan_cost = t.elapsed();
                    scanned_at = Instant::now();
                }
            }

            // ── the ride
            let perch = shared.perch.load(Ordering::Relaxed) as i64;
            if perch < 0 {
                // The perch names an edge; the element behind it is the block.
                let (block, side) = block_of(perch);
                let rect = held
                    .get(&block)
                    .and_then(|el| unsafe { el.CurrentBoundingRectangle() }.ok())
                    .filter(|r| r.right > r.left && r.bottom > r.top);
                let mut guard = shared.blocks.lock().unwrap();
                let entry = guard
                    .as_mut()
                    .and_then(|b| b.list.iter_mut().find(|b| b.id == block));
                match (entry, rect) {
                    (Some(b), Some(r)) => {
                        b.left = r.left;
                        b.top = r.top;
                        b.right = r.right;
                        b.bottom = r.bottom;
                        let y = match side {
                            Side::Top => r.top,
                            Side::Bottom => r.bottom,
                        };
                        let edge = Some(Edge {
                            id: perch,
                            left: area.css_x(r.left),
                            right: area.css_x(r.right),
                            top: area.css_y(y),
                        });
                        drop(guard);
                        if edge != last_edge {
                            let _ = app.emit_to("overlay", "perch", edge.clone());
                            last_edge = edge;
                        }
                    }
                    (Some(_), None) => {
                        // Gone: closed, navigated away from, scrolled out of
                        // existence. Off the list, and the frog falls.
                        if let Some(b) = guard.as_mut() {
                            b.list.retain(|b| b.id != block);
                        }
                        held.remove(&block);
                        last_edge = None;
                    }
                    _ => last_edge = None,
                }
            } else {
                last_edge = None;
            }

            let spent = started.elapsed();
            if spent < tick {
                std::thread::sleep(tick - spent);
            }
        }
    });
}
