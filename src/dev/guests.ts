/**
 * Every guest's poses beside Appendix A's drawings (plan M2-11), and every
 * one at the size it visits the corner. Dev only: /src/dev/guests.html.
 */
import * as THREE from 'three'
import '../shared/tokens.css'
import './rig.css'
import type { PetColors } from '../pet/model'
import { buildLotus, lotusPaints } from '../pet/lotus'
import { drawGuest, FLAT, GUEST_PX, type GuestKind, type Pose } from '../pet/guestArt'
import { PET_PX } from '../pet/geometry'

const BOX = 240
const UNIT = BOX / 120 // the symbols' viewBox is -60 -60 120 120

interface Cell {
  kind: GuestKind
  pose: Pose
  ref: string
  /** The reference drawing's own transform, where it differs from the pose's. */
  zoom?: number
  shift?: [number, number]
}

const CELLS: Cell[] = [
  { kind: 'dragonfly', pose: 'flutter', ref: 'cast-dragonfly' },
  { kind: 'dragonfly', pose: 'perch', ref: 'cast-dragonfly-perch' },
  { kind: 'butterfly', pose: 'fly', ref: 'cast-butterfly' },
  { kind: 'butterfly', pose: 'perch', ref: 'cast-butterfly-perch' },
  { kind: 'fish', pose: 'swim', ref: 'cast-fish', shift: [0, 12] },
  { kind: 'fish', pose: 'gulp', ref: 'cast-fish-gulp' },
  { kind: 'snail', pose: 'crawl', ref: 'cast-snail' },
  { kind: 'firefly', pose: 'perch', ref: 'cast-firefly', zoom: 1.9, shift: [-4, 0] },
  { kind: 'firefly', pose: 'lit', ref: 'cast-firefly-night', zoom: 1.7, shift: [-6, 0] },
  { kind: 'tadpole', pose: 'tail0', ref: 'cast-tadpole' },
  { kind: 'turtle', pose: 'stand', ref: 'cast-turtle' },
  { kind: 'turtle', pose: 'hide', ref: 'cast-turtle-hide' },
  { kind: 'kingfisher', pose: 'perch', ref: 'cast-kingfisher' },
  { kind: 'kingfisher', pose: 'dive', ref: 'cast-kingfisher-dive' },
  { kind: 'heron', pose: 'stand', ref: 'cast-heron' },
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
const canvases: HTMLCanvasElement[] = []

/** Draws a pose so that drawing point (0, 0) lands where the symbol's (0, 0) is. */
function render(kind: GuestKind, pose: Pose, px: number, w: number, h: number, ratio: number, out: HTMLCanvasElement, at: [number, number] = [0, 0], flat = false) {
  renderer.setPixelRatio(ratio)
  renderer.setSize(w, h, false)
  const scene = new THREE.Scene()
  const d = drawGuest(kind, pose, flat)
  const mesh = buildLotus(d, paints, px)
  // buildLotus hangs the head at the anchor; put the drawing's origin at `at`.
  mesh.root.position.set(at[0] * px, -at[1] * px, 0)
  scene.add(mesh.root)
  const camera = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, -100, 100)
  renderer.render(scene, camera)
  const g = out.getContext('2d')!
  g.imageSmoothingEnabled = false
  g.clearRect(0, 0, out.width, out.height)
  g.drawImage(renderer.domElement, 0, 0, out.width, out.height)
  mesh.dispose()
}

function draw() {
  paints.setColors(readColors())
  CELLS.forEach((c, i) => {
    const z = c.zoom ?? 1
    render(c.kind, c.pose, UNIT * z, BOX, BOX, dpr, canvases[i], c.shift ?? [0, 0])
  })
  const strips = document.querySelectorAll<HTMLCanvasElement>('#corner canvas')
  strips.forEach((strip) => {
    const ratio = Number(strip.dataset.ratio)
    const zoom = Number(strip.dataset.zoom)
    const g = strip.getContext('2d')!
    g.imageSmoothingEnabled = false
    g.clearRect(0, 0, strip.width, strip.height)
    CELLS.forEach((c, i) => {
      const tmp = document.createElement('canvas')
      tmp.width = 80 * ratio
      tmp.height = 80 * ratio
      render(c.kind, c.pose, GUEST_PX[c.kind] * (PET_PX / 72), 80, 80, ratio, tmp, c.shift ?? [0, 0], FLAT.has(c.kind))
      g.drawImage(tmp, i * 80 * ratio * zoom, 0, tmp.width * zoom, tmp.height * zoom)
    })
  })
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
  for (const c of CELLS) {
    const sym = doc?.getElementById(c.ref)
    const el = document.createElement('section')
    el.className = 'cell'
    el.innerHTML = `<h3>${c.kind} · ${c.pose} <span>${c.ref}</span></h3>
      <div class="pair"><div class="frame"><svg viewBox="-60 -60 120 120" aria-hidden="true">${sym ? sym.innerHTML : ''}</svg></div>
      <div class="frame three"><canvas width="${BOX * dpr}" height="${BOX * dpr}"></canvas></div></div>`
    grid.append(el)
    canvases.push(el.querySelector('canvas')!)
  }
  const n = CELLS.length
  const strip = (ratio: number, zoom: number, label: string) => {
    const w = 80 * n * ratio * zoom
    const h = 80 * ratio * zoom
    return `<h3>${label}</h3><canvas data-ratio="${ratio}" data-zoom="${zoom}" width="${w}" height="${h}"
      style="width:${w / dpr}px;height:${h / dpr}px;image-rendering:pixelated;background:var(--surface)"></canvas>`
  }
  document.getElementById('corner')!.innerHTML =
    strip(1, 1, 'at the size each visits the corner, 1x') + strip(dpr, 1, `at this screen (${dpr}x)`) + strip(1, 3, '1x, magnified ×3')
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
