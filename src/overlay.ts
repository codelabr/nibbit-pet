import './overlay.css'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { PET_SIZES } from './pet/geometry'
import type { PetColors } from './pet/model'
import type { Corner } from './pet/corner'
import { createPet, type PetHandle } from './pet/pet'
import { createWorld, type Edge, type Plat } from './pet/platforms'
import { createBubble } from './care/bubble'
import { startCare } from './care/cues'
import { createLabel } from './care/label'
import { linesFor } from './care/lines'
import { format } from './care/text'
import { isRtl, stringsFor } from './shared/i18n'
import { getPrefs, onPrefs, onSystemTheme, resolveTheme, type Prefs } from './shared/prefs'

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
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const petPx = () => PET_SIZES[prefs?.size ?? 'normal']

// Before the bubble in the page, so what the frog says is on top of it.
const label = createLabel(calm)
const bubble = createBubble({
  anchor: () => pet?.headTop() ?? null,
  petPx,
  calm,
  onBeat: (pitch) => pet?.talk(pitch),
})
const care = startCare({ pet: () => pet, bubble, label, petPx, rtl: isRtl })

/**
 * The corner pond, as Rust last told it. Asked for when the frog is built and
 * again once a break's steps have been acted out, so the captions carry what
 * `pond.json` says rather than what the overlay guessed.
 */
let corner: Corner | null = null
let cornerAgain = 0
let festive = { blossom: false, envelope: false }
async function refreshCorner() {
  try {
    corner = await invoke<Corner>('care_corner')
    pet?.setCorner(corner)
  } catch (cause) {
    console.warn('[pond] corner:', cause)
  }
}

/** Rust's naive local wall time for "now", the way a step's time is written. */
function wallNow(): string {
  const d = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

care.onPond((news) => {
  if (news.kind === 'festive') {
    // Kept, because a pet built after this (the theme, the size) has to be told again.
    festive = { blossom: news.blossom, envelope: news.envelope }
    pet?.setFestive(festive)
    return
  }
  if (news.kind !== 'reward') return
  pet?.playSteps(news.part.steps, wallNow(), news.unprompted, news.part.guest)
  // Long enough for the frog to get round every plant; the corner refuses a
  // new picture while it is still acting the old one out, so this only
  // corrects the captions.
  window.clearTimeout(cornerAgain)
  cornerAgain = window.setTimeout(() => void refreshCorner(), 14_000)
})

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
    void invoke('set_region', { name: 'frog', x, y, w, h })
  },
  onDrag: (on: boolean) => {
    void invoke('set_drag', { on })
  },
  onPerch: (id: number | null) => {
    void invoke('set_perch', { id: id ?? 0 })
  },
  onPadHit: (x: number, y: number, w: number, h: number) => {
    void invoke('set_region', { name: 'pad', x, y, w, h })
  },
  onFlick: (speed: number) => care.flick(speed),
  onHover: (on: boolean) => care.hover(on),
  onPoke: () => care.poke(),
  onRegion: (name: string, x: number, y: number, w: number, h: number) => {
    void invoke('set_region', { name, x, y, w, h })
  },
  onCaption: (item: import('./pet/garden').Caption | { kind: 'guest' } | null, at?: () => import('./pet/garden').Box | null) => {
    if (item?.kind === 'guest') care.caption(corner?.guest ? { kind: 'guest', guest: corner.guest } : null, at)
    else care.caption(item, at)
  },
  onPadDouble: () => {
    void invoke('pond_open').catch(() => {})
  },
  onHarvest: (seeds: number) => care.harvest(seeds),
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
      calm,
    })
  } catch (cause) {
    // No WebGL. A frog that cannot be drawn should at least not leave an
    // invisible patch of desktop taking clicks. Rust may open the app again:
    // it is mostly an antivirus, the first time it sees the exe (`reopen.rs`).
    console.warn('[pet] could not start:', cause)
    host.onHit(0, 0, 0, 0)
    void invoke('frog_failed')
  }
  care.reapply()
  void refreshCorner()
  pet?.setFestive(festive)
}

/**
 * The tray menu's four words. The overlay sends them and not the settings
 * window, because the overlay is the page that is always running: the menu is
 * there from the first second, settings window or not.
 */
function labelTray(lang: string) {
  void (async () => {
    const lines = await linesFor(lang)
    const say = (key: string, params: Record<string, number> = {}) =>
      format(lines[key]?.[0] ?? key, params, lang)
    // The countdown, written out for every minute it can show: the plural is
    // the page's to get right (Intl), so Rust only has to pick one.
    const wake = Array.from({ length: 60 }, (_, i) => say('tray.wake', { minutes: i + 1 }))
    void invoke('set_tray_labels', {
      labels: { ...stringsFor(lang).tray, quiet: say('tray.quiet'), pond: say('tray.pond'), wake },
    })
  })()
}

/** Push what changed through the handle; rebuild only for the frog's size. */
function apply(next: Prefs) {
  const was = prefs
  prefs = next
  if (!was || was.lang !== next.lang) {
    care.setLang(next.lang)
    labelTray(next.lang)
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
    // Sent when the work area changes. `moved` is another screen or another
    // scale (the primary monitor changed); a taskbar moving is not.
    listen<{ moved: boolean }>('area', (e) => {
      if (e.payload?.moved) pet?.reseat()
    }),
    listen<string>('preview', (e) => {
      if (e.payload === 'croak') pet?.croak()
      else if (e.payload === 'laugh') pet?.laugh()
      else if (e.payload === 'home') pet?.goHome()
    }),
    // The big pond (architecture §10). Opening, the frog heads home, since the
    // pond grows out of its leaf; once the pond has drawn its first frame and
    // been shown, the desktop frog and leaf go, so exactly one of each is on
    // screen; closed, they are back.
    listen<string>('pond-window', (e) => {
      if (e.payload === 'opening') pet?.goHome()
      const hidden = e.payload === 'shown'
      document.body.classList.toggle('is-pond-open', hidden)
    }),
    onPrefs(apply),
  ])
  onSystemTheme(applyTheme)
  apply(await getPrefs())
}

void start()

// The overlay never wants the browser's own context menu. A right-click on the
// frog does nothing at all: everything the frog offers lives in the tray.
window.addEventListener('contextmenu', (event) => event.preventDefault())
