/**
 * The frog in motion, frame by frame. Dev only: /src/dev/motion.html.
 *
 * A landing takes a fifth of a second and a strike not much more: neither can
 * be judged from a running window, and a pane that paints once a second never
 * shows them at all. So this runs the *real* pet (`createPet`, nothing copied)
 * on a clock of its own, one sixtieth of a second at a time, and lays the
 * frames out as a strip.
 *
 * ?only=hop,strike picks strips by name; ?theme=dark.
 */
import '../shared/tokens.css'
import type { PetProbe } from '../pet/pet'
import type { PetColors } from '../pet/model'

const q = new URLSearchParams(location.search)
if (q.get('theme') === 'dark') document.documentElement.dataset.theme = 'dark'
const only = q.get('only')?.split(',')

// The clock, before anything reads it. Seeded chance too, so that the same
// page shows the same frames twice and a before can be laid beside an after.
let clock = 1000
let queued: FrameRequestCallback | null = null
performance.now = () => clock
window.requestAnimationFrame = (cb) => {
  queued = cb
  return 1
}
let seed = Number(q.get('seed') ?? 7)
Math.random = () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
Object.defineProperty(window, 'devicePixelRatio', { value: 2 })

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#808080'
const colors: PetColors = {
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

const { createPet } = await import('../pet/pet')
const { createWorld } = await import('../pet/platforms')
const canvas = document.getElementById('pet') as HTMLCanvasElement
const world = createWorld()
let probe!: PetProbe
const pet = createPet({
  canvas,
  hit: document.getElementById('hit')!,
  colors,
  sound: false,
  fart: 'off',
  fly: 'off',
  size: 72,
  pond: q.get('pond') === '1',
  world,
  host: {
    onHit() {},
    onDrag() {},
    onPerch() {},
    onPadHit() {},
    grab: async () => null,
  } as unknown as Parameters<typeof createPet>[0]['host'],
  calm: false,
  probe: (p) => {
    probe = p
  },
})

const frame = () => {
  clock += 1000 / 60
  const cb = queued
  queued = null
  cb?.(clock)
}
const run = (n: number) => {
  for (let i = 0; i < n; i += 1) frame()
}

const out = document.getElementById('out')!
const facts: Record<string, unknown> = {}

/** Copy the box around (cx, cy) — world pixels, y up from the ground — off the canvas. */
function shot(row: HTMLElement, cx: number, cy: number, w: number, h: number, label: string) {
  const zoom = Number(q.get('zoom') ?? 1)
  const c = document.createElement('canvas')
  c.width = w * 2
  c.height = h * 2
  c.style.width = `${w * zoom}px`
  c.style.height = `${h * zoom}px`
  const g = c.getContext('2d')!
  const left = cx - w / 2
  const top = window.innerHeight - 4 - cy - h / 2
  g.drawImage(canvas, left * 2, top * 2, w * 2, h * 2, 0, 0, w * 2, h * 2)
  // The ground, so that a foot under it or a frog above it can be seen.
  g.strokeStyle = '#c33'
  g.lineWidth = 1
  const ground = (window.innerHeight - 4 - top) * 2
  g.beginPath()
  g.moveTo(0, ground)
  g.lineTo(w * 2, ground)
  g.stroke()
  const fig = document.createElement('figure')
  fig.append(c)
  const cap = document.createElement('figcaption')
  cap.textContent = label
  fig.append(cap)
  row.append(fig)
}

function strip(name: string, title: string, body: (row: HTMLElement) => void) {
  if (only && !only.includes(name)) return
  const h = document.createElement('h3')
  h.textContent = title
  const row = document.createElement('div')
  row.className = 'strip'
  out.append(h, row)
  body(row)
}

function place(x: number, y = 0) {
  const b = probe.body
  Object.assign(b, { x, y, vx: 0, vy: 0, grounded: y === 0 })
  run(90)
}

/** Every `every`th frame while it is in the air, and `after` seconds beyond. */
function flight(row: HTMLElement, every: number, after: number, w = 130, h = 150) {
  let left = after * 60
  for (let i = 0; i < 240 && left > 0; i += 1) {
    frame()
    if (probe.body.grounded && i > 14) left -= 1
    if (i % every === 0) shot(row, probe.body.x, Math.max(h / 2 - 16, probe.body.y + 40), w, h, `${Math.round((i * 1000) / 60)} ${Math.round(probe.body.y)}px ${probe.pose()}`)
  }
}

strip('hop', 'hop along the ground', (row) => {
  place(260)
  probe.hop(330, 560)
  flight(row, 3, 0.45)
})
strip('small', 'a small idle hop', (row) => {
  place(260)
  probe.hop(-120, 420)
  flight(row, 2, 0.4)
})
strip('high', 'a hop down from a window', (row) => {
  place(200)
  probe.drop(200, 330, 330, 350, 'hop')
  flight(row, 3, 0.45)
})
strip('fall', 'let go of from above', (row) => {
  place(300)
  probe.drop(300, 190, 0, 0)
  flight(row, 3, 0.4)
})
strip('fling', 'thrown', (row) => {
  place(300)
  probe.drop(300, 120, 520, 500)
  flight(row, 4, 0.4)
})

for (const [name, dx, dy] of [
  ['strike', 105, 62],
  ['strikeLeft', -95, 20],
  ['strikeUp', 60, 110],
  ['strikeLow', 118, -14],
] as const) {
  strip(name, `strike at a fly ${dx}, ${dy} from the mouth`, (row) => {
    place(420)
    probe.fly(420 + dx, 43 + dy)
    let started = -1
    for (let i = 0; i < 150; i += 1) {
      frame()
      if (started < 0 && probe.striking()) {
        started = i
        facts[name] = { waited: Math.round((i * 1000) / 60) }
      }
      if (i % 2 === 0 && (started < 0 ? i < 40 : i < started + 62))
        shot(row, 420 + Math.sign(dx) * 45, 75, 230, 170, `${Math.round((i * 1000) / 60)}`)
    }
  })
}
;(window as unknown as { __motion: unknown }).__motion = { facts, probe, frame, run, pet }
document.title = 'Motion — ready'
