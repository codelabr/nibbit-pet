# Nibbit Pet

A frog that lives on your desktop and rewards you for looking after yourself:
a break from the screen, a stretch, a glass of water. It never nags. It waits
for a natural gap, and it is pleased when you take one on your own.

The frog from [Nibbit](../../java/mcp-2) — the English-by-stories app — let loose
on the Windows desktop. It sits on the top edges of your windows, hops from one
to another, rides a window when you drag it, falls off when you close or
minimise it, and goes home to a lily pad above the taskbar, in the
bottom-right corner.

Built with [Tauri 2](https://tauri.app): a Rust shell around the same
TypeScript + three.js pet the web app draws, in a transparent, always-on-top,
click-through window over the primary monitor.

## What it does

- **Drag it** to pick it up and throw it. **Click** it to poke it. There is no
  right-click menu: everything else is in the tray.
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
- **It looks after you.** After a long stretch at the screen it waits for a
  gap — not mid-sentence, not in a call, not in a film — and lets you know it
  is time for a break, with a stretch and a few words. Come back from a break
  and it is pleased with you; take one before it asks and it is more pleased.
  Nothing is ever taken away for a break you skipped.
- **Tray icon**: show/hide, call it home, quiet for an hour (the item counts
  down), settings, quit. Left-click opens the settings.
- **Settings**: show, size (three steps), the pond, sitting on blocks, sound (off by default) with
  listen buttons, how often it passes gas and how often a fly comes by, a global
  show/hide shortcut (default `Ctrl+Alt+F`), start with Windows, Paper/Night
  colours or follow Windows, and the language: twenty of them, English by
  default. The window has its own title bar and controls, drawn the way the
  frog and its leaf are.

## Download and first open

Each release on the [Releases](https://github.com/codelabr/nibbit-pet/releases)
page has a portable **NibbitPet-&lt;version&gt;-windows-x64.exe**. There is nothing
to install: put it in a folder of your own and run it. It starts with Windows
from then on (the settings turn that off), and moving the file is fine — the
next start fixes the Run entry.

The exe is not code-signed yet, so the first time Windows may show
*"Windows protected your PC"*. Click **More info**, then **Run anyway**. That is
asked once per file.

It keeps itself up to date: once a day it reads `updates/latest.json` in this
repository, fetches a newer build beside the exe, checks its signature, and
swaps it in while you are away from the computer. If the new build does not
come up within 20 seconds, the old one stays and that version is never tried
again. The settings turn updating off, and then it makes no network requests
at all.

Data lives in `%APPDATA%\net.nibbit.pet`.

### macOS

The release also has **NibbitPet-&lt;version&gt;-macos.dmg**: open it and drag
the app into Applications. One app runs on Apple Silicon and Intel, macOS 12
or newer, and it lives in the menu bar rather than the Dock.

It is not notarised (no Apple Developer account), so the first open is
refused with *"Apple could not verify…"*. Click **Done**, then
**System Settings › Privacy & Security › Open Anyway**. That is asked once.

It updates itself like the Windows build, replacing the whole `.app` while you
are away, but only from Applications: run from the dmg, or from a copy macOS
moved aside because it was opened where it was downloaded, it cannot write
beside itself, and the settings say to move it. It asks for no permission at
all, so a few things the Windows build reads are simply not known on a Mac:
Focus, whether a video is playing, the microphone and camera, and the blocks
inside a window (the frog sits on window edges only).

Data lives in `~/Library/Application Support/net.nibbit.pet`.

### Microsoft Store

`NibbitPet-<version>-x64.msix` in each release is the same exe packaged for
the Store (`store/AppxManifest.xml`, `scripts/msix.ps1`). Inside the package
the app does not update itself (the Store does) and starts with Windows
through the package's startup task instead of the Run key. The Store refuses
a version that begins with 0, so releases start at 1.0.0.

## Privacy

What the frog knows stays on your computer: see [PRIVACY.md](PRIVACY.md). The
Store listing links to that page, so it has to stay true, and stay there.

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
npx tauri build --no-bundle   # the portable exe: src-tauri/target/release/nibbit-pet.exe
```

Tests:

```powershell
npm test
cd src-tauri; cargo test
```

## Releasing

1. Bump `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and
   `package.json`.
2. Tag and push: `git tag v0.2.0`, `git push origin v0.2.0`.
   `.github/workflows/release.yml` builds, signs and makes a **draft** release
   with the exe, the dmg, the msix, the two update files with their `.sig`s,
   and a `latest.json` naming Windows and both kinds of Mac.
3. Try the draft's files, then publish the release.
4. Commit that `latest.json` as `updates/latest.json` on `main`. Only this step
   reaches running copies; reverting it pulls a release back. The app never
   goes down a version, so a fix ships as a higher one.

The update key: the public half is `plugins.updater.pubkey` in
`tauri.conf.json`; the private half exists only in the repository secret
`TAURI_SIGNING_PRIVATE_KEY` (plus its password) and in offline backups. It is
never committed (`*.key` is ignored). Lose it and running copies can no longer
be updated.

## Layout

| Path | What |
|---|---|
| `src/pet/` | The pet, copied from Nibbit's `frontend/src/pet/` and adapted (see below) |
| `src/overlay.ts` | The overlay page: builds the pet, wires desktop events in and commands out |
| `src/settings.ts` | The settings window |
| `src/shared/` | Preferences over IPC, the two colour palettes, the interface strings |
| `src-tauri/src/desktop.rs` | Win32: window enumeration, click-through, cursor, fullscreen |
| `src/care/` | What the frog says and does about breaks, and the lines in twenty languages |
| `src-tauri/src/care/` | When to remind: presence, quiet signals (calls, films, focus), the day's count |
| `src-tauri/src/platform/` | Per-system code: UI Automation blocks, packaging, the update handshake |
| `src-tauri/src/update.rs` | Updating itself |
| `src-tauri/src/migrate.rs` | The data folder's format, and moving it forward |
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
