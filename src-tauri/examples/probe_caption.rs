//! Plan M1-28 / risk R6: where does each window say its caption buttons are?
//!
//! Rung 2 sits 140px left of the ─ ▢ ✕ group, and on a maximised window it
//! sits on the bottom of the title bar — both read from
//! `DWMWA_CAPTION_BUTTON_BOUNDS`. Apps that draw their own title bar (Chrome,
//! Edge, VS Code, Office, Explorer on Windows 11) may answer with the system's
//! idea of the buttons rather than their own. This prints, for every visible
//! top-level window: its class, whether it is maximised, its visible frame, and
//! the button rectangle in screen pixels — so the two can be compared against a
//! screenshot.
//!
//!     cargo run --example probe_caption

#[cfg(windows)]
fn main() {
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CAPTION_BUTTON_BOUNDS, DWMWA_CLOAKED,
        DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    const ZERO: RECT = RECT {
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
    };

    unsafe extern "system" fn each(h: HWND, out: LPARAM) -> i32 {
        let list = &mut *(out as *mut Vec<HWND>);
        list.push(h);
        1
    }

    // Per-monitor aware, as the app is: otherwise GetWindowRect answers in
    // scaled pixels while DWM answers in real ones, and the two do not add up.
    #[link(name = "user32")]
    extern "system" {
        fn SetProcessDpiAwarenessContext(context: isize) -> i32;
    }
    // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
    unsafe { SetProcessDpiAwarenessContext(-4) };
    let mut list: Vec<HWND> = Vec::new();
    unsafe { EnumWindows(Some(each), &mut list as *mut _ as LPARAM) };
    let fg = unsafe { GetForegroundWindow() };
    for h in list {
        unsafe {
            if IsWindowVisible(h) == 0 || IsIconic(h) != 0 {
                continue;
            }
            let mut cloaked = 0u32;
            DwmGetWindowAttribute(h, DWMWA_CLOAKED as _, &mut cloaked as *mut _ as *mut _, 4);
            if cloaked != 0 {
                continue;
            }
            let mut title = [0u16; 120];
            let n = GetWindowTextW(h, title.as_mut_ptr(), 120);
            if n == 0 {
                continue;
            }
            let mut class = [0u16; 80];
            let c = GetClassNameW(h, class.as_mut_ptr(), 80);
            let mut outer = ZERO;
            GetWindowRect(h, &mut outer);
            let mut frame = ZERO;
            DwmGetWindowAttribute(
                h,
                DWMWA_EXTENDED_FRAME_BOUNDS as _,
                &mut frame as *mut _ as *mut _,
                16,
            );
            let mut b = ZERO;
            let ok = DwmGetWindowAttribute(
                h,
                DWMWA_CAPTION_BUTTON_BOUNDS as _,
                &mut b as *mut _ as *mut _,
                16,
            ) == 0;
            let buttons = if ok && b.right > b.left {
                format!(
                    "buttons {},{} – {},{} ({}x{})",
                    outer.left + b.left,
                    outer.top + b.top,
                    outer.left + b.right,
                    outer.top + b.bottom,
                    b.right - b.left,
                    b.bottom - b.top
                )
            } else {
                "buttons: none".to_string()
            };
            println!(
                "{} {:<26} zoomed {} frame {},{} – {},{}  {}  | {}",
                if h == fg { "*" } else { " " },
                String::from_utf16_lossy(&class[..c as usize]),
                IsZoomed(h) != 0,
                frame.left,
                frame.top,
                frame.right,
                frame.bottom,
                buttons,
                String::from_utf16_lossy(&title[..n as usize])
                    .chars()
                    .take(40)
                    .collect::<String>(),
            );
        }
    }
}

#[cfg(not(windows))]
fn main() {
    println!("Windows only.");
}
