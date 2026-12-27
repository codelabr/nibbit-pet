import * as THREE from 'three'
import { buildLotus, drawLotus, type LotusPaints } from '../pet/lotus'
import { GROUND_PX } from '../pet/geometry'
import { buildFrog, LID_PARKED, type FrogRig } from '../pet/model'
import { buildPad, type LilyPad, PAD_R, PAD_Y } from '../pet/pad'
import { type PoseName, PoseSpring } from '../pet/poses'
import { drawBank } from './bankArt'
import { type BankMesh, buildStanding, type Standing } from './bankMesh'
import { aim, airtime, distance, height, HOLD_MAX, holdFor, landOn, streak, strength, type Verdict } from './hop'
import { HopCam } from './hopcam'
import { CARRIED, drawPole, POLE } from './poleArt'
import { createCanal, HALF } from './canal'
import { createCanalLife } from './canalLife'
import type { PondColors } from './palette'
import { besideLeaf, clearOf, courseOf, type Leaf, leafAt, LOG_LONG, river } from './river'
import { project, type View } from './tiers'
import { createPool } from './pool'
import { REST, Turn, viewOf } from './turn'

/**
 * Leaf Hop, drawn (architecture §9, "Vẽ"; UX "Nhảy lá"). They turn from the
 * pond to the canal off its right shore (`turn.ts`), which runs away from you
 * to the horizon between its banks (`canal.ts`). Everything on it is placed through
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
/** How far ahead the river is drawn, world units. */
const AHEAD = 16
/** Seconds after a miss before a press starts the next round. */
const AGAIN_S = 1
/** Shown how, on the first leaf with nothing done: the first time; again after that; and to somebody who knows it, seconds. */
const SHOW_IN = { first: 1.2, again: 6, idle: 7 }
/** How far down it floats once it has fallen in, in frogs. */
const AFLOAT = 0.4
/** Report played time this often, seconds. */
const REPORT_S = 5

export interface GameDeps {
  colors: PondColors
  paints: LotusPaints
  size: number
  calm: boolean
  /** Kinds on the pond's bank: what floats on the river. */
  bank: () => string[]
  /** The day's wind along the river, -0.12..0.12. */
  wind: number
  /** How it blows just now, for what grows: radians. */
  breeze: () => number
  /** Rain on the leaves, 0 to 1. */
  rain: () => number
  /** How dark it is and how hard it rains, 0..1. */
  weather: () => { night: number; wet: number }
  /** A ripple on the water at a world point. */
  ripple: (x: number, y: number, strength: number) => void
  plop: (strength: number) => void
  say: (key: string, vars?: Record<string, string | number>) => void
  /** The most leaves there ever were, on the water; null takes it away. */
  best: (pads: number | null) => void
  /** The frog's place in the pond, world px: its leaf comes from there, and goes back. */
  home: () => { x: number; y: number }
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
  /** How far they have turned from the pond to the canal, and how far they have gone up to it: 0..1. */
  readonly pan: number
  readonly gone: number
  /** How far the reeds have parted at the canal's mouth, 0..1. */
  setOpen: (to: number) => void
  step: (dt: number) => void
  setColors: (c: PondColors, night: number) => void
  /** For checking from a console. */
  debug: () => Record<string, unknown>
  dispose: () => void
}

type State = 'coming' | 'ready' | 'hold' | 'air' | 'ride' | 'sunk' | 'leaving'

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
  /** What there is only while it is played: the leaves, the frog. The canal is there always, off the pond's right shore. */
  const cast = new THREE.Group()
  cast.visible = false
  root.add(cast)

  const pads: LilyPad[] = []
  for (let i = 0; i < POOL; i++) {
    const p = buildPad({ water: d.colors.water }, d.paints.album, d.calm)
    p.setShown(true)
    p.root.visible = false
    cast.add(p.root)
    pads.push(p)
  }
  // What a leaf can be instead of a lotus leaf, drawn as the bank draws them.
  const props = new Map<string, Prop[]>()
  const propOf = (kind: 'lily' | 'log' | 'stone', i: number): Prop => {
    const list = props.get(kind) ?? []
    props.set(kind, list)
    if (!list[i]) {
      const drawing: Standing = kind === 'lily' ? { pictures: [{ name: 'lilyBloom', variant: i % 3, x: 0, y: 0 }], sway: null, foot: 2 } : drawBank(kind === 'log' ? 'driftwood' : 'stone', 1)
      const mesh = buildStanding(drawing, d.paints, 1.25, 1.25)
      cast.add(mesh.root)
      list[i] = { mesh, kind }
    }
    return list[i]
  }
  // The banks, and what grows on them.
  const canal = createCanal(0x51ed, d.calm)
  root.add(canal.root)
  let course: (z: number) => number = () => 0
  /** Where things stand by a leaf, this round: they are asked for every frame, and it is always the same place. */
  const places = new Map<string, { x: number; z: number }[]>()
  const life = createCanalLife(d.paints, d.ripple, d.calm)
  cast.add(life.root)

  // Three perfect landings in a row: a lotus flowers by the next leaf.
  const bloom = buildLotus(drawLotus(4), d.paints, 1.1)
  bloom.root.visible = false
  cast.add(bloom.root)

  // The frog, seen from behind.
  const rig: FrogRig = buildFrog(d.colors)
  cast.add(rig.root)
  // The water round it when it has fallen in. Before it is given a pole: that stays dry.
  const pool = createPool(rig, d.colors, d.calm)
  cast.add(pool.root)
  let soaked = false
  /** Seconds to the next ring round the lotus's stem. */
  let stemIn = 0
  const limbs = new PoseSpring('backSit')
  const pose = (p: PoseName) => limbs.set(p)
  // Its shadow on the water: the cue to depth.
  const shadowMat = new THREE.MeshBasicMaterial({ color: d.colors.line, transparent: true, vertexColors: true, depthWrite: false })
  const shadow = new THREE.Mesh(softDisc(), shadowMat)
  cast.add(shadow)
  // The record: a bamboo pole, standing in the water by its leaf or over the frog's shoulder.
  const pole = buildStanding({ ...drawPole(), foot: 0 }, d.paints, 1, 1)
  cast.add(pole.root)
  const carried = buildStanding(drawPole(), d.paints, 0.01, 1)
  holdPole(carried)
  rig.body.add(carried.root)

  // The score: a number that comes up out of the water before the frog, as the
  // skipping stones' do, and stands there taller once the round is over.
  const hud = document.createElement('div')
  hud.className = 'hop-hud'
  hud.hidden = true
  const count = document.createElement('div')
  count.className = 'skip-count hop-count'
  hud.append(count)
  document.getElementById('pond')?.append(hud)

  // How it is played, shown and not told: a finger that comes down, stays down
  // while the ring round it fills, and lets go — and the frog hops.
  const finger = document.createElement('div')
  finger.className = 'hop-hand'
  finger.innerHTML =
    '<svg viewBox="0 0 60 60" width="66" height="66" aria-hidden="true">' +
    '<circle class="hop-ring" cx="24" cy="20" r="15"/><circle class="hop-ring is-full" cx="24" cy="20" r="15" pathLength="1"/>' +
    '<path d="M21.6 21.4a2.7 2.7 0 0 1 5.4 0v11.2l9.6 2a4.2 4.2 0 0 1 3.4 4.8l-1.1 7.2a7.2 7.2 0 0 1-7.1 6.1h-4.7a7.2 7.2 0 0 1-5.4-2.5l-8.3-9.7a2.7 2.7 0 0 1 3.9-3.7l4.3 3.8z"/>' +
    '</svg>'
  const ring = finger.querySelector<SVGCircleElement>('.is-full')!
  document.getElementById('pond')?.append(finger)

  let width = 1
  let worldH = 1
  let horizon = 1
  let view: View = { cx: 0, row: 1, unit: 1 }
  const cam = new HopCam(d.calm)
  const turn = new Turn(d.calm)
  /** How far the reeds have parted at the canal's mouth. */
  let open = 0
  let wake = 0

  let active = false
  let state: State = 'ready'
  let leaves: Leaf[] = []
  let seed = (Date.now() >>> 0) ^ 0x5eed
  /** It is the canal they have been looking at from the pond, and not yet played. */
  let fresh = true
  let t = 0
  let clock = 0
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
  /** Somebody has let go of a hop of their own. */
  let played = false
  let budget = 0
  let sunkAt = 0
  let face = Math.PI

  /** Being shown how: the hand comes, holds, the frog goes over, waits there, and hops back for whoever is to play. */
  let demo: { stage: 'come' | 'hold' | 'over' | 'there' | 'back'; t: number; want: number } | null = null
  /** Seconds to wait on the first leaf before it is shown. */
  let showIn = SHOW_IN.first
  let saidAt = -9

  function howto() {
    if (clock - saidAt < 6) return
    saidAt = clock
    d.say('game.howto')
  }
  function endDemo() {
    demo = null
    finger.classList.remove('is-shown', 'is-down')
  }
  function show() {
    const [a, b] = [leafAt(leaves[0], t), leafAt(leaves[1], t)]
    demo = { stage: 'come', t: 0, want: holdFor(Math.hypot(b.x - a.x, b.z - a.z), d.wind) }
    howto()
  }
  function stepDemo(dt: number) {
    if (!demo) return
    demo.t += dt
    if (demo.stage === 'come' && demo.t >= 0.9) {
      demo.stage = 'hold'
      state = 'hold'
      held = 0
      pose('backCrouch')
    } else if (demo.stage === 'hold' && held >= demo.want) {
      demo.stage = 'over'
      hop(1, null)
    } else if (demo.stage === 'there' && demo.t >= 0.9) {
      // Back, looking at whoever is to do it now.
      demo.stage = 'back'
      face = 0
      hop(0, null)
    }
    const p = onLeaf(frog.x, frog.z)
    const down = demo.stage === 'hold'
    if (demo.stage === 'come' || down) {
      const lift = down ? 0 : 16 * (1 - Math.min(1, demo.t / 0.9)) + 7
      // Its fingertip beside the frog, on the water: anywhere will do.
      finger.style.transform = `translate(${p.x + d.size * 0.85 - 26}px, ${-(p.y + GROUND_PX - 66 + 22 + lift - d.size * 0.1)}px)`
    }
    ring.style.strokeDashoffset = String(1 - (down ? Math.min(1, held / Math.max(0.01, demo.want)) : 0))
    finger.classList.toggle('is-shown', demo.stage === 'come' || down)
    finger.classList.toggle('is-down', down)
  }

  let shownScore = 0
  /** The round is over: its number tall, and under it the most there ever was, or neither. */
  function setResult(on: boolean, record = false) {
    count.classList.toggle('is-over', on)
    count.classList.toggle('is-record', record)
    d.best(on && best > 0 && !record ? best : null)
  }

  function setScore(n: number) {
    if (n === shownScore) return
    shownScore = n
    count.replaceChildren(
      ...(n > 0 ? ['skip-num', 'skip-num is-below'] : []).map((c) => {
        const el = document.createElement('span')
        el.className = c
        el.textContent = String(n)
        return el
      }),
    )
  }

  function newRiver() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    leaves = river({ seed, bank: d.bank(), wind: d.wind, calm: d.calm, pondSteps: 2 })
    course = courseOf(seed)
    places.clear()
    canal.plant(seed, course)
  }

  newRiver()

  async function newRound(): Promise<boolean> {
    if (!(await d.start())) return false
    rounds += 1
    // The first is on the canal that could be seen from the pond.
    if (!fresh) newRiver()
    fresh = false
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
    if (active) cam.home(0)
    else cam.set(0)
    life.settle(0)
    setResult(false)
    setScore(0)
    showIn = rounds <= 3 && !played ? SHOW_IN.first : SHOW_IN.idle
    if (rounds <= 3 && !turn.moving && active) howto()
    return true
  }

  /** Out of the canal, back the way they came. */
  function leave() {
    if (!active || turned) return
    endDemo()
    if (unreported > 0) d.played(Math.round(unreported))
    unreported = 0
    turned = true
    state = 'leaving'
    flight = null
    frog.h = 0
    carrying = false
    setScore(0)
    setResult(false)
    // From far up it, a blink back to its head: nobody watches the whole way again.
    if (cam.z > 0.01) cam.home(0)
    turn.go(0)
  }
  let turned = false

  function gone() {
    active = false
    turned = false
    endDemo()
    fresh = true
    turn.set(0)
    cam.set(0)
    cast.visible = false
    hud.hidden = true
    d.exit()
  }

  async function endRound() {
    state = 'sunk'
    sunkAt = 0
    // It comes up where there is water to come up in, and not under the edge of a leaf.
    Object.assign(frog, clearOf(frog, leaves, t))
    face = 0
    pose('surface')
    const pads = pads0
    carrying = false
    const record = await d.round(pads)
    setScore(pads)
    setResult(true, record)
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
    pose(face ? 'backLeap' : 'leap')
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
    if (demo) {
      // Shown, not played: it counts for nothing.
      on = f.aimed
      const l = leafAt(leaves[on], t)
      offset = { x: frog.x - l.x, z: frog.z - l.z }
      feel('land', p)
      cam.land(leaves[on].z)
      face = Math.PI
      pose('backSit')
      demo.t = 0
      if (demo.stage === 'over') {
        demo.stage = 'there'
        state = 'ride'
      } else {
        endDemo()
        showIn = SHOW_IN.again
        state = 'ready'
      }
      return
    }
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
    // The eye goes with the bends of it, a little ahead of the frog.
    const from = cam.z - turn.back
    const p = project(x - 0.8 * course(Math.max(0, from + 1.5)), z, from, view)
    return { x: p.x + (1 - turn.pan) * (REST.x * width - view.cx), y: horizon - p.y, scale: p.scale }
  }

  /** The leaf the frog is on, coming from its place in the pond or going back to it; and anywhere on that leaf. */
  function onLeaf(x: number, z: number) {
    if (!turn.moving) return toScreen(x, z)
    const p = project(x - 0.8 * course(cam.z + 1.5), z, cam.z, view)
    const h = d.home()
    const u = turn.ride
    return { x: h.x + (p.x - h.x) * u, y: h.y + (horizon - p.y - h.y) * u, scale: 1 + (p.scale - 1) * u }
  }

  /** The rule everything on the pond stands by: as near as it is low on the water. */
  const deep = (y: number) => -800 + 0.8 * (horizon - y)

  function by(n: number, what: 'lily' | 'bloom' | 'pole') {
    const key = `${what}${n}`
    let at = places.get(key)
    if (!at) {
      const size = { lily: { wide: 0.1, tall: 0 }, bloom: { wide: 0.12, tall: 1.4 }, pole: { wide: 0.05, tall: 1.4 } }[what]
      at = besideLeaf(leaves, n, { ...size, course, half: HALF })
      places.set(key, at)
    }
    return at
  }
  /** The first of them, and then others well away from it. */
  function some(all: { x: number; z: number }[], many: number, apart: number) {
    const out: typeof all = []
    for (const p of all) if (out.length < many && out.every((q) => Math.hypot(p.x - q.x, p.z - q.z) > apart)) out.push(p)
    return out
  }

  function drawLeaves() {
    for (const p of pads) p.root.visible = false
    bloom.root.visible = false
    for (const list of props.values()) for (const pr of list) pr.mesh.root.visible = false
    const used = { lily: 0, log: 0, stone: 0 }
    for (const l of leaves) {
      if (l.z < cam.z - 1.2 || l.z > cam.z + AHEAD) continue
      const at = leafAt(l, t)
      const p = l.n === on ? onLeaf(at.x, at.z) : toScreen(at.x, at.z)
      const s = p.scale * (l.r / 0.5)
      const depth = deep(p.y)
      const pad = pads[l.n % POOL]
      if (l.kind === 'pad' || l.kind === 'bounce') {
        pad.root.visible = true
        pad.root.position.set(p.x, p.y - PAD_Y * s, depth)
        pad.root.scale.setScalar(s)
        pad.setLoad(l.n === on && state !== 'air')
      }
      // On what is drawn at the leaf's own place while it is carried in from the pond, and by the river everywhere else.
      const beside = (o: { x: number; z: number }) => (l.n === on ? onLeaf(at.x + o.x, at.z + o.z) : toScreen(at.x + o.x, at.z + o.z))
      if (l.kind === 'bounce') {
        // Water lilies in flower about it, on the water: this is one that throws you on.
        for (const o of some(by(l.n, 'lily'), 3, l.r)) {
          const f = propOf('lily', used.lily++)
          const q = beside(o)
          f.mesh.root.visible = true
          f.mesh.root.position.set(q.x, q.y, deep(q.y) + 1)
          f.mesh.root.scale.setScalar(q.scale * 0.8)
        }
      }
      if (l.kind === 'log' || l.kind === 'stone') {
        const pr = propOf(l.kind, used[l.kind]++)
        pr.mesh.root.visible = true
        const ps = p.scale * (l.kind === 'log' ? 1.1 : 0.8)
        pr.mesh.root.position.set(p.x, p.y - 6 * ps, depth + 1)
        pr.mesh.root.scale.set(ps * (l.kind === 'log' ? Math.max(0.35, Math.abs(Math.cos(at.angle))) * (LOG_LONG / 2) : 1), ps, 1)
      }
      const stem = l.n === flowerOn && l.kind === 'pad' ? by(l.n, 'bloom')[0] : undefined
      if (stem) {
        const q = beside(stem)
        bloom.root.visible = true
        bloom.root.position.set(q.x, q.y, deep(q.y) + 1)
        bloom.root.scale.setScalar(q.scale)
        // It stands in the water, and moves in it.
        if (stemIn <= 0 && !d.calm) {
          stemIn = 1.1
          d.ripple(q.x, q.y, 0.2)
        }
      }
    }
  }

  function drawBanks() {
    canal.draw(cam.z - turn.back, onScreen, horizon, width, clock, d.breeze(), open, d.rain())
  }

  const onScreen = (x: number, z: number) => {
    const p = toScreen(x, z)
    return { x: p.x, y: p.y, px: p.scale * view.unit }
  }

  function drawFrog(dt: number) {
    limbs.step(dt)
    rig.applyPose(limbs.now)
    const p = onLeaf(frog.x, frog.z)
    const size = d.size * p.scale
    const lift = frog.h * view.unit * p.scale
    const sink = state === 'sunk' ? Math.max(0, 1 - sunkAt * 3) * size * 0.9 + size * AFLOAT : 0
    rig.root.position.set(p.x, p.y + lift - sink, 0)
    rig.root.scale.setScalar(size)
    // Up again, it shakes the water off its head, laughing.
    const shake = state === 'sunk' && !d.calm ? Math.sin(sunkAt * 17) * 0.4 * Math.exp(-((sunkAt - 0.75) ** 2) / 0.07) : 0
    rig.turn.rotation.y += (face + shake - rig.turn.rotation.y) * Math.min(1, dt * (shake ? 18 : turn.moving ? 2.4 : 10))
    const laugh = state === 'sunk' ? 0.8 * Math.min(1, Math.max(0, (sunkAt - 0.35) * 5)) : 0
    rig.setGape(laugh)
    // From behind it is the backs of its eyes that show.
    rig.setView(rig.turn.rotation.y)
    if (soaked !== (state === 'sunk')) {
      soaked = !soaked
      pool.soak(soaked)
      if (soaked) pool.stir(1.6)
    }
    pool.step(dt, p.x, p.y, 0, size, (horizon - p.y) / horizon)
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
      // Not where a lotus has come up.
      const stem = best === flowerOn ? by(best, 'bloom')[0] : undefined
      const foot = by(best, 'pole').find((o) => !stem || Math.hypot(o.x - stem.x, o.z - stem.z) > 0.4) ?? { x: leaves[best].r, z: 0 }
      const q = toScreen(at.x + foot.x, at.z + foot.z)
      pole.root.position.set(q.x, q.y, deep(q.y) + 1)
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
      since = 0
      unreported = 0
      ticketOut = false
      // Active only once the round exists: Rust's answer takes a few frames,
      // and a frame stepped on a river with no leaves throws.
      if (!(await newRound())) return false
      active = true
      cast.visible = true
      hud.hidden = false
      // It sits as it sat in the pond, and turns to where they are going.
      state = 'coming'
      face = Math.PI
      rig.turn.rotation.y = 0
      turn.go(1)
      return true
    },
    anchor() {
      const p = onLeaf(frog.x, frog.z)
      const top = worldH - (p.y + frog.h * view.unit * p.scale)
      return { x: p.x, y: top - d.size * p.scale * 1.05, feet: top, flying: state === 'air' }
    },
    layout(w, h, hz) {
      width = w
      worldH = h
      horizon = hz
      // The frog's row: about a third of the way up the screen.
      view = viewOf(width, h, hz, PAD_R / 0.5)
    },
    press() {
      if (!active || turn.moving) return
      if (demo) {
        // They have seen enough. In the air it comes down first, and hops back at once.
        if (demo.stage === 'come' || demo.stage === 'hold') {
          endDemo()
          state = 'ready'
        } else {
          if (demo.stage === 'there') demo.t = 9
          return
        }
      }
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
      if (!active || state !== 'hold' || demo) return
      played = true
      hop(on + 1, strength(held))
    },
    escape() {
      // Twice, and there is nothing left to watch.
      if (turned) turn.set(0)
      else leave()
    },
    get pan() {
      return turn.pan
    },
    get gone() {
      return 1 - turn.back / REST.back
    },
    setOpen(to) {
      open = to
    },
    step(dt) {
      if (!leaves.length) return
      clock += dt
      if (!active) {
        // Every frame, or its trees go by fits and starts. Only the wind changes from the pond, and that costs next to nothing.
        drawBanks()
        return
      }
      t += dt
      if (turn.moving) {
        turn.step(dt)
        // The leaf goes through the water.
        wake -= dt
        if (wake <= 0 && !d.calm) {
          wake = 0.17
          const p = onLeaf(frog.x, frog.z)
          d.ripple(p.x, p.y, 0.3)
        }
        if (!turn.moving && turned) return gone()
        if (!turn.moving && state === 'coming') {
          state = 'ready'
          if (rounds <= 3) howto()
        }
      } else if (turned) return gone()
      if (turned && cam.z < 0.01 && on !== 0) {
        on = 0
        offset = { x: 0, z: 0 }
      }
      if (turned) {
        face = 0
        pose('sit')
      }
      if (state === 'ready' && !demo && !turn.moving && !turned && !d.calm && !ticketOut) {
        showIn -= dt
        if (showIn <= 0) show()
      }
      stepDemo(dt)
      // What it takes to be shown is not taken off anybody's time.
      if (!turn.moving && !demo) {
        since += dt
        unreported += dt
      }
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
      if (state === 'hold') held = Math.min(HOLD_MAX + 0.5, held + dt * (demo ? 0.6 : 1))
      if (state === 'air' && flight) {
        flight.t += dt
        const u = Math.min(1, flight.t / flight.dur)
        frog.x = flight.from.x + (flight.to.x - flight.from.x) * u
        frog.z = flight.from.z + (flight.to.z - flight.from.z) * u
        frog.h = height(u, flight.d)
        if (u >= 1) landed()
      } else if (state === 'ride' || state === 'ready' || state === 'coming' || state === 'hold' || state === 'leaving') {
        const l = leafAt(leaves[on], t)
        frog.x = l.x + offset.x
        frog.z = l.z + offset.z
      } else if (state === 'sunk') {
        sunkAt += dt
        // Out of time and in the water: nothing to wait for.
        if (ticketOut && sunkAt >= AGAIN_S + 1.2) tiredOut()
      }
      for (const p of pads) if (p.root.visible) p.step(dt, performance.now())
      stemIn -= dt
      drawLeaves()
      drawBanks()
      life.step(dt, { from: cam.z - Math.min(turn.back, 1), at: onScreen, course, horizon, ...d.weather(), clear: (x, z) => leaves.every((l) => Math.abs(l.z - z) > 2 || Math.hypot(l.x - x, l.z - z) > l.r * (l.kind === 'log' ? LOG_LONG : 1) + 0.35) })
      drawFrog(dt)
      hud.style.setProperty('--veil', String(Math.max(cam.veil, turn.veil)))
    },
    debug: () => ({
      about: life.where(),
      turn: [+turn.pan.toFixed(2), +turn.ride.toFixed(2), +turn.back.toFixed(2)],
      state,
      demo: demo?.stage ?? null,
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
    setColors(c, night) {
      rig.setColors(c)
      canal.setColors(c, night)
      pool.setColors(c, night)
      life.setColors(new THREE.Color(c.line).lerp(new THREE.Color(c.near), 0.35), c.moon)
      for (const p of pads) p.setColors({ water: c.water })
      shadowMat.color.set(c.line)
    },
    dispose() {
      bloom.dispose()
      rig.dispose()
      for (const p of pads) p.dispose()
      for (const list of props.values()) for (const pr of list) pr.mesh.dispose()
      canal.dispose()
      life.dispose()
      shadow.geometry.dispose()
      shadowMat.dispose()
      pole.dispose()
      carried.dispose()
      pool.dispose()
      hud.remove()
      finger.remove()
    },
  }
}
