/**
 * The rig beside the drawings it has to match (plan M1-19). Dev only: served
 * by `npm run dev` at /src/dev/rig.html and never part of a build.
 *
 * Each cell is one pose at one angle: on the left the drawing from
 * `docs/tools/cast.py` (read out of the UX document's symbols, when the local
 * docs folder is there), on the right the 3D frog at the same scale — a model
 * unit is 100 drawing units, and the drawing's 200-unit box is 240px, so the
 * frog is 120px tall and the two line up pixel for pixel. "Overlay" lays the
 * drawing over the render at half strength.
 */
import * as THREE from 'three'
import '../shared/tokens.css'
import './rig.css'
import { buildFrog, type PetColors } from '../pet/model'
import { POSES, PoseSpring, type PoseName } from '../pet/poses'
import { buildPad, type LilyPad } from '../pet/pad'
import { buildLotus, type LotusMesh, lotusPaints } from '../pet/lotus'
import { holdPole } from '../pond/hopview'
import { drawPole } from '../pond/poleArt'

const PX = 120 // the frog's size in this page
const BOX = 240 // a cell, in CSS pixels

interface Cell {
  key: string // the cast.py pose key
  label: string
  pose: PoseName
  yaw: number
  /** cast.py's own offsets for the drawing: rot in degrees (SVG, clockwise), lift and dx in units. */
  rot?: number
  lift?: number
  dx?: number
  sx?: number
  sy?: number
  /** Carrying the record pole. */
  pole?: boolean
  /** The mouth open this far, 0..1. */
  gape?: number
  /** Where the tip of the tongue is, in cast.py's units. */
  tongue?: [number, number]
  /** Everything lower than this is under water, units up from the feet. */
  water?: number
}

const SIDE = Math.PI / 2
const CELLS: Cell[] = [
  { key: 'idle', label: 'sit · front', pose: 'sit', yaw: 0 },
  { key: 'side', label: 'sit · side', pose: 'sit', yaw: SIDE },
  { key: 'back', label: 'sit · back', pose: 'sit', yaw: Math.PI },
  { key: 'stretch', label: 'stretch', pose: 'stretch', yaw: 0, sy: 1.07 },
  { key: 'stretch-small', label: 'stretchSmall', pose: 'stretchSmall', yaw: 0 },
  { key: 'welcome', label: 'cheer', pose: 'cheer', yaw: 0, lift: 6 },
  { key: 'touch', label: 'reach · side', pose: 'reach', yaw: SIDE, dx: -18 },
  { key: 'harvest', label: 'holdUp', pose: 'holdUp', yaw: 0 },
  { key: 'pouch', label: 'hold', pose: 'hold', yaw: 0 },
  { key: 'drag', label: 'dangle', pose: 'dangle', yaw: 0, lift: 34 },
  { key: 'thrown', label: 'spread', pose: 'spread', yaw: 0, rot: 38, lift: 44 },
  { key: 'land', label: 'land', pose: 'land', yaw: 0, sx: 1.16, sy: 0.84 },
  { key: 'touchdown', label: 'touchdown · side', pose: 'touchdown', yaw: SIDE, lift: 14 },
  { key: 'touchdown-front', label: 'touchdown · front', pose: 'touchdown', yaw: 0, lift: 14 },
  { key: 'dust', label: 'dust', pose: 'dust', yaw: 0 },
  { key: 'hop', label: 'leap · side', pose: 'leap', yaw: SIDE, rot: -22, lift: 36, dx: 24 },
  { key: 'tongue', label: 'sit · side (tongue)', pose: 'sit', yaw: 1.46, dx: -30, gape: 0.9, tongue: [24, -112] },
  { key: 'swim', label: 'kick · side', pose: 'kick', yaw: SIDE, rot: 12 },
  { key: 'watch', label: 'sit · back (watch)', pose: 'sit', yaw: Math.PI },
  // Leaf Hop, the frog seen from behind (plan M3-04).
  { key: 'back-sit', label: 'backSit', pose: 'backSit', yaw: Math.PI },
  { key: 'back-crouch', label: 'backCrouch', pose: 'backCrouch', yaw: Math.PI, sx: 1.1, sy: 0.82 },
  { key: 'back-leap', label: 'backLeap', pose: 'backLeap', yaw: Math.PI, lift: 34 },
  { key: 'surface', label: 'surface', pose: 'surface', yaw: 0, water: 24, gape: 0.8 },
  { key: 'carry-pole', label: 'carryPole', pose: 'carryPole', yaw: Math.PI, pole: true },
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

// One WebGL context for the whole page; every cell is copied out of it.
const dpr = Math.min(window.devicePixelRatio, 2)
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(dpr)
renderer.setSize(BOX, BOX, false)
const scene = new THREE.Scene()
// The drawing's box is x -100..100, y -170..30 (y down); feet at y = 0.
const camera = new THREE.OrthographicCamera(-BOX / 2, BOX / 2, (170 / 200) * BOX, (-30 / 200) * BOX, -1000, 1000)
const key = new THREE.DirectionalLight(0xffffff, 1.9)
key.position.set(-0.45, 1, 0.85)
const fill = new THREE.DirectionalLight(0xffffff, 0.45)
fill.position.set(0.7, 0.2, 0.6)
scene.add(key, fill, new THREE.AmbientLight(0xffffff, 0.9))
const rig = buildFrog(readColors())
rig.root.scale.setScalar(PX)
scene.add(rig.root)
const springs = new PoseSpring('sit')
const paints = lotusPaints(readColors())
const pole: LotusMesh = buildLotus(drawPole(), paints, 0.01)
holdPole(pole)
rig.body.add(pole.root)

// The home leaf, in a scene of its own: it is drawn at its real size (PAD_R
// pixels), and framed with a camera on it rather than scaled to the frog.
const padScene = new THREE.Scene()
padScene.add(key.clone(), fill.clone(), new THREE.AmbientLight(0xffffff, 0.9))
let pad: LilyPad | null = null
const padColors = () => {
  const c = readColors()
  return { pad: c.pad, vein: c.padVein, water: c.water, line: c.line }
}

const grid = document.getElementById('grid')!
const canvases = new Map<string, HTMLCanvasElement>()

function draw() {
  if (padCanvas) drawPad(padCanvas)
  rig.setColors(readColors())
  paints.setColors(readColors())
  for (const cell of CELLS) {
    springs.set(cell.pose, POSES[cell.pose])
    springs.snap()
    rig.applyPose(springs.now)
    rig.turn.rotation.y = cell.yaw
    rig.turn.rotation.z = -((cell.rot ?? 0) * Math.PI) / 180
    rig.setView(cell.yaw)
    rig.body.scale.set(cell.sx ?? 1, cell.sy ?? 1, 1)
    rig.root.position.set(((cell.dx ?? 0) / 100) * PX, ((cell.lift ?? 0) / 100) * PX, 0)
    rig.shadow.visible = false
    pole.root.visible = !!cell.pole
    rig.setGape(cell.gape ?? 0)
    const at = cell.tongue
    rig.setTongue(at ? { x: (at[0] / 100) * PX, y: (-at[1] / 100) * PX } : null, 1, { out: 1, slack: 0, gape: 1 })
    renderer.render(scene, camera)
    const out = canvases.get(cell.key)!
    const g = out.getContext('2d')!
    g.clearRect(0, 0, out.width, out.height)
    g.drawImage(renderer.domElement, 0, 0, out.width, out.height)
    if (cell.water !== undefined) {
      const y = ((170 - cell.water) / 200) * out.height
      g.clearRect(0, y, out.width, out.height)
    }
  }
}

function drawPad(out: HTMLCanvasElement) {
  if (!pad) {
    pad = buildPad(padColors(), true)
    padScene.add(pad.root)
  }
  pad.setColors(padColors())
  pad.step(0, 0)
  const x = pad.root.position.x
  const y = pad.root.position.y + 48
  const half = 110
  const cam = new THREE.OrthographicCamera(x - half, x + half, y + half, y - half, -2000, 2000)
  renderer.render(padScene, cam)
  const g = out.getContext('2d')!
  g.clearRect(0, 0, out.width, out.height)
  g.drawImage(renderer.domElement, 0, 0, out.width, out.height)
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
  const note = document.getElementById('note')!
  note.textContent = doc ? '' : 'docs/ux-design.html not found: drawings left out.'
  // The drawing's own markup, copied into each cell: a <use> pointing into a
  // hidden sprite drew nothing in the browser pane, and a copy cannot fail
  // that way. The document's <defs> (patterns, clip paths) go in once.
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  defs.setAttribute('width', '0')
  defs.setAttribute('height', '0')
  defs.setAttribute('aria-hidden', 'true')
  defs.style.position = 'absolute'
  if (doc) for (const d of doc.querySelectorAll('svg defs')) defs.append(document.importNode(d, true))
  document.body.prepend(defs)
  const use = (key: string) => {
    const sym = doc?.getElementById(`cast-frog-${key}`)
    return `<svg viewBox="-100 -170 200 200" aria-hidden="true">${sym ? sym.innerHTML : ''}</svg>`
  }
  for (const cell of CELLS) {
    const el = document.createElement('section')
    el.className = 'cell'
    el.dataset.key = cell.key
    el.innerHTML = `<h3>${cell.label} <span>${cell.key}</span></h3>
      <div class="pair"><div class="frame">${use(cell.key)}</div>
      <div class="frame three"><canvas width="${BOX * dpr}" height="${BOX * dpr}"></canvas>${use(cell.key)}</div></div>`
    grid.append(el)
    canvases.set(cell.key, el.querySelector('canvas')!)
  }
  const leaf = document.createElement('section')
  leaf.className = 'cell'
  leaf.innerHTML = `<h3>home leaf <span>flat sheet, outline grown on screen</span></h3>
    <div class="pair"><div class="frame"><canvas width="${BOX * dpr}" height="${BOX * dpr}"></canvas></div></div>`
  grid.prepend(leaf)
  padCanvas = leaf.querySelector('canvas')!
  draw()
}
let padCanvas: HTMLCanvasElement | null = null

const html = document.documentElement
document.getElementById('theme')!.addEventListener('click', (e) => {
  const dark = html.dataset.theme !== 'dark'
  if (dark) html.dataset.theme = 'dark'
  else delete html.dataset.theme
  ;(e.target as HTMLButtonElement).textContent = dark ? 'Paper' : 'Night'
  draw()
})
document.getElementById('overlay')!.addEventListener('click', () => grid.classList.toggle('overlaid'))
// For a screenshot from the tools: ?theme=dark&overlay=1
const q = new URLSearchParams(location.search)
if (q.get('theme') === 'dark') html.dataset.theme = 'dark'
if (q.get('overlay')) grid.classList.add('overlaid')
void main()
