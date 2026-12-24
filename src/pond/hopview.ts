import * as THREE from 'three'
import { buildLotus, drawLotus, type LotusPaints } from '../pet/lotus'
import { buildFrog, LID_PARKED, type FrogRig, type PetColors } from '../pet/model'
import { buildPad, type LilyPad, PAD_R, PAD_Y } from '../pet/pad'
import { type PoseName, PoseSpring } from '../pet/poses'
import { drawBank } from './bankArt'
import { type BankMesh, buildStanding } from './bankMesh'
import { aim, airtime, distance, height, HOLD_MAX, landOn, streak, strength, type Verdict } from './hop'
import { HopCam } from './hopcam'
import { CARRIED, drawPole, POLE } from './poleArt'
import { type Leaf, leafAt, LOG_LONG, river } from './river'
import { project, type View } from './tiers'

/**
 * Leaf Hop, drawn (architecture §9, "Vẽ"; UX "Nhảy lá"). The pond's sky and
 * water stay; the clumps, the bank and the guests step aside, and the river
 * runs away from you to the horizon. Everything on it is placed through
 * `project()`, so a hop of the same strength is the same length on screen at
 * any depth once the camera has slid up.
 *
 * The frog is seen from behind the whole round — sitting, winding up, in the
 * air with its legs out towards you — and turns round only when it falls in
 * and comes up spluttering. Its shadow on the water is always there: on a flat
 * screen, further away and higher up look alike, and the shadow is what tells
 * them apart.
 *
 * The rules are the pure modules': `river.ts`, `hop.ts`, `hopcam.ts`. This file
 * only draws them and keeps the round going. The ticket is Rust's.
 */

/** Leaf pool: as many as can be on screen at once. */
const POOL = 16
/** Things on the banks either side, per side. */
const BANK_POOL = 9
/** How far ahead the river is drawn, world units. */
const AHEAD = 16
/** Seconds after a miss before a press starts the next round. */
const AGAIN_S = 1
/** Report played time this often, seconds. */
const REPORT_S = 5

export interface GameDeps {
  colors: PetColors
  paints: LotusPaints
  size: number
  calm: boolean
  /** Kinds on the pond's bank: what floats on the river. */
  bank: () => string[]
  /** The day's wind along the river, -0.12..0.12. */
  wind: number
  /** A ripple on the water at a world point. */
  ripple: (x: number, y: number, strength: number) => void
  plop: (strength: number) => void
  say: (key: string, vars?: Record<string, string | number>) => void
  /** Rust: begin a round (false: no ticket left); time played; a round's result. */
  start: () => Promise<boolean>
  played: (seconds: number) => void
  round: (pads: number) => Promise<boolean>
  /** The game is over: back to the pond. */
  exit: () => void
}

export interface Game {
  root: THREE.Group
  readonly active: boolean
  /**
   * Starts the first round, with what Rust says: the record, how many rounds
   * there have been, and how many seconds the ticket has left.
   */
  enter: (best: number, rounds: number, left: number) => Promise<boolean>
  /** The frog's head, for the speech bubble: px from the top of the window. */
  anchor: () => { x: number; y: number; feet: number; flying: boolean }
  /** `height` is the world's: the window less the ground strip. */
  layout: (width: number, height: number, horizon: number) => void
  press: () => void
  release: () => void
  /** Esc: leave the round; the ticket keeps its time. */
  escape: () => void
  step: (dt: number) => void
  setColors: (c: PetColors) => void
  /** For checking from a console. */
  debug: () => Record<string, unknown>
  dispose: () => void
}

type State = 'ready' | 'hold' | 'air' | 'ride' | 'sunk' | 'leaving'

interface Prop {
  mesh: BankMesh
  kind: string
}

/** Puts the pole over the frog's shoulder: it hangs on the rig's body, in the frog's own units. */
export function holdPole(pole: BankMesh) {
  // Drawn as seen from behind, and the frog is turned round: so is the pole.
  pole.root.position.set(-CARRIED.foot[0] / 100, -CARRIED.foot[1] / 100, 0.3)
  pole.root.rotation.set(0, Math.PI, CARRIED.lean, 'YXZ')
}

/** A round of shade, dark in the middle and nothing at its edge. */
function softDisc(rings = 5, around = 28): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0, 1, around, rings)
  const at = g.getAttribute('position')
  const shade = new Float32Array(at.count * 4).fill(1)
  for (let i = 0; i < at.count; i += 1) {
    const r = Math.min(1, Math.hypot(at.getX(i), at.getY(i)))
    shade[i * 4 + 3] = (1 - r * r) ** 1.5
  }
  g.setAttribute('color', new THREE.BufferAttribute(shade, 4))
  return g
}

export function createGame(d: GameDeps): Game {
  const root = new THREE.Group()
  root.visible = false

  const pads: LilyPad[] = []
  for (let i = 0; i < POOL; i++) {
    const p = buildPad({ water: d.colors.water }, d.paints.album, d.calm)
    p.setShown(true)
    p.root.visible = false
    root.add(p.root)
    pads.push(p)
  }
  // What a leaf can be instead of a lotus leaf, drawn as the bank draws them.
  const props = new Map<string, Prop[]>()
  const propOf = (kind: 'bounce' | 'log' | 'stone', i: number): Prop => {
    const list = props.get(kind) ?? []
    props.set(kind, list)
    if (!list[i]) {
      const drawing = drawBank(kind === 'bounce' ? 'waterLily' : kind === 'log' ? 'driftwood' : 'stone', 1)
      const mesh = buildStanding(drawing, d.paints, 1.25, 1.25)
      root.add(mesh.root)
      list[i] = { mesh, kind }
    }
    return list[i]
  }
  // The banks: reeds, or whatever tall things the pond's bank has.
  const sides: BankMesh[] = []
  let sideKinds: string[] = []
  function buildSides() {
    for (const m of sides) {
      root.remove(m.root)
      m.dispose()
    }
    sides.length = 0
    const tall = d.bank().filter((k) => ['reeds', 'willow', 'cattail', 'bamboo'].includes(k))
    sideKinds = tall.length ? tall : ['reeds']
    for (let i = 0; i < BANK_POOL * 2; i++) {
      const kind = sideKinds[i % sideKinds.length] as Parameters<typeof drawBank>[0]
      const m = buildStanding(drawBank(kind, 2), d.paints, 1.25, 1.25 * 1.1)
      root.add(m.root)
      sides.push(m)
    }
  }

  // Three perfect landings in a row: the next leaf flowers.
  const bloom = buildLotus(drawLotus(4), d.paints, 1.1)
  bloom.root.visible = false
  root.add(bloom.root)

  // The frog, seen from behind.
  const rig: FrogRig = buildFrog(d.colors)
  root.add(rig.root)
  const limbs = new PoseSpring('backSit')
  const pose = (p: PoseName) => limbs.set(p)
  // Its shadow on the water: the cue to depth.
  const shadowMat = new THREE.MeshBasicMaterial({ color: d.colors.line, transparent: true, vertexColors: true, depthWrite: false })
  const shadow = new THREE.Mesh(softDisc(), shadowMat)
  root.add(shadow)
  // The record: a bamboo pole, standing on its leaf or over the frog's shoulder.
  const pole = buildStanding(drawPole(), d.paints, 1, 1)
  root.add(pole.root)
  const carried = buildStanding(drawPole(), d.paints, 0.01, 1)
  holdPole(carried)
  rig.body.add(carried.root)
  // The water over a frog that is in it: drawn into the depth buffer only,
  // after the pond and before the frog, so what is under the line is not drawn
  // and what is there instead is the water that was there already.
  const under = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }))
  under.renderOrder = 1
  under.visible = false
  root.add(under)
  // Painted things have soft edges and go after everything solid, so all of
  // this has to go after them in turn, among what is transparent.
  rig.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined
    // What was see-through already (its spots) lies on the skin.
    o.renderOrder = m?.transparent ? 3 : 2
  })
  rig.root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined
    if (m) m.transparent = true
  })

  // The words on screen: the score, and the result after a miss.
  const hud = document.createElement('div')
  hud.className = 'hop-hud'
  hud.hidden = true
  hud.innerHTML = '<div class="hop-score"></div><div class="hop-result"><div class="hop-pads"></div><div class="hop-best"></div></div>'
  document.getElementById('pond')?.append(hud)
  const scoreEl = hud.querySelector<HTMLDivElement>('.hop-score')!
  const resultEl = hud.querySelector<HTMLDivElement>('.hop-result')!
  const padsEl = hud.querySelector<HTMLDivElement>('.hop-pads')!
  const bestEl = hud.querySelector<HTMLDivElement>('.hop-best')!

  let width = 1
  let worldH = 1
  let horizon = 1
  let view: View = { cx: 0, row: 1, unit: 1 }
  const cam = new HopCam(d.calm)

  let active = false
  let state: State = 'ready'
  let leaves: Leaf[] = []
  let seed = (Date.now() >>> 0) ^ 0x5eed
  let t = 0
  let on = 0
  /** World position of the frog: across, away, up. */
  const frog = { x: 0, z: 0, h: 0 }
  /** Where on its leaf it stood, so it rides the leaf as it sways. */
  let offset = { x: 0, z: 0 }
  let held = 0
  let flight: { from: { x: number; z: number }; to: { x: number; z: number }; d: number; t: number; dur: number; aimed: number } | null =
    null
  let pads0 = 0
  let best = 0
  let rounds = 0
  let perfect = 0
  let flowerOn = -1
  let carrying = false
  let since = 0
  let unreported = 0
  let ticketOut = false
  let budget = 0
  let sunkAt = 0
  let face = Math.PI

  function setScore(n: number) {
    scoreEl.textContent = n > 0 ? String(n) : ''
  }

  function newRiver() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    leaves = river({ seed, bank: d.bank(), wind: d.wind, calm: d.calm, pondSteps: 2 })
  }

  async function newRound(): Promise<boolean> {
    if (!(await d.start())) return false
    rounds += 1
    newRiver()
    t = 0
    on = 0
    pads0 = 0
    perfect = 0
    flowerOn = -1
    carrying = false
    offset = { x: 0, z: 0 }
    const home = leafAt(leaves[0], 0)
    frog.x = home.x
    frog.z = home.z
    frog.h = 0
    face = Math.PI
    pose('backSit')
    state = 'ready'
    cam.home(0)
    resultEl.classList.remove('is-shown')
    setScore(0)
    if (rounds <= 3) d.say('game.howto')
    return true
  }

  function leave() {
    if (!active) return
    active = false
    root.visible = false
    hud.hidden = true
    if (unreported > 0) d.played(Math.round(unreported))
    unreported = 0
    d.exit()
  }

  async function endRound() {
    state = 'sunk'
    sunkAt = 0
    face = 0
    pose('surface')
    const pads = pads0
    carrying = false
    const record = await d.round(pads)
    padsEl.textContent = String(pads)
    bestEl.textContent = best > 0 && !record ? String(best) : ''
    resultEl.classList.add('is-shown')
    resultEl.classList.toggle('is-record', record)
    if (record) {
      best = pads
      d.say('game.record', { pads })
    }
  }

  function hop(aimed: number, s: number | null) {
    const target = leaves[aimed]
    if (!target) return
    const to = leafAt(target, t)
    const from = { x: frog.x, z: frog.z }
    // A bouncing leaf throws you to the next one's centre, exactly.
    const dist = s === null ? Math.hypot(to.x - from.x, to.z - from.z) : distance(s, d.wind)
    const end = aim(from, to, dist)
    flight = { from, to: end, d: dist, t: 0, dur: airtime(dist), aimed }
    state = 'air'
    pose('backLeap')
    pads[on % POOL]?.kick(260)
  }

  function landed() {
    if (!flight) return
    const f = flight
    flight = null
    const at = landOn(f.to, leaves, f.aimed, t)
    frog.x = f.to.x
    frog.z = f.to.z
    frog.h = 0
    const p = toScreen(frog.x, frog.z)
    if (at.verdict === 'miss') {
      d.ripple(p.x, p.y, 1.3)
      d.plop(1)
      void endRound()
      return
    }
    on = at.n
    pads0 = Math.max(pads0, on)
    setScore(pads0)
    const l = leafAt(leaves[on], t)
    offset = { x: frog.x - l.x, z: frog.z - l.z }
    perfect = streak(perfect, at.verdict)
    feel(at.verdict, p)
    if (perfect >= 3) {
      flowerOn = on + 1
      perfect = 0
    }
    if (best > 0 && on >= best && !carrying) carrying = true
    pose(carrying ? 'carryPole' : 'backSit')
    cam.land(leaves[on].z)
    const leafNow = leaves[on]
    if (leafNow.kind === 'bounce') {
      // Up again at once, and that is one more leaf.
      window.setTimeout(() => {
        if (active && state === 'ride' && on === leafNow.n) hop(on + 1, null)
      }, 160)
    }
    state = 'ride'
    if (ticketOut) tiredOut()
  }

  function feel(v: Verdict, p: { x: number; y: number }) {
    d.ripple(p.x, p.y, v === 'perfect' ? 1 : 0.6)
    if (v === 'perfect') {
      window.setTimeout(() => d.ripple(p.x, p.y, 0.7), 120)
      d.plop(0.7)
    }
    pads[on % POOL]?.splash(v === 'perfect' ? 1 : 0.6)
  }

  function tiredOut() {
    if (state === 'air' || state === 'hold') return
    state = 'leaving'
    d.say('game.tired')
    pose('backSit')
    // Long enough to read it before the frog swims home.
    window.setTimeout(leave, 2600)
  }

  function toScreen(x: number, z: number) {
    const p = project(x, z, cam.z, view)
    return { x: p.x, y: horizon - p.y, scale: p.scale }
  }

  function drawLeaves() {
    for (const p of pads) p.root.visible = false
    bloom.root.visible = false
    for (const list of props.values()) for (const pr of list) pr.mesh.root.visible = false
    const used = { bounce: 0, log: 0, stone: 0 }
    for (const l of leaves) {
      if (l.z < cam.z - 1.2 || l.z > cam.z + AHEAD) continue
      const at = leafAt(l, t)
      const p = toScreen(at.x, at.z)
      const s = p.scale * (l.r / 0.5)
      const depth = -400 - (l.z - cam.z) * 4
      const pad = pads[l.n % POOL]
      if (l.kind === 'pad' || l.kind === 'bounce') {
        pad.root.visible = true
        pad.root.position.set(p.x, p.y - PAD_Y * s, depth)
        pad.root.scale.setScalar(s)
        pad.setLoad(l.n === on && state !== 'air')
      }
      if (l.kind !== 'pad') {
        const pr = propOf(l.kind, used[l.kind]++)
        pr.mesh.root.visible = true
        const ps = p.scale * (l.kind === 'log' ? 1.1 : l.kind === 'stone' ? 0.8 : 0.7)
        pr.mesh.root.position.set(p.x, p.y - 6 * ps, depth + 1)
        pr.mesh.root.scale.set(ps * (l.kind === 'log' ? Math.max(0.35, Math.abs(Math.cos(at.angle))) * (LOG_LONG / 2) : 1), ps, 1)
      }
      if (l.n === flowerOn && l.kind === 'pad') {
        bloom.root.visible = true
        bloom.root.position.set(p.x + PAD_R * 0.45 * s, p.y + 4 * s, depth + 2)
        bloom.root.scale.setScalar(p.scale)
      }
    }
  }

  function drawSides() {
    const n = sides.length / 2
    const step = 1.7
    const first = Math.floor(cam.z / step) - 1
    for (let i = 0; i < sides.length; i++) {
      const side = i % 2 === 0 ? -1 : 1
      const k = first + Math.floor(i / 2)
      const z = k * step + (side > 0 ? step / 2 : 0)
      const wob = Math.sin(k * 12.9898 + side) * 0.35
      const p = toScreen(side * (3.4 + wob) + 1.4 * Math.sin(z * 0.11), z)
      const m = sides[i]
      m.root.visible = z > cam.z - 1.5 && z < cam.z + AHEAD && i / 2 < n
      m.root.position.set(p.x, p.y, -420 - (z - cam.z) * 4)
      m.root.scale.setScalar(p.scale * 1.1)
    }
  }

  function drawFrog(dt: number) {
    limbs.step(dt)
    rig.applyPose(limbs.now)
    const p = toScreen(frog.x, frog.z)
    const size = d.size * p.scale
    const lift = frog.h * view.unit * p.scale
    const sink = state === 'sunk' ? Math.max(0, 1 - sunkAt * 3) * size * 0.9 + size * 0.25 : 0
    rig.root.position.set(p.x, p.y + lift - sink, 0)
    rig.root.scale.setScalar(size)
    // Up again, it shakes the water off its head, laughing.
    const shake = state === 'sunk' && !d.calm ? Math.sin(sunkAt * 17) * 0.4 * Math.exp(-((sunkAt - 0.75) ** 2) / 0.07) : 0
    rig.turn.rotation.y += (face + shake - rig.turn.rotation.y) * Math.min(1, dt * (shake ? 18 : 10))
    const laugh = state === 'sunk' ? 0.8 * Math.min(1, Math.max(0, (sunkAt - 0.35) * 5)) : 0
    rig.setGape(laugh)
    // From behind it is the backs of its eyes that show.
    rig.setView(rig.turn.rotation.y)
    under.visible = state === 'sunk'
    under.position.set(p.x, p.y - size, size * 2)
    under.scale.set(size * 3, size * 2, 1)
    // Winding up: lower and wider, the throat swelling.
    const wind = state === 'hold' ? strength(held) : 0
    rig.body.scale.set(1 + wind * 0.1, 1 - wind * 0.18, 1 + wind * 0.1)
    rig.throat.scale.setScalar(1 + wind * 0.5)
    for (const hinge of rig.lids) hinge.scale.setScalar(LID_PARKED)
    rig.shadow.visible = false
    shadow.visible = state !== 'sunk'
    shadow.position.set(p.x, p.y + 2 * p.scale, -1)
    const spread = 1 / (1 + frog.h * 0.8)
    // Wider and darker than one with an edge would be: most of it is the fading.
    shadow.scale.set(size * 0.54 * spread, size * 0.16 * spread, 1)
    shadowMat.opacity = 0.5 * spread
    // The pole: carried over the shoulder, or standing where the record is.
    carried.root.visible = carrying
    pole.root.visible = false
    if (!carrying && best > 0 && leaves[best]) {
      const at = leafAt(leaves[best], t)
      const q = toScreen(at.x, at.z)
      pole.root.position.set(q.x, q.y, -399 - (leaves[best].z - cam.z) * 4)
      // Never too small to make out: far off, it is the one thing to aim for.
      pole.root.scale.setScalar(Math.max(24 / POLE, (d.size * q.scale) / 100))
      pole.root.visible = leaves[best].z < cam.z + AHEAD
    }
  }

  return {
    root,
    get active() {
      return active
    },
    async enter(b, r, left) {
      best = b
      rounds = r
      budget = left
      buildSides()
      since = 0
      unreported = 0
      ticketOut = false
      // Active only once the round exists: Rust's answer takes a few frames,
      // and a frame stepped on a river with no leaves throws.
      if (!(await newRound())) return false
      active = true
      root.visible = true
      hud.hidden = false
      return true
    },
    anchor() {
      const p = toScreen(frog.x, frog.z)
      const top = worldH - (p.y + frog.h * view.unit * p.scale)
      return { x: p.x, y: top - d.size * p.scale * 1.05, feet: top, flying: state === 'air' }
    },
    layout(w, h, hz) {
      width = w
      worldH = h
      horizon = hz
      // The frog's row: about a third of the way up the screen.
      view = { cx: width * 0.5, row: Math.max(80, hz - h / 3), unit: PAD_R / 0.5 }
    },
    press() {
      if (!active) return
      if (state === 'ready' || state === 'ride') {
        state = 'hold'
        held = 0
        pose('backCrouch')
      } else if (state === 'sunk' && sunkAt >= AGAIN_S) {
        if (ticketOut) {
          tiredOut()
          return
        }
        void newRound().then((ok) => {
          if (!ok) tiredOut()
        })
      }
    },
    release() {
      if (!active || state !== 'hold') return
      hop(on + 1, strength(held))
    },
    escape() {
      leave()
    },
    step(dt) {
      if (!active || !leaves.length) return
      t += dt
      since += dt
      unreported += dt
      if (unreported >= REPORT_S) {
        d.played(Math.round(unreported))
        unreported = 0
      }
      // What is left of the two minutes, from the first round, whatever happens in them.
      if (!ticketOut && since >= budget) {
        ticketOut = true
        if (state === 'ready' || state === 'ride' || state === 'sunk') tiredOut()
      }
      cam.step(dt)
      if (state === 'hold') held = Math.min(HOLD_MAX + 0.5, held + dt)
      if (state === 'air' && flight) {
        flight.t += dt
        const u = Math.min(1, flight.t / flight.dur)
        frog.x = flight.from.x + (flight.to.x - flight.from.x) * u
        frog.z = flight.from.z + (flight.to.z - flight.from.z) * u
        frog.h = height(u, flight.d)
        if (u >= 1) landed()
      } else if (state === 'ride' || state === 'ready' || state === 'hold' || state === 'leaving') {
        const l = leafAt(leaves[on], t)
        frog.x = l.x + offset.x
        frog.z = l.z + offset.z
      } else if (state === 'sunk') {
        sunkAt += dt
        // Out of time and in the water: nothing to wait for.
        if (ticketOut && sunkAt >= AGAIN_S + 1.2) tiredOut()
      }
      for (const p of pads) if (p.root.visible) p.step(dt, performance.now())
      drawLeaves()
      drawSides()
      drawFrog(dt)
      hud.style.setProperty('--veil', String(cam.veil))
    },
    debug: () => ({
      state,
      on,
      pads: pads0,
      camZ: +cam.z.toFixed(3),
      frog: { x: +frog.x.toFixed(3), z: +frog.z.toFixed(3), h: +frog.h.toFixed(3) },
      best,
      carrying,
      flower: flowerOn,
      next: leaves[on + 1] ? { x: +leaves[on + 1].x.toFixed(3), z: +leaves[on + 1].z.toFixed(3), kind: leaves[on + 1].kind } : null,
      since: +since.toFixed(1),
      budget,
    }),
    setColors(c) {
      rig.setColors(c)
      for (const p of pads) p.setColors({ water: c.water })
      shadowMat.color.set(c.line)
    },
    dispose() {
      bloom.dispose()
      rig.dispose()
      for (const p of pads) p.dispose()
      for (const list of props.values()) for (const pr of list) pr.mesh.dispose()
      for (const m of sides) m.dispose()
      shadow.geometry.dispose()
      shadowMat.dispose()
      pole.dispose()
      carried.dispose()
      under.geometry.dispose()
      under.material.dispose()
      hud.remove()
    },
  }
}
