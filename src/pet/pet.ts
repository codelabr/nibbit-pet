import * as THREE from 'three'
import { planCroak, playChirp, playCroak, type CroakPlan } from './croak'
import { fartLength, planFart, playFart, type FartPlan } from './fart'
import { buildFrog, LID_PARKED, MOUTH_REST, type FrogRig, type PetColors } from './model'
import { startBuzz, type Buzz } from './buzz'
import { buildFly, type Fly } from './fly'
import { LAUGH_LENGTH, laughMouth, playLaugh, primeLaugh } from './laugh'
import { playYawn, YAWN_AFTER, YAWN_LENGTH as YAWN } from './yawn'
import { buildPad, type LilyPad, PAD_INSET, PAD_R, PAD_RY, PAD_Y } from './pad'
import { buildBeads } from './beads'
import { type Corner, type PondStep, PULL } from './corner'
import { kick as kickDew, lay as layDew, padSurface, remaining as dewLeft, step as stepDew, type Bead } from './dew'
import { type Box, type Caption, createGarden, type Garden, nearCorner, PLANT_FOR } from './garden'
import { buildEnvelope, createBlossom } from './blossom'
import type { GuestKind } from './guestArt'
import { Visit } from './guests'
import { lotusPaints } from './lotus'
import { HALO } from './paint/light'
import type { Sample } from './touch'
import { createDent, type Dent, type Grab } from './dent'
import type { Habit } from './settings'
import {
  advance,
  GRAVITY,
  GROUND_BOUNCE,
  integrate,
  PERCH_INSET,
  spring,
  type Body,
  type Bounds,
  type Spring,
} from './physics'
import type { Platform, World } from './platforms'
import { buildPuffs, type PuffCloud } from './puff'
import { GROUND_PX, hitSize } from './geometry'
import { plant, PoseSpring, type PoseName } from './poses'
import { AIM, BACK, OUT, PAD, STICK, tongueAt } from './tongue'
import {
  offLookAsked,
  offPresentAsked,
  onLaughAsked,
  onLookAsked,
  onPresentAsked,
  type LookAt,
  type PresentSpot,
} from './settings'

/**
 * The frog that lives on the page.
 *
 * Everything below the React layer is here: the scene, the loop, the state
 * machine and the pointer. It is deliberately not a component and holds no
 * React state — sixty state updates a second through React would re-render the
 * whole app to move one frog.
 *
 * **The world is measured in CSS pixels.** The camera is orthographic with a
 * frustum exactly the size of the viewport, so a world unit *is* a pixel: the
 * ground is y=0, the walls are the window's edges, gravity is in px/s², and the
 * halo shader's thickness is a width on screen. Nothing has to be converted
 * anywhere, which is the only reason the physics reads as plainly as it does.
 *
 * Orthographic and not perspective on purpose: a pet that is dragged into a
 * corner would be visibly sheared by a perspective camera, and a creature that
 * changes shape depending on where it stands is a creature nobody believes.
 */

/**
 * How fast the window under the frog has to be dragged before it loses its
 * grip, in CSS pixels a second. A window moved at a walking pace carries the
 * frog; one flung across the screen throws it.
 */
const GRIP = 1700

/**
 * How far ahead of a moving frog the desktop's grab box reaches, in seconds of
 * its own travel, and the most that may add on each side. 80ms covers the IPC
 * hop and the watcher's 16ms tick with room to spare; 72px keeps a frog thrown
 * across the screen from turning a strip of desktop deaf to clicks.
 */
const HIT_LEAD = 0.08
const HIT_SLACK_MAX = 72
/** How much wider the frog's grab target is while it sits on the leaf, × size. */
const HIT_GROW_ON_PAD = 0.22
/** A release faster than this while reminding is "later, then" (UX 11), px/s. */
const FLICK = 900
/** Its height above its feet, in frog sizes: how far below the screen's top a seat must be. */
const SEAT_HEAD = 1.0
/** How many hops it gives a seat before deciding it cannot get there. */
const SEAT_TRIES = 6
/** Sent home, it does not stop to count; but nothing hops for ever at a leaf it cannot get to. */
const HOME_HOPS = 40

const smoothstep = (x: number) => {
  const c = Math.min(1, Math.max(0, x))
  return c * c * (3 - 2 * c)
}

const clamp = (value: number, low: number, high: number) =>
  value < low ? low : value > high ? high : value

/**
 * Is the app reading to somebody right now?
 *
 * Asked of the browser rather than of the app, because `speechSynthesis` is a
 * single global voice: whatever screen started it, there is exactly one thing
 * talking and this is how you know. No plumbing from `useReadAloud` to the pet,
 * and nothing to keep in sync when a third screen learns to read aloud.
 *
 * The pet goes quiet while it is true. A fly buzzing for ten seconds over
 * somebody's listening practice is not a charming detail, it is the feature
 * working against the app it lives in — and the buzz sits right on top of
 * speech, a drone through the same band the consonants are in.
 */
/**
 * Long enough that a stuck engine cannot mute the frog for the session.
 *
 * `speechSynthesis.speaking` is known to stick true on some engines after a
 * cancel, and the failure it causes here is the worst shape there is: the pet
 * goes permanently silent, nothing is logged, and the only symptom is a
 * feature that used to work. A passage can genuinely take a minute to read, so
 * this sits well past that — after which a fly buzzing over the tail of a very
 * long reading is much the lesser evil.
 */
const READING_CAP = 90_000
let readingSince = 0

function reading(): boolean {
  try {
    const voice = window.speechSynthesis
    // Only `speaking`, and deliberately not `pending`: a queued-but-not-started
    // utterance resolves in milliseconds, and a `pending` that gets stuck — which
    // engines do after a cancel — would mute the frog for the rest of the
    // session with nothing to show why. `paused` is excluded for the same kind
    // of reason: `speaking` stays true through a pause, and a reading somebody
    // walked away from half-finished is not a reading in progress.
    const speaking = !!voice && voice.speaking && !voice.paused
    if (!speaking) {
      readingSince = 0
      return false
    }
    const now = performance.now()
    if (readingSince === 0) readingSince = now
    return now - readingSince < READING_CAP
  } catch {
    return false
  }
}
const rand = (low: number, high: number) => low + Math.random() * (high - low)

type Mode = 'idle' | 'crouch' | 'air' | 'held'

export interface PetHandle {
  setColors: (colors: PetColors) => void
  setSound: (on: boolean) => void
  /** How often it farts, and how often a fly comes by. */
  setHabits: (fart: Habit, fly: Habit) => void
  /** The lily pad, on or off. Whoever is standing on it when it goes falls. */
  setPond: (on: boolean) => void
  /**
   * Somebody did something, somewhere on the desktop. With a point, the
   * pointer moved there and the frog may look; without one it was a key, and
   * it only wakes up.
   */
  stir: (x?: number, y?: number) => void
  /** The listen buttons, and the tray's "call it home". */
  croak: () => void
  laugh: () => void
  goHome: () => void
  /**
   * The overlay moved to another screen (the primary monitor changed): fade
   * out, sit down on the leaf, fade back in. Falling from where it was would be
   * falling from nowhere in particular on the new screen.
   */
  reseat: () => void
  /**
   * Rung 1: stretch the front legs up and yawn, where it stands. `small` is
   * the version for somebody deep in work — a smaller stretch, no yawn.
   */
  stretch: (opts: { yawn: boolean; small?: boolean }) => void
  /** Rung 2: up onto the window in use, and stay. `null` lets go of it. */
  perchOn: (seat: Seat | null) => void
  /** Rung 3: heavy lids and a nod now and then, 0 to 1. */
  setDrowsy: (level: number) => void
  /** The reminder is over: awake, and home to the leaf if `home`. */
  release: (home: boolean) => void
  /** Back from a break: home, and a cheer — with a spin if nobody asked. */
  celebrate: (kind: 'prompted' | 'unprompted') => void
  /** Dust itself off when it next lands (thrown away mid-reminder). */
  dust: () => void
  /**
   * What goes with Leaf Hop's invitation (UX "Nhảy lá"): it turns to the edge
   * of the screen and bobs, three times, like a frog about to jump.
   */
  beckon: () => void
  /** One syllable of babble: the mouth opens, and a chirp if sound is on. */
  talk: (pitch: number) => void
  /**
   * The top of its head in CSS pixels from the overlay's corner, and whether
   * it is on its way somewhere — a bubble anchors to the first and waits out
   * the second.
   */
  headTop: () => { x: number; y: number; feet: number; flying: boolean }
  /** What the corner pond holds (Rust `care_corner`). */
  setCorner: (corner: Corner) => void
  /**
   * A break's steps, acted out: to each plant in turn, a touch, and it pops to
   * its new stage; `at` is the break's wall time. Then this week's guest, if
   * one came along.
   */
  playSteps: (steps: PondStep[], at: string, unprompted: boolean, guest?: GuestKind) => void
  /** A reason for quiet is on: no gusts, and no guests. */
  setQuiet: (on: boolean) => void
  /**
   * Tết (UX §9): the branch at the screen's left edge, and the frog holding a
   * lucky-money envelope while it sits at home, until the pond is opened.
   */
  setFestive: (festive: { blossom: boolean; envelope: boolean }) => void
  dispose: () => void
}

/**
 * A seat on the window in use (rung 2), in CSS pixels from the overlay's
 * corner. `top` is the edge it stands on; `scale` how big it may be there.
 */
export interface Seat {
  id: number
  x: number
  top: number
  scale: number
}

/** What the frog tells the window it lives in, so the desktop can keep up. */
export interface PetHost {
  /** Where the grab box is now, in CSS pixels from the overlay's corner. */
  onHit: (x: number, y: number, w: number, h: number) => void
  /** A drag began or ended: while it lasts the whole overlay takes the mouse. */
  onDrag: (on: boolean) => void
  /** The window it is sitting on, or null — watched closely while it lasts. */
  onPerch: (id: number | null) => void
  /** What is on screen under a strip of the overlay, without the overlay. */
  grab: Grab
  /** Where the lily pad's grab ellipse is, the same way; w = 0 for no pond. */
  onPadHit: (x: number, y: number, w: number, h: number) => void
  /** Let go fast enough to be a throw, in CSS px/s (care: "later, then"). */
  onFlick?: (speed: number) => void
  /** The pointer came onto the frog, or left it (the hover caption). */
  onHover?: (on: boolean) => void
  /** It was poked: a click, not a drag. */
  onPoke?: () => void
  /** A named box that takes the pointer (a plant, a guest), in CSS px; w = 0 to drop it. */
  onRegion?: (name: string, x: number, y: number, w: number, h: number) => void
  /** The pointer is over a plant, a pod or the guest, and where that is now; or left it (the caption, M2-14). */
  onCaption?: (item: Caption | { kind: 'guest' } | null, at?: () => Box | null) => void
  /** The leaf was double-clicked: open the big pond. */
  onPadDouble?: () => void
  /** A pod was picked and shaken out (the "+2 lotus seeds" line). */
  onHarvest?: (seeds: number) => void
}

/**
 * Where the leaf was last put down, kept in this webview's own storage: it is
 * where the frog lives, not a setting, so it does not go through the settings
 * file and the settings window. Absent means "never moved", which keeps the
 * corner and follows the right wall when the screen changes size.
 */
const PAD_KEY = 'nib-pet-pad'

function loadPadSpot(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(PAD_KEY)
    if (!raw) return null
    const at = JSON.parse(raw) as { x?: unknown; y?: unknown }
    return typeof at.x === 'number' && typeof at.y === 'number' ? { x: at.x, y: at.y } : null
  } catch {
    return null
  }
}

function savePadSpot(at: { x: number; y: number }) {
  try {
    localStorage.setItem(PAD_KEY, JSON.stringify({ x: Math.round(at.x), y: Math.round(at.y) }))
  } catch {
    // Private storage refused: the leaf stays put for this run only.
  }
}

/**
 * The frog from the inside, for the dev page that lays its movements out frame
 * by frame (`src/dev/motion.ts`). Never asked for by the app.
 */
export interface PetProbe {
  body: Body
  pose: () => PoseName
  striking: () => boolean
  hop: (vx: number, vy: number) => void
  /** Let go of in the air at (x, y), moving. */
  drop: (x: number, y: number, vx: number, vy: number, kind?: 'hop' | 'fling' | 'fall') => void
  /** A fly, hanging still at (x, y) and ready to be eaten. */
  fly: (x: number, y: number) => void
  /** Where the fly in the room is drawn, or null when there is none. */
  flyAt: () => { x: number; y: number } | null
}

export function createPet(options: {
  canvas: HTMLCanvasElement
  hit: HTMLElement
  colors: PetColors
  sound: boolean
  fart: Habit
  fly: Habit
  /** The frog's height in CSS pixels. */
  size: number
  pond: boolean
  world: World
  host: PetHost
  /** With reduced motion asked for, the frog sits still unless you move it. */
  calm: boolean
  probe?: (inside: PetProbe) => void
}): PetHandle {
  const { canvas, hit, calm, world, host } = options
  // The give under a landing on a window or a block (`dent.ts`). Not with
  // reduced motion asked for: somebody's page bouncing is motion.
  const dent: Dent | null = calm ? null : createDent(canvas, host.grab)
  const PET_PX = options.size
  const { w: HIT_W, h: HIT_H } = hitSize(PET_PX)
  hit.style.width = `${HIT_W}px`
  hit.style.height = `${HIT_H}px`
  let pondOn = options.pond
  let sound = options.sound
  // Sound was already on when the page loaded, so nothing is going to switch it
  // on and prime the clip. Do it here instead.
  if (sound) primeLaugh()

  /**
   * The two habits, as numbers.
   *
   * A *rate*, not an interval, so that `off` is 0 and the arithmetic below has
   * nothing to special-case: the fart is a probability per idle action and the
   * fly is a wait divided by this. The middle setting is 1, so the numbers
   * everywhere else in this file are still the ones that were tuned.
   */
  const RATE: Record<Habit, number> = { off: 0, low: 0.4, normal: 1, high: 2.6 }
  let fartRate = RATE[options.fart]
  let flyRate = RATE[options.fly]

  // ── Scene ────────────────────────────────────────────────────────────────

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))

  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1000, 1000)

  // Toon shading needs a clear key and enough fill that the shadow band is a
  // band rather than a hole. The key comes from the upper left, matching where
  // the rest of the app's hairlines imply light comes from.
  // These three numbers are not taste, they are arithmetic. Three's lambert
  // term carries a 1/PI, so a directional light of intensity PI returns the
  // material's own colour and anything above it clips to white — the first
  // attempt summed to 1.56x and the frog came out as a pale blob with eyes.
  // At 1.9 + 0.45 + 0.9 the lit band lands on the token exactly and the shaded
  // band at a little over half of it, which is the range the tokens were
  // picked for.
  const key = new THREE.DirectionalLight(0xffffff, 1.9)
  key.position.set(-0.45, 1, 0.85)
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xffffff, 0.45)
  fill.position.set(0.7, 0.2, 0.6)
  scene.add(fill)
  scene.add(new THREE.AmbientLight(0xffffff, 0.9))

  const rig: FrogRig = buildFrog(options.colors, { halo: HALO })
  rig.root.scale.setScalar(PET_PX)
  scene.add(rig.root)

  // Added to the scene and not to the frog: a cloud stays where it was let out
  // while the animal responsible walks away from it.
  const puffs: PuffCloud = buildPuffs(options.colors.puff, options.colors.line)
  scene.add(puffs.root)

  // Home. It lies well behind the frog and writes no depth: the frog is solid
  // and drawn first, and the leaf goes round it.
  // Painted for a window with nothing behind it: a halo parts it from the desktop.
  const paints = lotusPaints(options.colors, { size: 512, most: 4, halo: HALO, fog: false })
  const pad: LilyPad = buildPad({ water: options.colors.water }, paints.album, calm)
  scene.add(pad.root)

  // ── The corner pond (M2-12) ─────────────────────────────────────────────
  // Plants and pods share their materials with the guests, one set a theme.
  const today = new Date()
  const daySeed = today.getFullYear() * 400 + today.getMonth() * 32 + today.getDate()
  const garden: Garden = createGarden(pad, paints, calm, daySeed)
  let quiet = false
  // Tết. The branch reaches in from the left edge whatever the screen; the
  // envelope is held to the belly, in the frog's own units.
  const blossom = createBlossom(paints, calm)
  scene.add(blossom.root)
  const envelope = buildEnvelope(paints)
  envelope.root.visible = false
  rig.body.add(envelope.root)
  let holdEnvelope = false
  // Dew on the home leaf, mornings only (architecture §"Sương và mưa trên lá").
  const beads = buildBeads({ leaf: options.colors.pad, eye: options.colors.eye, line: options.colors.line })
  scene.add(beads.mesh)
  let dew: Bead[] = []
  let dewDay = -1
  let dewShake = 0
  let dewCheckIn = 0
  let dewMoving = false
  const dewAt = (u: number, v: number, h: number, out: THREE.Vector3) => pad.leafPoint(u, v, h, out)
  /** The morning's drops, laid once a day; fewer as the morning goes on. */
  function tendDew() {
    const now = new Date()
    const hour = now.getHours() + now.getMinutes() / 60
    const day = now.getFullYear() * 400 + now.getMonth() * 32 + now.getDate()
    const left = calm ? 0 : dewLeft(hour)
    if (day !== dewDay) {
      dewDay = day
      dew = left > 0 ? layDew(day * 7 + 3, dewSurface(), PAD_R, Math.round(18 * left)) : []
    }
    // Drying in the sun: the smallest still drop goes first.
    const want = Math.round(18 * left)
    while (dew.length > want) {
      let small = 0
      for (let i = 1; i < dew.length; i += 1) if (dew[i].vol < dew[small].vol) small = i
      dew.splice(small, 1)
    }
    beads.update(pad.shown ? dew : [], dewAt)
  }
  function dewSurface() {
    return padSurface({ r: PAD_R, cup: onPad ? 4 : 0, roll: pad.roll(), frog: onPad })
  }

  // The week's guest, come by after a break.
  let visit: Visit | null = null
  /** Which way the guest is pointed out to the frog, and how long it watches. */
  function startVisit(kind: GuestKind) {
    if (calm || quiet || !pad.shown) return
    visit?.dispose()
    const flower = garden.perch()
    const water = new THREE.Vector3()
    const onLeaf = () => {
      pad.leafPoint(-PAD_R * 0.62, -PAD_R * 0.18, 0, water)
      return { x: water.x, y: water.y }
    }
    const flies = kind === 'dragonfly' || kind === 'butterfly' || kind === 'firefly' || kind === 'kingfisher'
    const follow = flies ? (flower ?? undefined) : kind === 'snail' ? onLeaf : undefined
    const at =
      flies
        ? (flower?.() ?? { x: pad.x - PAD_R * 0.6, y: pad.surfaceY() + 4 })
        : kind === 'snail'
          ? onLeaf()
          : { x: pad.x - PAD_R - 46, y: PAD_Y - 4 }
    const hour = new Date().getHours()
    visit = new Visit(paints, {
      kind,
      at,
      follow,
      width: window.innerWidth,
      petPx: PET_PX,
      night: hour >= 18 || hour < 6,
      seed: daySeed,
    })
    scene.add(visit.root)
  }

  // The boxes that take the pointer for the plants and the guest. They are
  // real elements, so the cursor and the hover come for free, and the
  // desktop is told about each one so a click there reaches this window.
  const plantHits: HTMLDivElement[] = []
  const plantItems: (Caption | null)[] = []
  const plantBoxes: (Box | null)[] = []
  const sentRegions = new Map<string, number[]>()
  let hovered: Caption | null = null
  let guestBox: Box | null = null
  const sameItem = (a: Caption, b: Caption) =>
    a.kind === 'plant' ? b.kind === 'plant' && a.plant.id === b.plant.id : b.kind === 'pod' && a.pod.id === b.pod.id
  /** Looked up by what it is: a plant that grows changes its place in the list. */
  const whereIs = (item: Caption) => () => plantBoxes[plantItems.findIndex((it) => it && sameItem(it, item))] ?? null
  function hitFor(i: number): HTMLDivElement {
    let el = plantHits[i]
    if (!el) {
      el = document.createElement('div')
      el.className = 'plant-hit'
      el.addEventListener('pointerenter', () => {
        hovered = plantItems[i]
        if (hovered) host.onCaption?.(hovered, whereIs(hovered))
      })
      el.addEventListener('pointerleave', () => {
        hovered = null
        host.onCaption?.(null)
      })
      el.addEventListener('pointerdown', (event) => {
        // A tap on a plant is a hand brushing it: it sways, nothing else.
        const y = window.innerHeight - GROUND_PX - event.clientY
        garden.stroke({ x: event.clientX - 14, y, t: 0 }, { x: event.clientX + 14, y, t: 0.03 })
      })
      hit.parentElement?.insertBefore(el, hit)
      plantHits[i] = el
    }
    return el
  }
  const guestHit = document.createElement('div')
  guestHit.className = 'plant-hit guest-hit'
  guestHit.addEventListener('pointerdown', () => {
    visit?.startle()
  })
  let onGuest = false
  guestHit.addEventListener('pointerenter', () => {
    onGuest = true
    host.onCaption?.({ kind: 'guest' }, () => guestBox)
  })
  guestHit.addEventListener('pointerleave', () => {
    onGuest = false
    host.onCaption?.(null)
  })
  hit.parentElement?.insertBefore(guestHit, hit)
  function region(name: string, x: number, y: number, w: number, h: number) {
    // Two pixels of slack: the plants sway in the water and are never quite where
    // they were, and their boxes have four to spare all round.
    const box = [x, y, w, h]
    const sent = sentRegions.get(name)
    if (sent?.every((v, i) => Math.abs(v - box[i]) < 2)) return
    sentRegions.set(name, box)
    host.onRegion?.(name, x, y, w, h)
  }
  function sendPlantHits() {
    const boxes = pad.shown ? garden.boxes(window.innerHeight - GROUND_PX) : []
    for (let i = 0; i < Math.max(boxes.length, plantHits.length); i += 1) {
      const el = hitFor(i)
      const b = boxes[i]
      plantItems[i] = b?.item ?? null
      plantBoxes[i] = b?.box ?? null
      if (!b) {
        el.style.display = 'none'
        region(`plant${i}`, 0, 0, 0, 0)
        continue
      }
      el.style.display = ''
      el.style.width = `${b.box.w}px`
      el.style.height = `${b.box.h}px`
      el.style.transform = `translate3d(${b.box.x}px, ${b.box.y}px, 0)`
      region(`plant${i}`, b.box.x, b.box.y, b.box.w, b.box.h)
    }
    // A caption for a plant that has just changed under the pointer.
    if (hovered) {
      const same = plantItems.find((it) => it && sameItem(it, hovered!))
      if (!same) {
        // Gone from under it: nothing will say the pointer left.
        hovered = null
        host.onCaption?.(null)
      } else if (same !== hovered) {
        hovered = same
        host.onCaption?.(same, whereIs(same))
      }
    }
    const g = visit?.bounds()
    if (g) {
      const top = window.innerHeight - GROUND_PX - g.top
      guestHit.style.display = ''
      guestHit.style.width = `${g.right - g.left}px`
      guestHit.style.height = `${g.top - g.bottom}px`
      guestHit.style.transform = `translate3d(${g.left}px, ${top}px, 0)`
      guestBox = { x: g.left, y: top, w: g.right - g.left, h: g.top - g.bottom }
      region('guest', g.left, top, g.right - g.left, g.top - g.bottom)
    } else {
      guestHit.style.display = 'none'
      guestBox = null
      if (onGuest) {
        onGuest = false
        host.onCaption?.(null)
      }
      region('guest', 0, 0, 0, 0)
    }
  }
  let sentPlantsAt = 0

  /**
   * A break's steps, acted out one at a time (UX §9, "Vòng đời một bông sen":
   * "Ếch làm bước đó: nhảy tới, chạm vào, cây nảy lên một cái rồi lớn thêm").
   */
  interface Chore {
    steps: PondStep[]
    at: string
    i: number
    phase: 'wait' | 'go' | 'touch' | 'row' | 'plant' | 'spin' | 'home'
    t: number
    spin: boolean
    played: boolean
    /** A harvest's pod is off its plant, and is still to go in the row. */
    picked: boolean
    guest?: GuestKind
    toward: number
  }
  let chore: Chore | null = null
  /** Side-on to the plant it is reaching for, or null to face you. */
  let choreFace: number | null = null
  const holdHand = new THREE.Vector3()
  const reachHand = new THREE.Vector3()
  const bellyAt = new THREE.Vector3()
  /** Plays every step at once: the frog is not home to act them out. */
  function finishChore(c: Chore) {
    for (let i = c.i + (c.played ? 1 : 0); i < c.steps.length; i += 1) garden.play(c.steps[i], c.at)
    chore = null
    choreFace = null
    if (c.guest) startVisit(c.guest)
  }
  /** On to the next step, or home after the last. */
  function nextStep(c: Chore) {
    c.i += 1
    c.played = false
    c.picked = false
    c.t = 0
    choreFace = null
    if (c.i >= c.steps.length) c.phase = 'home'
    else if (c.spin) {
      // Two steps for a break nobody asked for, and once round between.
      c.phase = 'spin'
      spinLeft = SPIN
    } else c.phase = 'go'
  }
  /** The pod in its hand is put in the row now, however far it had got. */
  function putDown(c: Chore) {
    garden.play(c.steps[c.i], c.at)
    c.played = true
    askedPose = null
    gestureLeft = 0
    nextStep(c)
  }
  function stepChore(dt: number) {
    const c = chore
    if (!c) return
    c.t += dt
    const step = c.steps[c.i]
    const settled = onPad && body.grounded && mode === 'idle'
    switch (c.phase) {
      case 'wait':
        // After the cheer, at home. Somewhere else for long — on a window,
        // being carried — and the pond just grows without it.
        if (cheer === null && gestureLeft <= 0 && settled) {
          c.phase = 'go'
          c.t = 0
          garden.gust(performance.now() / 1000, quiet)
        } else if (c.t > 8 || !pad.shown || calm) finishChore(c)
        return
      case 'go': {
        const where = garden.where(step)
        if (!where) {
          c.phase = 'touch'
          c.t = 0
          return
        }
        const edge = PAD_R - 24
        const tx = clamp(where.x, pad.x - edge, pad.x + edge)
        c.toward = Math.sign(where.x - body.x) || 1
        if (c.t <= dt * 1.5 && Math.abs(body.x - tx) > 14 && settled) {
          const shot = aimAt(tx, pad.surfaceY())
          if (shot) hop(shot.vx, shot.vy)
        }
        if ((c.t > 0.25 && settled) || c.t > 3) {
          c.phase = 'touch'
          c.t = 0
          c.played = false
          const w = garden.where(step)
          c.toward = w ? Math.sign(w.x - body.x) || 1 : 1
          choreFace = c.toward
          askedPose = 'reach'
          gestureLeft = 0.8
        }
        return
      }
      case 'touch':
        if (!c.played && !c.picked && c.t >= 0.32) {
          if (step.step === 'harvest') {
            host.onHarvest?.(step.seeds)
            // Knocked off its leaf just then: the row changes without it.
            if (!settled) {
              putDown(c)
              return
            }
            c.picked = true
            garden.pick(step)
            choreFace = null
            askedPose = 'holdUp'
            gestureLeft = 1.3
          } else {
            c.played = true
            garden.play(step, c.at)
          }
        }
        if (c.t >= (c.picked ? 1.5 : 1.0)) {
          if (c.picked) {
            c.phase = 'row'
            c.t = 0
          } else nextStep(c)
        }
        return
      case 'row': {
        // Back to the middle of the leaf, which the row stands just behind,
        // with the pod in its hand; and the oldest out, if the row is full.
        const far = Math.abs(body.x - pad.x) > 16
        if (far && settled) {
          const shot = aimAt(pad.x, pad.surfaceY())
          if (shot) hop(shot.vx, shot.vy)
        }
        askedPose = mode === 'air' ? null : 'holdUp'
        gestureLeft = 0.3
        if ((c.t > 0.35 && settled && !far) || c.t > 3) {
          // Carried off, or put down somewhere else: the row changes without it.
          if (!settled || far) {
            putDown(c)
            return
          }
          choreFace = 1
          askedPose = 'swap'
          c.phase = 'plant'
          // The arm has to get there before anything can come away in it.
          c.t = -0.35
          c.toward = 0
        }
        return
      }
      case 'plant':
        if (!settled) {
          putDown(c)
          return
        }
        askedPose = 'swap'
        gestureLeft = 0.3
        if (c.toward === 0 && c.t >= 0) {
          c.toward = 1
          // Nothing to pull: only the time the others take to move along.
          c.t = garden.makeRoom() ? 0 : PULL.end - 0.35
        }
        if (c.toward === 1 && c.t >= PULL.end + 0.1) {
          c.toward = 2
          c.t = 0
          garden.plant()
        }
        if (c.toward === 2) {
          askedPose = 'reach'
          if (!c.played && c.t >= PLANT_FOR) {
            c.played = true
            garden.play(step, c.at)
          }
          if (c.t >= PLANT_FOR + 0.35) nextStep(c)
        }
        return
      case 'spin':
        if (c.t >= SPIN + 0.15) {
          c.phase = 'go'
          c.t = 0
        }
        return
      case 'home':
        if (c.t <= dt * 1.5 && settled && Math.abs(body.x - pad.x) > 16) {
          const shot = aimAt(pad.x, pad.surfaceY())
          if (shot) hop(shot.vx, shot.vy)
        }
        if ((c.t > 0.3 && settled) || c.t > 3) {
          chore = null
          if (c.guest) startVisit(c.guest)
        }
        return
    }
  }

  // Where the leaf has been put, if anywhere. Kept as it was put, and clamped
  // into the screen each time it is placed, so a screen that shrinks and grows
  // back gives the leaf its spot back rather than leaving it where it was
  // squeezed to.
  let padSpot = loadPadSpot()
  /** The legal places for the leaf's middle on this screen. */
  function padRange() {
    const width = window.innerWidth
    const height = window.innerHeight
    return {
      left: PAD_R + 4,
      right: Math.max(PAD_R + 4, width - PAD_R - 4),
      // Low enough that a frog standing on it still has its head on screen,
      // with room for the arc a hop home comes in on.
      top: Math.max(0, height - GROUND_PX - PET_PX * 1.12 - PAD_Y - 100),
    }
  }
  function placePad() {
    const range = padRange()
    const want = padSpot ?? { x: window.innerWidth - PAD_INSET, y: 0 }
    pad.setAt(clamp(want.x, range.left, range.right), clamp(want.y, 0, range.top))
  }
  placePad()

  // ── State ────────────────────────────────────────────────────────────────

  // It wakes up at home. There used to be a remembered x — the frog stayed
  // wherever you last left it across a reload — and a home makes that the wrong
  // story: a frog that went back to its lily pad while the page was closed is a
  // better answer than one found still standing on a card.
  // Dinner. Added last, so it draws over everything — and it never depth-tests
  // against the frog anyway: a 6px insect disappearing behind an ear reads as a
  // dropped frame, not as something passing behind something.
  const fly: Fly = buildFly(options.colors.pupil, options.colors.puff)
  scene.add(fly.root)


  // On the web this asked whether the window was wide enough for a pond beside
  // the sidebar. A desktop always is; whether there is one is a setting.
  const pondFits = () => pondOn
  pad.setShown(pondFits())

  const body: Body = {
    // Without a pond it still starts on the pond's side of the screen.
    x: pondFits() ? pad.x : Math.max(96, window.innerWidth - 96),
    y: pondFits() ? pad.surfaceY() : 0,
    vx: 0,
    vy: 0,
    grounded: true,
  }
  const bounds: Bounds = { left: 0, right: 0, top: 0 }

  const squash: Spring = spring(1)
  const tilt: Spring = spring(0)
  const yaw: Spring = spring(0)
  /**
   * Which way the whole frog faces: 0 at you, ±π/2 side-on, π its back. The
   * action decides (arch. §7): it sits facing you, and turns side-on to jump,
   * to strike, or to swim, because those are things a frog does *towards*
   * something, and from the front all of them read as the frog getting bigger.
   */
  const turn: Spring = spring(0)
  let turnTarget = 0
  /** How it left the ground: a hop it chose, a throw, or a fall. */
  let airKind: 'hop' | 'fling' | 'fall' = 'fall'
  /** Seconds before the ground at which it gets its feet under it. */
  const GATHER = 0.19
  /** And how long after that it stays down on them, before turning to face you. */
  const LANDED = 0.15
  /** About to land: feet down, `touchdown`. */
  let gathered = false
  let touched = false
  let landLeft = 0
  /** What it could come down on this frame: see where `integrate` is called. */
  let landable: Platform[] = []
  /** How far round a strike turns it: short of side-on, π/2. */
  const STRIKE_TURN = 1.46
  const limbs = new PoseSpring('sit')
  /** A pose somebody asked for (a care cue, a reward), held until cleared. */
  let askedPose: PoseName | null = null
  /** How much longer a care gesture holds its pose. */
  let gestureLeft = 0
  /** The yawn, counting down from YAWN; it starts `yawnIn` (YAWN_AFTER) into the stretch. */
  let yawnIn = 0
  let yawnLeft = 0
  /** Rung 2–3: the window in use it was sent up onto. */
  let seat: Seat | null = null
  let seatTries = 0
  let seatMissing = 0
  /** Smaller while sat in a maximised window's title bar. */
  const size: Spring = spring(1)
  /** Rung 3, 0–1. */
  let drowsy = 0
  let drowsyNodIn = rand(20, 40)
  /** The celebration, waiting for it to get home (or for time to run out). */
  let cheer: { kind: 'prompted' | 'unprompted'; left: number } | null = null
  let spinLeft = 0
  const SPIN = 0.75
  let croakAgainIn = 0
  let dustOnLanding = false
  /** The mouth pushed open by a syllable of babble; falls back on its own. */
  let babble = 0
  /** Where the top of the head was last measured, above the feet, in px. */
  let headAbove = PET_PX * 0.92
  /**
   * The grab box, as offsets from the frog's feet: left, right, bottom, top.
   *
   * Facing you and sitting it is `hitSize`, the box it always had. Turned, or
   * with its legs out behind it in a leap, the drawing is a different shape,
   * and a box that stayed the sitting frog's would miss half of a frog that is
   * plainly there — so it is measured off the rig, a few times a second, while
   * it is anything else.
   */
  const hitBox = { l: -HIT_W / 2, r: HIT_W / 2, b: 0, t: HIT_H }
  let hitMeasuredAt = -1
  const measured = new THREE.Box3()
  const nod: Spring = spring(0)
  const throat: Spring = spring(0)
  const lid: Spring = spring(0)
  /**
   * How asleep it is, 0 to 1.
   *
   * Its own spring, and a very slack one, because this is the difference
   * between an animal dozing off and an eyelid animation: eyes go down over a
   * second or two and come up in a quarter of one. Rides *on top of* the blink
   * rather than replacing it, so a blink during a doze still shuts the eyes the
   * rest of the way.
   */
  const sleep: Spring = spring(0)

  let mode: Mode = 'idle'
  let breath = 0
  let squashTarget = 1
  let tiltTarget = 0
  let yawTarget = 0
  let nodTarget = 0

  let crouchLeft = 0
  let pending = { vx: 0, vy: 0 }

  let blinkIn = rand(1.5, 4)
  let blinkLeft = 0
  let blinksQueued = 0

  let actionIn = rand(18, 40)
  let poseLeft = 0

  let croakLeft = 0
  let croakPlan: CroakPlan | null = null

  /**
   * The indignity, in three beats.
   *
   * `fartIn` is the wind-up — a crouch before the event, because an action with
   * no anticipation reads as a glitch rather than as something the animal did.
   * `fartAfter` is the look around afterwards, which is the part that is
   * actually funny: the blast is a noise, the glance is a character.
   */
  let fartIn = 0
  let fartPlan: FartPlan | null = null
  let fartAfter = 0
  /**
   * The laugh, which waits for the fart to *finish*.
   *
   * Not at the blast: the blast is a surprise and the grin arrives after it
   * (rule 39a). A frog that laughs at the same instant it lets one go has not
   * noticed what it did yet. A flat 0.3s was not enough — the fart itself runs
   * 0.3 to 0.5 seconds, and up to a second when it is a long one, so the laugh
   * started *over* the noise every time and the two read as one event. The delay
   * is taken from the plan instead: always fart, then a beat, then the laugh,
   * however long that particular fart turned out to be.
   */
  let laughIn = 0
  /** The beat between the end of the noise and the start of the laugh. */
  const LAUGH_GAP = 0.22

  /**
   * Pull the face, shake, and laugh. Shared by the fart and by the listen
   * button in Cấu hình, so a preview shows the whole thing rather than playing
   * a noise at a frog that ignores it.
   */
  function grin(side: -1 | 1 = Math.random() < 0.5 ? -1 : 1, delay = 0.3) {
    smugSide = side
    // Held for the length of the laugh plus the beat before it starts, and a
    // little over so the face is still on when the sound stops rather than the
    // other way round.
    smugHold = delay + LAUGH_LENGTH + 0.25
    // Eyes open first, then the lids come down with the grin itself.
    lid.value = 0
    lid.velocity = 0
    blinkLeft = 0
    blinksQueued = 0
    nodTarget = -0.12
    tiltTarget = side * 0.14
    poseLeft = smugHold + 0.2
    laughIn = delay
  }
  /**
   * Where it has been asked to stand and hold something up, or null.
   *
   * The pronunciation coach asks for this (`askPresent`). While it is set the
   * frog stops being idle — no wandering off, no dozing, no hopping onto
   * cards — because an animal that walks away mid-sentence is not holding
   * anything up. `hold` is how far it has got into the pose, so arriving and
   * leaving are both a movement rather than a switch.
   */
  let spot: PresentSpot | null = null
  /** Whether `onOpen` has been told. Once per spot: it unrolls a scroll. */
  let tookHold = false
  const hold: Spring = spring(0)
  /** How far back it has lain: 0 sitting, 1 flat on its elbows. */
  /** The one surface that exists while a spot is being held, if it named one. */
  let ledge: Platform[] = []

  /** Kicked at the blast: the involuntary half — body rocks back, feet splay. */
  const blast: Spring = spring(0)
  /**
   * The voluntary half, and the funnier one.
   *
   * `blast` is surprise and is over in a third of a second. This is what
   * follows: eyes down to half-mast, one corner of the mouth up, head cocked.
   * Slack spring on purpose — it arrives a beat *after* the noise and outlasts
   * it by a second, because the joke is not the fart, it is the face afterwards.
   */
  const smug: Spring = spring(0)
  let smugSide = 1
  /**
   * How much longer the face has to keep it up.
   *
   * The grin is *held* rather than kicked. As a kick it decayed in about six
   * tenths of a second, which was right when it was the coda to a fart and
   * wrong once it had to carry a 1.33 second laugh: the mouth opened, shut, and
   * the laughing carried on without it.
   */
  let smugHold = 0

  const pokes: number[] = []

  /**
   * When the reader last did anything at all.
   *
   * Anything on the page counts — a pointer moving, a key, a wheel, a scroll —
   * and not just touching the frog: the point is that it dozes off when nobody
   * is *there*, and wakes because somebody is. Listeners are passive and do one
   * assignment, because `pointermove` fires a hundred times a second and this
   * has to cost nothing.
   */
  let lastStir = performance.now()
  /** Where the pointer was last seen, in world coordinates. */
  let gazeX = 0
  let gazeY = 0
  let gazeAt = 0
  /**
   * On the desktop the overlay is click-through, so it hears about the pointer
   * only while the pointer is over the frog. Everything else comes from the
   * Rust side, which watches the whole desktop, through `stirAt`.
   */
  let lastSample: Sample | null = null
  const stirAt = (x?: number, y?: number) => {
    lastStir = performance.now()
    // Only a pointer gives it something to look at. A key or a wheel wakes it;
    // it has no idea where a keystroke is.
    if (x === undefined || y === undefined) return
    gazeX = x
    gazeY = window.innerHeight - GROUND_PX - y
    gazeAt = lastStir
    // The pointer as a hand through the corner pond (`touch.ts`): plants it
    // passes are brushed, and coming near brings a gust.
    const sample: Sample = { x: gazeX, y: gazeY, t: lastStir / 1000 }
    if (lastSample && pad.shown) {
      garden.stroke(lastSample, sample)
      if (nearCorner(pad, gazeX, gazeY)) garden.gust(sample.t, quiet)
    }
    lastSample = sample
  }
  const stir = (event: Event) => {
    const point = event as PointerEvent
    if (typeof point.clientX !== 'number') stirAt()
    else stirAt(point.clientX, point.clientY)
  }
  const STIR_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll'] as const
  for (const kind of STIR_EVENTS) {
    window.addEventListener(kind, stir, { passive: true, capture: true })
  }
  /** Nothing for this long, and nothing to watch, and it nods off. */
  const DOZE_AFTER = 22

  /**
   * The hunt.
   *
   * `flyIn` counts down to the next visitor — rarely, because the whole value
   * of this is being *caught* looking at the corner at the right moment; a frog
   * eating something every twenty seconds is a screensaver. `hunt` is the
   * cooldown after a strike, so a miss is not followed by six more in a second.
   */
  let flyIn = rand(40, 95)
  let hunt = 0

  /** The wait before the next fly, at the current setting. */
  const nextFly = () => (flyRate > 0 ? rand(40, 95) / flyRate : Number.POSITIVE_INFINITY)
  /** The noise it makes, while it is making it. */
  let buzz: Buzz | null = null

  function hush(bitten: boolean) {
    buzz?.stop(bitten)
    buzz = null
  }
  /**
   * A strike: turning to the fly and opening its mouth, the tongue on its way
   * out, stuck to what it hit, and coming home. `null` is a shut mouth. How far
   * out and how slack at any moment is `tongueAt`'s to say.
   */
  let tonguePhase: 'aim' | 'out' | 'stick' | 'back' | null = null
  /** Seconds since the strike began. */
  let tongueT = 0
  /** Where the tip is going, in the room, and which way the frog faces for it. */
  let tongueTo = { x: 0, y: 0 }
  let tongueSide: 1 | -1 = 1
  let caught = false

  /** Still chewing, in seconds. */
  let chewLeft = 0

  /**
   * How far the mouth is open, whatever is opening it.
   *
   * Three things do, and they are a maximum rather than a sum: two of them at
   * once is not twice as open, it is as open as the wider one. A laughing frog
   * that is also swallowing a fly should not tear its face.
   */
  function gapeOf(sly: number, said: number, now: number): number {
    // Laughing: held part open by the grin, pushed the rest of the way by each
    // syllable of the recording. Closing fully between syllables at seven a
    // second would flap; not moving at all is a puppet.
    const laughing = sly * (said > 0 ? 0.42 + 0.58 * said : 0.85 + 0.15 * Math.sin(now * 0.025))
    // Striking: a tongue comes out of an open mouth. It is already wide as the
    // tongue leaves and shuts as it comes back in — with something on it.
    const striking = tonguePhase !== null ? tongueAt(tongueT).gape : 0
    // Chewing: a few fast pulses afterwards, because something that swallows a
    // fly whole and goes straight back to sitting there did not eat anything.
    const chewing = chewLeft > 0 ? 0.3 + 0.18 * Math.sin(now * 0.045) : 0
    // Yawning: wide, slow, and shut again — the stretch's best moment.
    const yawning = yawnLeft > 0 ? 0.95 * Math.sin((Math.PI * (YAWN - yawnLeft)) / YAWN) : 0
    return Math.max(laughing, striking, chewing, yawning, babble)
  }

  /** How far it can reach. Measured from the mouth, not from the feet. */
  const REACH = 165
  const MOUTH_UP = PET_PX * 0.6

  /** Is a fly at (x, y) one the tongue can get to without passing through the frog? */
  function strikable(x: number, y: number, side: number): boolean {
    // Where the mouth will be once it has turned that way.
    const ahead = (x - body.x) * side - PET_PX * 0.5
    const up = y - (body.y + PET_PX * 0.52)
    return Math.hypot(ahead, up) < REACH && (ahead > 6 || up > PET_PX * 0.75) && ahead > -PET_PX * 0.4
  }

  /**
   * See it, turn to it, and open up. The tongue leaves at the end of this and
   * not at the start: fired on the spot it came out of a frog still facing you,
   * from the middle of its forehead, and was home before the head was round.
   */
  function strike(side: 1 | -1) {
    tonguePhase = 'aim'
    tongueT = 0
    tongueSide = side
    caught = false
    hunt = 2.6
    // Eyes wide: whatever the blink was doing, it stops.
    blinkLeft = 0
    blinksQueued = 0
    lid.value = 0
    lid.velocity = 0
  }

  /** The strike, one frame on. */
  function stepTongue(dt: number) {
    if (tonguePhase === null) return
    tongueT += dt
    if (tonguePhase === 'aim') {
      squashTarget = Math.min(squashTarget, 0.9)
      // Nose up at it, or down: a little, since the feet lean with the rest.
      const up = fly.y - (body.y + PET_PX * 0.52)
      tiltTarget = tongueSide * clamp(up * 0.0011, -0.06, 0.13)
      poseLeft = Math.max(poseLeft, 0.5)
      if (mode !== 'idle' || !body.grounded) {
        tonguePhase = null
        return
      }
      if (tongueT < AIM) return
      // The aim is taken here, once, and not corrected on the way out — a
      // tongue that follows its target is a homing missile, and the miss is
      // half the charm. A fly that has gone while the frog was turning is let
      // go of: the mouth shuts, and it will try again.
      if (!fly.active || !fly.hovering || !strikable(fly.x, fly.y, tongueSide)) {
        tonguePhase = null
        hunt = 0.5
        return
      }
      // Past it by half the pad on the end, so the pad lands on the fly.
      const mouthX = body.x + tongueSide * PET_PX * 0.5
      const mouthY = body.y + PET_PX * 0.52
      const away = Math.hypot(fly.x - mouthX, fly.y - mouthY) || 1
      const past = 1 + (PAD * PET_PX) / away
      tongueTo = { x: mouthX + (fly.x - mouthX) * past, y: mouthY + (fly.y - mouthY) * past }
      tonguePhase = 'out'
      squash.velocity += 2.6
    }
    if (tonguePhase === 'out' && tongueT >= AIM + OUT) {
      tonguePhase = 'stick'
      caught = fly.active && Math.hypot(fly.x - tongueTo.x, fly.y - tongueTo.y) < 30
      if (caught) hush(true)
    }
    if (tonguePhase === 'stick' && tongueT >= AIM + OUT + STICK) tonguePhase = 'back'
    if (tonguePhase === 'back' && tongueT >= AIM + OUT + STICK + BACK) {
      tonguePhase = null
      if (caught) {
        fly.eaten()
        // The swallow: the throat bulges once and goes down, then a pleased
        // little nod. The sac is already rigged for the croak — this is the
        // same muscle doing the other thing it does.
        chewLeft = 0.55
        throat.velocity += 9
        squash.velocity -= 2.4
        blink(2)
        nodTarget = -0.22
        poseLeft = 0.9
      } else {
        // Missed. Blinks, and looks where it went.
        blink(1)
        look(rand(0.25, 0.45) * (fly.x < body.x ? -1 : 1), 1.2)
      }
    }
  }

  /**
   * The card the frog is standing on, and how far in from its left edge.
   *
   * Kept as an offset and not as a coordinate because the page scrolls under
   * the pet: a frog that sat at x=700 would stay at x=700 while the card it was
   * sitting on slid away beneath it. Holding the offset instead makes it ride.
   */
  let perch: Platform | null = null
  let reseatAt = -Infinity
  let perchDx = 0
  let platforms: Platform[] = []
  let scanIn = 0

  /**
   * The lily pad seen as something to stand on.
   *
   * One object, reused: its `y` is rewritten every frame because the leaf bobs,
   * and the array below holds this same reference, so the physics sees the
   * surface where it actually is this frame rather than where it was when the
   * cards were last scanned.
   */
  const padPlatform: Platform = {
    id: null,
    left: pad.left,
    right: pad.right,
    y: 0,
    // Not one-way: see `Platform.solid`. Nothing can be under a lily pad —
    // to the depth of the water it floats on, and no further: lifted off the
    // taskbar, what is under it is the desktop (see `Platform.depth`).
    solid: true,
    depth: PAD_Y + 12,
  }
  let onPad = pondFits()
  let padDx = 0
  if (onPad) pad.setLoad(true)

  /** Put the pond away, or bring it back, and deal with whoever was on it. */
  function applyPond() {
    pad.setShown(pondFits())
    if (!pad.shown && onPad) {
      // Standing on a leaf that has just been taken away: fall.
      onPad = false
      body.grounded = false
      mode = 'air'
    }
  }

  /**
   * Off the leaf.
   *
   * `push` is the speed the frog leaves with, and it matters: a frog springing
   * off a floating leaf drives it *down* first, and only then does the leaf
   * come back up now that nothing is standing on it. Lifted off by hand — a
   * drag — there is no push, so the leaf simply rises, which is also right.
   */
  function leavePad(push = 0) {
    if (!onPad) return
    onPad = false
    pad.setLoad(false)
    if (push > 0) {
      pad.kick(push)
      kickDew(dew, Math.min(1, push / 600))
      dewMoving = true
    }
  }

  const groundY = () => window.innerHeight - GROUND_PX

  /**
   * The highest a perch may be, in world y: above it the frog's head would be
   * cut off by the top of the overlay.
   */
  const ceiling = () =>
    seat ? window.innerHeight - GROUND_PX - PET_PX * SEAT_HEAD * seat.scale : bounds.top

  // The web app made the card under a landing give a few pixels (rule 41 there)
  // by writing a transform to it. Here the card is somebody else's window, and
  // moving another program's window because a frog landed on it is not a
  // liberty this app takes — so the give is drawn instead, by `dent.ts`, and
  // the frog sinks into it.

  /**
   * The surface under (x, y): the highest card it is over, or the floor.
   *
   * Used for the contact shadow, which has to be on the thing being stood over
   * rather than always on the floor — a frog hopping across a card with its
   * shadow left behind on the page reads as a cut-out, and the shadow is most
   * of what says it is a solid object at all.
   */
  function floorUnder(x: number, y: number, among: Platform[] = platforms): number {
    let best = 0
    for (const p of among) {
      if (x < p.left + PERCH_INSET || x > p.right - PERCH_INSET) continue
      if (p.y <= y + 1 && p.y > best) best = p.y
    }
    return best
  }

  /**
   * The launch that lands on (x, y), or null if it would take a silly throw.
   *
   * Solves the ballistic arc rather than picking a velocity and hoping: an
   * apex a little above the target, then the later root of the fall, which is
   * the one where the frog is coming *down* onto the card. Coming down is what
   * makes a one-way platform catch it, and also what looks like landing rather
   * than clipping through.
   */
  function aimAt(x: number, y: number): { vx: number; vy: number } | null {
    const dy = y - body.y
    // Under the room's ceiling: a seat in a maximised window's title bar is
    // only a few pixels below it, and an arc that would have to go through the
    // top of the screen would bounce off it instead of landing.
    const apex = Math.min(Math.max(dy + 95, 130), ceiling() - body.y - 2)
    if (apex < dy + 6) return null
    const vy = Math.sqrt(2 * GRAVITY * apex)
    const disc = vy * vy - 2 * GRAVITY * dy
    if (disc <= 0) return null
    const t = (vy + Math.sqrt(disc)) / GRAVITY
    const vx = (x - body.x) / t
    return Math.abs(vx) > 950 ? null : { vx, vy }
  }

  // ── Behaviour ────────────────────────────────────────────────────────────

  /**
   * `asked` is a croak somebody poked out of it, and it is allowed to talk over
   * the reading: they prodded the frog while a passage was playing, so they
   * asked for both. An idle croak did not ask for anything.
   */
  function croak(asked = false) {
    croakPlan = planCroak()
    croakLeft = croakPlan.duration
    // The plan is made whether or not it can be heard. A muted frog still has
    // to inflate its throat, or it reads as broken rather than as quiet.
    if (sound && (asked || !reading())) playCroak(croakPlan)
  }

  /** Crouch, then launch. The crouch is the part that sells it. */
  function hop(vx: number, vy: number) {
    if (mode === 'held') return
    homeward = false
    mode = 'crouch'
    crouchLeft = 0.16
    pending = { vx, vy }
  }

  /**
   * Try to hop onto a card. Aims near an end of it about half the time — that
   * is where the paper bends, and a frog that only ever lands in the middle of
   * things never shows you the best thing it does.
   */
  function hopToCard(): boolean {
    const reachable = platforms.filter(
      (p) => p !== perch && Math.abs((p.left + p.right) / 2 - body.x) < 620,
    )
    if (!reachable.length) return false
    const card = reachable[Math.floor(Math.random() * reachable.length)]
    const inset = PERCH_INSET + 4
    const span = Math.max(0, card.right - card.left - inset * 2)
    let x: number
    if (Math.random() < 0.5 && span > 90) {
      const end = Math.random() < 0.5 ? card.left + inset : card.right - inset
      x = end + (end === card.left + inset ? 1 : -1) * rand(0, 34)
    } else {
      x = card.left + inset + Math.random() * span
    }
    const shot = aimAt(x, card.y)
    if (!shot) return false
    hop(shot.vx, shot.vy)
    return true
  }

  /**
   * Go home — when there is a home to go to.
   *
   * One hop when the arc allows it, and otherwise a hop *towards* home, which
   * is the interesting half: from the far side of a wide window the leaf is out
   * of range, so the frog covers the distance over two or three idle actions
   * and arrives a minute later. Nothing tracks that journey — each hop only
   * knows which way home is — and that is exactly what it looks like. Going of
   * its own accord, that is: sent home, it keeps at it (`headHome`), in longer
   * hops.
   */
  function goHome(sent = false): boolean {
    if (onPad || !pad.shown) return false
    const shot = aimAt(pad.x + rand(-26, 26), pad.surfaceY())
    if (shot) {
      hop(shot.vx, shot.vy)
      // An aimed shot falls past every window between here and the leaf, and
      // a one-way floor catches anything falling through it: from a block
      // halfway up the screen, the way home went up and stopped on the next
      // block above. Bound for home, the leaf is the only floor there is.
      homeward = true
      return true
    }
    const way = pad.x < body.x ? -1 : 1
    if (sent) {
      const rise = rand(660, 780)
      hop(way * Math.min(rand(520, 640), (Math.abs(pad.x - body.x) * GRAVITY) / (2 * rise)), rise)
    } else hop(way * rand(340, 480), rand(520, 660))
    return true
  }

  /**
   * Sent home — called, or its leaf has been put down somewhere else — it hops
   * until it is on its leaf, however far that is and whatever it lands on in
   * between. In the air when it is called, it starts when it is down.
   */
  function headHome(): boolean {
    bound = !onPad && pad.shown
    boundIn = 0
    boundHops = 0
    return bound
  }

  /**
   * The cheer itself (UX 7, "Chào đón trở lại"): arms up and a croak; nobody
   * having asked, once round on the spot and a second croak.
   */
  function cheerNow(kind: 'prompted' | 'unprompted') {
    askedPose = 'cheer'
    gestureLeft = 1.3
    croak()
    if (kind === 'unprompted') {
      if (!calm) spinLeft = SPIN
      croakAgainIn = 0.45
    }
  }

  function fart() {
    if (calm || fartIn > 0) return
    fartPlan = planFart()
    fartIn = 0.22
  }

  function blink(times = 1) {
    blinksQueued = times
    blinkLeft = 0.07
  }

  function look(direction: number, seconds = 1.6) {
    yawTarget = direction
    poseLeft = seconds
  }

  /** What it does when nobody has touched it for half a minute. */
  function idleAction() {
    if (calm) return
    // Home first. A pet with a home it never goes back to does not have one —
    // the leaf would just be scenery it happens to be standing near.
    if (!onPad && Math.random() < 0.34 && goHome()) return
    const roll = Math.random()
    if (roll < 0.34) look(rand(0.22, 0.5) * (Math.random() < 0.5 ? -1 : 1))
    else if (roll < 0.52) hop(0, rand(330, 430))
    else if (roll < 0.86) {
      // Prefer a card. Falls through to a plain hop when there is none in
      // reach, which is most of the Learn screen and all of an empty page.
      if (!hopToCard()) hop(rand(90, 210) * (Math.random() < 0.5 ? -1 : 1), rand(460, 600))
    } else if (roll < 0.93) croak()
    // Rolled against the setting rather than gated by it: at `high` it takes
    // the croak's share as well, which is what "more often" has to mean when
    // the actions are competing for the same eighteen seconds.
    else if (Math.random() < 0.28 * fartRate) fart()
    else croak()
  }

  /**
   * A poke. Never the same thing twice in a row if it can be helped: an animal
   * that answers one gesture with one response stops being an animal after
   * about three presses and becomes a button.
   */
  function poke(fromX: number) {
    const now = performance.now()
    pokes.push(now)
    while (pokes.length && now - pokes[0] > 6000) pokes.shift()

    const away = body.x < fromX ? -1 : 1

    if (pokes.length >= 4) {
      // Enough. It leaves.
      pokes.length = 0
      croak(true)
      hop(away * rand(420, 620), rand(1050, 1320))
      look(away * 0.4, 1.2)
      return
    }

    const roll = Math.random()
    if (roll < 0.38) {
      croak(true)
      squash.velocity -= 3.4
    } else if (roll < 0.63) {
      hop(away * rand(120, 280), rand(760, 980))
      if (Math.random() < 0.4) croak(true)
    } else if (roll < 0.84) {
      blink(2)
      yawTarget = 0
      nodTarget = -0.16
      poseLeft = 0.9
    } else if (roll < 0.93) {
      tiltTarget = rand(0.22, 0.36) * (Math.random() < 0.5 ? -1 : 1)
      look(tiltTarget * 0.8, 1.3)
      poseLeft = 1.3
    } else {
      fart()
    }
  }

  // ── Pointer ──────────────────────────────────────────────────────────────

  let dragging = false
  let pointerId = -1
  let targetX = 0
  let targetY = 0
  let grabDx = 0
  let grabDy = 0
  let downAt = 0
  let downX = 0
  let downY = 0
  /**
   * A smoothed pointer velocity, in pixels per second.
   *
   * Measured against the clock and not against an assumed event rate: a mouse
   * reports at 125Hz, a 240Hz gaming mouse at 240, a trackpad coalesces, and a
   * touch screen does whatever it likes. Multiplying a per-event delta by a
   * guessed 60 makes the same gesture throw the frog twice as hard on one
   * machine as on another, which is exactly the kind of bug nobody reports
   * because it just feels wrong on their computer.
   *
   * Smoothed because the last two events on their own are mostly jitter, and a
   * throw that reads the jitter puts the frog through the ceiling.
   */
  let flingX = 0
  let flingY = 0
  let movedAt = 0

  const toWorld = (event: PointerEvent) => ({
    x: event.clientX,
    y: window.innerHeight - GROUND_PX - event.clientY,
  })

  function onDown(event: PointerEvent) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    const point = toWorld(event)
    dragging = true
    pointerId = event.pointerId
    mode = 'held'
    homeward = false
    bound = false
    perch = null
    leavePad()
    homeIn = 0
    body.grounded = false
    // Grab it where it was grabbed, not by its centre — a pet that snaps to the
    // middle of the cursor the instant you touch it feels like a dragged icon.
    grabDx = body.x - point.x
    grabDy = body.y - point.y
    targetX = point.x + grabDx
    targetY = point.y + grabDy
    downAt = performance.now()
    downX = event.clientX
    downY = event.clientY
    flingX = 0
    flingY = 0
    movedAt = downAt
    try {
      hit.setPointerCapture(event.pointerId)
    } catch {
      // Some pointer ids cannot be captured. The drag still works; it just
      // ends early if the pointer leaves the box.
    }
    hit.classList.add('is-held')
    watchDrag()
    event.preventDefault()
  }

  function onMove(event: PointerEvent) {
    if (!dragging || event.pointerId !== pointerId) return
    // The button is already up and the `pointerup` went somewhere else: end
    // the drag here, or the frog stays held and the whole overlay keeps
    // taking the mouse until something else happens to end it.
    if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
      onUp(event)
      return
    }
    const point = toWorld(event)
    const nextX = point.x + grabDx
    const nextY = point.y + grabDy
    const now = performance.now()
    // Floored at 4ms: two events in the same millisecond would otherwise
    // divide by nothing and report an infinite throw.
    const gap = Math.max(4, now - movedAt) / 1000
    movedAt = now
    flingX = flingX * 0.7 + ((nextX - targetX) / gap) * 0.3
    flingY = flingY * 0.7 + ((nextY - targetY) / gap) * 0.3
    targetX = nextX
    targetY = nextY
    event.preventDefault()
  }

  function onUp(event: PointerEvent) {
    if (!dragging || event.pointerId !== pointerId) return
    dragging = false
    pointerId = -1
    hit.classList.remove('is-held')
    unwatchDrag()
    try {
      hit.releasePointerCapture(event.pointerId)
    } catch {
      // The capture is already gone; nothing to do.
    }

    const travel = Math.hypot(event.clientX - downX, event.clientY - downY)
    const held = performance.now() - downAt
    mode = 'air'
    body.grounded = false

    if (travel < 7 && held < 320) {
      // Not a drag. A poke — and it should not also get thrown.
      body.vx = 0
      body.vy = 0
      poke(event.clientX)
      host.onPoke?.()
      return
    }

    // The throw is the hand's speed *at the moment of letting go*, and a hand
    // that stopped a while ago is not moving. No event says so — a mouse held
    // still sends nothing — so the last measured speed is faded by how long it
    // has been since the last move. Without this, dragging the frog up to a
    // ledge, pausing over it, and letting go threw it at the speed of the
    // drag: over the ledge it was placed on, onto whatever was above.
    const still = performance.now() - movedAt
    const fade = still > 150 ? 0 : Math.exp(-still / 45)
    body.vx = clamp(flingX * fade, -1900, 1900)
    body.vy = clamp(flingY * fade, -1900, 1900)
    const speed = Math.hypot(body.vx, body.vy)
    airKind = speed > 500 ? 'fling' : 'fall'
    if (speed > FLICK) host.onFlick?.(speed)
  }

  /**
   * The drag listens on the window, not on the grab box.
   *
   * The frog deliberately lags behind the cursor — that swing is most of what
   * makes it feel like something with weight — so within a few pixels of
   * starting a drag the pointer is no longer over the box it started on.
   * `setPointerCapture` is supposed to cover that, and usually does, but when
   * it does not the failure is silent and total: `pointermove` stops arriving,
   * the frog freezes, and `pointerup` never lands either, so it stays stuck in
   * `held` forever and cannot be picked up again for the rest of the session.
   *
   * Window listeners, attached for the life of the gesture, cannot miss. The
   * capture is still requested because it also stops the page selecting text
   * under the drag, but nothing now depends on it working.
   */
  function watchDrag() {
    host.onDrag(true)
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onUp, true)
    window.addEventListener('blur', onLost)
  }

  function unwatchDrag() {
    host.onDrag(false)
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onUp, true)
    window.removeEventListener('pointercancel', onUp, true)
    window.removeEventListener('blur', onLost)
  }

  /** Alt-tabbing mid-drag drops the frog rather than carrying it off-screen. */
  function onLost() {
    if (!dragging) return
    dragging = false
    pointerId = -1
    hit.classList.remove('is-held')
    unwatchDrag()
    mode = 'air'
    body.grounded = false
    body.vx = 0
    body.vy = 0
  }

  hit.addEventListener('pointerdown', onDown)
  // The hover caption (UX 11). The overlay only hears the pointer while it is
  // over a region that takes the mouse, which the frog's box is.
  const onEnter = () => host.onHover?.(true)
  const onLeave = () => host.onHover?.(false)
  hit.addEventListener('pointerenter', onEnter)
  hit.addEventListener('pointerleave', onLeave)

  // ── The leaf, picked up ─────────────────────────────────────────────────
  //
  // Its own grab target, an ellipse the shape of the leaf as drawn, and *under*
  // the frog's: where the two overlap — the frog sitting on it — the frog is
  // what gets picked up, because that is the thing being aimed at.
  //
  // Free, as asked: no physics, no snapping, no fling. The leaf goes where it
  // is put, at any height, and a frog sitting on it is carried along. Put down,
  // it gives a small splash, and the spot is remembered — and since everything
  // that sends the frog home asks the leaf where it is, the frog finds the new
  // spot without being told.
  const padHit = document.createElement('div')
  padHit.className = 'pad-hit'
  padHit.style.width = `${PAD_R * 2}px`
  padHit.style.height = `${PAD_RY * 2}px`
  hit.parentElement?.insertBefore(padHit, hit)
  let padHeld = false
  /** Seconds until it goes to see where its leaf was put; 0 for not asked. */
  let homeIn = 0
  /** In the air on an aimed shot at the leaf: nothing else is landable. */
  let homeward = false
  /** Sent home and not there yet (`headHome`); seconds to its next hop, and how many it has made. */
  let bound = false
  let boundIn = 0
  let boundHops = 0
  let padPointer = -1
  let padGrabDx = 0
  let padGrabDy = 0

  /**
   * Its home has just been picked up from under it. It does not sit there and
   * get carried: the eyes go round, and it jumps clear — towards a window it
   * can reach if there is one, otherwise off the side with more room. Being
   * carried off on a leaf in somebody's hand is what an ornament does.
   *
   * The crouch is half the usual length: this is a startle, not a decision.
   */
  function startle() {
    if (calm || !onPad || mode === 'held' || mode === 'crouch' || !body.grounded) return
    homeIn = 0
    blast.velocity += 22
    if (Math.random() < 0.5) croak(true)
    const near = platforms.filter(
      (p) => p !== padPlatform && Math.abs((p.left + p.right) / 2 - body.x) < 520,
    )
    const card = near.length ? near[Math.floor(Math.random() * near.length)] : null
    const inset = PERCH_INSET + 6
    const shot = card
      ? aimAt(clamp(body.x, card.left + inset, card.right - inset), card.y)
      : null
    if (shot) {
      hop(shot.vx, shot.vy)
    } else {
      const roomLeft = body.x - bounds.left
      const roomRight = bounds.right - body.x
      const away = roomRight > roomLeft ? 1 : -1
      hop(away * rand(260, 420), rand(820, 1000))
    }
    crouchLeft = 0.08
    look(0, 0.6)
  }

  // Two presses close together in time and place are a double-click — the
  // way into the big pond — and not the start of a drag (R8). The first press
  // has already begun a drag by then, but one that has not moved the leaf.
  let padDownAt = 0
  let padDownX = 0
  let padDownY = 0
  function onPadDown(event: PointerEvent) {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    if (!pad.shown || dragging) return
    const point = toWorld(event)
    const at = performance.now()
    if (at - padDownAt < 400 && Math.hypot(point.x - padDownX, point.y - padDownY) < 8) {
      padDownAt = 0
      event.preventDefault()
      host.onPadDouble?.()
      return
    }
    padDownAt = at
    padDownX = point.x
    padDownY = point.y
    startle()
    homeIn = 0
    padHeld = true
    padPointer = event.pointerId
    padGrabDx = pad.x - point.x
    padGrabDy = pad.y - point.y
    try {
      padHit.setPointerCapture(event.pointerId)
    } catch {
      // As for the frog: the window listeners below do not depend on it.
    }
    padHit.classList.add('is-held')
    host.onDrag(true)
    window.addEventListener('pointermove', onPadMove, true)
    window.addEventListener('pointerup', onPadUp, true)
    window.addEventListener('pointercancel', onPadUp, true)
    window.addEventListener('blur', onPadLost)
    event.preventDefault()
  }

  function movePadTo(x: number, y: number) {
    const range = padRange()
    pad.setAt(clamp(x, range.left, range.right), clamp(y, 0, range.top))
    padPlatform.left = pad.left
    padPlatform.right = pad.right
  }

  function onPadMove(event: PointerEvent) {
    if (!padHeld || event.pointerId !== padPointer) return
    if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
      onPadUp(event)
      return
    }
    const point = toWorld(event)
    movePadTo(point.x + padGrabDx, point.y + padGrabDy)
    event.preventDefault()
  }

  function endPadDrag() {
    padHeld = false
    padPointer = -1
    padHit.classList.remove('is-held')
    host.onDrag(false)
    window.removeEventListener('pointermove', onPadMove, true)
    window.removeEventListener('pointerup', onPadUp, true)
    window.removeEventListener('pointercancel', onPadUp, true)
    window.removeEventListener('blur', onPadLost)
  }

  function onPadUp(event: PointerEvent) {
    if (!padHeld || event.pointerId !== padPointer) return
    try {
      padHit.releasePointerCapture(event.pointerId)
    } catch {
      // Already gone.
    }
    endPadDrag()
    // Kept as put, not as clamped: see `padSpot`.
    padSpot = { x: pad.x, y: pad.y }
    savePadSpot(padSpot)
    pad.splash(0.25)
    // It watched where its home went, so it goes there — after a beat to take
    // in the new spot, because a frog already in the air as the leaf lands was
    // following the hand, not the leaf.
    if (!onPad && !calm) homeIn = rand(1.2, 2.4)
  }

  function onPadLost() {
    if (!padHeld) return
    endPadDrag()
    padSpot = { x: pad.x, y: pad.y }
    savePadSpot(padSpot)
  }

  padHit.addEventListener('pointerdown', onPadDown)
  let sentPad = ''
  let sentPadAt = 0

  onLaughAsked(() => grin())
  const takeSpot = (next: PresentSpot | null) => {
    const leaving = spot
    spot = next
    tookHold = false
    if (next === null) {
      // Sit up and go home, if that is what was asked for. The pose unwinds on
      // its spring either way, so the getting up is a movement and not a cut.
      if (leaving?.homeAfter) headHome()
      return
    }
    // Whatever it was doing stops: perched on a card, sitting on its leaf, or
    // halfway through a pose it took for some other reason.
    bound = false
    perch = null
    leavePad(240)
    poseLeft = 0
  }
  onPresentAsked(takeSpot)

  /** Somewhere on the page it has been asked to watch. Lowest of the three. */
  let watchPoint: LookAt | null = null
  const takeLook = (at: LookAt | null) => {
    watchPoint = at
  }
  onLookAsked(takeLook)

  // ── Layout ───────────────────────────────────────────────────────────────

  function resize() {
    const width = window.innerWidth
    const height = window.innerHeight
    if (pad.shown !== pondFits()) applyPond()
    // `true`: let three write the CSS size too. A canvas left to its intrinsic
    // size lays out at its pixel-ratio buffer size, which on any display above
    // 100% scaling is bigger than the window — see the note in index.css.
    renderer.setSize(width, height, true)
    camera.left = 0
    camera.right = width
    camera.top = height - GROUND_PX
    camera.bottom = -GROUND_PX
    camera.updateProjectionMatrix()
    // 0.625 is where the haunches actually end; the rest is the halo plus
    // enough not to have the frog pressed flat against the glass.
    bounds.left = PET_PX * 0.7
    bounds.right = width - PET_PX * 0.7
    bounds.top = height - GROUND_PX - PET_PX * 1.12
    // Placed again: a leaf never moved follows the right wall, one that was put
    // somewhere is kept on the screen. A frog on it rides it (see the frame).
    placePad()
    padPlatform.left = pad.left
    padPlatform.right = pad.right
    body.x = clamp(body.x, bounds.left, bounds.right)
    body.y = clamp(body.y, 0, bounds.top)
  }
  resize()
  window.addEventListener('resize', resize)

  // ── Loop ─────────────────────────────────────────────────────────────────

  let frame = 0
  let last = performance.now()
  // Starts past the throttle interval on purpose. Nothing has been drawn into
  // the canvas yet, and a frog that is resting is exactly the case the throttle
  // below skips — so without this the very first frame is the one frame that
  // gets held back, and the pet is invisible until something happens to it.
  let sinceRender = 1

  function step(now: number) {
    frame = requestAnimationFrame(step)
    // A backgrounded tab hands back a delta measured in seconds. Clamped, or
    // one alt-tab launches the frog through the ceiling.
    const dt = Math.min(0.033, (now - last) / 1000)
    last = now

    /** Standing where it was asked to stand, with the walking done. */
    let settledHere = false

    // ── timers
    // The care gestures (rung 1, a cheer, dusting off): a pose held, then
    // given back to whatever the frog is doing.
    if (gestureLeft > 0) {
      gestureLeft -= dt
      if (gestureLeft <= 0) askedPose = null
    }
    if (yawnIn > 0) {
      yawnIn -= dt
      if (yawnIn <= 0) {
        yawnLeft = YAWN
        if (sound && !reading()) playYawn()
      }
    } else if (yawnLeft > 0) yawnLeft = Math.max(0, yawnLeft - dt)
    babble = Math.max(0, babble - dt * 4.5)
    if (spinLeft > 0) spinLeft = Math.max(0, spinLeft - dt)
    if (croakAgainIn > 0) {
      croakAgainIn -= dt
      if (croakAgainIn <= 0) croak()
    }
    if (cheer) {
      cheer.left -= dt
      // Home, or as near as it got: the cheer is for the break, not for the leaf.
      if ((onPad && body.grounded && mode === 'idle') || cheer.left <= 0) {
        const kind = cheer.kind
        cheer = null
        cheerNow(kind)
      }
    }
    if (drowsy > 0 && !calm) {
      drowsyNodIn -= dt
      if (drowsyNodIn <= 0) {
        drowsyNodIn = rand(20, 40)
        nodTarget = 0.2 * drowsy
        poseLeft = 0.9
      }
    }
    if (poseLeft > 0) {
      poseLeft -= dt
      if (poseLeft <= 0) {
        yawTarget = 0
        nodTarget = 0
        tiltTarget = 0
      }
    }

    if (blinkLeft > 0) {
      blinkLeft -= dt
      if (blinkLeft <= 0) {
        blinksQueued -= 1
        if (blinksQueued > 0) blinkLeft = 0.07
      }
    } else if (!calm) {
      // A blink is an eye that is open shutting for a moment. Most of the way
      // shut already, there is nothing much to blink, so they come far apart.
      blinkIn -= dt * (1 - 0.8 * sleep.value)
      if (blinkIn <= 0) {
        blink(Math.random() < 0.18 ? 2 : 1)
        blinkIn = rand(2.4, 7)
      }
    }

    // ── dozing
    // Awake while anything is happening: somebody is using the page, there is a
    // fly to watch, it is in the air, or it is being held. Otherwise, after
    // long enough, the lids come down.
    const stirred = (now - lastStir) / 1000 < DOZE_AFTER
    const awake = calm || stirred || fly.active || tonguePhase !== null || mode !== 'idle' ||
      !body.grounded || fartAfter > 0 || smug.value > 0.05
    // Down slowly, up fast. Nodding off takes a couple of seconds; waking is a
    // creature reacting to something, and a creature reacting is not gradual.
    // Rung 3 holds the lids part way down even while somebody is busy: drowsy
    // is a state it is asked for, not one it drifts into.
    const sleepTarget = awake ? 0.8 * drowsy : 1
    const waking = sleepTarget < sleep.value
    advance(sleep, sleepTarget, waking ? 180 : 3.2, waking ? 27 : 3.4, dt)
    const asleep = sleep.value > 0.55

    // ── holding something up
    // Slow (32, not 90) and damped just under critical: settling into a pose is
    // a deliberate movement, and one that springs past itself and back reads as
    // a twitch rather than as an animal getting comfortable.
    const posing =
      spot !== null &&
      body.grounded &&
      mode === 'idle' &&
      (spot.stand === undefined || Math.abs(body.y - spot.stand) < 14)
    advance(hold, posing ? 1 : 0, 32, 11, dt)
    if (spot !== null) {
      lastStir = now // never doze while somebody is being taught
      spot.onMove?.(body.x, body.y)
      // Arrived and gripping. The page waits for this rather than for a timer,
      // because how long the walk takes depends on how far away it started.
      // On the ledge, not merely somewhere under it.
      const settled = spot.stand === undefined || Math.abs(body.y - spot.stand) < 14
      if (!tookHold && settled && hold.value > 0.55) {
        tookHold = true
        spot.onOpen?.()
      }
      // Clamped into the room it is standing in. A target outside the walls is
      // a frog hopping into one for ever, which is what a stale coordinate from
      // before a resize looks like.
      // `bounds` is already the frog's legal *centre* range — it insets the
      // window by 0.7 of the frog's width at each end. Insetting it again put
      // the right-hand limit 43px short of where the leaf's edge was, so the
      // frog stopped 35px away from where it had been asked to stand and sat
      // there looking as though it had ignored the request.
      const goal = clamp(spot.x, bounds.left, bounds.right)
      const away = goal - body.x
      // Still work to do while it is standing under the ledge rather than on it.
      const short = spot.stand !== undefined && Math.abs(body.y - spot.stand) > 14
      if (mode === 'idle' && body.grounded && (Math.abs(away) > 18 || short)) {
        // **One** hop, aimed to land on the mark.
        //
        // A hop covers `vx * 2 * vy / GRAVITY`, so given an arc the speed that
        // crosses the gap is arithmetic rather than a guess — and a longer way
        // to go gets a higher arc, which is what a real jump does and what
        // stops a long one looking like a skid. Chained short hops read as a
        // frog *shuffling* over; this is the single spring the ask asked for.
        // Up onto a ledge: the shot `goHome` uses for the lily pad, which solves
        // for an arc arriving *at* a point rather than a distance along the
        // floor.
        const shot = spot.stand === undefined ? null : aimAt(goal, spot.stand)
        if (shot) {
          hop(shot.vx, shot.vy)
        } else {
          // Either there is no ledge, or there is one and it is too far to
          // reach in a single jump — `aimAt` refuses a shot it would have to
          // throw at more than 950px/s, because that stops looking like a frog
          // and starts looking like a catapult. **Cross the floor first and ask
          // again.** Without this the frog simply sat where it was: the ask was
          // impossible, nothing else was tried, and from outside it looked like
          // the button had done nothing at all.
          const rise = clamp(540 + Math.abs(away) * 0.55, 540, 1150)
          const flight = (2 * rise) / GRAVITY
          hop(clamp(away / flight, -1500, 1500), rise)
        }
      } else if (mode === 'idle' && body.grounded) {
        yawTarget = clamp((goal - body.x) * 0.004, -0.4, 0.4)
        // There and settled, so it has nothing left to look at on its own
        // account and the three watchers below may have its head.
        settledHere = true
      }
    }

    // ── rung 2: up onto the window in use
    // Held as the window's id, so it rides the window like any perch and falls
    // when it closes (the rung stays where it was: architecture 7). A seat it
    // cannot reach in SEAT_TRIES hops, or one that has gone, is let go of.
    if (seat !== null && spot === null) {
      if (perch?.id === seat.id && body.grounded) {
        settledHere = true
        seatMissing = 0
      } else if (mode === 'idle' && body.grounded) {
        const plat = platforms.find((p) => p.id === seat!.id)
        if (!plat) {
          seatMissing += dt
          if (seatMissing > 3) seat = null
        } else if (seatTries >= SEAT_TRIES) {
          seat = null
        } else {
          seatMissing = 0
          seatTries += 1
          const goal = clamp(seat.x, plat.left + PERCH_INSET + 4, plat.right - PERCH_INSET - 4)
          const shot = aimAt(goal, plat.y)
          if (shot) hop(shot.vx, shot.vy)
          else {
            // Too far for one jump: across the floor first, as the spot does.
            const away = goal - body.x
            const rise = clamp(540 + Math.abs(away) * 0.55, 540, 1150)
            hop(clamp(away / ((2 * rise) / GRAVITY), -1500, 1500), rise)
          }
        }
      }
    }

    // While it is still on its way somewhere it looks where it is going, and
    // that outranks everything: a frog crossing a room with its head turned the
    // other way is a frog about to walk into something. Arrived, it is free.
    // Off to see where the leaf was put. Waits for the frog to be standing:
    // if it is still in the air from jumping clear, it goes when it lands.
    if (homeIn > 0 && !padHeld && seat === null) {
      homeIn -= dt
      if (homeIn <= 0) {
        homeIn = 0
        if (mode === 'idle' && body.grounded && spot === null && !onPad) {
          headHome()
        } else if (mode !== 'idle' || !body.grounded) {
          homeIn = 0.3
        }
      }
    }
    // Sent home: hop after hop, a breath between them, until it is on the leaf.
    if (bound) {
      if (onPad || !pad.shown || boundHops >= HOME_HOPS) bound = false
      else if (
        mode === 'idle' && body.grounded && spot === null && seat === null &&
        !padHeld && homeIn <= 0 && tonguePhase === null
      ) {
        boundIn -= dt
        if (boundIn <= 0) {
          boundIn = rand(0.1, 0.24)
          boundHops += 1
          goHome(true)
        }
      }
    }

    if (mode === 'idle' && body.grounded && (spot === null || settledHere)) {
      actionIn -= dt
      if (actionIn <= 0) {
        // Asleep, it does nothing — but the timer is not left to run down
        // either, or it would hop the instant it woke, at four in the morning
        // as it were. It gets a few seconds of being awake first.
        if (asleep || bound) actionIn = 4
        else if (seat !== null || cheer !== null || chore !== null) {
          // Sitting where it was sent: it looks about, and stays.
          look(rand(0.18, 0.4) * (Math.random() < 0.5 ? -1 : 1))
          actionIn = rand(18, 40)
        } else {
          idleAction()
          actionIn = rand(18, 40)
        }
      }
    }

    if (croakLeft > 0 && croakPlan) {
      croakLeft -= dt
      if (croakLeft <= 0) croakPlan = null
    }

    // ── the world it stands on
    // The desktop's windows arrive from the Rust side ten times a second; this
    // only turns the latest list into platforms. Cheap, but there is no point
    // doing it more often than the list can change.
    scanIn -= dt
    if (scanIn <= 0) {
      scanIn = 0.1
      if (pad.shown !== pondFits()) applyPond()
      platforms = seat
        ? // On its way up to the window in use, nothing else is a floor: landing
          // on a window on the way sets a perch there and stops it short.
          world.scan(groundY(), ceiling()).filter((p) => p.id === seat!.id)
        : pad.shown
          ? [...world.scan(groundY(), ceiling()), padPlatform]
          : world.scan(groundY(), ceiling())
      // The ledge the reader asked for — the bottom edge of the card being read
      // aloud. `platforms.ts` reads a card's *top* edge and this is the other
      // one, so it cannot be found; it is handed over instead. Solid, because
      // the frog comes at it from **below**: a one-way floor is landed on only
      // by falling through it, and this one is reached by jumping up to it.
      ledge =
        spot?.stand === undefined
          ? []
          : [{ id: null, left: spot.left, right: spot.right, y: spot.stand, solid: true }]
    }
    // Every frame, not every scan: the leaf is on water and the surface it
    // offers is two pixels higher than it was a moment ago.
    padPlatform.y = pad.surfaceY()
    pad.step(dt, now)
    garden.step(dt, now / 1000, quiet)
    {
      // The branch takes the same slow breeze the corner's plants do, never a gust.
      const s = now / 1000
      blossom.step(dt, quiet ? 0 : 0.012 * Math.sin(s * 0.53) + 0.006 * Math.sin(s * 1.31 + 1.7))
    }
    stepChore(dt)
    if (visit && visit.step(dt) === 'gone') {
      visit.dispose()
      visit = null
    }
    dewCheckIn -= dt
    if (dewCheckIn <= 0) {
      dewCheckIn = 30
      tendDew()
    }
    if (dewMoving && dew.length) {
      stepDew(dew, dewSurface(), dt, dewShake)
      dewShake = 0
      dewMoving = dew.some((b) => !b.stuck)
      beads.update(pad.shown ? dew : [], dewAt)
    }

    if (onPad && body.grounded && mode !== 'held') {
      // Ride it: the bob, the roll and the bend — a frog sitting off-centre
      // rises and falls with the part of the leaf it is on.
      body.y = pad.surfaceAt(padDx)
      // And across with it, since the leaf can now be carried about.
      body.x = clamp(pad.x + padDx, bounds.left, bounds.right)
      // The lean is *not* set here, and that is the whole bug this comment
      // exists for: the grounded branch further down runs later in the same
      // frame and writes `tiltTarget = 0` over anything set up here, so the
      // frog rode the water up and down without ever leaning with it. One
      // writer per value per frame, and for this one it has to be the last.
    }

    // `perch` is only ever a window: the lily pad is a platform with no id and
    // is ridden by the block above, which is why this can insist on one.
    //
    // Riding a window is the web app's riding a card through a scroll, with
    // one thing a page never did: somebody can *throw* the window. Dragged at
    // a walking pace it carries the frog; flung, the frog loses its grip and
    // carries on at the speed the window was going — screen-down is world-up
    // the other way round, hence the sign.
    //
    // A block inside a window (a negative id, see `blocks.rs`) is ridden but
    // never throws: what moves a block fast is a page being scrolled, and a
    // mouse wheel moves a page a hundred pixels in one notch. Read as a
    // velocity that is a throw on every scroll, which is not what a page does
    // to something sitting on it. It carries the frog, or it slides out from
    // under it and the frog drops.
    const sunk = dent?.step(dt) ?? 0
    if (perch?.id != null && body.grounded && mode !== 'held') {
      const moving = perch.id < 0 ? { vx: 0, vy: 0 } : world.speed(perch.id)
      const live =
        Math.hypot(moving.vx, moving.vy) > GRIP
          ? null
          : world.ride(perch.id, perchDx, groundY(), ceiling())
      if (!live) {
        // The window closed, was minimised, slid out from under it, went
        // behind another, or was thrown. Fall — with the window's own speed,
        // which is zero for every case but the last.
        perch = null
        body.grounded = false
        mode = 'air'
        airKind = 'fall'
        body.vx = clamp(moving.vx, -1600, 1600)
        body.vy = clamp(-moving.vy, -1600, 1600) + (Math.hypot(moving.vx, moving.vy) > GRIP ? 260 : 0)
      } else {
        perch = live
        body.x = clamp((live.anchor ?? live.left) + perchDx, bounds.left, bounds.right)
        if (body.x < live.left + PERCH_INSET / 2 || body.x > live.right - PERCH_INSET / 2) {
          perch = null
          body.grounded = false
          mode = 'air'
        } else {
          // Down with the edge while it gives; an edge carried off by a
          // scroll or a drag drops the bent copy rather than leave it behind.
          body.y = live.y - sunk
          dent?.follow(body.x, groundY() - live.y)
        }
      }
    }

    // ── movement
    if (mode === 'held') {
      // A position spring, underdamped on purpose: the lag behind the cursor
      // is what makes it feel like something with weight hanging off your hand
      // rather than a sprite pinned to the pointer.
      body.vx += ((targetX - body.x) * 300 - body.vx * 23) * dt
      body.vy += ((targetY - body.y) * 300 - body.vy * 23) * dt
      body.x += body.vx * dt
      body.y += body.vy * dt
      body.x = clamp(body.x, bounds.left, bounds.right)
      body.y = clamp(body.y, 0, bounds.top)
      squashTarget = 1.06
      tiltTarget = clamp((body.x - targetX) * 0.006, -0.42, 0.42)
    } else if (mode === 'crouch') {
      crouchLeft -= dt
      squashTarget = 0.72
      if (crouchLeft <= 0) {
        mode = 'air'
        // Off the card, and off the leaf. Left set, the perch block would go on
        // gluing x to the card's edge for the whole flight and the hop would
        // happen on the spot.
        perch = null
        leavePad(Math.hypot(pending.vx, pending.vy))
        body.grounded = false
        body.vx = pending.vx
        body.vy = pending.vy
        airKind = 'hop'
        squash.velocity += 8
        squashTarget = 1
      }
    } else {
      squashTarget = 1
      // While it has somewhere to be, the only surface in the world is the one
      // it was sent to. The page's own cards are taken away: landing on one
      // sets a perch, a perch glues x to that card's edge, and the frog stops
      // dead halfway there — standing on the keep-bar, apparently ignoring
      // where it was asked to go.
      // A leaf in somebody's hand is not somewhere to land: the frog that has
      // just jumped off it would otherwise come down on it again as it is
      // carried under the arc.
      if (spot !== null) landable = ledge
      else if (homeward) landable = platforms.filter((p) => p === padPlatform && !padHeld)
      else landable = padHeld ? platforms.filter((p) => p !== padPlatform) : platforms
      const landed = integrate(
        body,
        seat ? { ...bounds, top: ceiling() } : bounds,
        // A hop ends on its feet: the legs take it, and the bounce of a thing
        // that was dropped is not theirs. Thrown or let go of, it still bounces.
        calm || airKind === 'hop' ? 0 : GROUND_BOUNCE,
        dt,
        landable,
      )
      if (landed.impact > 0) {
        homeward = false
        // Out of a hop the legs do most of the giving; dropped, the frog does.
        // At the full squash a frog home from a high window lay flat on its leaf.
        squash.velocity -= airKind === 'hop' ? Math.min(5, landed.impact * 0.008) : Math.min(9, landed.impact * 0.011)
        landLeft = LANDED
        if (dustOnLanding) {
          dustOnLanding = false
          askedPose = 'dust'
          gestureLeft = 1.1
        }
        if (landed.on === padPlatform) {
          // Home. The leaf ducks and the water answers; a card, by contrast,
          // gets a flex and a rebound and nothing held — see `pad.ts`.
          perch = null
          // Only a nudge, and only for a landing right on the rim: the frog
          // stays where it came down. Pulling it to the middle of the leaf is
          // a 30px sideways teleport on the one frame anybody is watching.
          padDx = clamp(body.x - pad.x, -64, 64)
          body.x = pad.x + padDx
          onPad = true
          pad.setLoad(true)
          pad.splash(Math.min(1, landed.impact / 900))
          dewShake = Math.min(1, landed.impact / 700)
          dewMoving = true
        } else if (landed.on) {
          const card = landed.on
          leavePad()
          perch = card
          // From the window's own corner, not from the stretch it landed on:
          // see `Platform.anchor`.
          perchDx = body.x - (card.anchor ?? card.left)
          dent?.kick(body.x, groundY() - card.y, card.left, card.right, landed.impact)
        } else {
          perch = null
          leavePad()
        }
      }
      if (body.grounded) {
        mode = 'idle'
        // Sit up straight.
        //
        // `tiltTarget` is written every airborne frame to lean the frog into
        // its own velocity, and nothing was writing it back. So the lean of the
        // *last frame before touchdown* stayed as the target for ever: hop
        // sideways, land, and the frog sits at an angle until something else
        // happens to it. The one exception is a poke that deliberately tilted
        // its head, which owns the tilt until its pose runs out.
        //
        // On the leaf, straight up is not upright: the leaf is rocking, and
        // what stands on it leans with it — and a little *past* it, because a
        // body with its weight up high arrives late and overshoots. The spring
        // supplies the lateness, the 1.3 supplies the overshoot.
        if (poseLeft <= 0) tiltTarget = onPad ? pad.roll() * 1.3 : 0
      } else {
        mode = 'air'
        // Stretch along the direction of travel, and lean into it.
        squashTarget = 1 + Math.min(0.26, Math.abs(body.vy) * 0.00017)
        // Side-on in a hop, a lean into the velocity is a *pitch*: nose up on
        // the way up, down on the way down, which is the arc read off the body.
        // And level again for the last of it, so all four feet arrive together.
        tiltTarget = gathered
          ? 0
          : airKind === 'hop' && Math.abs(body.vx) > 40
            ? clamp(Math.sign(body.vx) * Math.atan2(body.vy, Math.abs(body.vx)) * 0.55, -0.5, 0.5)
            : clamp(-body.vx * 0.00042, -0.36, 0.36)
      }
    }

    // ── dinner
    if (!calm) {
      if (!fly.active && tonguePhase === null && flyRate > 0) {
        flyIn -= dt
        if (flyIn <= 0) {
          flyIn = nextFly()
          fly.enter(bounds, { x: body.x, y: body.y })
        }
      } else if (fly.active) {
        fly.step(dt, now)
        // Started here rather than on arrival, so that it also *stops* the
        // moment the app starts reading and comes back when it finishes — a
        // fly that goes quiet for a sentence and picks up again afterwards is
        // the behaviour; one that is silent for the whole visit because a
        // sentence happened to be playing when it arrived is a bug.
        const allowed = sound && !reading() && !fly.carried
        if (allowed && !buzz) buzz = startBuzz()
        else if (!allowed && buzz) hush(false)
        buzz?.set(fly.dash)
        // It left of its own accord: fade, rather than cut.
        if (!fly.active) hush(false)
      }
    }
    if (hunt > 0) hunt -= dt
    if (landLeft > 0) landLeft -= dt
    if (chewLeft > 0) chewLeft -= dt

    if (fly.active && tonguePhase === null && mode === 'idle' && body.grounded) {
      const dx = fly.x - body.x
      const dy = fly.y - (body.y + MOUTH_UP)
      const away = Math.hypot(dx, dy)
      if (away < 340) {
        // It watches. This is most of the feature: the moment somebody notices
        // is usually the frog turning its head at nothing they can see yet.
        yawTarget = clamp(dx * 0.0022, -0.55, 0.55)
        nodTarget = clamp(-dy * 0.0016, -0.26, 0.3)
        poseLeft = Math.max(poseLeft, 0.5)
      }
      // Only at a fly that is hanging still. A strike at one mid-dash misses
      // every time, and a frog that always misses is a broken frog.
      // Not straight away. A fly that arrives and is eaten two seconds later
      // was never a fly, it was a countdown — it has to buzz around the room
      // first, and the frog has to sit there following it with its head, which
      // is the part worth watching.
      const side = dx < 0 ? -1 : 1
      if (hunt <= 0 && !bound && fly.settled && fly.hovering && strikable(fly.x, fly.y, side)) strike(side)
    } else if (
      (padHeld || homeIn > 0) && !onPad && !calm &&
      mode === 'idle' && body.grounded && tonguePhase === null
    ) {
      // Its home is being carried off, or has just been put down: it watches
      // the leaf — not the hand — and keeps watching until it goes over. Above
      // the pointer, because this is the thing that just happened to it;
      // below a fly, because nothing is above a fly.
      const dx = pad.x - body.x
      const dy = pad.surfaceY() - (body.y + MOUTH_UP)
      yawTarget = clamp(dx * 0.0018, -0.6, 0.6)
      nodTarget = clamp(-dy * 0.0012, -0.26, 0.3)
      poseLeft = Math.max(poseLeft, 0.3)
    } else if (mode === 'idle' && body.grounded && tonguePhase === null && poseLeft <= 0) {
      // Nothing to hunt, so it watches the pointer instead — which is the same
      // muscle doing the same thing, and is most of what makes it feel like it
      // is in the room with you. A fly outranks it: a frog that keeps half an
      // eye on the cursor while something edible is in the air is not a frog.
      //
      // Only for a few seconds after the pointer last moved. Left tracking a
      // cursor that has been parked for a minute, it is not watching anything,
      // it is stuck facing a corner.
      const fresh = (now - gazeAt) / 1000 < 4
      if (fresh && !calm) {
        const dx = gazeX - body.x
        const dy = gazeY - (body.y + MOUTH_UP)
        yawTarget = clamp(dx * 0.0016, -0.6, 0.6)
        nodTarget = clamp(-dy * 0.0011, -0.24, 0.3)
      } else if (watchPoint !== null && !calm) {
        // Nothing moving, but somebody is reading a passage out loud, so it
        // follows the word. Softer than the other two and deliberately so: this
        // lasts for a whole passage, and a head that snapped from word to word
        // would be a metronome sitting under somebody's reading practice.
        const dx = watchPoint.x - body.x
        const dy = watchPoint.y - (body.y + MOUTH_UP)
        yawTarget = clamp(dx * 0.0013, -0.5, 0.5)
        nodTarget = clamp(-dy * 0.0009, -0.2, 0.3)
      } else if (gazeAt > 0 && !calm) {
        // Let it go, rather than leaving the head where the pointer was.
        yawTarget = 0
        nodTarget = 0
      }
    }

    stepTongue(dt)

    // ── the indignity
    if (fartIn > 0) {
      fartIn -= dt
      // Squeeze. `Math.min` so a crouch already under way for a hop wins — two
      // things arguing over the same number is how a pet starts twitching.
      squashTarget = Math.min(squashTarget, 0.86)
      if (fartIn <= 0 && fartPlan) {
        const side: -1 | 1 = Math.random() < 0.5 ? -1 : 1
        if (sound && !reading()) playFart(fartPlan)
        puffs.burst(body.x + side * 16, body.y + 13, side, fartPlan.puffs)

        squash.velocity += 11
        blast.velocity += 30
        // Late enough that the laugh lands after the noise, not across it.
        grin(side, fartLength(fartPlan) + LAUGH_GAP)
        // The recoil throws its head back harder than the grin alone would.
        // `poseLeft` is *not* reset here: it was 0.55 and cut the cocked head
        // loose halfway through the laugh, leaving the frog grinning straight
        // ahead. The grin sets it, and the grin knows how long it is going on.
        nodTarget = -0.3
        // A little lift. Not a hop — it is recoil, and it has to be small
        // enough to read as one.
        if (body.grounded) {
          perch = null
          leavePad(210)
          body.grounded = false
          mode = 'air'
          airKind = 'fall'
          body.vy = 210
          body.vx += -side * 30
        }
        fartAfter = 0.8
        fartPlan = null
      }
    }
    if (laughIn > 0) {
      laughIn -= dt
      if (laughIn <= 0 && sound && !reading()) playLaugh()
    }
    if (fartAfter > 0) {
      fartAfter -= dt
      if (fartAfter <= 0) {
        // Was that me? A double blink and a look the other way.
        blink(2)
        look(rand(0.3, 0.5) * (Math.random() < 0.5 ? -1 : 1), 1.5)
      }
    }
    advance(blast, 0, 260, 15, dt)
    if (smugHold > 0) smugHold -= dt
    // Towards 1 while it is laughing, towards 0 after — same spring either way,
    // so it arrives late and leaves slowly, which is what a pleased face does.
    advance(smug, smugHold > 0 ? 1 : 0, 45, 9, dt)

    // ── springs
    advance(squash, squashTarget, 330, calm ? 34 : 13, dt)
    // Stiffer while it is riding something: the lean has to keep up with the
    // leaf under it, where everywhere else the tilt is a pose being taken and
    // can afford to be slow.
    advance(tilt, tiltTarget, onPad ? 340 : 190, onPad ? 22 : 18, dt)
    advance(yaw, yawTarget, 120, 16, dt)
    advance(nod, nodTarget, 150, 17, dt)
    advance(lid, blinkLeft > 0 ? 1 : 0, 900, 42, dt)

    // How far into the grin, and the slow beat the laugh moves the body on.
    //
    // 1.7Hz — a quarter of the recording's seven syllables a second. The body
    // followed the syllables themselves for one build and what that reads as at
    // seven a second is a frog vibrating, not a frog laughing (see 41f). A
    // laugh moves a body on the *phrase*, not on the syllable.
    const sly = clamp(smug.value, 0, 1)
    const laughWave = Math.sin(now * 0.0107)

    let throatTarget = 0
    if (croakPlan && croakLeft > 0) {
      const through = 1 - croakLeft / croakPlan.duration
      // Fill fast, hold, empty slower — and pulse with the snap rate, so the
      // sac visibly beats in time with what you hear.
      const envelope = Math.min(1, through / 0.18) * Math.min(1, (1 - through) / 0.3 + 0.35)
      const beat = 0.1 * Math.sin(through * croakPlan.duration * croakPlan.rate * Math.PI * 2)
      throatTarget = clamp(croakPlan.swell * envelope + beat, 0, 1.1)
    }
    // The throat pumps while it laughs. It is the frog's own anatomy doing the
    // work — the same sac the croak inflates — and a slow swell on it says
    // "laughing" far more plainly than anything that can be done to a face.
    throatTarget = Math.max(throatTarget, 0.34 * sly * (0.55 + 0.45 * laughWave))
    advance(throat, throatTarget, 520, 26, dt)

    // Slower and deeper asleep, which is what breathing does.
    const pace = 1.15 - 0.45 * sleep.value
    breath = calm ? 0 : Math.sin((now / 1000) * pace) * (0.016 + 0.01 * sleep.value)
    // And a bounce on the same slow beat: a laugh is a belly before it is a
    // face. On `breath` rather than on the squash spring, so a laugh during a
    // landing is still a landing.
    if (!calm) breath += 0.026 * sly * laughWave

    // ── pose
    const scale = Math.max(0.35, squash.value + breath)
    const wide = 1 / Math.sqrt(scale)
    rig.body.scale.set(wide, scale, wide)
    rig.head.rotation.y = yaw.value
    // The head goes down with the lids. Small — it is a doze, not a collapse.
    // Chin up at whatever is being held over its head.
    rig.head.rotation.x =
      nod.value + 0.12 * sleep.value - 0.05 * sly * laughWave - 0.16 * hold.value

    // A shock rounds the eyes before it does anything else to a face — but
    // only for a moment, and then the frog remembers it is pleased with itself.
    const shock = clamp(blast.value, 0, 1)
    // Wide open while it laughs. The lids used to come *down* with the grin —
    // which is what a smirk does, but a laugh is not a smirk: nobody laughs
    // with their eyes half shut, and hooded eyes over an open mouth read as
    // sleepy rather than delighted.
    const eyePop = 1 + 0.18 * shock
    // Half-mast. Added to the blink rather than replacing it, so a blink that
    // happens to land during the grin still closes the eyes the rest of the way.
    // Dozing shuts them most of the way rather than all of it: a frog with its
    // eyes fully closed is a frog that might be dead, and the two big eyes are
    // the whole face. At 0.62 there is still a slit with a pupil behind it.
    // How far the membrane has come down: a blink takes it all the way, a doze
    // most of the way, the grin a little. They add, so a blink during a doze
    // still shuts the eye the rest of the way.
    //
    // The eye itself never changes shape. That was the bug: scaling the eyeball
    // shrinks the socket, and half-closed it read as a frog with small eyes
    // rather than a frog with its lids down.
    const yawnShut = yawnLeft > 0 ? 0.45 * Math.sin((Math.PI * (YAWN - yawnLeft)) / YAWN) : 0
    const shut = clamp(lid.value + 0.47 * sleep.value + yawnShut, 0, 1)
    for (const hinge of rig.lids) {
      hinge.rotation.x = (shut - 0.5) * Math.PI
      // Full size by the time it reaches the pupil (about a third of the way).
      hinge.scale.setScalar(eyePop * (LID_PARKED + (1 - LID_PARKED) * clamp(shut * 3, 0, 1)))
    }
    for (const eye of rig.eyes) eye.scale.setScalar(eyePop)
    for (const pupil of rig.pupils) {
      pupil.scale.setScalar(eyePop)
      // Only at the very end, and only against z-fighting where the two
      // surfaces meet: the lid covers it geometrically the rest of the time,
      // which is what leaves a sleepy eye showing the bottom of its pupil.
      pupil.visible = shut < 0.97
    }
    // A small lean back while the popover is up.
    rig.body.rotation.x = -0.22 * shock - 0.09 * hold.value

    // The grin: one corner up, mouth wider and dropped a little, head cocked
    // the other way from the side it let go. Asymmetry is the whole expression
    // — a symmetric grin is just a bigger smile.
    //
    // The laugh is carried by the *mouth*, and by the slow beat above it. It
    // used to rock the body and the lip line a degree either way in time with
    // the syllables, and at seven a second what that reads as is a frog
    // vibrating, which is the one thing it must never look like.
    const said = laughMouth(now)
    const gape = gapeOf(sly, said, now)

    // One mouth, one transform.
    //
    // The lip line and the opening live in the same pivot now, so the smirk
    // tilts both by the same angle and the grin widens both by the same amount.
    // Two objects with two tilts of their own is what made the line come out
    // from behind the hole at the corners — three builds went into adjusting
    // shapes when the fault was that there were two of them.
    rig.mouth.rotation.z = smugSide * 0.19 * sly
    rig.mouth.scale.x = 1 + 0.5 * sly
    rig.mouth.position.set(smugSide * 0.018 * sly, MOUTH_REST - 0.03 * sly, 0)
    // And it opens: the jaw drops from the lip line, which is the opening's own
    // top edge. Nothing is hidden and nothing fades — the opening stands in
    // front of the line and covers it, so a shut mouth is a line, an open one
    // is a shape, and there is never a frame with both.
    // (`setGape`, below, once the frog has been turned: from the side it is a jaw.)

    const sac = clamp(throat.value, 0, 1.1)
    rig.throat.scale.set(1 + 0.62 * sac, 0.78 + 0.7 * sac, 0.62 + 0.8 * sac)
    rig.throat.position.set(0, 0.315 - 0.06 * sac, 0.235 + 0.085 * sac)

    // ── limbs and which way it faces
    //
    // The pose is chosen by what the frog is doing, and every joint runs to it
    // on a spring of its own (poses.ts), so a change of pose is a movement.
    // Tucked while sitting, out while in the air — a frog in flight with its
    // feet still folded under it reads as a thrown stone.
    // The envelope is held only sitting at home with nothing else to do: a
    // frog hopping about with it, or reaching for a plant through it, has
    // forgotten what it was waiting for.
    envelope.root.visible = holdEnvelope && onPad && mode === 'idle' && !chore && askedPose === null
    // How long until it is down, at the speed it is going. Anything about to
    // land gets its feet under it, however it came to be in the air: a hop
    // that kept its legs out behind until the ground arrived came down on its
    // belly, spread like a rug.
    gathered = false
    if (mode === 'air') {
      const drop = Math.max(0, body.y - floorUnder(body.x, body.y, landable))
      const left = (body.vy + Math.sqrt(body.vy * body.vy + 2 * GRAVITY * drop)) / GRAVITY
      // Once it has touched, the little bounces after that are the same landing.
      if (landLeft > 0) touched = true
      gathered = touched || left < GATHER
    } else touched = false
    let poseName: PoseName = askedPose ?? (envelope.root.visible ? 'hold' : 'sit')
    if (mode === 'held') poseName = 'dangle'
    else if (gathered) poseName = 'touchdown'
    else if (mode === 'air') poseName = airKind === 'hop' ? 'leap' : airKind === 'fling' ? 'spread' : 'dangle'
    if (limbs.name !== poseName) limbs.set(poseName)

    // Side-on to jump, in the direction of flight; side-on towards a fly while
    // the tongue is out and while it chews; facing you otherwise. A hop that is
    // nearly straight up stays facing you, since it is going nowhere.
    if (mode === 'air' && airKind === 'hop' && Math.abs(body.vx) > 40) {
      turnTarget = (Math.sign(body.vx) * Math.PI) / 2
    } else if (tonguePhase !== null) {
      // Not quite the whole way round, so both eyes stay on the fly.
      turnTarget = tongueSide * STRIKE_TURN
    } else if (mode !== 'air' && landLeft <= 0) {
      // Reaching for a plant: three-quarters round to it, so the reaching arm
      // is the one on its side.
      turnTarget = choreFace === null ? 0 : choreFace * 0.9
    }
    if (calm) {
      turn.value = turnTarget
      turn.velocity = 0
      limbs.set(poseName)
      limbs.snap()
    } else {
      // A head turning to look is one speed; a frog that has seen dinner, another.
      if (tonguePhase !== null) advance(turn, turnTarget, 430, 36, dt)
      else advance(turn, turnTarget, 140, 20, dt)
      // Legs come in faster than they go out: there is a fifth of a second of
      // falling left, and the feet have to be there before the ground is.
      if (limbs.name === 'touchdown') limbs.step(dt, 560, 40)
      else limbs.step(dt)
    }
    // A cheer for a break nobody asked for: once round, through side and back.
    const spin = spinLeft > 0 ? 2 * Math.PI * smoothstep(1 - spinLeft / SPIN) : 0
    rig.turn.rotation.y = turn.value + spin
    // The lean is a roll in the picture plane, so it is applied *after* the
    // turn ('ZYX': x, then y, then z): side-on it pitches the frog, front-on
    // it tips it, and either way it is the lean you see.
    rig.turn.rotation.z = tilt.value
    rig.setView(turn.value + spin)
    rig.setGape(gape)

    advance(size, seat ? seat.scale : 1, 90, 19, dt)
    rig.root.scale.setScalar(PET_PX * size.value)
    rig.root.position.set(body.x, body.y, 0)
    puffs.step(dt)

    const floor = perch && body.grounded ? perch.y : floorUnder(body.x, body.y)
    if (gathered || landLeft > 0) {
      // Feet on the ground, wherever the ground is from where the frog is. It
      // is level and the frog may not be, so it slopes, seen from the frog.
      const under = (floor - body.y) / (PET_PX * size.value) / Math.cos(tilt.value) / scale
      const slope = (Math.tan(tilt.value) * wide) / scale
      const across = Math.cos(turn.value) * slope
      const along = Math.sin(turn.value) * slope
      plant(limbs.now, (x, z) => under - x * across - z * along)
    }
    rig.applyPose(limbs.now)
    if (garden.busy) {
      rig.root.updateMatrixWorld(true)
      rig.handAt(0, holdHand)
      rig.handAt(1, reachHand)
      bellyAt.set(body.x, body.y + 0.33 * PET_PX * size.value, 60)
      garden.hands(holdHand, reachHand, bellyAt)
    }

    // ── the tongue: last, from the mouth as it has just been placed
    if (tonguePhase === null) rig.setTongue(null)
    else {
      const state = tongueAt(tongueT)
      rig.setTongue(tongueTo, tongueSide, state, tongueT * 26)
      if (caught) {
        // Dinner comes in on the end of it.
        const tip = rig.tongueTip()
        fly.carry(tip.x, tip.y)
      }
    }

    const above = Math.max(0, body.y - floor)
    const lift = clamp(1 - above / 430, 0.22, 1)
    rig.shadow.position.y = (floor - body.y) / PET_PX + 0.004
    rig.shadow.scale.set(1.5 * lift, 1.05 * lift, 1)
    rig.shadow.material.opacity = 0.32 * lift

    // ── the grab target follows the frog
    // Grown while it stands on its leaf. The two grab targets overlap there,
    // and a press just off the frog — on its feet, beside its haunch — used to
    // land on the leaf: the leaf went off in the hand and the frog, startled,
    // jumped away, which from outside is exactly "the frog cannot be picked
    // up". Somebody pressing that close to the frog meant the frog.
    const grow = onPad && body.grounded ? Math.round(PET_PX * HIT_GROW_ON_PAD) : 0
    const plain = Math.abs(turn.value) < 0.12 && limbs.name === 'sit'
    // Where the head is, for the bubble (architecture 7, "Bong bóng cách
    // ếch"): measured, because a stretch or a turn moves it, and five times a
    // second is plenty for something a bubble eases towards.
    if (now - hitMeasuredAt > 200) {
      hitMeasuredAt = now
      measured.setFromObject(rig.turn)
      headAbove = measured.max.y - body.y
    }
    if (plain) {
      hitBox.l = (-HIT_W / 2) * size.value
      hitBox.r = (HIT_W / 2) * size.value
      hitBox.b = 0
      hitBox.t = HIT_H * size.value
    } else if (hitMeasuredAt === now) {
      // The same margin the sitting box has round the drawing.
      const pad = PET_PX * 0.12
      hitBox.l = Math.min(-HIT_W * 0.4, measured.min.x - body.x - pad)
      hitBox.r = Math.max(HIT_W * 0.4, measured.max.x - body.x + pad)
      hitBox.b = Math.min(0, measured.min.y - body.y - pad)
      hitBox.t = Math.max(HIT_H * 0.8, measured.max.y - body.y + pad)
    }
    const hitW = Math.round(hitBox.r - hitBox.l) + 2 * grow
    const hitH = Math.round(hitBox.t - hitBox.b) + 2 * grow
    if (grow !== shownGrow || hitW !== shownW || hitH !== shownH) {
      shownGrow = grow
      shownW = hitW
      shownH = hitH
      hit.style.width = `${hitW}px`
      hit.style.height = `${hitH}px`
    }
    const hitX = body.x + hitBox.l - grow
    const hitY = window.innerHeight - GROUND_PX - body.y - hitBox.t - grow
    hit.style.transform = `translate3d(${hitX}px, ${hitY}px, 0)`
    // And the desktop is told, so the patch of screen that takes the mouse
    // instead of letting it through is the patch the frog is standing on.
    // Half a pixel of slack: a breathing frog does not move its box, and one
    // IPC call per frame for nothing is the kind of cost that adds up on a
    // laptop that is meant to be idle.
    // And once a second whatever happened, because the desktop's copy is the
    // only thing standing between a press and the window underneath: if it
    // was ever lost or wrong, a frog sitting perfectly still would otherwise
    // stay out of reach for as long as it sat there.
    //
    // A moving frog's box is sent *wider than the frog*, by as far as it
    // travels in HIT_LEAD seconds. The desktop's copy is always a little late —
    // an IPC hop and up to one 16ms tick of the watcher — and a frog falling at
    // a thousand pixels a second is thirty pixels on by the time its box
    // arrives. That was the "can't pick it up once it jumps off the leaf" bug:
    // the press landed on the frog as drawn and above the box the desktop
    // still had. The page's own grab box stays exact; only the patch that stops
    // letting clicks through is widened, and it shrinks back as the frog stops.
    const slackX = dt > 0 ? Math.min(HIT_SLACK_MAX, (Math.abs(hitX - lastHitX) / dt) * HIT_LEAD) : 0
    const slackY = dt > 0 ? Math.min(HIT_SLACK_MAX, (Math.abs(hitY - lastHitY) / dt) * HIT_LEAD) : 0
    lastHitX = hitX
    lastHitY = hitY
    if (
      Math.abs(hitX - sentHitX) > 0.5 ||
      Math.abs(hitY - sentHitY) > 0.5 ||
      Math.abs(slackX - sentSlackX) > 0.5 ||
      Math.abs(slackY - sentSlackY) > 0.5 ||
      now - sentHitAt > 1000
    ) {
      sentHitX = hitX
      sentHitY = hitY
      sentSlackX = slackX
      sentSlackY = slackY
      sentHitAt = now
      host.onHit(hitX - slackX, hitY - slackY, hitW + 2 * slackX, hitH + 2 * slackY)
    }
    // The leaf's grab target, and the desktop told where it is. Whole pixels:
    // the leaf bobs, and the box does not need to.
    const padLeft = Math.round(pad.x - PAD_R)
    const padTop = Math.round(window.innerHeight - GROUND_PX - pad.y - PAD_Y - PAD_RY)
    const padNow = pad.shown ? `${padLeft},${padTop}` : 'off'
    // And once a second regardless, like the frog's box: a page being reloaded
    // clears the region on its way out, and that call can reach Rust *after*
    // the new page's first one. Sent only on change, the leaf then stayed
    // click-through until somebody happened to move it — which nobody could.
    if (padNow !== sentPad || now - sentPadAt > 1000) {
      sentPad = padNow
      sentPadAt = now
      padHit.style.transform = `translate3d(${padLeft}px, ${padTop}px, 0)`
      padHit.style.display = pad.shown ? '' : 'none'
      if (pad.shown) host.onPadHit(padLeft, padTop, PAD_R * 2, PAD_RY * 2)
      else host.onPadHit(0, 0, 0, 0)
    }
    // The plants sway a pixel or two; their boxes need not follow every frame.
    if (now - sentPlantsAt > (visit ? 100 : 400)) {
      sentPlantsAt = now
      sendPlantHits()
    }
    const perchId = perch?.id ?? null
    if (perchId !== sentPerch) {
      sentPerch = perchId
      host.onPerch(perchId)
    }
    const riding = perchId !== null && (body.x !== rodeX || body.y !== rodeY)
    rodeX = body.x
    rodeY = body.y

    // ── draw
    // Resting, nothing moves faster than the breath, and the breath does not
    // need sixty frames. This is the difference between a pet and a space
    // heater on a laptop.
    const busy = mode !== 'idle' || lid.value > 0.02 || throat.value > 0.02 ||
      Math.abs(squash.velocity) > 0.02 || Math.abs(yaw.velocity) > 0.01 ||
      riding || fartIn > 0 || puffs.busy() || pad.busy() || padHeld ||
      fly.active || tonguePhase !== null || chewLeft > 0 || Math.abs(sleep.velocity) > 0.04 ||
      spot !== null || Math.abs(hold.velocity) > 0.01 ||
      Math.abs(blast.velocity) > 0.05 || Math.abs(smug.value) > 0.01 ||
      chore !== null || visit !== null || dewMoving
    sinceRender += dt
    if (busy || sinceRender >= 1 / 20) {
      sinceRender = 0
      renderer.render(scene, camera)
    }
  }

  // What the desktop was last told, so it is told only when something changed.
  // Infinity and not NaN: `Math.abs(x - NaN) > 0.5` is false for every x, so a
  // NaN here meant the box was never sent at all, the overlay stayed
  // click-through everywhere, and the frog could not be picked up.
  let sentHitX = Number.POSITIVE_INFINITY
  let sentHitY = Number.POSITIVE_INFINITY
  let sentHitAt = 0
  let shownGrow = 0
  let shownW = 0
  let shownH = 0
  let sentSlackX = 0
  let sentSlackY = 0
  // Where the box was last frame, to measure how fast it is going. Started
  // where the frog starts, or the first frame reads as a leap from the corner.
  let lastHitX = body.x - HIT_W / 2
  let lastHitY = window.innerHeight - GROUND_PX - body.y - HIT_H
  let sentPerch: number | null = null
  let rodeX = 0
  let rodeY = 0

  let running = true
  function visibility() {
    const hidden = document.visibilityState === 'hidden'
    if (hidden && running) {
      running = false
      cancelAnimationFrame(frame)
    } else if (!hidden && !running) {
      running = true
      last = performance.now()
      // Same reason: coming back to a tab that was paused mid-hop, the canvas
      // still holds whatever was on it when it stopped.
      sinceRender = 1
      frame = requestAnimationFrame(step)
    }
  }
  document.addEventListener('visibilitychange', visibility)
  frame = requestAnimationFrame(step)

  options.probe?.({
    body,
    pose: () => limbs.name,
    striking: () => tonguePhase !== null,
    hop,
    drop: (x, y, vx, vy, kind) => {
      Object.assign(body, { x, y, vx, vy, grounded: false })
      airKind = kind ?? (Math.hypot(vx, vy) > 500 ? 'fling' : 'fall')
      mode = 'air'
    },
    fly: (x, y) => {
      hunt = 0
      fly.hang(x, y)
    },
    flyAt: () => (fly.active ? { x: fly.root.position.x, y: fly.root.position.y } : null),
  })

  return {
    setColors: (colors) => {
      rig.setColors(colors)
      puffs.setColors(colors.puff, colors.line)
      fly.setColors(colors.pupil, colors.puff)
      pad.setColors({ water: colors.water })
      paints.setColors(colors)
      beads.setColors({ leaf: colors.pad, eye: colors.eye, line: colors.line })
    },
    setHabits: (fart, fly) => {
      fartRate = RATE[fart]
      const was = flyRate
      flyRate = RATE[fly]
      // Re-time the pending wait, so turning it up does not leave the reader
      // staring at a corner for the ninety seconds the old setting asked for.
      if (flyRate > 0 && (was === 0 || !Number.isFinite(flyIn))) flyIn = nextFly()
      else if (flyRate > 0 && was > 0) flyIn = Math.min(flyIn, flyIn * (was / flyRate))
    },

    setSound: (on) => {
      sound = on
      if (on) primeLaugh()
      // Switched off mid-visit, the buzz stops now rather than at the end of
      // the fly's ten seconds — a mute switch that takes effect later is a
      // mute switch nobody trusts.
      if (!on) hush(false)
    },

    setPond: (on) => {
      pondOn = on
      applyPond()
      // Switched back on with the frog standing anywhere: it knows where home
      // is now, and the next idle action may take it there.
    },

    stir: (x, y) => stirAt(x, y),

    setCorner: (corner) => {
      // Mid-chore, Rust's corner is already the one after: let the frog
      // finish acting it out, and take the real one when it is done.
      if (chore) return
      garden.set(corner)
      sentPlantsAt = 0
    },
    playSteps: (steps, at, unprompted, guest) => {
      if (chore) finishChore(chore)
      if (!steps.length) {
        if (guest) startVisit(guest)
        return
      }
      chore = { steps, at, i: 0, phase: 'wait', t: 0, spin: unprompted && !calm, played: false, picked: false, guest, toward: 1 }
    },
    setQuiet: (on) => {
      quiet = on
      // A guest does not stay on through a call.
      if (on && visit) visit.startle()
    },
    setFestive: (festive) => {
      blossom.setShown(festive.blossom)
      holdEnvelope = festive.envelope
    },

    croak: () => {
      if (mode === 'held') return
      croak(true)
    },

    laugh: () => grin(),

    stretch: ({ yawn, small }) => {
      // On the spot (UX 4): whatever it was looking at, it stops to stretch.
      askedPose = small ? 'stretchSmall' : 'stretch'
      gestureLeft = small ? 1.8 : 2.6
      poseLeft = 0
      yawnIn = yawn && !small ? YAWN_AFTER : 0
      if (!yawn || small) yawnLeft = 0
      lastStir = performance.now()
    },
    perchOn: (next) => {
      seat = next
      seatTries = 0
      seatMissing = 0
      if (next) {
        // Off whatever it was doing: a card it was sat on, a pose, a trip home.
        homeIn = 0
        bound = false
        cheer = null
        actionIn = Math.max(actionIn, 8)
      }
    },
    setDrowsy: (level) => {
      drowsy = clamp(level, 0, 1)
      drowsyNodIn = drowsy > 0 ? rand(3, 8) : rand(20, 40)
    },
    release: (home) => {
      seat = null
      drowsy = 0
      if (home && spot === null && !dragging) headHome()
    },
    celebrate: (kind) => {
      seat = null
      drowsy = 0
      if (!onPad && pad.shown && spot === null && !dragging && headHome()) {
        // Long enough to get there from the far side of a wide screen.
        cheer = { kind, left: 10 }
      } else {
        cheerNow(kind)
      }
    },
    beckon: () => {
      if (calm || dragging) return
      const edge = body.x > window.innerWidth / 2 ? 1 : -1
      look(edge * 0.5, 2.6)
      for (const at of [0, 450, 900]) window.setTimeout(() => (squash.velocity -= 3), at)
    },
    dust: () => {
      if (body.grounded && mode === 'idle') {
        askedPose = 'dust'
        gestureLeft = 1.1
      } else dustOnLanding = true
    },
    talk: (pitch) => {
      babble = 0.5 + 0.15 * Math.random()
      if (sound) playChirp(pitch)
    },
    headTop: () => ({
      x: body.x,
      y: window.innerHeight - GROUND_PX - body.y - headAbove,
      feet: window.innerHeight - GROUND_PX - body.y,
      flying: mode !== 'idle' || !body.grounded,
    }),

    goHome: () => {
      if (mode === 'held') return
      stirAt()
      headHome()
    },

    reseat: () => {
      // A monitor change arrives as two area changes a second apart (the
      // scale is only known once the overlay is on the new screen): one fade.
      if (mode === 'held' || performance.now() - reseatAt < 1600) return
      reseatAt = performance.now()
      canvas.style.transition = 'opacity 180ms ease-out'
      canvas.style.opacity = '0'
      window.setTimeout(() => {
        perch = null
        host.onPerch(null)
        resize()
        body.vx = 0
        body.vy = 0
        body.grounded = true
        mode = 'idle'
        if (pondFits()) {
          padDx = 0
          onPad = true
          pad.setLoad(true)
          body.x = pad.x
          body.y = pad.surfaceY()
        } else {
          body.x = Math.max(96, window.innerWidth - 96)
          body.y = 0
        }
        canvas.style.transition = 'opacity 260ms ease-in'
        canvas.style.opacity = '1'
      }, 200)
    },

    dispose() {
      cancelAnimationFrame(frame)
      dent?.dispose()
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', visibility)
      hit.removeEventListener('pointerdown', onDown)
      hit.removeEventListener('pointerenter', onEnter)
      hit.removeEventListener('pointerleave', onLeave)
      padHit.removeEventListener('pointerdown', onPadDown)
      if (padHeld) endPadDrag()
      padHit.remove()
      host.onPadHit(0, 0, 0, 0)
      onLaughAsked(null)
      offPresentAsked(takeSpot)
      offLookAsked(takeLook)
      for (const kind of STIR_EVENTS) window.removeEventListener(kind, stir, { capture: true })
      unwatchDrag()
      hush(true)
      host.onHit(0, 0, 0, 0)
      host.onPerch(null)
      rig.dispose()
      puffs.dispose()
      visit?.dispose()
      garden.dispose()
      blossom.dispose()
      envelope.dispose()
      beads.dispose()
      paints.dispose()
      for (const el of plantHits) el.remove()
      guestHit.remove()
      for (const name of sentRegions.keys()) host.onRegion?.(name, 0, 0, 0, 0)
      host.onCaption?.(null)
      pad.dispose()
      fly.dispose()
      renderer.dispose()
    },
  }
}
