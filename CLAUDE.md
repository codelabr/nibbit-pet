# Nibbit Pet — project rules

The frog from Nibbit (`D:\Development\java\mcp-2`, `frontend/src/pet/`) as a
Windows desktop pet. Tauri 2: Rust shell, Vite + TypeScript pages, three.js.
DEVELOPMENT.md has the layout and how the pet differs from the web app's.

## Hard rules

1. **The pet code is a copy, not a dependency.** `src/pet/` started as a copy
   of Nibbit's and is allowed to drift. When porting a later change across,
   port it by hand and keep this repo's differences (DEVELOPMENT.md, "How the pet
   differs"). Most of the long comments in it are the web app's and still true.
2. **The overlay must never take the focus.** It is `WS_EX_NOACTIVATE` and
   shown with `SW_SHOWNOACTIVATE` (`desktop.rs`). Do not call Tauri's `show()`,
   `set_focus()` or `set_ignore_cursor_events()` on it: tao recomputes the
   extended style from its own flags and drops the bits set by hand.
3. **Click-through is decided in Rust, every 16ms**, from the frog's grab box
   (`set_hit`) and the cursor. A click-through window gets no mouse events, so
   nothing in the page can decide it.
4. **Both windows pass the same `additionalBrowserArgs`.** One WebView2
   environment per process refuses a second window with different arguments.
   The overlay's are in `tauri.conf.json`, the settings window's in `lib.rs`.
5. **Preferences live in Rust** (`settings.rs`, a JSON file in the app config
   folder) and reach both windows as the `settings` event. No `localStorage`.
6. **Colours only in `src/shared/tokens.css`**, both themes (Nibbit's rule 13).
   The tray/app icon (`src-tauri/icons/source.svg`) is the one exception.
7. **Never move or restyle another program's window.** The web app's card
   "give" is drawn on the overlay instead (`dent.ts`) for this reason — asked
   for again and offered both ways, the drawn version was chosen.
8. **A platform id's sign says what it is.** Positive is a window's HWND, ridden
   by the watcher in `desktop.rs`; negative is a block inside the window in use,
   a hashed UI Automation runtime id, ridden by `blocks.rs`. Both go through the
   one `perch` channel, so the two riders must each ignore the other's sign.
   **Among negatives, the parity says which edge.** A block's id is odd and is
   its top edge; the even number below it is its bottom edge (`edge_id`,
   `block_of` in `desktop.rs`). The hash is 52 bits for that reason — at 53 the
   bottom edge of the largest id would fall outside what JavaScript holds
   exactly. Anything that looks a perch up in `held` or `Blocks::list` goes
   through `block_of` first, or it rides the top edge of a block it is sitting
   at the bottom of.
9. **UI Automation stays on its own thread, and reads geometry only.** A UIA
   call waits for the program on the other end; the 16ms watcher must never.
   Only the window in use is looked into, rescans happen only after input and
   are held to a tenth of the thread's time, and nothing but bounding
   rectangles and control types is requested — never names, values or text.
   **Never this app's own windows** (`desktop::ours`). With the settings window
   in front, the block scanner had UIA describe this process from a background
   thread, and inside UIA that deadlocks: the UI thread waits on a lock the
   scanner holds while the scanner waits on the UI thread. Every window froze —
   frog and leaf undraggable, the process "not responding", CPU flat. The tell
   is the UI thread's wait reason: a thread idling for messages shows
   `UserRequest`, one stuck on a lock shows `Unknown`.
10. **Twenty languages, English by default, one file each** in
    `src/shared/i18n/`. `en.ts` is the shape (`Strings` is derived from it) and
    every other file is typed against it, so a missing key is a type error, not
    a blank on screen. The tag list exists twice, on purpose: `LANGS` in
    `i18n/index.ts` and in `settings.rs`, which falls back to English for any
    tag it does not know. Add a language in both. The tags are BCP 47 and go
    onto `<html lang>`, which is what selects the right face for each script
    (`:lang()` in settings.css). Chinese and Japanese share code points and
    draw them differently, so a page with the wrong tag shows the wrong glyphs.
    Arabic sets `dir="rtl"`, and the settings page uses logical properties
    for that reason.
11. **The tray menu's words come from the pages, not from Rust.** The overlay
    sends `tray` from its strings through `set_tray_labels` at start and on
    every language change. It is the overlay and not the settings window
    because the overlay is always running. Until the words arrive the menu is
    in English.
12. **The settings window draws its own title bar.** It is undecorated
    (`decorations(false)`, `shadow(true)` keeps the Windows 11 shadow and round
    corners, not maximisable), and `capabilities/settings.json` grants it
    exactly what that bar needs: drag, minimise, close, set title. The page
    sets its own title, because the words are there. `data-tauri-drag-region`
    works only on the element that carries it, so the bar's children are
    `pointer-events: none`.

    **It is built on a thread of its own** (`open_settings`), and
    `open_settings_window` is an `async` command. Every caller is otherwise on
    the UI thread — a tray event, a synchronous command — and on Windows a
    webview window built there deadlocks against WebView2's own setup
    (tauri#4121): the gear in the menu opened nothing, and the tray's
    "Settings" then showed the window that half-made attempt had left behind,
    blank. It hid for a long time because the first run builds the window
    during setup, and after that it was only ever shown, never rebuilt, until
    somebody closed it.
13. **The settings page is drawn like the frog**: flat fills inside a 1.5px
    `--ink` outline, a hard offset in the same ink for depth (no blur), fills
    from `--pet-*`. The switch knob is the frog's eye (half-lidded when off).
    The web app's notebook rules (no shadows, 2px corners) are the web app's;
    this window is the pet's.
14. **The right-click menu is the frog's, not the window's** (`src/pet/menu.ts`).
    It opens only from a right-click on the frog's own grab box, and it is
    drawn in the frog's scene with the frog's toon ramp and outline, so what
    floats in it is the same kind of object as the animal. An item is
    `{id, label, glyph, soon?}` and is built in `overlay.ts` `menuItems()`; what
    an id does is `onMenu()` there. A new feature is a new entry, never a change
    to the drawing. Six at most, on one arc.
    - **While it is open the overlay takes the whole mouse** — the same
      `set_drag` a drag uses, so Rust needs no region for the items. A press off
      the items is therefore spent on closing it, like any popup menu, and it
      closes itself after nine still seconds so it can never sit there holding
      the desktop.
    - **Its handlers are captured on the window** and stop the event, or a press
      on an item that overlaps the frog would also pick the frog up.
    - **The frog stands still while it is open**: no idle actions, no dozing, no
      fly, no trip home. It looks at the item under the pointer.
    - **The frog sits in a soap bubble, and it is a real sphere.** Under an
      orthographic camera a sphere is a disc, so what makes it a ball is all in
      the shader (`BUBBLE_FRAGMENT`): a film that is clear where it faces you
      and gathers at the rim, a faint ink crescent on the side away from the
      light, and an ink edge measured in *pixels* in from the silhouette —
      heaviest at the lower right and lifting off to nothing at the upper left,
      because a drawn bubble is left open where the shine is. Between the film
      and the crescent is a **rainbow sheen**, the one place this app draws in
      hue: a soap film's colour *is* its thickness at a slant, so the hue runs
      in rings with the angle to the eye and wanders slowly as the film drains
      (held still under reduced motion). It is computed, not picked — there is
      no colour in it to put in a token — and it starts halfway out, because
      further in it tinted the frog's face rather than the bubble. The shine is a
      streak and a dot, as brush strokes in the
      bubble's own unit space so they ride its wobble. Its centre is above the
      frog's middle (`menuCentre`): the frog sits on the bottom of it.

      **Light carries it, not ink.** The first build drew it like the frog — a
      2.4px ink edge, the film in the belly's grey, a clear shadow crescent —
      and on a real desktop, white behind it, that read as a grey ring round a
      glass ball. A soap film is bright at its edge, never grey: the film is the
      eye-white colour at a third of the strength, the crescent is barely
      there, and the ink is a hairline (1.3px, 0.9 on the small bubbles) at half
      strength (`RIM_ALPHA`), only saying where the edge is. The rainbow and the
      shine do the rest. Judge it against white, not the paper colour: the
      paper is a token, the desktop behind is whatever the user has.

      **It is a dome, not a ball.** A whole sphere was tried and liked, and
      still asked to go: it wants to be over the frog, not round it. Below the
      sphere's middle everything — edge, film, rainbow — thins away
      (`dome` in the shader, on the unit sphere's own height, so it follows the
      wobble), the way a brush runs dry. It is still a full sphere underneath,
      which is what keeps the top half looking round; the lines still tie on
      to its surface, and the pop throws its droplets only over the dome
      (`DOME_FROM`, `DOME_SWEEP`), since there was nothing below to burst.
    - **It blows up and it pops.** Blown from a fifth of its size past full
      and settling, with a jelly wobble that dies away; the lines run out of
      its surface (an ellipse while it wobbles, `surface()`) once it is up.
      Closing pops it: the skin goes in one frame and a pooled set of droplets
      and burst lines is thrown off — pooled like the puffs, so the moment
      somebody is looking allocates nothing — and the small bubbles are reeled
      in. Reduced motion: no blow, no wobble, no pop, nothing turning.
    - **The lines are fishing line.** Dead straight, 1.1px of `--pet-stroke`
      at half strength — nylon is the thing you barely see — tied on at the
      bubble's surface (`surface()`, which follows the wobble), and every
      couple of seconds a glint in the eye-white colour runs down one from
      bubble to item.

      **The bubble's skin is not pulled where they tie on**, and that was
      tried and decided. For a few builds each line drew a neck of film up out
      of the skin, in the vertex shader; it went through grey thorns (normals
      left as the sphere's), pale knobs (a neck is all rim, edge on) and a
      polygonal outline (necks wide enough to meet) before it looked like film
      at all — and then it was asked to go: the bubble reads better round, and
      a line meeting it says "tied on" by itself. If it is ever wanted back,
      the lesson is the first of those: displace a surface and the normal has
      to be bent with it, or the shading still draws the old shape.

      This was the third drawing of these lines, after the frog's outline ink
      (near-black, so invisible on a night desktop), that ink on a light halo
      (heavy), and tapered brush strokes bowing like a whorl (liked, then
      replaced by something that says *tension*).
    - **The items are small bubbles with a thing turning inside.** One skin
      material for all six (`uDome` off: they hang in the air, there is nothing
      for them to sit on), and inside each, built from shared geometry: a
      **gear** (six deep teeth — eight fine ones blurred into a lumpy coin at
      thirty pixels — tipped so its thickness shows) turning, faster under the
      pointer; an **eye**, the frog's own, white with an ink pupil that looks
      about, blinking, and *shutting* under the pointer, because hiding is going
      to sleep; a **question mark**, a tube along the hook with the dot below,
      turning itself over and spinning under the pointer; three **beads**
      circling, for `more`. Pointing at an item wakes what is in it (`energy`),
      which is the answer a pointer wants: this one, yes.
    - **Hard-edged shapes get a welded hull** (`hullOf`). The outline pushes
      each vertex out along its normal, and an extruded gear has two normals at
      every tooth corner, so its outline split open there. The hull is a copy
      with the seams merged and the normals averaged, used only for the outline.
    - **A material copies a colour handed to its constructor.** `outlineMaterial`
      shares a `Color` through a uniform and follows theme changes; a
      `MeshBasicMaterial({ color })` does not, so the pupil's is set in
      `applyColors` like everything else.
    - **Ribbons are `DoubleSide`.** `strokeGeometry` winds its triangles
      whichever way the path turns, so a one-sided material culls whole strokes
      — the shine was missing for exactly that reason.
    - **In a corner the items close up** (34° down to 22° apart) rather than
      run off the screen: a corner has a quarter circle to fan into.

## Commands

```powershell
npm run tauri dev
npm run tauri build
npm run typecheck
cd src-tauri; cargo test; cargo clippy
```

What CI runs (`.github/workflows/ci.yml`), so it can be checked before pushing.
`dist/` has to exist before cargo compiles anything, because
`tauri::generate_context!` embeds it — hence the build first:

```powershell
npm run build
cd src-tauri; cargo fmt --check; cargo clippy --all-targets --locked -- -D warnings; cargo test --locked
npx tauri build --no-bundle
```

CI is Windows only until the `platform` layer gives the Rust side a macOS half
(plan step 10): `apply_visibility` and the watch loop still call Win32
functions that exist only under `#[cfg(windows)]`.

## Gotchas already hit

- **A "last sent" value that starts as `NaN` is never sent.** The grab box is
  pushed to Rust only when it moved more than half a pixel, and
  `Math.abs(x - NaN) > 0.5` is false for every x. So Rust never heard where
  the frog was, the overlay stayed click-through everywhere, and the frog could
  not be picked up. The window style showed it in one line: `WS_EX_TRANSPARENT`
  (0x20) still set with the cursor on the frog. Start such values at
  `Infinity`.
- **The grab box is kept in CSS pixels on the Rust side**, and the cursor is
  converted at the moment of the test. Converting the box on arrival needed
  the work area, which the watcher measures on its first tick, after the
  page has already loaded and sent the box.
- **Every way the desktop's copy of the grab box can go stale has to heal on
  its own**, because the symptom is always the same and says nothing: a frog
  that cannot be picked up. So the page resends the box once a second even when
  it has not moved, the watcher re-applies click-through every tick rather than
  only when it changes, hiding the overlay no longer clears the box, and the
  scale used to convert the cursor is the overlay window's own and is never
  guessed (`measure_area` used to fall back to 1.0, which at 125% put every
  cursor position a quarter out).
- **`style.display = ''` does not show an element the stylesheet hides.** It
  clears the inline value and hands it back to the CSS, which is exactly the
  `display: none` being overridden. The landing dent (`dent.ts`) did nothing
  for a build because of it. Set `'block'`.
- **Two things take the mouse, and Rust has to be told about both.** The
  overlay is click-through except where `Shared::hit` (the frog) or
  `Shared::pad_hit` (the lily pad) says otherwise. A new thing on the overlay
  that can be grabbed needs its own region there, or its DOM element sits under
  a window that never sends it a click.

  **Send the region again once a second, not only on change.** A reloaded page
  clears its region on the way out, and that call can land after the new page's
  first one: the leaf then stayed click-through — visible, and impossible to
  pick up — until it moved, which it could not. Same reason as re-sending the
  platform list.
- **Where the frog and its leaf overlap, a near miss belongs to the frog.**
  The frog's grab ellipse is grown by `HIT_GROW_ON_PAD` while it stands on the
  leaf. Without it a press on the frog's feet or just beside a haunch landed on
  the leaf, the leaf went off in the hand and the startled frog jumped away —
  reported as "sometimes the frog cannot be dragged", and indistinguishable
  from a lost grab box until a press log showed the press outside the frog's
  box, taken anyway, and the leaf moving.
- **A leaf in somebody's hand is not a floor.** The frog jumps clear the moment
  the leaf is lifted, and the leaf is then carried under its arc; left in the
  list it caught the frog straight back. `padPlatform` is filtered out of
  `integrate` for as long as `padHeld` is true.
- **A solid floor that can move needs a depth.** The lily pad was solid all the
  way down, which was right while it lived on the taskbar — and once it could
  be put halfway up the screen, any frog falling anywhere beneath it would have
  been pulled up onto it. `Platform.depth` limits it to the leaf's own water.
- **An event sent before the page listens is gone.** The platform list was
  emitted only when it changed, so a page that loaded after the first emit (at
  startup, or after a Vite reload) had no windows to land on until one moved,
  and a dropped frog fell straight through a window edge. The list is resent
  once a second whatever happens.
- **A landing lasts a quarter of a second, and a screenshot tool cannot see
  it.** To check anything about one, capture a burst with `BitBlt` and
  `SRCCOPY | CAPTUREBLT` (the overlay is a layered window; without CAPTUREBLT it
  is not in the copy, and .NET's `CopyFromScreen` refuses that flag
  combination), started on the mouse release.
- **A throw is the hand's speed at the moment of letting go, and a still mouse
  sends no events.** The fling used to be the last measured pointer speed
  however long ago it was measured, so dragging the frog up to a ledge, pausing,
  and letting go threw it at the speed of the drag, over the ledge and onto the
  window edge above. `onUp` fades it by the time since the last move (gone after
  150ms). Found while testing drops onto blocks, where the ledges are close
  enough together for it to matter.
- **A block is one-way, like a window edge, so a drop must be *above* it.** The
  frog hangs from the grab point; if its feet are already below the block's top
  while held, letting go drops it through to whatever is under. That is
  correct, and it makes testing a drop by cursor position misleading — zoom on
  the held frog and read where its feet are.
- **The desktop's grab box arrives late, so a moving frog's box is sent wide.**
  An IPC hop plus up to one 16ms watcher tick is 30px for a frog falling at
  1000px/s, and the press that missed was exactly that: on the frog as drawn,
  32px above the box the desktop still had. `HIT_LEAD`/`HIT_SLACK_MAX` in
  `pet.ts` widen the box sent to Rust by the frog's measured travel; the page's
  own `.pet-hit` stays exact. Found by logging every left press in the watcher
  next to the box it held, which settled in one try what screenshots never
  could.
- **When testing a drag with an automation tool, the frog moves between the
  screenshot and the press.** It hops home or fidgets on the leaf within
  seconds, so a press aimed from an old screenshot misses and looks exactly
  like this bug. Check the overlay's style and the box at the moment of the
  press, not the picture from before it.
- **A desktop automation tool may refuse to press on the frog** because its
  own hit test sees the desktop under a layered window. Check the overlay's
  ex-style (`GetWindowLongPtr(GWL_EXSTYLE)`) with the cursor on the frog rather
  than trusting that refusal.
