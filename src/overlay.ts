import './overlay.css'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { PET_SIZES } from './pet/geometry'
import type { PetColors } from './pet/model'
import type { MenuItem } from './pet/menu'
import { createPet, type PetHandle } from './pet/pet'
import { createWorld, type Edge, type Plat } from './pet/platforms'
import { stringsFor } from './shared/i18n'
import { getPrefs, onPrefs, onSystemTheme, resolveTheme, setPrefs, type Prefs } from './shared/prefs'

/**
 * The overlay: the frog's whole world, the size of the work area.
 *
 * This is `FrogPet.tsx` from the web app without React — there is nothing else
 * on this page to render — plus the wiring to the desktop: platforms and the
 * cursor come in as events from `desktop.rs`, and the grab box, a drag and the
 * window being ridden go back out as commands.
 */

const canvas = document.querySelector<HTMLCanvasElement>('.pet-canvas')!
const hit = document.querySelector<HTMLDivElement>('.pet-hit')!

const world = createWorld()
let pet: PetHandle | null = null
let prefs: Prefs | null = null

/**
 * The frog's greys are tokens, read from the stylesheet (rule 13).
 *
 * Every one falls back to a token, because `THREE.Color.setStyle('')` leaves
 * the colour **white**, and a white frog is no frog at all.
 */
function readColors(): PetColors {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string, fallback: string) =>
    style.getPropertyValue(name).trim() || style.getPropertyValue(fallback).trim() || '#808080'
  return {
    skin: token('--pet-skin', '--text-2'),
    belly: token('--pet-belly', '--text-3'),
    line: token('--pet-line', '--text'),
    eye: token('--pet-eye', '--bg'),
    pupil: token('--pet-pupil', '--text'),
    spot: token('--pet-spot', '--text-3'),
    puff: token('--pet-puff', '--text-3'),
    shadow: token('--pet-shadow', '--text'),
    pad: token('--pet-pad', '--text-3'),
    padVein: token('--pet-pad-vein', '--text-2'),
    water: token('--pet-water', '--text-3'),
    stroke: token('--pet-stroke', '--text'),
  }
}

/**
 * The attribute goes on the document *before* anything reads the tokens — the
 * web app's gotcha about a parent effect running after a child's, which left
 * the frog one theme behind for ever.
 */
function applyTheme() {
  if (!prefs) return
  document.documentElement.dataset.theme = resolveTheme(prefs.theme)
  pet?.setColors(readColors())
}

const host = {
  onHit: (x: number, y: number, w: number, h: number) => {
    void invoke('set_hit', { x, y, w, h })
  },
  onDrag: (on: boolean) => {
    void invoke('set_drag', { on })
  },
  onPerch: (id: number | null) => {
    void invoke('set_perch', { id: id ?? 0 })
  },
  onPadHit: (x: number, y: number, w: number, h: number) => {
    void invoke('set_pad_hit', { x, y, w, h })
  },
  onMenu: (id: string) => onMenu(id),
  // Width and height (u32 LE), then RGBA rows; empty when it could not be had.
  grab: async (x: number, y: number, w: number, h: number) => {
    const buf = await invoke<ArrayBuffer>('grab_strip', { x, y, w, h })
    if (!buf || buf.byteLength < 8) return null
    const head = new DataView(buf, 0, 8)
    const pw = head.getUint32(0, true)
    const ph = head.getUint32(4, true)
    if (buf.byteLength !== 8 + pw * ph * 4) return null
    const px = new ImageData(new Uint8ClampedArray(buf, 8), pw, ph)
    return createImageBitmap(px)
  },
}

function build() {
  if (!prefs) return
  pet?.dispose()
  pet = null
  try {
    pet = createPet({
      canvas,
      hit,
      colors: readColors(),
      sound: prefs.sound,
      fart: prefs.fart,
      fly: prefs.fly,
      size: PET_SIZES[prefs.size],
      pond: prefs.pond,
      world,
      host,
      calm: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    })
  } catch (cause) {
    // No WebGL. A frog that cannot be drawn should at least not leave an
    // invisible patch of desktop taking clicks.
    console.warn('[pet] could not start:', cause)
    host.onHit(0, 0, 0, 0)
  }
  pet?.setMenu(menuItems(prefs.lang))
}

/**
 * What the right-click menu offers, in the reader's language.
 *
 * An item is an id and a drawing; what the id does is `onMenu` below. Four of
 * the six are placeholders for features still to be thought of: they are on
 * the fan so that its shape is the shape it will have, and pressed they shake
 * their heads. Replacing one is changing its entry here.
 */
function menuItems(lang: string): MenuItem[] {
  const t = stringsFor(lang).menu
  const soon = (n: number): MenuItem => ({ id: `soon-${n}`, label: t.soon, glyph: 'soon', soon: true })
  return [
    { id: 'settings', label: t.settings, glyph: 'gear' },
    soon(1),
    soon(2),
    soon(3),
    soon(4),
    { id: 'hide', label: t.hide, glyph: 'eye-off' },
  ]
}

function onMenu(id: string) {
  if (id === 'settings') void invoke('open_settings_window')
  else if (id === 'hide') void setPrefs({ shown: false })
}

/**
 * The tray menu's four words. The overlay sends them and not the settings
 * window, because the overlay is the page that is always running: the menu is
 * there from the first second, settings window or not.
 */
function labelTray(lang: string) {
  void invoke('set_tray_labels', { labels: stringsFor(lang).tray })
}

/** Push what changed through the handle; rebuild only for the frog's size. */
function apply(next: Prefs) {
  const was = prefs
  prefs = next
  if (!was || was.lang !== next.lang) {
    labelTray(next.lang)
    pet?.setMenu(menuItems(next.lang))
  }
  if (!was || was.size !== next.size) {
    document.documentElement.dataset.theme = resolveTheme(next.theme)
    build()
    return
  }
  if (was.theme !== next.theme) applyTheme()
  if (was.sound !== next.sound) pet?.setSound(next.sound)
  if (was.fart !== next.fart || was.fly !== next.fly) pet?.setHabits(next.fart, next.fly)
  if (was.pond !== next.pond) pet?.setPond(next.pond)
}

async function start() {
  await Promise.all([
    listen<Plat[]>('platforms', (e) => world.setPlats(e.payload)),
    listen<Edge | null>('perch', (e) => world.setEdge(e.payload)),
    listen<{ x: number; y: number }>('cursor', (e) => pet?.stir(e.payload.x, e.payload.y)),
    listen('stir', () => pet?.stir()),
    listen('home', () => pet?.goHome()),
    listen<string>('preview', (e) => {
      if (e.payload === 'croak') pet?.croak()
      else if (e.payload === 'laugh') pet?.laugh()
      else if (e.payload === 'home') pet?.goHome()
    }),
    onPrefs(apply),
  ])
  onSystemTheme(applyTheme)
  apply(await getPrefs())
}

void start()

// The overlay never wants the browser's own context menu. A right-click on the
// frog opens the frog's menu (pet.ts); anywhere else it is not this page's.
window.addEventListener('contextmenu', (event) => event.preventDefault())
