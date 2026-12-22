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

#[cfg(windows)]
mod blocks;
mod desktop;
mod settings;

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
fn apply_visibility(app: &AppHandle) {
    let shared = app.state::<Arc<Shared>>();
    let overlay = shared.overlay.load(Ordering::Relaxed);
    if overlay == 0 {
        return;
    }
    let prefs = app.state::<Prefs>();
    let s = prefs.current.lock().unwrap().clone();
    let blocked = s.hide_fullscreen && shared.fullscreen.load(Ordering::Relaxed);
    let want = s.shown && !blocked;
    if desktop::overlay_visible(overlay) != want {
        // The grab box is kept while the overlay is hidden. A hidden window
        // takes no clicks anyway, and clearing it meant a frog that came back
        // sitting still — on the ground, on a window — could not be picked up
        // until it next moved, because the page only resends a box that moved.
        desktop::show_overlay(overlay, want);
    }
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
}

impl Default for TrayLabels {
    fn default() -> Self {
        Self {
            show: "Show the frog".into(),
            home: "Call it home".into(),
            settings: "Settings…".into(),
            quit: "Quit".into(),
        }
    }
}

struct Tray(Mutex<TrayLabels>);

fn tray_menu(app: &AppHandle, s: &Settings) -> tauri::Result<Menu<tauri::Wry>> {
    let words = app
        .try_state::<Tray>()
        .map(|t| t.0.lock().unwrap().clone())
        .unwrap_or_default();
    let show = CheckMenuItem::with_id(app, "show", &words.show, true, s.shown, None::<&str>)?;
    let home = MenuItem::with_id(app, "home", &words.home, s.shown, None::<&str>)?;
    let open = MenuItem::with_id(app, "settings", &words.settings, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", &words.quit, true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    Menu::with_items(app, &[&show, &home, &open, &sep, &quit])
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
                .inner_size(560.0, 760.0)
                .min_inner_size(460.0, 520.0)
                .center()
                .additional_browser_args(BROWSER_ARGS)
                .build();
    });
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
    apply_visibility(app);
    refresh_tray(app, &next);
    let _ = app.emit("settings", &next);
    Ok(next)
}

fn log(message: &str) {
    #[cfg(debug_assertions)]
    eprintln!("[nibbit-pet] {message}");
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

/// Where the frog's grab box is, in CSS pixels relative to the overlay.
/// `w == 0` means there is nothing to grab.
#[tauri::command]
fn set_hit(shared: State<Arc<Shared>>, x: f64, y: f64, w: f64, h: f64) {
    let next = (w > 0.0 && h > 0.0).then_some(Hit {
        left: x,
        top: y,
        right: x + w,
        bottom: y + h,
    });
    *shared.hit.lock().unwrap() = next;
}

/// Where the lily pad's grab ellipse is, the same way; `w == 0` when there is
/// no pond.
#[tauri::command]
fn set_pad_hit(shared: State<Arc<Shared>>, x: f64, y: f64, w: f64, h: f64) {
    let next = (w > 0.0 && h > 0.0).then_some(Hit {
        left: x,
        top: y,
        right: x + w,
        bottom: y + h,
    });
    *shared.pad_hit.lock().unwrap() = next;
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
/// Empty when it cannot be had. See `desktop::grab`.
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
    #[cfg(windows)]
    let px =
        tauri::async_runtime::spawn_blocking(move || desktop::grab(overlay, left, top, pw, ph))
            .await
            .ok()
            .flatten();
    #[cfg(not(windows))]
    let px: Option<Vec<u8>> = None;
    let Some(px) = px else {
        return Ok(tauri::ipc::Response::new(Vec::new()));
    };
    let mut bytes = Vec::with_capacity(8 + px.len());
    bytes.extend_from_slice(&(pw as u32).to_le_bytes());
    bytes.extend_from_slice(&(ph as u32).to_le_bytes());
    bytes.extend_from_slice(&px);
    Ok(tauri::ipc::Response::new(bytes))
}

/// The tray menu's words, from the overlay page (see `TrayLabels`).
#[tauri::command]
fn set_tray_labels(app: AppHandle, labels: TrayLabels) {
    *app.state::<Tray>().0.lock().unwrap() = labels;
    let current = app.state::<Prefs>().current.lock().unwrap().clone();
    refresh_tray(&app, &current);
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
    app.exit(0);
}

// ── Run ─────────────────────────────────────────────────────────────────────

pub fn run() {
    let shared = Shared::new();

    tauri::Builder::default()
        // First: a second launch (the Start menu, autostart racing a manual
        // start) opens the settings of the one already running.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            open_settings(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(shared.clone())
        .manage(Tray(Mutex::new(TrayLabels::default())))
        .invoke_handler(tauri::generate_handler![
            set_tray_labels,
            get_settings,
            set_settings,
            set_hit,
            set_pad_hit,
            set_drag,
            set_perch,
            grab_strip,
            open_settings_window,
            preview,
            quit
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

            let dir = app.path().app_config_dir()?;
            let file = settings::path(dir);
            let mut current = settings::load(&file);
            // The registry is the truth about starting with Windows: somebody may
            // have switched it off in Task Manager since we last looked.
            current.autostart = app.autolaunch().is_enabled().unwrap_or(false);
            app.manage(Prefs {
                file,
                current: Mutex::new(current.clone()),
            });

            if let Err(e) = register_hotkey(&handle, &current.hotkey) {
                log(&format!("hotkey {}: {e}", current.hotkey));
            }

            let menu = tray_menu(&handle, &current)?;
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().cloned().expect("bundle icon"))
                .tooltip("Nibbit Pet")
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
                    "quit" => app.exit(0),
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

            #[cfg(windows)]
            {
                let overlay = app.get_webview_window("overlay").expect("overlay window");
                let raw = overlay.hwnd()?.0 as isize;
                desktop::prepare_overlay(raw);
                shared.overlay.store(raw, Ordering::Relaxed);
                desktop::watch(handle.clone(), shared.clone(), Box::new(apply_visibility));
                shared.blocks_on.store(current.blocks, Ordering::Relaxed);
                blocks::watch(handle.clone(), shared.clone());
            }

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
            let first_run = !app.state::<Prefs>().file.exists();
            if first_run {
                settings::save(&app.state::<Prefs>().file, &current);
                open_settings(&handle);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Nibbit Pet");
}
