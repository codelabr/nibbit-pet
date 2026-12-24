/**
 * Every guest moving, beside Appendix A's drawings (plan M2-32, 33), and every
 * one at the size it visits the corner. Dev only: /src/dev/guests.html, with
 * `?t=2.5` to hold them all at one moment.
 */
import * as THREE from 'three'
import '../shared/tokens.css'
import { readColors } from './colors'
import './rig.css'
import { Beast, guestPx, type Mood } from '../pet/beast'
import type { GuestKind } from '../pet/guestArt'
import { PET_PX } from '../pet/geometry'
import { HALO } from '../pet/paint/light'
import { createAlbum } from '../pet/paint/sprites'

const BOX = 240
const UNIT = BOX / 120 // the symbols' viewBox is -60 -60 120 120

interface Cell {
  kind: GuestKind
  label: string
  mood: Mood
  ref: string
  /** Where its feet are in the frame, units, y down. */
  at: [number, number]
  zoom?: number
  seat?: boolean
}

const CELLS: Cell[] = [
  { kind: 'dragonfly', label: 'up', mood: { up: 1 }, ref: 'cast-dragonfly', at: [12, 20] },
  { kind: 'dragonfly', label: 'sitting', mood: {}, ref: 'cast-dragonfly-perch', at: [6, 14] },
  { kind: 'butterfly', label: 'up', mood: { up: 1 }, ref: 'cast-butterfly', at: [6, 34] },
  { kind: 'butterfly', label: 'sitting', mood: {}, ref: 'cast-butterfly-perch', at: [8, 30] },
  { kind: 'butterfly', label: 'open', mood: { open: 1 }, ref: 'cast-butterfly-perch', at: [8, 30] },
  { kind: 'fish', label: 'going', mood: { go: 1 }, ref: 'cast-fish', at: [0, 12] },
  { kind: 'fish', label: 'gulp', mood: { gulp: 1 }, ref: 'cast-fish-gulp', at: [0, 4] },
  { kind: 'snail', label: 'going', mood: { go: 1 }, ref: 'cast-snail', at: [-4, 17] },
  { kind: 'snail', label: 'hiding', mood: { hide: 1 }, ref: 'cast-snail', at: [-4, 17] },
  { kind: 'firefly', label: 'day', mood: {}, ref: 'cast-firefly', at: [-2, 6], zoom: 1.7 },
  { kind: 'firefly', label: 'lit', mood: { lit: 1 }, ref: 'cast-firefly-night', at: [-2, 6], zoom: 1.7 },
  { kind: 'tadpole', label: 'going', mood: { go: 1 }, ref: 'cast-tadpole', at: [-20, 0] },
  { kind: 'turtle', label: 'on its stone', mood: {}, ref: 'cast-turtle', at: [0, 30], seat: true },
  { kind: 'turtle', label: 'hiding', mood: { hide: 1 }, ref: 'cast-turtle-hide', at: [0, 30], seat: true },
  { kind: 'kingfisher', label: 'sitting', mood: {}, ref: 'cast-kingfisher', at: [0, 28], seat: true },
  { kind: 'kingfisher', label: 'up', mood: { up: 1 }, ref: 'cast-kingfisher', at: [0, 26] },
  { kind: 'kingfisher', label: 'diving', mood: { dive: 1 }, ref: 'cast-kingfisher-dive', at: [4, 26] },
  { kind: 'heron', label: 'standing', mood: {}, ref: 'cast-heron', at: [-4, 50] },
  { kind: 'heron', label: 'other leg', mood: { swap: 1 }, ref: 'cast-heron', at: [-4, 50] },
]

const held = new URLSearchParams(location.search).get('t')
const dpr = Math.min(window.devicePixelRatio, 2)
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(dpr)
const grid = document.getElementById('grid')!

/** A scene of one guest, and the canvas it is copied to. */
interface View {
  beast: Beast
  scene: THREE.Scene
  mood: Mood
  px: number
  g: CanvasRenderingContext2D
  x: number
}
const views: View[] = []
const big = createAlbum(readColors(), { size: 1024, most: 3, fog: false })
const small = createAlbum(readColors(), { size: 512, most: 3, fog: false, halo: HALO })

function view(c: Cell, px: number, box: number, g: CanvasRenderingContext2D, x: number) {
  const beast = new Beast(c.kind, px > 1 ? big : small, px, { seat: c.seat })
  const scene = new THREE.Scene()
  beast.root.position.set(c.at[0] * px, -c.at[1] * px, 0)
  scene.add(beast.root)
  views.push({ beast, scene, mood: c.mood, px: box, g, x })
}

function draw(dt: number) {
  for (const v of views) {
    v.beast.step(dt, v.mood)
    renderer.setSize(v.px, v.px, false)
    const camera = new THREE.OrthographicCamera(-v.px / 2, v.px / 2, v.px / 2, -v.px / 2, -100, 100)
    renderer.render(v.scene, camera)
    const side = v.px * dpr
    v.g.clearRect(v.x, 0, side, side)
    v.g.drawImage(renderer.domElement, v.x, 0, side, side)
  }
}

async function main() {
  let doc: Document | null = null
  try {
    const res = await fetch('/docs/ux-design.html')
    if (res.ok) doc = new DOMParser().parseFromString(await res.text(), 'text/html')
  } catch {
    // local only
  }
  document.getElementById('note')!.textContent = doc ? '' : 'docs/ux-design.html not found: drawings left out.'
  if (doc) {
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    defs.setAttribute('width', '0')
    defs.setAttribute('height', '0')
    defs.style.position = 'absolute'
    for (const d of doc.querySelectorAll('svg defs')) defs.append(document.importNode(d, true))
    document.body.prepend(defs)
  }
  const strip = document.createElement('canvas')
  strip.width = 80 * CELLS.length * dpr
  strip.height = 80 * dpr
  strip.style.cssText = `width:${80 * CELLS.length}px;height:80px;background:var(--surface)`
  const corner = document.getElementById('corner')!
  corner.innerHTML = `<h3>at the size each visits the corner (${dpr}x)</h3>`
  corner.append(strip)
  CELLS.forEach((c, i) => {
    const sym = doc?.getElementById(c.ref)
    const el = document.createElement('section')
    el.className = 'cell'
    el.innerHTML = `<h3>${c.kind} · ${c.label} <span>${c.ref}</span></h3>
      <div class="pair"><div class="frame"><svg viewBox="-60 -60 120 120" aria-hidden="true">${sym ? sym.innerHTML : ''}</svg></div>
      <div class="frame three"><canvas width="${BOX * dpr}" height="${BOX * dpr}"></canvas></div></div>`
    grid.append(el)
    const z = c.zoom ?? 1
    view(c, UNIT * z * 0.94, BOX, el.querySelector('canvas')!.getContext('2d')!, 0)
    view(c, guestPx(c.kind, PET_PX), 80, strip.getContext('2d')!, i * 80 * dpr)
  })
  if (held !== null) {
    while (!big.ready || !small.ready) await new Promise((done) => setTimeout(done, 50))
    for (let t = 0; t < Number(held); t += 1 / 60) for (const v of views) v.beast.step(1 / 60, v.mood)
    draw(0)
    return
  }
  let last = performance.now()
  const frame = (now: number) => {
    draw(Math.min(0.05, (now - last) / 1000))
    last = now
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

const html = document.documentElement
document.getElementById('theme')!.addEventListener('click', (e) => {
  const dark = html.dataset.theme !== 'dark'
  if (dark) html.dataset.theme = 'dark'
  else delete html.dataset.theme
  ;(e.target as HTMLButtonElement).textContent = dark ? 'Paper' : 'Night'
  big.setColors(readColors())
  small.setColors(readColors())
  draw(0)
})
document.getElementById('overlay')!.addEventListener('click', () => grid.classList.toggle('overlaid'))
void main()
