//! Any system other than Windows and macOS, which the app is not made for.
//! Everything answers "nothing" or "not known", so it still builds and the
//! rules run there (the tests are the point) while the frog has no desktop to
//! stand on.

#![allow(dead_code)]

use super::{Caption, Notify, Playing, Rect, Seen};
use crate::desktop::Shared;
use std::sync::Arc;
use tauri::{AppHandle, WebviewWindow};

pub fn input_stamp() -> u32 {
    0
}
pub fn idle_ms() -> u64 {
    0
}
pub fn cursor() -> Option<(i32, i32)> {
    None
}
pub fn window_frame(_raw: isize) -> Option<Rect> {
    None
}
pub fn caption(_raw: isize) -> Option<Caption> {
    None
}
pub fn lookable(_raw: isize) -> bool {
    false
}
pub fn ours(_raw: isize) -> bool {
    false
}
pub fn windows_on_screen(_overlay: isize) -> Vec<Seen> {
    Vec::new()
}
pub fn foreground() -> isize {
    0
}
pub fn work_area() -> Option<Rect> {
    None
}
pub fn primary_name() -> Option<String> {
    None
}
pub fn monitors() -> Vec<Rect> {
    Vec::new()
}
pub fn fullscreen(_overlay: isize, _primary_only: bool) -> bool {
    false
}
pub fn overlay_handle(_w: &WebviewWindow) -> Option<isize> {
    None
}
pub fn prepare_overlay(_raw: isize) {}
pub fn set_click_through(_raw: isize, _through: bool) {}
pub fn show_overlay(_raw: isize, _on: bool) {}
pub fn overlay_visible(_raw: isize) -> bool {
    false
}
pub fn raise_overlay(_raw: isize) {}
pub fn exclude_from_capture(_raw: isize, _on: bool) -> bool {
    false
}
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
pub fn watch_blocks(_app: AppHandle, _shared: Arc<Shared>) {}

pub fn com_init() {}
pub fn notify_state() -> Option<Notify> {
    None
}
pub fn capture_in_use() -> Option<bool> {
    None
}
pub struct Media;
impl Media {
    pub fn new() -> Option<Self> {
        None
    }
    pub fn playing(&self) -> Option<Playing> {
        None
    }
}

pub fn packaged() -> bool {
    false
}

/// Only a Windows Store package has one; `packaged()` is false here.
pub fn startup_task(_want: Option<bool>) -> Result<bool, String> {
    Err("no startup task outside a Windows package".into())
}

/// Not on this system; never set.
pub struct ReadyEvent;

impl ReadyEvent {
    pub fn create(_name: &str) -> Option<Self> {
        None
    }
    pub fn wait(&self, _ms: u32) -> bool {
        false
    }
}

pub fn signal_ready(_name: &str) -> bool {
    false
}

/// Not known here.
pub fn region() -> Option<String> {
    None
}
