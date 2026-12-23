//! The desktop, seen as things a frog can sit on.
//!
//! This is `platforms.ts` from the web app with the DOM swapped for the
//! system's windows (read through `platform`, which is the only part that knows
//! which system it is on): on a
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
    atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

use crate::platform::{self, Rect};

/// The frog's grab box, in the overlay's CSS pixels — the units the page sent
/// it in. The cursor is turned into the same units at the moment of the test,
/// so a box sent before the work area was first measured (the page loads
/// before the watcher's first tick) is not thrown away, and a change of
/// display scaling needs no resend.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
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
    /// Everything on the overlay that takes a pointer — the frog, its leaf, and
    /// whatever M2 adds to the pond — by name, from `set_region`. One list and
    /// not a field each, so a new grabbable thing is a name and not a command.
    pub regions: Mutex<Vec<Region>>,
    /// Left out of screenshots and shared screens while a call is on.
    pub hidden_from_capture: AtomicBool,
    /// `now_ms()` when the window in use last changed, for `care`.
    pub fg_changed_at: AtomicU64,
    /// Rung 2 on a maximised window: the strip it sits on (`care::seat`).
    pub shelf: Mutex<Option<Shelf>>,
}

/// A maximised window has no top edge to sit on — its top *is* the top of the
/// screen — so rung 2 sits on the bottom of its title bar instead. `dy` is how
/// far that is below the window's top, and `right` where the caption buttons
/// begin, both in physical pixels; the strip ends there so the frog can never
/// be put down over ─ ▢ ✕.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Shelf {
    pub id: isize,
    pub dy: i32,
    pub right: i32,
}

/// One thing on the overlay that takes a pointer, in CSS pixels relative to
/// the overlay. Drawn round (`border-radius: 50%`) unless `square`, and tested
/// the same way: the water around the leaf is not part of the leaf, and a
/// click there belongs to the window underneath.
#[derive(Clone, Debug, PartialEq)]
pub struct Region {
    pub name: String,
    pub hit: Hit,
    pub square: bool,
}

impl Region {
    pub fn contains(&self, x: f64, y: f64) -> bool {
        if self.square {
            let h = &self.hit;
            x >= h.left && x <= h.right && y >= h.top && y <= h.bottom
        } else {
            self.hit.contains(x, y)
        }
    }
}

/// Put `name` where the page says, or take it away (`w` or `h` of 0).
pub fn set_region(list: &mut Vec<Region>, name: &str, hit: Hit, square: bool) {
    let gone = hit.right <= hit.left || hit.bottom <= hit.top;
    match list.iter().position(|r| r.name == name) {
        Some(i) if gone => {
            list.remove(i);
        }
        Some(i) => {
            list[i].hit = hit;
            list[i].square = square;
        }
        None if gone => {}
        None => list.push(Region {
            name: name.to_string(),
            hit,
            square,
        }),
    }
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

/// The block an edge id belongs to, and which edge of it. Blocks are read on
/// Windows only (UI Automation; macOS would need Accessibility).
#[cfg_attr(not(windows), allow(dead_code))]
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
            dragging: AtomicBool::new(false),
            perch: AtomicIsize::new(0),
            shelf: Mutex::new(None),
            area: Mutex::new(None),
            fullscreen: AtomicBool::new(false),
            blocks: Mutex::new(None),
            blocks_on: AtomicBool::new(true),
            regions: Mutex::new(Vec::new()),
            hidden_from_capture: AtomicBool::new(false),
            fg_changed_at: AtomicU64::new(0),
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
fn block_plat(
    b: &Block,
    side: Side,
    f: &Rect,
    above: &[Rect],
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
fn scan(overlay: isize, area: &Area, blocks: Option<&Blocks>, shelf: Option<Shelf>) -> Vec<Plat> {
    let seen = platform::windows_on_screen(overlay);
    let min_seg = (40.0 * area.scale) as i32;
    let mut above: Vec<Rect> = Vec::new();
    let mut out = Vec::new();
    for w in &seen {
        let f = w.frame;
        // Inside a maximised window too: it has no edge of its own to offer,
        // but a page or a toolbar inside it does.
        if let Some(bs) = blocks.filter(|bs| bs.hwnd == w.id) {
            for b in &bs.list {
                for side in [Side::Top, Side::Bottom] {
                    if let Some(p) = block_plat(b, side, &f, &above, area, min_seg) {
                        out.push(p);
                    }
                }
            }
        }
        // Except to rung 2, which is given the bottom of the title bar.
        if let Some(s) = shelf.filter(|s| s.id == w.id && w.zoomed) {
            let top = f.top + s.dy;
            let right = s.right.min(f.right);
            if right - f.left >= min_seg {
                out.push(Plat {
                    id: w.id as i64,
                    left: area.css_x(f.left),
                    right: area.css_x(f.right),
                    top: area.css_y(top),
                    segs: vec![[area.css_x(f.left), area.css_x(right)]],
                });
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
                    id: w.id as i64,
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

// ── The watcher ─────────────────────────────────────────────────────────────

/// Called when the fullscreen state changes, so visibility can be worked out
/// again with the settings in hand.
pub type OnFullscreen = Box<dyn Fn(&AppHandle) + Send>;

pub fn watch(app: AppHandle, shared: Arc<Shared>, on_fullscreen: OnFullscreen) {
    std::thread::spawn(move || {
        let tick = Duration::from_millis(16);
        let mut n: u64 = 0;
        let mut last_cursor = (i32::MIN, i32::MIN);
        let mut last_input: u32 = 0;
        let mut last_stir = Instant::now();
        let mut last_plats: Vec<Plat> = Vec::new();
        let mut last_edge: Option<Edge> = None;
        let mut last_fg: isize = 0;
        let mut last_primary: Option<String> = None;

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
                let name = platform::primary_name();
                let swapped = last_primary.is_some() && name.is_some() && name != last_primary;
                if let Some(next) = measure_area(&app) {
                    let mut guard = shared.area.lock().unwrap();
                    let before = *guard;
                    if before != Some(next) || swapped {
                        *guard = Some(next);
                        drop(guard);
                        place_overlay(&app, &next);
                        let moved = swapped || before.is_some_and(|b| moved_screen(&b, &next));
                        let _ = app.emit_to("overlay", "area", AreaChange { moved });
                    }
                    if name.is_some() {
                        last_primary = name;
                    }
                }
            }
            let Some(area) = *shared.area.lock().unwrap() else {
                std::thread::sleep(tick);
                continue;
            };

            // ── cursor, and whether it is over the frog
            if let Some((px, py)) = platform::cursor() {
                let dragging = shared.dragging.load(Ordering::Relaxed);
                let (cx, cy) = (area.css_x(px), area.css_y(py));
                // Over the frog, its leaf, or anything else that can be picked up.
                let inside = dragging
                    || shared
                        .regions
                        .lock()
                        .unwrap()
                        .iter()
                        .any(|r| r.contains(cx, cy));
                // Applied every tick, not only when `inside` changes. It is one
                // read of the style and usually no write, and it means nothing
                // else that rewrites the overlay's style (hiding it, tao
                // updating its own flags) can leave it stuck the wrong way
                // round until the cursor happens to cross the frog's edge.
                platform::set_click_through(overlay, !inside);
                // 30 a second is plenty for a head following a pointer.
                if (px, py) != last_cursor && n.is_multiple_of(2) {
                    last_cursor = (px, py);
                    last_stir = Instant::now();
                    let _ = app.emit_to("overlay", "cursor", Cursor { x: cx, y: cy });
                }
            }

            // ── any input at all, which is what keeps the frog awake
            let input = platform::input_stamp();
            if input != last_input {
                last_input = input;
                if last_stir.elapsed() > Duration::from_millis(500) {
                    last_stir = Instant::now();
                    let _ = app.emit_to("overlay", "stir", ());
                }
            }

            // ── the window in use changing is a natural gap (care)
            if n.is_multiple_of(6) {
                let fg = platform::foreground();
                if fg != last_fg {
                    last_fg = fg;
                    shared.fg_changed_at.store(now_ms(), Ordering::Relaxed);
                }
            }

            // ── the window being ridden, every tick
            // A negative perch is a block, and the block watcher rides those.
            let perch = shared.perch.load(Ordering::Relaxed);
            if perch > 0 {
                let dy = shared
                    .shelf
                    .lock()
                    .unwrap()
                    .filter(|s| s.id == perch)
                    .map_or(0, |s| s.dy);
                let edge = platform::window_frame(perch).map(|f| Edge {
                    id: perch as i64,
                    left: area.css_x(f.left),
                    right: area.css_x(f.right),
                    top: area.css_y(f.top + dy),
                });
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
                let shelf = *shared.shelf.lock().unwrap();
                let plats = scan(overlay, &area, blocks.as_ref(), shelf);
                // And once a second even if nothing changed: an event sent
                // before the page was listening is gone, and a page that has
                // just loaded (at startup, or after a reload) would otherwise
                // see no windows at all until one of them happened to move.
                if plats != last_plats || n.is_multiple_of(60) {
                    let _ = app.emit_to("overlay", "platforms", &plats);
                    last_plats = plats;
                }
            }

            // ── fullscreen on the primary monitor, which is what hides the frog
            if n.is_multiple_of(15) {
                let now = platform::fullscreen(overlay, true);
                if shared.fullscreen.swap(now, Ordering::Relaxed) != now {
                    on_fullscreen(&app);
                }
            }

            // ── back on top, now and then
            if n.is_multiple_of(180) && platform::overlay_visible(overlay) {
                platform::raise_overlay(overlay);
            }

            let spent = started.elapsed();
            if spent < tick {
                std::thread::sleep(tick - spent);
            }
        }
    });
}

/// Milliseconds on the system clock, for the stamps `care` reads. Wall time
/// and not `Instant`, because `Instant` cannot cross a thread as a number;
/// `care` compares these with its own reading of the same clock.
pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Sent with `area`. `moved` is true when the overlay now covers a different
/// screen: the primary monitor was changed (a dock plugged in or out, the
/// choice changed in Settings). The page then fades the frog out and puts it
/// back on its leaf rather than letting it fall from where it was, which on the
/// new screen is nowhere in particular. A taskbar moving or growing is not
/// that, and neither is a change of scale on the same screen: the page lays
/// itself out again and the frog keeps its place across.
#[derive(Clone, Serialize)]
struct AreaChange {
    moved: bool,
}

/// A different screen: not a taskbar moving, and not a new scale.
fn moved_screen(a: &Area, b: &Area) -> bool {
    // The taskbar takes at most a third of either side; anything that moves
    // the work area further than that is a different monitor.
    let w = (a.right - a.left).max(1);
    let h = (a.bottom - a.top).max(1);
    let far = |d: i32, span: i32| d.abs() * 3 > span;
    far(a.left - b.left, w)
        || far(a.right - b.right, w)
        || far(a.top - b.top, h)
        || far(a.bottom - b.bottom, h)
}

fn measure_area(app: &AppHandle) -> Option<Area> {
    let r = platform::work_area()?;
    // The overlay's own scale, which is the one its page lays out with, and
    // never a guess: this used to fall back to 1.0 when the question failed,
    // and one failed answer was enough to store a scale a quarter out at 125%.
    // The frog went on being drawn where it was, but every cursor position was
    // converted wrongly from then on, so the press never landed on it again.
    // A failed measurement now keeps the last good one (`None` here).
    //
    // When the primary monitor changes, the overlay still reports the old
    // monitor's scale until it has been moved onto the new one; the next tick
    // a second later measures again and the page is told a second time.
    let scale = app.get_webview_window("overlay")?.scale_factor().ok()?;
    if !(scale.is_finite() && scale >= 0.5) {
        return None;
    }
    Some(Area {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        scale,
    })
}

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
    use super::{set_region, subtract, Hit, Region};

    fn hit(l: f64, t: f64, r: f64, b: f64) -> Hit {
        Hit {
            left: l,
            top: t,
            right: r,
            bottom: b,
        }
    }

    #[test]
    fn a_region_is_added_moved_and_taken_away_by_name() {
        let mut list = Vec::new();
        set_region(&mut list, "frog", hit(0.0, 0.0, 10.0, 10.0), false);
        set_region(&mut list, "pad", hit(100.0, 100.0, 200.0, 140.0), false);
        set_region(&mut list, "frog", hit(5.0, 5.0, 15.0, 15.0), false);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].hit, hit(5.0, 5.0, 15.0, 15.0));
        set_region(&mut list, "frog", hit(5.0, 5.0, 5.0, 5.0), false);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "pad");
        // Taking away what is not there is nothing.
        set_region(&mut list, "flower", Hit::default(), false);
        assert_eq!(list.len(), 1);
    }

    #[test]
    fn the_water_round_the_leaf_is_not_the_leaf() {
        let mut list = Vec::new();
        set_region(&mut list, "pad", hit(100.0, 100.0, 200.0, 140.0), false);
        let pad = &list[0];
        assert!(pad.contains(150.0, 120.0));
        // The corner of the box is water: the click goes to the window below.
        assert!(!pad.contains(103.0, 103.0));
        let square = Region {
            square: true,
            ..pad.clone()
        };
        assert!(square.contains(103.0, 103.0));
    }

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
        use crate::platform;
        let r = platform::work_area().expect("work area");
        let area = super::Area {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
            scale: 1.0,
        };
        println!("work area (physical): {r:?}");
        println!("monitors: {:?}", platform::monitors());
        for w in platform::windows_on_screen(0) {
            let f = w.frame;
            println!(
                "seen {:>10} zoomed {} frame {},{} – {},{}  {}",
                w.id,
                w.zoomed,
                f.left,
                f.top,
                f.right,
                f.bottom,
                platform::title_of(w.id)
            );
        }
        for p in super::scan(0, &area, None, None) {
            println!(
                "{:>10}  top {:>6.0}  x {:>6.0}..{:<6.0}  {} | segs {:?}",
                p.id,
                p.top,
                p.left,
                p.right,
                platform::title_of(p.id as isize),
                p.segs
            );
        }
        println!(
            "fullscreen now: primary {} any {}",
            platform::fullscreen(0, true),
            platform::fullscreen(0, false)
        );
    }

    fn rect(left: i32, top: i32, right: i32, bottom: i32) -> crate::platform::Rect {
        crate::platform::Rect::new(left, top, right, bottom)
    }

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

    use super::Side::{Bottom, Top};

    const AREA: super::Area = super::Area {
        left: 0,
        top: 0,
        right: 1920,
        bottom: 1020,
        scale: 1.0,
    };

    #[test]
    fn a_block_is_a_ledge_clipped_to_its_window() {
        let frame = rect(200, 100, 600, 900);
        let p = super::block_plat(&block(300, 0), Top, &frame, &[], &AREA, 40).expect("a ledge");
        assert_eq!(p.id, -7);
        assert_eq!(p.top, 300.0);
        assert_eq!(p.segs, vec![[200.0, 600.0]]);
    }

    #[test]
    fn a_block_scrolled_up_under_the_toolbar_is_not_a_ledge() {
        let frame = rect(0, 100, 1000, 900);
        // The page starts 80px down the window; this block's top is 30px above that.
        assert!(super::block_plat(&block(150, 80), Top, &frame, &[], &AREA, 40).is_none());
        assert!(super::block_plat(&block(190, 80), Top, &frame, &[], &AREA, 40).is_some());
    }

    #[test]
    fn a_block_at_the_window_edge_is_the_window_edge() {
        let frame = rect(0, 100, 1000, 900);
        assert!(super::block_plat(&block(105, 0), Top, &frame, &[], &AREA, 40).is_none());
    }

    #[test]
    fn a_window_lying_across_a_block_cuts_it() {
        let frame = rect(0, 100, 1000, 900);
        let over = rect(300, 50, 500, 400);
        let p =
            super::block_plat(&block(300, 0), Top, &frame, &[over], &AREA, 40).expect("a ledge");
        assert_eq!(p.segs, vec![[100.0, 300.0], [500.0, 700.0]]);
    }

    #[test]
    fn a_block_offers_its_bottom_edge_as_a_second_ledge() {
        let frame = rect(0, 100, 1000, 900);
        let p = super::block_plat(&block(300, 0), Bottom, &frame, &[], &AREA, 40).expect("a floor");
        assert_eq!(p.top, 500.0);
        assert_eq!(p.id, -8);
        assert_eq!(super::block_of(p.id), (-7, Bottom));
        assert_eq!(super::block_of(-7), (-7, Top));
    }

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

    fn area(left: i32, top: i32, right: i32, bottom: i32, scale: f64) -> super::Area {
        super::Area {
            left,
            top,
            right,
            bottom,
            scale,
        }
    }

    #[test]
    fn a_taskbar_moving_is_not_a_new_screen() {
        let a = area(0, 0, 1920, 1032, 1.25);
        // Taskbar from the bottom to the left.
        let b = area(62, 0, 1920, 1080, 1.25);
        assert!(!super::moved_screen(&a, &b));
    }

    #[test]
    fn another_monitor_is_a_new_screen_and_a_new_scale_is_not() {
        let a = area(0, 0, 1920, 1032, 1.25);
        assert!(super::moved_screen(&a, &area(1920, 0, 4480, 1400, 1.0)));
        assert!(super::moved_screen(&a, &area(-2560, 0, 0, 1400, 1.0)));
        assert!(!super::moved_screen(&a, &area(0, 0, 1920, 1032, 1.5)));
    }
}
