/**
 * Everything painted, on what it has to be seen on (plan M2-24). Dev only:
 * /src/dev/real.html, `?night` for the other theme.
 *
 * - no query: every picture at the corner's size, at this screen's own ratio,
 *   on white, on dark code, on grey and on a photograph's colours, drawn by a
 *   transparent window as the overlay is; under each, the same three times as
 *   big, so that a fringe can be seen.
 * - `?big`: at the big pond's size and four times it, on its water.
 * - `?show=willow,fern:2&k=4`: those pictures by themselves, a variant after
 *   the colon, `k` pixels a unit.
 * - `?page`: the page of pictures itself, as the shader gets it.
 */
import * as THREE from 'three'
import '../shared/tokens.css'
import type { PetColors } from '../pet/model'
import { buildLotus, drawLotus, drawStandingLeaf, lotusPaints, type Drawing } from '../pet/lotus'
import { LOTUS_PX } from '../pet/corner'
import { frame, paint, type SpriteName, texels } from '../pet/paint/catalog'
import { HALO } from '../pet/paint/light'
import { drawFloatingLeaf } from '../pond/clumpArt'

const q = new URLSearchParams(location.search)
if (q.has('night')) document.documentElement.dataset.theme = 'dark'
const style = getComputedStyle(document.documentElement)
const token = (name: string) => style.getPropertyValue(name).trim()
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

const DRAWINGS: Drawing[] = [
  drawLotus(1),
  drawLotus(2),
  drawLotus(3),
  drawLotus(4),
  drawLotus(5),
  drawLotus(6),
  drawLotus(4, { double: true }),
  drawStandingLeaf(56, 17, 5, 8),
  drawFloatingLeaf(20, 60),
]

const dpr = window.devicePixelRatio
const big = q.has('big')
const paints = lotusPaints(colors, { size: 1024, halo: big ? 0 : HALO, fog: false })
const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
renderer.setPixelRatio(dpr)

function row(px: number, gap: number, w: number, h: number): HTMLCanvasElement {
  renderer.setSize(w, h, false)
  const scene = new THREE.Scene()
  const meshes = DRAWINGS.map((d, i) => {
    const m = buildLotus(d, paints, px)
    m.root.position.x = gap * (i + 0.5)
    m.base.visible = !!d.art.base
    scene.add(m.root)
    return m
  })
  renderer.render(scene, new THREE.OrthographicCamera(0, w, h - 10 * px, -10 * px, -100, 100))
  for (const m of meshes) m.dispose()
  const out = document.createElement('canvas')
  out.width = renderer.domElement.width
  out.height = renderer.domElement.height
  out.getContext('2d')!.drawImage(renderer.domElement, 0, 0)
  return out
}

const W = 1500
const H = big ? 820 : 800
const sheet = document.createElement('canvas')
sheet.width = W * dpr
sheet.height = H * dpr
sheet.style.width = `${W}px`
const g = sheet.getContext('2d')!

function draw() {
  g.setTransform(dpr, 0, 0, dpr, 0, 0)
  if (big) {
    g.fillStyle = token('--pond-near')
    g.fillRect(0, 0, W, H)
    const small = row(1.45 * 0.62, 100, 900, 80)
    g.drawImage(small, 0, 10, 900, 80)
    const large = row(1.45 * 0.62 * 1.8, 166, 1500, 180)
    g.drawImage(large, 0, 110, 1500, 180)
    const huge = row(4, 300, 2700, 480)
    g.drawImage(huge, 0, 300, 1500, 1500 * (480 / 2700))
    g.drawImage(huge, 0, 570, 2700, 480)
    return
  }
  const n = DRAWINGS.length
  const gap = 54
  const strip = row(LOTUS_PX, gap, gap * n, 72)
  const photo = g.createLinearGradient(0, 0, W, 0)
  photo.addColorStop(0, '#f6c177')
  photo.addColorStop(0.5, '#3e8fb0')
  photo.addColorStop(1, '#0c2a1e')
  ;['#ffffff', '#1e1e1e', '#9a9a9a', photo].forEach((f, i) => {
    const y = i * 200
    g.fillStyle = f
    g.fillRect(0, y, W, 200)
    if (i === 1) {
      g.font = '12px Consolas'
      g.fillStyle = '#9cdcfe'
      for (let k = 0; k < 13; k += 1) g.fillText('const frog = buildFrog(colors) // the corner over somebody\'s editor, all day long', (k % 3) * 9, y + 14 + k * 15)
    }
    g.imageSmoothingEnabled = true
    g.drawImage(strip, 0, y + 64, gap * n, 72)
    g.imageSmoothingEnabled = false
    g.drawImage(strip, 500, y + 2, gap * n * 2.05, 72 * 2.05)
  })
}

/** The pictures as they were painted, no page and no shader between: red is made a grey of the theme's inks. */
function show(names: string, k: number) {
  const inks = ['--pet-line', '--pet-pad', '--pet-belly', '--pet-eye'].map((n) => new THREE.Color().setStyle(token(n), THREE.LinearSRGBColorSpace).toArray().map((v) => v * 255))
  const at = [0, 0.42, 0.74, 1]
  document.body.style.cssText = `margin:0;background:${token('--pond-near')}`
  for (const one of names.split(',')) {
    const [name, v] = one.split(':')
    const { w, h } = texels(name as SpriteName, k * dpr)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.style.cssText = `display:inline-block;width:${w / dpr}px`
    const g = c.getContext('2d')!
    paint(g, name as SpriteName, Number(v ?? 0), k * dpr)
    const data = g.getImageData(0, 0, w, h)
    for (let i = 0; i < data.data.length; i += 4) {
      const l = data.data[i] / 255
      const n = Math.max(1, at.findIndex((a) => l <= a))
      const f = (l - at[n - 1]) / (at[n] - at[n - 1])
      for (let j = 0; j < 3; j += 1) data.data[i + j] = inks[n - 1][j] + (inks[n][j] - inks[n - 1][j]) * f
    }
    g.putImageData(data, 0, 0)
    c.title = `${name}: ${frame(name as SpriteName)}`
    document.body.append(c)
  }
}

const only = q.get('show')
if (only) show(only, Number(q.get('k') ?? 4))
else document.body.append(sheet)
draw()
// Again once the pictures are in.
const timer = setInterval(() => {
  if (!paints.album.ready) return
  clearInterval(timer)
  draw()
  if (q.has('page')) {
    for (const p of paints.album.pages) {
      const c = p.texture.image as HTMLCanvasElement
      c.id = 'page'
      sheet.replaceWith(c)
      console.info('[page] used', p.used.toFixed(2))
    }
  }
  document.title = 'Painted — ready'
}, 100)
