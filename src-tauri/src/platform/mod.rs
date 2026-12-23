//! Everything this app reads from, or does to, the operating system.
//!
//! The rest of the Rust side and every page are the same on every system; what
//! differs lives here, one file per system, behind the same set of functions
//! (architecture, section 13). `desktop.rs` keeps the 16ms loop and the
//! geometry; `care` keeps the rules; neither has a `#[cfg]` for the system.
//!
//! It is a module of free functions rather than a trait object: there is only
//! ever one system at a time, chosen at compile time, and a function the other
//! system lacks is a compile error on that system rather than a vtable slot
//! somebody forgot to fill.
//!
//! **A reading that cannot be had is `None`, not `false`.** On macOS there is no
//! way to read Focus or whether a video is playing without asking for a
//! permission this app never asks for, and "not known" must not be mistaken for
//! "no" by anything deciding whether to interrupt somebody.

/// A rectangle in physical screen pixels.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Rect {
    pub const fn new(left: i32, top: i32, right: i32, bottom: i32) -> Self {
        Self {
            left,
            top,
            right,
            bottom,
        }
    }
    pub fn width(&self) -> i32 {
        self.right - self.left
    }
    pub fn height(&self) -> i32 {
        self.bottom - self.top
    }
}

/// One window a person would call a window, as the platform list sees it.
#[derive(Clone, Copy, Debug)]
pub struct Seen {
    /// The system's handle for it: an HWND on Windows. Always positive (rule 8).
    pub id: isize,
    pub frame: Rect,
    pub zoomed: bool,
}

/// The parts of a window's title bar the frog must keep clear of when it sits
/// up there (rung 2): the minimise/maximise/close group, in physical screen
/// pixels, and whether the window is maximised.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Caption {
    /// `None` when the system cannot say: a window that draws its own title
    /// bar and has told the system nothing about it.
    pub buttons: Option<Rect>,
    pub zoomed: bool,
}

/// What the system says about interrupting somebody right now. Only Windows
/// answers this; elsewhere it is always "not known".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
pub enum Notify {
    /// Nothing special: notifications may be shown.
    Accepts,
    /// A slideshow, or "presentation settings" switched on.
    Presenting,
    /// A full-screen application or game.
    Busy,
    /// The system's own quiet hours (on Windows 11, maybe Focus: risk R2).
    QuietTime,
    /// Locked, a screensaver, another user.
    NotPresent,
}

/// What is playing, as far as the system can tell. Strongest first: one video
/// anywhere outranks a song somewhere else.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(not(windows), allow(dead_code))]
pub enum Playing {
    Video,
    /// Playing, and the player did not say what. Browsers mostly (risk R1).
    Unknown,
    Music,
    Nothing,
}

#[cfg(windows)]
mod blocks;
#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use self::windows::*;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use self::macos::*;

// Anything else builds, with every reading "not known", so the rules and their
// tests run there too; it is not a system this app is made for.
#[cfg(not(any(windows, target_os = "macos")))]
mod other;
#[cfg(not(any(windows, target_os = "macos")))]
pub use self::other::*;
