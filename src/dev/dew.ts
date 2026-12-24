/**
 * The morning's dew on the home leaf beside Appendix A's tiles (plan M2-10).
 * Dev only: /src/dev/dew.html.
 *
 * Four frames of one morning, simulated with fixed steps so the picture does
 * not depend on how often this pane paints: at rest, a moment after the frog
 * lands (the leaf is a cup; the drops run in to its feet and merge), settled,
 * and just after it kicks off (the small ones at the rim are thrown into the
 * water). Each frame is rendered at 1x and magnified ×3, at the corner's size.
 */
import * as THREE from 'three'
import '../shared/tokens.css'
import './rig.css'
import { buildPad, PAD_R, type LilyPad } from '../pet/pad'
import { lotusPaints } from '../pet/lotus'
import { readColors } from './colors'
import { buildBeads } from '../pet/beads'
import { type Bead, kick, lay, padSurface, step } from '../pet/dew'

const W = 260
const H = 130
const ZOOM = 3

function token(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#808080'
}
const padColors = () => ({ water: token('--pet-water') })
const paints = lotusPaints(readColors(), { fog: false })
const beadColors = () => ({ leaf: token('--pet-pad'), eye: token('--pet-eye'), line: token('--pet-line') })

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
const scene = new THREE.Scene()
const key = new THREE.DirectionalLight(0xffffff, 1.9)
key.position.set(-0.45, 1, 0.85)
scene.add(key, new THREE.AmbientLight(0xffffff, 0.9))
let pad: LilyPad | null = null
const beads = buildBeads(beadColors())
scene.add(beads.mesh)

interface Frame {
  label: string
  at: Bead[]
}

function morning(): Frame[] {
  const rest = padSurface({ r: PAD_R, cup: 0, roll: 0, frog: false })
  const cup = padSurface({ r: PAD_R, cup: 3.4, roll: 0, frog: true })
  const drops = lay(20270206, rest, PAD_R, 26)
  const copy = () => drops.map((b) => ({ ...b }))
  const frames: Frame[] = [{ label: 'at rest', at: copy() }]
  step(drops, cup, 1 / 60, 0.6)
  for (let i = 0; i < 12; i += 1) step(drops, cup, 1 / 60)
  frames.push({ label: 'just landed (0.2s)', at: copy() })
  for (let i = 0; i < 240; i += 1) step(drops, cup, 1 / 60)
  frames.push({ label: 'settled at its feet', at: copy() })
  kick(drops, 1)
  for (let i = 0; i < 18; i += 1) step(drops, rest, 1 / 60)
  frames.push({ label: 'kicked off (0.3s)', at: copy() })
  return frames
}

const frames = morning()
const grid = document.getElementById('grid')!
const outs: HTMLCanvasElement[] = []

function draw() {
  if (!pad) {
    pad = buildPad(padColors(), paints.album, true)
    scene.add(pad.root)
  }
  pad.setColors(padColors())
  paints.setColors(readColors())
  beads.setColors(beadColors())
  pad.step(0, 0)
  const x = pad.root.position.x
  const y = pad.root.position.y + 48
  const cam = new THREE.OrthographicCamera(x - W / 2, x + W / 2, y + H / 2, y - H / 2, -2000, 2000)
  const dpr = Math.min(window.devicePixelRatio, 2)
  frames.forEach((f, i) => {
    beads.update(f.at, (u, v, h, out) => pad!.leafPoint(u, v, h, out))
    for (const [ratio, zoom, canvas] of [
      [dpr, 1, outs[i * 2]],
      [1, ZOOM, outs[i * 2 + 1]],
    ] as const) {
      renderer.setPixelRatio(ratio)
      renderer.setSize(W, H, false)
      renderer.render(scene, cam)
      const g = canvas.getContext('2d')!
      g.imageSmoothingEnabled = false
      g.clearRect(0, 0, canvas.width, canvas.height)
      g.drawImage(renderer.domElement, 0, 0, W * ratio * zoom, H * ratio * zoom)
    }
  })
}

async function main() {
  let ref = ''
  try {
    const res = await fetch('/docs/ux-design.html')
    if (res.ok) {
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
      for (const id of ['cast-tile-dew', 'cast-tile-shaken']) {
        const sym = doc.getElementById(id)
        if (sym) ref += `<svg viewBox="0 0 240 135" width="240" height="135">${sym.innerHTML}</svg>`
      }
    }
  } catch {
    // The docs folder is local only.
  }
  document.getElementById('note')!.textContent = ref ? '' : 'docs/ux-design.html not found: Appendix A left out.'
  const dpr = Math.min(window.devicePixelRatio, 2)
  grid.innerHTML = `<section class="cell"><h3>Appendix A <span>cast-tile-dew · cast-tile-shaken</span></h3>
    <div class="pair">${ref}</div></section>`
  for (const f of frames) {
    const el = document.createElement('section')
    el.className = 'cell'
    el.innerHTML = `<h3>${f.label} <span>${f.at.length} drops</span></h3><div class="pair">
      <canvas width="${W * dpr}" height="${H * dpr}" style="width:${W}px;height:${H}px;background:var(--surface)"></canvas>
      <canvas width="${W * ZOOM}" height="${H * ZOOM}" style="width:${(W * ZOOM) / dpr}px;height:${(H * ZOOM) / dpr}px;image-rendering:pixelated;background:var(--surface)"></canvas>
      </div>`
    grid.append(el)
    outs.push(...el.querySelectorAll('canvas'))
  }
  draw()
  again()
}
/** The leaf is painted a moment after it is first asked for. */
function again() {
  if (paints.album.ready) draw()
  else setTimeout(again, 50)
}

const html = document.documentElement
document.getElementById('theme')!.addEventListener('click', (e) => {
  const dark = html.dataset.theme !== 'dark'
  if (dark) html.dataset.theme = 'dark'
  else delete html.dataset.theme
  ;(e.target as HTMLButtonElement).textContent = dark ? 'Paper' : 'Night'
  draw()
})
void main()
