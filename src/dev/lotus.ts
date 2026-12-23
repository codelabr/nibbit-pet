/**
 * The lotus beside the drawings it has to match (plan M2-07). Dev only: served
 * by `npm run dev` at /src/dev/lotus.html and never part of a build.
 *
 * Each cell: Appendix A's drawing on the left (read out of the UX document's
 * symbols when the local docs folder is there) and `lotus.ts` on the right, at
 * the drawing's own scale — the box is 120 units across and 240px, so two
 * pixels to a unit. "Overlay" lays the drawing over the render.
 *
 * Below, every stage at the corner's size, at 1x and at this screen's ratio,
 * and the same strip magnified so a pixel can be counted.
 */
import * as THREE from 'three'
import '../shared/tokens.css'
import './rig.css'
import type { PetColors } from '../pet/model'
import { buildLotus, drawLotus, drawStandingLeaf, lotusPaints, type Drawing, type LotusMesh } from '../pet/lotus'
import { LOTUS_PX } from '../pet/corner'
import { Wind } from '../pet/wind'
import { type Body, step, swayOf } from '../pet/sway'

const BOX = 240
const UNIT = BOX / 120 // the symbol's viewBox is -60 -112 120 120

interface Cell {
  key: string // the symbol id in ux-design.html, or ''
  label: string
  draw: () => Drawing
}

const CELLS: Cell[] = [
  { key: 'cast-lotus-1', label: '1 · young bud', draw: () => drawLotus(1) },
  { key: 'cast-lotus-2', label: '2 · full bud', draw: () => drawLotus(2) },
  { key: 'cast-lotus-3', label: '3 · half open', draw: () => drawLotus(3) },
  { key: 'cast-lotus-4', label: '4 · in bloom', draw: () => drawLotus(4) },
  { key: 'cast-lotus-5', label: '5 · seed pod', draw: () => drawLotus(5) },
  { key: 'cast-lotus-6', label: '6 · dry pod', draw: () => drawLotus(6) },
  { key: '', label: '4 · double (Tết)', draw: () => drawLotus(4, { double: true }) },
  { key: '', label: 'standing leaf, tipped 12°', draw: () => drawStandingLeaf(70, 22, 5, 12) },
]

function readColors(): PetColors {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(name).trim() || '#808080'
  return {
    skin: token('--pet-skin'),
    belly: token('--pet-belly'),
    line: token('--pet-line'),
    eye: token('--pet-eye'),
    pupil: token('--pet-pupil'),
    spot: token('--pet-spot'),
    puff: token('--pet-puff'),
    shadow: token('--pet-shadow'),
    pad: token('--pet-pad'),
    padVein: token('--pet-pad-vein'),
    water: token('--pet-water'),
  }
}

const dpr = Math.min(window.devicePixelRatio, 2)
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
const paints = lotusPaints(readColors())
const grid = document.getElementById('grid')!
const canvases = new Map<string, HTMLCanvasElement>()

/** Renders one drawing, `px` to a unit, framed on x −w/2..w/2 and y 0..h (y up), into `out`. */
function render(d: Drawing, px: number, w: number, h: number, ratio: number, out: HTMLCanvasElement) {
  renderer.setPixelRatio(ratio)
  renderer.setSize(w, h, false)
  const scene = new THREE.Scene()
  const mesh: LotusMesh = buildLotus(d, paints, px)
  scene.add(mesh.root)
  const camera = new THREE.OrthographicCamera(-w / 2, w / 2, h - 8 * px, -8 * px, -100, 100)
  renderer.render(scene, camera)
  const g = out.getContext('2d')!
  g.imageSmoothingEnabled = false
  g.clearRect(0, 0, out.width, out.height)
  g.drawImage(renderer.domElement, 0, 0, out.width, out.height)
  mesh.dispose()
}

function draw() {
  paints.setColors(readColors())
  CELLS.forEach((cell, i) => {
    const out = canvases.get(String(i))!
    // The symbol's box: x −60..60, y −112..8 (y down) — feet 8 units up from the bottom.
    render(cell.draw(), UNIT, BOX, BOX, dpr, out)
  })
  drawCorner()
  drawWind()
}

/** Every stage at the corner's size: 1x, this screen, and this screen ×4. */
function drawCorner() {
  const strips = document.querySelectorAll<HTMLCanvasElement>('#corner canvas')
  const w = 52
  const h = 76
  strips.forEach((strip) => {
    const ratio = Number(strip.dataset.ratio)
    const zoom = Number(strip.dataset.zoom)
    const g = strip.getContext('2d')!
    g.imageSmoothingEnabled = false
    g.clearRect(0, 0, strip.width, strip.height)
    CELLS.forEach((cell, i) => {
      const tmp = document.createElement('canvas')
      tmp.width = Math.round(w * ratio)
      tmp.height = Math.round(h * ratio)
      render(cell.draw(), LOTUS_PX, w, h, ratio, tmp)
      g.drawImage(tmp, i * w * ratio * zoom, 0, tmp.width * zoom, tmp.height * zoom)
    })
  })
}

/**
 * A gust crossing a row of five plants, left to right, as a filmstrip: the
 * same moment-by-moment state `sway.ts` produces, rendered at fixed times so
 * the picture does not depend on how often this pane paints. The windward
 * plant should lean first, the leaf most, the bloom's head late.
 */
const ROW: { body: Body; draw: () => Drawing }[] = [
  { body: 'bud', draw: () => drawLotus(2) },
  { body: 'leaf', draw: () => drawStandingLeaf(70, 22, 5) },
  { body: 'bloom', draw: () => drawLotus(4) },
  { body: 'pod', draw: () => drawLotus(5) },
  { body: 'dry', draw: () => drawLotus(6) },
]
const FRAMES = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5.5]
const WPX = 1.1

function drawWind() {
  const strip = document.querySelector<HTMLCanvasElement>('#wind canvas')
  if (!strip) return
  const gap = 130
  const w = gap * ROW.length
  const h = 150
  const g = strip.getContext('2d')!
  g.clearRect(0, 0, strip.width, strip.height)
  renderer.setPixelRatio(1)
  renderer.setSize(w, h, false)
  const scene = new THREE.Scene()
  const meshes = ROW.map((p, i) => {
    const m = buildLotus(p.draw(), paints, WPX)
    m.root.position.x = -w / 2 + gap * (i + 0.5)
    scene.add(m.root)
    return { m, s: swayOf(p.body, m.height, i / ROW.length), x: gap * (i + 0.5) }
  })
  const wind = new Wind({ seed: 3, kind: 'gusty', dir: 1, mode: 'pond', span: [0, w] })
  const camera = new THREE.OrthographicCamera(-w / 2, w / 2, h - 10, -10, -100, 100)
  const dt = 1 / 60
  let t = 0
  wind.gust(0.2)
  FRAMES.forEach((at, row) => {
    for (; t < at; t += dt) for (const p of meshes) step(p.s, wind.gustAt(p.x, t), dt)
    for (const p of meshes) p.m.pose(p.s.bend, p.s.head, p.s.flip)
    renderer.render(scene, camera)
    g.drawImage(renderer.domElement, 0, row * h)
    g.fillStyle = getComputedStyle(html).getPropertyValue('--text-3')
    g.font = '12px system-ui'
    g.fillText(`${at.toFixed(1)}s`, 6, row * h + 16)
  })
  for (const p of meshes) p.m.dispose()
}

async function symbols(): Promise<Document | null> {
  try {
    const res = await fetch('/docs/ux-design.html')
    if (!res.ok) return null
    return new DOMParser().parseFromString(await res.text(), 'text/html')
  } catch {
    return null
  }
}

async function main() {
  const doc = await symbols()
  document.getElementById('note')!.textContent = doc ? '' : 'docs/ux-design.html not found: drawings left out.'
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  defs.setAttribute('width', '0')
  defs.setAttribute('height', '0')
  defs.style.position = 'absolute'
  if (doc) for (const d of doc.querySelectorAll('svg defs')) defs.append(document.importNode(d, true))
  document.body.prepend(defs)
  const use = (key: string) => {
    const sym = key ? doc?.getElementById(key) : null
    return `<svg viewBox="-60 -112 120 120" aria-hidden="true">${sym ? sym.innerHTML : ''}</svg>`
  }
  CELLS.forEach((cell, i) => {
    const el = document.createElement('section')
    el.className = 'cell'
    el.innerHTML = `<h3>${cell.label} <span>${cell.key || 'no drawing'}</span></h3>
      <div class="pair"><div class="frame">${use(cell.key)}</div>
      <div class="frame three"><canvas width="${BOX * dpr}" height="${BOX * dpr}"></canvas>${use(cell.key)}</div></div>`
    grid.append(el)
    canvases.set(String(i), el.querySelector('canvas')!)
  })
  const corner = document.getElementById('corner')!
  const n = CELLS.length
  const strip = (ratio: number, zoom: number, label: string) => {
    const w = 52 * n * ratio * zoom
    const h = 76 * ratio * zoom
    return `<h3>${label}</h3><canvas data-ratio="${ratio}" data-zoom="${zoom}" width="${w}" height="${h}"
      style="width:${w / dpr}px;height:${h / dpr}px;image-rendering:pixelated;background:var(--surface)"></canvas>`
  }
  corner.innerHTML =
    strip(1, 1, `corner size, ${LOTUS_PX}px a unit, at 1x`) +
    strip(dpr, 1, `at this screen (${dpr}x)`) +
    strip(1, 4, '1x, magnified ×4')
  const wind = document.getElementById('wind')!
  wind.innerHTML = `<h3>a gust crossing left to right (bud, standing leaf, bloom, pod, dry pod)</h3>
    <canvas width="${130 * ROW.length}" height="${150 * FRAMES.length}" style="background:var(--surface)"></canvas>`
  draw()
}

const html = document.documentElement
document.getElementById('theme')!.addEventListener('click', (e) => {
  const dark = html.dataset.theme !== 'dark'
  if (dark) html.dataset.theme = 'dark'
  else delete html.dataset.theme
  ;(e.target as HTMLButtonElement).textContent = dark ? 'Paper' : 'Night'
  draw()
})
document.getElementById('overlay')!.addEventListener('click', () => grid.classList.toggle('overlaid'))
void main()
