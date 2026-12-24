//! Nibbit Pet: the frog from Nibbit, loose on the Windows desktop.
//!
//! Two windows. The **overlay** is transparent, borderless, always on top and
//! covers the primary monitor's work area; the frog lives in it and it lets
//! every click through except the ones that land on the frog. The **settings**
//! window is an ordinary window, opened from the tray.
//!
//! The Rust side owns the preferences (`settings.rs`), watches the desktop
//! (`desktop.rs`), and does the three things a web page cannot: a tray icon, a
//! global shortcut, and starting with Windows.

mod care;
mod desktop;
mod migrate;
mod platform;
mod reopen;
mod settings;
mod store;
mod update;

use care::{machine::Level, Care};
use desktop::{Hit, Shared};
use settings::Settings;
use std::path::PathBuf;
use std::sync::{atomic::Ordering, Arc, Mutex};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// Every webview in one process shares one WebView2 environment, and the
/// environment refuses a second window whose browser arguments differ from the
/// first. The overlay's are in `tauri.conf.json`; the settings window has to
/// ask for exactly the same.
const BROWSER_ARGS: &str =
    "--autoplay-policy=no-user-gesture-required --disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

struct Prefs {
    file: PathBuf,
    current: Mutex<Settings>,
}

// ── Visibility ──────────────────────────────────────────────────────────────

/// Shown when asked to be and nothing fullscreen is in the way.
/// An update is taking over (see `step_aside`): the frog stays hidden whatever
/// else asks for it, or two frogs would share the screen for up to 20 seconds.
static STEPPED_ASIDE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub(crate) fn stepped_aside() -> bool {
    STEPPED_ASIDE.load(Ordering::SeqCst)
}

/// Let go of everything a second copy of the app needs, so the updated build
/// can start while this one waits to hear it is up; or, when it did not come
/// up, take it all back.
///
/// The single-instance lock cannot be taken back once released: a build that
/// had to keep running after a failed update runs without it until the next
/// start, which only matters if somebody launches a second copy meanwhile.
pub(crate) fn step_aside(app: &AppHandle, aside: bool) {
    STEPPED_ASIDE.store(aside, Ordering::SeqCst);
    let current = app.state::<Prefs>().current.lock().unwrap().clone();
    if aside {
        // Left open, it would sit beside the new build's frog with nothing
        // behind it once this process exits.
        if let Some(w) = app.get_webview_window("settings") {
            let _ = w.close();
        }
        // On the main thread, which took the lock and made its window:
        // Windows will not destroy a window for any other thread, and a
        // mutex is released by the thread that owns it. Waited for, because
        // the new build is started the moment this returns.
        let (done, wait) = std::sync::mpsc::channel();
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            tauri_plugin_single_instance::destroy(&handle);
            let _ = done.send(());
        });
        if wait
            .recv_timeout(std::time::Duration::from_secs(3))
            .is_err()
        {
            log("update: the single-instance lock was not let go of in time");
        }
        let _ = app.global_shortcut().unregister_all();
    } else if let Err(e) = register_hotkey(app, &current.hotkey) {
        log(&format!("hotkey {}: {e}", current.hotkey));
    }
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_visible(!aside);
    }
    let inner = app.clone();
    let _ = app.run_on_main_thread(move || apply_visibility(&inner));
}

fn apply_visibility(app: &AppHandle) {
    let shared = app.state::<Arc<Shared>>();
    let overlay = shared.overlay.load(Ordering::Relaxed);
    if overlay == 0 {
        return;
    }
    let prefs = app.state::<Prefs>();
    let s = prefs.current.lock().unwrap().clone();
    let blocked = s.hide_fullscreen && shared.fullscreen.load(Ordering::Relaxed);
    let want = s.shown && !blocked && !STEPPED_ASIDE.load(Ordering::SeqCst);
    if platform::overlay_visible(overlay) != want {
        // The grab box is kept while the overlay is hidden. A hidden window
        // takes no clicks anyway, and clearing it meant a frog that came back
        // sitting still — on the ground, on a window — could not be picked up
        // until it next moved, because the page only resends a box that moved.
        platform::show_overlay(overlay, want);
    }
}

// ── Starting with the computer ──────────────────────────────────────────────

/// Whether the frog starts with the computer, settled once at each launch.
///
/// On by default (UX 11, "Luôn có mặt"): the first run switches it on. After
/// that the registry is the truth — somebody may have switched it off in Task
/// Manager since we last looked, and that is respected. While it is on, the
/// entry is written again every launch, because it holds the exe's path, and
/// a portable exe moved to another folder would otherwise be started from
/// where it used to be: i.e. not at all.
///
/// Development builds leave the registry alone unless `NIBBIT_AUTOSTART=1`:
/// otherwise every test run would register `target\debug\nibbit-pet.exe` to
/// start with the developer's own computer.
fn autostart_at_launch(app: &AppHandle, first_run: bool) -> bool {
    // The Store build: the package's startup task, enabled at install. There
    // is no path in it to keep up to date, so it is only read.
    if platform::packaged() {
        return platform::startup_task(None).unwrap_or_else(|e| {
            log(&format!("autostart (package): {e}"));
            false
        });
    }
    let launcher = app.autolaunch();
    let enabled = launcher.is_enabled().unwrap_or(false);
    #[cfg(debug_assertions)]
    if std::env::var_os("NIBBIT_AUTOSTART").is_none_or(|v| v != "1") {
        return enabled;
    }
    if first_run || enabled {
        match launcher.enable() {
            Ok(()) => return true,
            Err(e) => log(&format!("autostart: {e}")),
        }
    }
    enabled
}

// ── Tray ────────────────────────────────────────────────────────────────────

/// The tray menu's words, in the language the pages are showing.
///
/// Twenty languages of strings live in `src/shared/i18n` and nowhere else; the
/// overlay page sends these four over whenever the language changes, so the
/// menu cannot drift from the window. Until it has, the menu is in English.
#[derive(Clone, serde::Deserialize)]
struct TrayLabels {
    show: String,
    home: String,
    settings: String,
    quit: String,
    /// "Quiet for 1 hour".
    #[serde(default = "quiet_label")]
    quiet: String,
    /// "Visit the pond".
    #[serde(default = "pond_label")]
    pond: String,
    /// "Wake the frog (N min left)" for N = 1, 2, … 60, written out by the
    /// page: the count is a plural in half these languages, and the plural
    /// rules live in the page's `Intl`, not here.
    #[serde(default)]
    wake: Vec<String>,
}

fn quiet_label() -> String {
    "Quiet for 1 hour".into()
}

fn pond_label() -> String {
    "Visit the pond".into()
}

impl TrayLabels {
    /// The quiet item's words: the countdown while quiet, the offer otherwise.
    fn quiet_item(&self, left: Option<i64>) -> String {
        match left {
            None => self.quiet.clone(),
            Some(n) => {
                let i = (n.max(1) as usize).min(self.wake.len().max(1)) - 1;
                self.wake
                    .get(i)
                    .cloned()
                    .unwrap_or_else(|| format!("Wake the frog ({n} min left)"))
            }
        }
    }
}

/// How long the frog has been told to keep quiet, in minutes left.
fn quiet_left(app: &AppHandle) -> Option<i64> {
    app.try_state::<Arc<Care>>().and_then(|c| c.quiet_left())
}

impl Default for TrayLabels {
    fn default() -> Self {
        Self {
            show: "Show the frog".into(),
            home: "Call it home".into(),
            settings: "Settings…".into(),
            quit: "Quit".into(),
            quiet: quiet_label(),
            pond: pond_label(),
            wake: Vec::new(),
        }
    }
}

struct Tray(Mutex<TrayLabels>);

/// The tray's quiet item lasts this long.
const QUIET_MINUTES: i64 = 60;

/// Keeps the tray's countdown honest: once a minute while the frog is being
/// kept quiet, and once more when the hour runs out, so the item goes back to
/// offering quiet without anyone opening the menu to find out.
fn tick_tray(app: AppHandle) {
    std::thread::spawn(move || {
        let mut shown = quiet_left(&app);
        loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            let now = quiet_left(&app);
            if now != shown {
                shown = now;
                let current = app.state::<Prefs>().current.lock().unwrap().clone();
                refresh_tray(&app, &current);
            }
        }
    });
}

fn tray_menu(app: &AppHandle, s: &Settings) -> tauri::Result<Menu<tauri::Wry>> {
    let words = app
        .try_state::<Tray>()
        .map(|t| t.0.lock().unwrap().clone())
        .unwrap_or_default();
    let show = CheckMenuItem::with_id(app, "show", &words.show, true, s.shown, None::<&str>)?;
    let home = MenuItem::with_id(app, "home", &words.home, s.shown, None::<&str>)?;
    let left = quiet_left(app);
    let quiet = MenuItem::with_id(app, "quiet", words.quiet_item(left), true, None::<&str>)?;
    let pond = MenuItem::with_id(app, "pond", &words.pond, true, None::<&str>)?;
    let open = MenuItem::with_id(app, "settings", &words.settings, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", &words.quit, true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    #[cfg(debug_assertions)]
    {
        // Development builds only: see a reminder without sitting for 50 minutes.
        let due = MenuItem::with_id(app, "care-due", "Care: due now", true, None::<&str>)?;
        return Menu::with_items(
            app,
            &[&show, &home, &pond, &quiet, &open, &due, &sep, &quit],
        );
    }
    #[allow(unreachable_code)]
    Menu::with_items(app, &[&show, &home, &pond, &quiet, &open, &sep, &quit])
}

fn refresh_tray(app: &AppHandle, s: &Settings) {
    if let Some(tray) = app.tray_by_id("main") {
        if let Ok(menu) = tray_menu(app, s) {
            let _ = tray.set_menu(Some(menu));
        }
        let _ = tray.set_tooltip(Some("Nibbit Pet"));
    }
}

fn open_settings(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    // No Windows title bar: the page draws its own, in the frog's style, and
    // marks it as the drag region. `shadow` keeps the system's drop shadow and,
    // on Windows 11, its rounded corners — an undecorated window without it is
    // a flat rectangle with nothing separating it from what is behind.
    // Not maximisable: a settings form stretched across a monitor is a column
    // of controls with a field of paper beside it, and double-clicking the
    // drag region would otherwise do exactly that.
    // The title is the page's job (`setTitle`), since the words are there.
    //
    // Built on a thread of its own. Every caller of this is on the UI thread —
    // a tray event, a synchronous command — and on Windows building a webview
    // window there deadlocks against WebView2's own setup (tauri#4121): the
    // window comes up blank, or not at all. It only ever worked by accident,
    // because the first-run path builds it during setup and everything after
    // that merely showed a window that already existed; once it had been
    // closed, the next one came up empty.
    let app = app.clone();
    std::thread::spawn(move || {
        if app.get_webview_window("settings").is_some() {
            return;
        }
        let _ =
            WebviewWindowBuilder::new(&app, "settings", WebviewUrl::App("settings.html".into()))
                .title("Nibbit Pet")
                .decorations(false)
                .shadow(true)
                .maximizable(false)
                // As tall as the open tab, which only the page can measure: it
                // stays hidden until the page has said so (`settings_fit`).
                .inner_size(SETTINGS_WIDE, SETTINGS_TALL)
                .resizable(false)
                .visible(false)
                .center()
                .additional_browser_args(BROWSER_ARGS)
                .build();
        // A page that never got that far is still a window somebody asked for.
        std::thread::sleep(std::time::Duration::from_secs(3));
        if let Some(w) = app.get_webview_window("settings") {
            if !w.is_visible().unwrap_or(true) {
                let _ = w.show();
            }
        }
    });
}

/// The licences of the libraries the app is made of: a long page to read, so a
/// plain window of the system's own. The page is only text, with no links to
/// follow; `scripts/licenses.mjs` makes it.
#[tauri::command]
async fn open_licenses(app: AppHandle, title: String, dark: bool) {
    if let Some(w) = app.get_webview_window("licenses") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    // On a thread of its own, for the reason `open_settings` gives.
    std::thread::spawn(move || {
        let page = if dark {
            "licenses.html?dark"
        } else {
            "licenses.html"
        };
        let _ = WebviewWindowBuilder::new(&app, "licenses", WebviewUrl::App(page.into()))
            .title(title)
            .theme(Some(if dark {
                tauri::Theme::Dark
            } else {
                tauri::Theme::Light
            }))
            .inner_size(720.0, 640.0)
            .min_inner_size(360.0, 300.0)
            .center()
            .additional_browser_args(BROWSER_ARGS)
            .build();
    });
}

/// The settings window's width, and about the height of its tallest tab, CSS
/// px. It opens centred for that height, so going from tab to tab hardly ever
/// has to move it.
const SETTINGS_WIDE: f64 = 560.0;
const SETTINGS_TALL: f64 = 660.0;

/// The settings page has measured its open tab. The top edge stays where it
/// is, so the tabs stay under the pointer; the window goes up only if it would
/// not fit on the screen, and past the screen's own height the page scrolls.
/// `paper` is what shows for a moment where the page is not painted yet.
#[tauri::command]
fn settings_fit(window: tauri::WebviewWindow, height: f64, paper: [u8; 3]) {
    if window.label() != "settings" || !height.is_finite() {
        return;
    }
    let _ = window.set_background_color(Some(tauri::window::Color(
        paper[0], paper[1], paper[2], 255,
    )));
    let scale = window.scale_factor().unwrap_or(1.0);
    let wide = (SETTINGS_WIDE * scale).round() as u32;
    let mut tall = (height.clamp(200.0, 4000.0) * scale).ceil() as u32;
    if let (Ok(Some(monitor)), Ok(at)) = (window.current_monitor(), window.outer_position()) {
        let area = monitor.work_area();
        tall = tall.min(area.size.height);
        let lowest = area.position.y + (area.size.height - tall) as i32;
        if at.y > lowest {
            let _ = window.set_position(tauri::PhysicalPosition::new(at.x, lowest));
        }
    }
    let _ = window.set_size(tauri::PhysicalSize::new(wide, tall));
    if !window.is_visible().unwrap_or(true) {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

// ── Settings ────────────────────────────────────────────────────────────────

fn register_hotkey(app: &AppHandle, accel: &str) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if accel.trim().is_empty() {
        return Ok(());
    }
    let shortcut: Shortcut = accel.parse().map_err(|e| format!("{e}"))?;
    gs.on_shortcut(shortcut, |app, _shortcut, event| {
        if event.state() == ShortcutState::Pressed {
            let shown = app.state::<Prefs>().current.lock().unwrap().shown;
            let _ = update(app, serde_json::json!({ "shown": !shown }));
        }
    })
    .map_err(|e| format!("{e}"))
}

/// Merge a partial update, act on what changed, save, and tell both windows.
fn update(app: &AppHandle, patch: serde_json::Value) -> Result<Settings, String> {
    let prefs = app.state::<Prefs>();
    let before = prefs.current.lock().unwrap().clone();

    let mut merged = serde_json::to_value(&before).map_err(|e| e.to_string())?;
    if let (Some(into), Some(from)) = (merged.as_object_mut(), patch.as_object()) {
        for (k, v) in from {
            into.insert(k.clone(), v.clone());
        }
    }
    let mut next: Settings = serde_json::from_value::<Settings>(merged)
        .map_err(|e| e.to_string())?
        .sanitised();

    if next.autostart != before.autostart {
        if platform::packaged() {
            match platform::startup_task(Some(next.autostart)) {
                // Asked for on, but the person turned it off in Task Manager:
                // only they can turn it back on, there. The switch says so.
                Ok(on) => next.autostart = on,
                Err(e) => {
                    next.autostart = before.autostart;
                    log(&format!("autostart (package): {e}"));
                }
            }
        } else {
            let launcher = app.autolaunch();
            let result = if next.autostart {
                launcher.enable()
            } else {
                launcher.disable()
            };
            if let Err(e) = result {
                next.autostart = before.autostart;
                log(&format!("autostart: {e}"));
            }
        }
    }
    if next.hotkey != before.hotkey {
        if let Err(e) = register_hotkey(app, &next.hotkey) {
            // Keep the old one working rather than leave none at all.
            let _ = register_hotkey(app, &before.hotkey);
            return Err(e);
        }
    }

    *prefs.current.lock().unwrap() = next.clone();
    settings::save(&prefs.file, &next);
    app.state::<Arc<Shared>>()
        .blocks_on
        .store(next.blocks, Ordering::Relaxed);
    if let Some(care) = app.try_state::<Arc<Care>>() {
        care.set_settings(next.care_move, Level::parse(&next.care_level));
        care.set_hop(next.hop_invite);
        if next.lunar_new_year != before.lunar_new_year || next.lang != before.lang {
            care.set_lunar(&next.lunar_new_year, &next.lang);
        }
    }
    apply_visibility(app);
    refresh_tray(app, &next);
    let _ = app.emit("settings", &next);
    Ok(next)
}

pub(crate) fn log(message: &str) {
    #[cfg(debug_assertions)]
    eprintln!(
        "[nibbit-pet {}] {message}",
        chrono::Local::now().format("%H:%M:%S")
    );
    #[cfg(not(debug_assertions))]
    let _ = message;
}

// ── Commands ────────────────────────────────────────────────────────────────

#[tauri::command]
fn get_settings(prefs: State<Prefs>) -> Settings {
    prefs.current.lock().unwrap().clone()
}

#[tauri::command]
fn set_settings(app: AppHandle, patch: serde_json::Value) -> Result<Settings, String> {
    update(&app, patch)
}

/// Where one grabbable thing is (`frog`, `pad`, ...), in CSS pixels relative
/// to the overlay; `w == 0` takes it away. Round unless `square`.
#[tauri::command]
fn set_region(
    shared: State<Arc<Shared>>,
    name: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    square: Option<bool>,
) {
    let hit = Hit {
        left: x,
        top: y,
        right: x + w.max(0.0),
        bottom: y + h.max(0.0),
    };
    desktop::set_region(
        &mut shared.regions.lock().unwrap(),
        &name,
        hit,
        square.unwrap_or(false),
    );
}

/// While a drag is on, the whole overlay takes the mouse: the frog lags behind
/// the cursor on purpose, so the cursor leaves the grab box within a few pixels.
#[tauri::command]
fn set_drag(shared: State<Arc<Shared>>, on: bool) {
    shared.dragging.store(on, Ordering::Relaxed);
}

/// The window the frog is sitting on, as the id `platforms` gave it, or 0.
#[tauri::command]
fn set_perch(shared: State<Arc<Shared>>, id: i64) {
    shared.perch.store(id as isize, Ordering::Relaxed);
}

/// What is on screen under a strip of the overlay (CSS px), without the
/// overlay: 8 bytes of width and height (u32, little-endian), then RGBA rows.
/// Empty when it cannot be had. See `platform::grab`.
#[tauri::command]
async fn grab_strip(
    shared: State<'_, Arc<Shared>>,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
) -> Result<tauri::ipc::Response, String> {
    let overlay = shared.overlay.load(Ordering::Relaxed);
    let area = *shared.area.lock().unwrap();
    let (Some(area), true) = (area, overlay != 0) else {
        return Ok(tauri::ipc::Response::new(Vec::new()));
    };
    let left = (area.left as f64 + x * area.scale).round() as i32;
    let top = (area.top as f64 + y * area.scale).round() as i32;
    let pw = (w * area.scale).round() as i32;
    let ph = (h * area.scale).round() as i32;
    // During a call the frog is already left out of capture, and must stay so.
    let keep = shared.hidden_from_capture.load(Ordering::Relaxed);
    let px = tauri::async_runtime::spawn_blocking(move || {
        platform::grab(overlay, left, top, pw, ph, keep)
    })
    .await
    .ok()
    .flatten();
    let Some(px) = px else {
        return Ok(tauri::ipc::Response::new(Vec::new()));
    };
    let mut bytes = Vec::with_capacity(8 + px.len());
    bytes.extend_from_slice(&(pw as u32).to_le_bytes());
    bytes.extend_from_slice(&(ph as u32).to_le_bytes());
    bytes.extend_from_slice(&px);
    Ok(tauri::ipc::Response::new(bytes))
}

// ── Care ────────────────────────────────────────────────────────────────────

/// The overlay is listening: tell it where the frog should be.
#[tauri::command]
fn care_ready(
    app: AppHandle,
    care: State<Arc<Care>>,
    shared: State<Arc<Shared>>,
    updater: State<Arc<update::Updater>>,
) {
    care.overlay_ready();
    // The frog page is up and listening: an update that started this build
    // can stop waiting for it.
    updater.running();
    let snap = care.snapshot();
    // Reloaded on rung 2 or 3: it goes back up onto the window in use.
    let seat = (snap.rung >= 2).then(|| care::seat(&shared)).flatten();
    let _ = app.emit_to(
        "overlay",
        "care-snapshot",
        serde_json::json!({ "snapshot": snap, "seat": seat }),
    );
}

/// Where the reminder stands right now, for the hover caption.
#[tauri::command]
fn care_now(care: State<Arc<Care>>) -> care::machine::Snapshot {
    care.snapshot()
}

/// The frog was thrown away hard while it was reminding: later, then.
#[tauri::command]
fn care_flicked(app: AppHandle, care: State<Arc<Care>>, shared: State<Arc<Shared>>) {
    let cues = care.flicked();
    care::send(&app, &shared, &cues, &[]);
}

/// A speech bubble with this line really appeared (not merely was sent).
#[tauri::command]
fn care_said(care: State<Arc<Care>>, key: String) {
    care.said(&key);
}

/// Whether the lunar new year is kept, and what decided it.
#[tauri::command]
fn care_lunar(care: State<Arc<Care>>) -> care::Lunar {
    care.lunar()
}

/// Breaks, unprompted breaks and reminders over the last seven days.
#[tauri::command]
fn care_week(care: State<Arc<Care>>) -> care::Week {
    care.week()
}

/// What the corner pond holds: its plants, pods and this week's guest.
#[tauri::command]
fn care_corner(care: State<Arc<Care>>) -> care::garden::Corner {
    care.corner()
}

/// The tray menu's words, from the overlay page (see `TrayLabels`).
#[tauri::command]
fn set_tray_labels(app: AppHandle, labels: TrayLabels) {
    *app.state::<Tray>().0.lock().unwrap() = labels;
    let current = app.state::<Prefs>().current.lock().unwrap().clone();
    refresh_tray(&app, &current);
}

// ── The big pond ────────────────────────────────────────────────────────────

/// The big pond's window (architecture §10, "Cửa sổ ao"): made when opened and
/// destroyed when closed, because a full-screen three.js scene kept hidden
/// still holds its GPU memory. It has no frame, and stays hidden until the page
/// has drawn its first frame (`pond_shown`) — a new webview takes half a second
/// or more to paint, and the overlay plays the first half of the zoom
/// meanwhile (risk R9).
///
/// It covers exactly what the overlay covers, the primary monitor's work area,
/// and not the taskbar as the architecture first said: the pond grows out of
/// the frog's own leaf, and the leaf is placed from the window's size. A
/// window one taskbar taller would put it a taskbar lower, and the one thing
/// seen to grow would jump on the first frame.
fn open_pond(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("pond") {
        let _ = w.set_focus();
        return;
    }
    if let Some(care) = app.try_state::<Arc<Care>>() {
        care.set_pond_open(true);
    }
    let _ = app.emit_to("overlay", "pond-window", "opening");
    // On a thread of its own, for the reason `open_settings` gives.
    let app = app.clone();
    std::thread::spawn(move || {
        if app.get_webview_window("pond").is_some() {
            return;
        }
        let built = WebviewWindowBuilder::new(&app, "pond", WebviewUrl::App("pond.html".into()))
            .title("Nibbit Pet")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .visible(false)
            .additional_browser_args(BROWSER_ARGS)
            .build();
        let Ok(w) = built else {
            pond_closed(&app);
            return;
        };
        let area = *app.state::<Arc<Shared>>().area.lock().unwrap();
        if let Some(a) = area {
            let _ = w.set_position(tauri::PhysicalPosition::new(a.left, a.top));
            let _ = w.set_size(tauri::PhysicalSize::new(
                (a.right - a.left).max(1) as u32,
                (a.bottom - a.top).max(1) as u32,
            ));
        } else if let Ok(Some(m)) = w.primary_monitor() {
            let _ = w.set_position(*m.position());
            let _ = w.set_size(*m.size());
        }
        let handle = app.clone();
        w.on_window_event(move |e| {
            if let tauri::WindowEvent::Destroyed = e {
                pond_closed(&handle);
            }
        });
    });
}

fn pond_closed(app: &AppHandle) {
    if let Some(care) = app.try_state::<Arc<Care>>() {
        care.set_pond_open(false);
    }
    let _ = app.emit_to("overlay", "pond-window", "closed");
}

/// `river`: from Leaf Hop's invitation, so the pond opens at the river mouth.
#[tauri::command]
async fn pond_open(app: AppHandle, river: Option<bool>) {
    if river == Some(true) {
        if let Some(care) = app.try_state::<Arc<Care>>() {
            care.open_river();
        }
    }
    open_pond(&app);
}

// ── Leaf Hop (architecture §9): the ticket lives in Rust, the game in the pond.

#[tauri::command]
fn hop_status(care: State<Arc<Care>>) -> care::HopStatus {
    care.hop_status()
}

#[tauri::command]
fn hop_start(care: State<Arc<Care>>) -> bool {
    care.hop_start()
}

#[tauri::command]
fn hop_played(care: State<Arc<Care>>, seconds: u32) {
    care.hop_played(seconds);
}

#[tauri::command]
fn hop_round(care: State<Arc<Care>>, pads: u32) -> bool {
    care.hop_round(pads)
}

#[tauri::command]
fn skip_best(care: State<Arc<Care>>, bounces: u32) -> bool {
    care.skip_best(bounces)
}

/// The page has drawn its first frame: show it, and the overlay hides the
/// frog and its leaf in the same moment, so one thing is seen to grow.
#[tauri::command]
fn pond_shown(app: AppHandle) {
    if let Some(w) = app.get_webview_window("pond") {
        let _ = w.show();
        let _ = w.set_focus();
    }
    let _ = app.emit_to("overlay", "pond-window", "shown");
}

/// The page has played its shrink back into the corner.
#[tauri::command]
fn pond_close(app: AppHandle) {
    if let Some(w) = app.get_webview_window("pond") {
        let _ = w.destroy();
    }
}

#[tauri::command]
fn pond_snapshot(care: State<Arc<Care>>) -> care::garden::Snapshot {
    care.pond_snapshot()
}

#[tauri::command]
fn pond_history(care: State<Arc<Care>>) -> Vec<care::garden::Frame> {
    care.pond_history()
}

/// Sows the lunar new year's seed at (x, y) in the band, 0..1 each way; no
/// spot lets the frog choose.
#[tauri::command]
fn pond_plant_tet(care: State<Arc<Care>>, x: Option<f32>, y: Option<f32>) -> bool {
    care.pond_plant_tet(x.zip(y))
}

#[tauri::command]
fn pond_seen(care: State<Arc<Care>>, guests: Vec<u32>) {
    care.pond_seen(guests)
}

#[tauri::command]
fn pond_rewound(care: State<Arc<Care>>, year: i32) {
    care.pond_done(care::garden::Done::Rewound, year)
}

#[tauri::command]
fn pond_receded(care: State<Arc<Care>>, year: i32) {
    care.pond_done(care::garden::Done::Receded, year)
}

#[tauri::command]
fn pond_heron_back(care: State<Arc<Care>>, year: i32) {
    care.pond_done(care::garden::Done::HeronBack, year)
}

/// Async so it is not run on the UI thread at all; `open_settings` builds on
/// a thread of its own either way.
#[tauri::command]
async fn open_settings_window(app: AppHandle) {
    open_settings(&app);
}

/// The listen buttons: played by the frog, not by the settings page, so the
/// preview is the animal doing it and not a noise coming from a form.
#[tauri::command]
fn preview(app: AppHandle, kind: String) {
    let _ = app.emit_to("overlay", "preview", kind);
}

#[tauri::command]
fn quit(app: AppHandle) {
    quit_app(&app);
}

/// Every way out goes through here, so the care state is never left a few
/// minutes behind on disk.
fn quit_app(app: &AppHandle) {
    if let Some(care) = app.try_state::<Arc<Care>>() {
        care.save();
    }
    app.exit(0);
}

/// What the settings window shows of the app itself.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    /// The Store build: the Store updates it, so there is no switch for it.
    packaged: bool,
    /// macOS, running from the dmg or a translocated copy, where it cannot
    /// replace itself: the Applications folder by the name Finder shows, for
    /// "Move the app to {folder} to get updates."
    move_to: Option<String>,
}

#[tauri::command]
fn app_info() -> AppInfo {
    #[cfg(target_os = "macos")]
    let move_to = platform::bundle()
        .filter(|b| platform::cannot_update_here(b))
        .map(|_| platform::applications_name());
    #[cfg(not(target_os = "macos"))]
    let move_to = None;
    AppInfo {
        packaged: platform::packaged(),
        move_to,
    }
}

/// On the command line when signing in started the app, and not a person: the
/// Run key and the launch agent put it there, and so does the startup task in
/// `store/AppxManifest.xml`.
const AUTOSTART: &str = "--autostart";

/// With both the portable copy and the Store's on one computer, signing in
/// starts both. The second is nobody asking for the settings.
fn by_the_computer(args: &[String]) -> bool {
    args.iter().skip(1).any(|a| a == AUTOSTART)
}

// ── Run ─────────────────────────────────────────────────────────────────────

pub fn run() {
    // Once, for both: on macOS the macro defines a symbol, and twice is an error.
    let context = tauri::generate_context!();
    // The pond for trying things out on (`src/pond/show.ts`): one plain window,
    // no frog in the corner, no tray, and nobody's data.
    if cfg!(feature = "show") {
        tauri::Builder::default()
            .run(context)
            .expect("error while running the show");
        return;
    }
    reopen::before_start(&context.config().identifier);
    let shared = Shared::new();

    tauri::Builder::default()
        // First: a second launch from the Start menu opens the settings of the
        // one already running. One that the computer made does nothing.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !by_the_computer(&args) {
                open_settings(app);
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![AUTOSTART]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(shared.clone())
        .manage(Tray(Mutex::new(TrayLabels::default())))
        .invoke_handler(tauri::generate_handler![
            set_tray_labels,
            get_settings,
            set_settings,
            set_region,
            set_drag,
            set_perch,
            grab_strip,
            open_settings_window,
            open_licenses,
            settings_fit,
            preview,
            quit,
            care_ready,
            care_lunar,
            care_now,
            care_flicked,
            care_said,
            care_week,
            care_corner,
            pond_open,
            pond_shown,
            pond_close,
            pond_snapshot,
            pond_history,
            pond_plant_tet,
            pond_seen,
            pond_rewound,
            pond_receded,
            pond_heron_back,
            hop_status,
            hop_start,
            hop_played,
            hop_round,
            skip_best,
            app_info,
            reopen::frog_failed
        ])
        .setup(move |app| {
            // A pet, not an app you switch to: no Dock icon, no menu of its
            // own, nothing in Cmd+Tab. The menu-bar icon is the way in.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let handle = app.handle().clone();

            let dir = app.path().app_config_dir()?;
            // Development builds can be pointed at a scratch folder, so trying
            // a change never touches the data of the frog somebody actually uses.
            #[cfg(debug_assertions)]
            let dir = std::env::var_os("NIBBIT_DATA_DIR")
                .map(PathBuf::from)
                .unwrap_or(dir);
            // Before anything reads the folder: bring it up to this build's
            // format, or stop writing to it if a newer build has been here.
            let today = chrono::Local::now().date_naive();
            let data = migrate::run(&dir, env!("CARGO_PKG_VERSION"), today);
            log(&format!("data folder: {data:?}"));
            let file = settings::path(dir.clone());
            let first_run = !file.exists();
            let mut current = settings::load(&file);
            current.autostart = autostart_at_launch(&handle, first_run);
            app.manage(Prefs {
                file,
                current: Mutex::new(current.clone()),
            });

            if let Err(e) = register_hotkey(&handle, &current.hotkey) {
                log(&format!("hotkey {}: {e}", current.hotkey));
            }

            let menu = tray_menu(&handle, &current)?;
            let tray = TrayIconBuilder::with_id("main");
            // On macOS a template image: black and transparent only, which the
            // menu bar paints black or white to suit itself. The coloured app
            // icon would be the one coloured thing in a row of glyphs.
            #[cfg(target_os = "macos")]
            let tray = tray.icon_templated(tauri::image::Image::from_bytes(include_bytes!(
                "../icons/tray-template.png"
            ))?);
            #[cfg(not(target_os = "macos"))]
            let tray = tray.icon(app.default_window_icon().cloned().expect("bundle icon"));
            tray.tooltip("Nibbit Pet")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        let shown = app.state::<Prefs>().current.lock().unwrap().shown;
                        let _ = update(app, serde_json::json!({ "shown": !shown }));
                    }
                    "home" => {
                        let _ = app.emit_to("overlay", "home", ());
                    }
                    "settings" => open_settings(app),
                    "pond" => open_pond(app),
                    "quiet" => {
                        let care = app.state::<Arc<Care>>();
                        let quiet = care.quiet_left().is_some();
                        care.set_quiet_for(if quiet { None } else { Some(QUIET_MINUTES) });
                        let current = app.state::<Prefs>().current.lock().unwrap().clone();
                        refresh_tray(app, &current);
                    }
                    "care-due" => app.state::<Arc<Care>>().force_due(),
                    "quit" => quit_app(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        open_settings(tray.app_handle());
                    }
                })
                .build(app)?;

            let overlay = app.get_webview_window("overlay").expect("overlay window");
            if let Some(raw) = platform::overlay_handle(&overlay) {
                platform::prepare_overlay(raw);
                shared.overlay.store(raw, Ordering::Relaxed);
                desktop::watch(handle.clone(), shared.clone(), Box::new(apply_visibility));
                shared.blocks_on.store(current.blocks, Ordering::Relaxed);
                platform::watch_blocks(handle.clone(), shared.clone());
            }

            let care = Care::new(
                dir.clone(),
                current.care_move,
                Level::parse(&current.care_level),
            );
            care.set_lunar(&current.lunar_new_year, &current.lang);
            care.set_hop(current.hop_invite);
            app.manage(care.clone());
            app.manage(Arc::new(update::Updater::new(
                &dir,
                update::Started::parse(std::env::args()),
            )));
            care::signals::start(handle.clone(), shared.clone(), care.clone());
            care::start(handle.clone(), shared.clone(), care.clone());
            tick_tray(handle.clone());
            let asker = handle.clone();
            update::start(handle.clone(), care, move || {
                asker.state::<Prefs>().current.lock().unwrap().auto_update
            });

            // The watcher places the overlay on its first tick; showing it here
            // would flash it at its config size in the corner first.
            let later = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(250));
                let inner = later.clone();
                let _ = later.run_on_main_thread(move || apply_visibility(&inner));
            });

            // First run: open the settings once, so somebody who just installed
            // a frog is told where it lives and how to put it away.
            if first_run {
                settings::save(&app.state::<Prefs>().file, &current);
                open_settings(&handle);
            } else if reopen::Again::parse(std::env::args()).settings {
                open_settings(&handle);
            }
            Ok(())
        })
        .run(context)
        .expect("error while running Nibbit Pet");
}

#[cfg(test)]
mod tray_tests {
    use super::TrayLabels;

    #[test]
    fn the_quiet_item_offers_quiet_then_counts_down() {
        let mut words = TrayLabels::default();
        assert_eq!(words.quiet_item(None), "Quiet for 1 hour");
        // Before the page has sent its sixty countdown labels.
        assert_eq!(words.quiet_item(Some(40)), "Wake the frog (40 min left)");
        words.wake = (1..=60).map(|n| format!("wake {n}")).collect();
        assert_eq!(words.quiet_item(Some(60)), "wake 60");
        assert_eq!(words.quiet_item(Some(1)), "wake 1");
        // Out of range on either side picks the nearest label, never panics.
        assert_eq!(words.quiet_item(Some(0)), "wake 1");
        assert_eq!(words.quiet_item(Some(61)), "wake 60");
    }
}

#[cfg(test)]
mod start_tests {
    use super::{by_the_computer, AUTOSTART};

    #[test]
    fn only_a_person_is_shown_the_settings() {
        let start = |s: &str| s.split(' ').map(String::from).collect::<Vec<_>>();
        assert!(!by_the_computer(&start("nibbit-pet.exe")));
        assert!(!by_the_computer(&start(
            "nibbit-pet.exe --again 1 --settings"
        )));
        assert!(by_the_computer(&start("nibbit-pet.exe --autostart")));
        // The Store's copy is told the same way as the portable one.
        let manifest = include_str!("../../store/AppxManifest.xml");
        assert!(manifest.contains(&format!("uap10:Parameters=\"{AUTOSTART}\"")));
    }
}
