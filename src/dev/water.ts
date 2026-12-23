/**
 * The water under a moving hand, frame by frame. Dev only: /src/dev/water.html.
 *
 * What a hand leaves on the water is over in a second or two, and only shows
 * its faults while it moves: a seam where the path bends, an arm that starts
 * from nowhere. So this drives the *real* water (`createBackdrop`, nothing
 * copied) with strokes worked out in advance, on a clock of its own, and lays
 * the frames out.
 *
 * ?only=curve,zigzag picks strokes by name; ?theme=dark; ?zoom=2; ?hz=60 is
 * how often the mouse reports.
 */
import * as THREE from 'three'
import '../shared/tokens.css'
import { createBackdrop } from '../pond/backdrop'
import { Hand } from '../pond/hand'
import { readBoth } from '../pond/palette'

const q = new URLSearchParams(location.search)
const dark = q.get('theme') === 'dark'
if (dark) document.documentElement.dataset.theme = 'dark'
const only = q.get('only')?.split(',')
const zoom = Number(q.get('zoom') ?? 1)
const hz = Number(q.get('hz') ?? 60)

const W = 520
const H = 250
const HORIZON = 235
const canvas = document.getElementById('water') as HTMLCanvasElement
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(1.25)
renderer.setSize(W, H, false)
const scene = new THREE.Scene()
const camera = new THREE.OrthographicCamera(0, W, H, 0, -1000, 1000)
const both = readBoth()
if (dark) document.documentElement.dataset.theme = 'dark'

type Path = (t: number) => { x: number; y: number }
/** When, where and how hard something falls in. */
type Drop = [number, number, number, number]
const strokes: Record<string, { say: string; for: number; path?: Path; drops?: Drop[]; rain?: boolean }> = {
  line: { say: 'straight across, 700 px/s', for: 0.6, path: (t) => ({ x: 50 + 700 * t, y: 120 }) },
  curve: { say: 'an S', for: 1, path: (t) => ({ x: 50 + 400 * t, y: 120 + 60 * Math.sin(t * 7) }) },
  circle: {
    say: 'round and round',
    for: 1.6,
    path: (t) => ({ x: 260 + 110 * Math.cos(t * 6), y: 118 + 55 * Math.sin(t * 6) }),
  },
  zigzag: {
    say: 'to and fro, sharp corners',
    for: 1.4,
    path: (t) => {
      const u = (t / 0.35) % 2
      return { x: 130 + 240 * (u < 1 ? u : 2 - u), y: 60 + 80 * t }
    },
  },
  up: { say: 'towards the bank', for: 0.5, path: (t) => ({ x: 260, y: 30 + 360 * t }) },
  drops: { say: 'rings alone: 1.3, 0.8, 0.35, 0.22', for: 1, drops: [[0, 110, 120, 1.3], [0, 235, 120, 0.8], [0, 345, 120, 0.35], [0, 440, 120, 0.22]] },
  rain: { say: 'rain', for: 2, rain: true },
  skip: { say: 'a stone skipping', for: 1.2, drops: [[0, 90, 70, 0.6], [0.25, 200, 110, 0.5], [0.45, 290, 140, 0.4], [0.6, 360, 162, 0.35], [0.75, 410, 176, 0.6]] },
  both: { say: 'a ring through a wake', for: 0.8, path: (t) => ({ x: 60 + 500 * t, y: 120 }), drops: [[0.3, 230, 90, 0.8]] },
  slow: { say: 'slowly, 120 px/s', for: 2, path: (t) => ({ x: 130 + 120 * t, y: 120 }) },
}

const out = document.getElementById('out')!
for (const [name, s] of Object.entries(strokes)) {
  if (only && !only.includes(name)) continue
  const h = document.createElement('h3')
  h.textContent = `${name}: ${s.say}`
  const row = document.createElement('div')
  row.className = 'strip'
  out.append(h, row)
  const backdrop = createBackdrop(7, false)
  backdrop.layout(W, H, HORIZON)
  backdrop.setColors(dark ? both.night : both.day, dark ? 1 : 0)
  scene.add(backdrop.root)
  const hand = new Hand()
  let sent = 0
  let fell = 0
  backdrop.setRain(!!s.rain)
  const shots = [0.35, 0.7, 1, 1.35, 1.9, 2.6].map((k) => Math.round(k * s.for * 60))
  for (let f = 0; f <= shots.at(-1)!; f += 1) {
    const now = f / 60
    for (; s.drops && fell < s.drops.length && s.drops[fell][0] <= now; fell += 1) {
      const [, x, y, strength] = s.drops[fell]
      backdrop.ripple(x, y, strength)
    }
    for (; s.path && sent / hz <= Math.min(now, s.for); sent += 1) {
      const t = sent / hz
      // Whole pixels, as a mouse gives them.
      const at = s.path(t)
      const stroke = hand.move(Math.round(at.x), Math.round(at.y), 5 + t)
      if (stroke) backdrop.push(stroke.a, stroke.b, stroke.b.t - stroke.a.t)
    }
    backdrop.step(1 / 60, 5 + now)
    if (!shots.includes(f)) continue
    renderer.render(scene, camera)
    const fig = document.createElement('figure')
    const img = new Image()
    img.src = canvas.toDataURL()
    img.width = 350 * zoom
    const cap = document.createElement('figcaption')
    cap.textContent = `${Math.round(now * 1000)} ms`
    fig.append(img, cap)
    row.append(fig)
  }
  scene.remove(backdrop.root)
  backdrop.dispose()
}
document.title = 'Water — ready'
