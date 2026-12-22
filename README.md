# Nibbit Pet

The frog from [Nibbit](../../java/mcp-2) — the English-by-stories app — let loose
on the Windows desktop. It sits on the top edges of your windows, hops from one
to another, rides a window when you drag it, falls off when you close or
minimise it, and goes home to a lily pad above the taskbar, in the
bottom-right corner.

Built with [Tauri 2](https://tauri.app): a Rust shell around the same
TypeScript + three.js pet the web app draws, in a transparent, always-on-top,
click-through window over the primary monitor.

## What it does

- **Drag it** to pick it up and throw it. **Click** it to poke it.
  **Right-click** it for its menu: a soap-bubble dome is blown over the frog,
  and six small bubbles fan out round it on taut fishing line. In each small bubble
  something turns: a gear opens the settings, a sleepy eye hides the frog, and
  four question marks are placeholders for features to come (pressed, they
  shake their heads). A press anywhere else, a second right-click, or nine
  still seconds pops the bubble and closes it.
- **Windows are platforms.** The top edge of every visible window is a ledge,
  minus whatever other windows are lying across it. Maximised windows and
  anything pressed against the top of the screen have no ledge.
- **So are the big blocks inside the window in use** — a toolbar, a web page, a
  card, a picture, a text area — found through UI Automation (`blocks.rs`), the
  way a screen reader finds them. Only where they are and what kind they are is
  read, never their text. Smaller than 120×40 CSS px is skipped, and so are
  buttons, links and list items. Switch to another window and its blocks are
  dropped at once: a frog sitting on one falls. A block it sits on is followed
  every 33ms, so scrolling the page carries the frog; a scroll never throws it.
  A block offers **both** its edges: the top, stood on from outside, and the
  bottom, stood on from inside — feet on the bottom border, body in the box.
  Both are one-way like every ledge, so a bottom edge is reached by dropping
  the frog into the box or by a hop that comes down into it. A line two blocks
  share (a page and its pane, one card's bottom and the next card's top) is
  offered once, and a bottom edge below the visible page, or too close under
  the toolbar for the frog to fit, is not offered.
  It can be switched off in the settings.
- **It rides.** Move the window it is sitting on and it comes along; fling the
  window hard and it loses its grip. Minimise, close, or cover the spot and it
  falls to whatever is underneath.
- **It gets out of the way.** With *hide while an app is fullscreen* on (the
  default), it ducks out for films, games, slideshows and screen shares.
- **Tray icon**: show/hide, call it home, settings, quit. Left-click opens the
  settings.
- **Settings**: show, size (three steps), the pond, sitting on blocks, sound (off by default) with
  listen buttons, how often it farts and how often a fly comes by, a global
  show/hide shortcut (default `Ctrl+Alt+F`), start with Windows, Paper/Night
  colours or follow Windows, and the language: twenty of them, English by
  default. The window has its own title bar and controls, drawn the way the
  frog and its leaf are.

## Requirements

- Windows 10 or 11 with the WebView2 runtime (preinstalled on Windows 11).
- To build: Node 20+, Rust (stable, MSVC), and Visual Studio Build Tools with
  the *Desktop development with C++* workload.

```powershell
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

## Run and build

```powershell
npm install
npm run tauri dev      # development, with the Vite dev server on port 1420
npm run tauri build    # installer in src-tauri/target/release/bundle/nsis/
```

Rust unit tests (the edge-covering arithmetic):

```powershell
cd src-tauri; cargo test
```

## Layout

| Path | What |
|---|---|
| `src/pet/` | The pet, copied from Nibbit's `frontend/src/pet/` and adapted (see below) |
| `src/overlay.ts` | The overlay page: builds the pet, wires desktop events in and commands out, and says what the right-click menu offers |
| `src/pet/menu.ts` | The right-click menu: the bubble, its lines and small bubbles, the things in them, and the pop, drawn in the frog's scene |
| `src/settings.ts` | The settings window |
| `src/shared/` | Preferences over IPC, the two colour palettes, the interface strings |
| `src-tauri/src/desktop.rs` | Win32: window enumeration, click-through, cursor, fullscreen |
| `src-tauri/src/blocks.rs` | UI Automation: the blocks inside the window in use, and riding one |
| `src-tauri/src/settings.rs` | The preferences file |
| `src-tauri/src/lib.rs` | Commands, tray, global shortcut, autostart, visibility |

## How the pet differs from the web app's

- `platforms.ts` no longer reads the DOM. The Rust side sends the windows'
  top edges as `platforms` events (10 a second) and the ridden window's
  rectangle as `perch` events (every 16ms while perched).
- A perch is held as an offset from the **window's** left edge, not from the
  stretch of edge it landed on — another window sliding across the edge changes
  the stretch and not the corner.
- The card "give" on landing is *drawn* rather than done (`dent.ts`): it wrote
  a transform to the card, and here the card is somebody else's window or a
  block in somebody else's page. A short stretch of the edge under the frog
  is copied (without the overlay in it) and redrawn bent under the canvas,
  bowing down under the frog, rebounding and settling in under a second, and
  the frog sinks with it. The window itself does not move.
- The size is a setting (`geometry.ts`), and the ground sits 4px above the
  taskbar instead of 16px above the window's edge; the lily pad was raised by
  the same 12px.
- The lily pad starts in the bottom-**right** corner, above the clock
  (`PAD_INSET` from the right edge in `pad.ts`), because that is the corner of
  a desktop that windows cover least. On the web it is bottom-left, beside the
  sidebar.
- **And it can be moved.** Drag the leaf (anywhere on it but the frog) and put
  it down anywhere, at any height; its water goes with it, a frog sitting on
  it is carried along, and the spot is kept in the overlay's `localStorage`
  (`nib-pet-pad`) rather than in the settings, because it is where the frog
  lives and not a preference. Everything that sends the frog home asks the leaf
  where it is, so the frog finds the new spot by itself. It is kept on screen
  and low enough for a hop home to fit under the top of the screen. Lifted off
  the taskbar, the leaf catches a frog only from within its own water's depth
  below it (`Platform.depth`): under a raised leaf is desktop, not pond.
- **And the frog notices.** Pick the leaf up with the frog on it and it does
  not let itself be carried: the eyes go round, sometimes a croak, and it jumps
  clear — onto a window in reach if there is one, otherwise towards the side
  with more room. While the leaf is in your hand it is not somewhere to land,
  and the frog watches it go (the leaf outranks the pointer, a fly outranks
  both). Put down, it takes a second or two to look, then hops over to the new
  spot; if it is still in the air from jumping clear, it goes when it lands.
  Grabbing the frog cancels the trip.
- The pointer comes from the desktop: the overlay is click-through, so it only
  hears the mouse while the mouse is over the frog. `desktop.rs` polls the
  cursor and the last-input time and sends them in, which is what keeps the
  frog watching your pointer and keeps it from dozing while you type.
