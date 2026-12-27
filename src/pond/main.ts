import '../overlay.css'
import './pond.css'
import * as THREE from 'three'
import { createBubble } from '../care/bubble'
import { captionFor } from '../care/caption'
import { linesFor } from '../care/lines'
import { format, pick } from '../care/text'
import { GROUND_PX, PET_SIZES } from '../pet/geometry'
import { lotusPaints } from '../pet/lotus'
import { Wind } from '../pet/wind'
import { isRtl } from '../shared/i18n'
import { resolveTheme } from '../shared/prefs'
import { yearsOld } from './age'
import { createBackdrop } from './backdrop'
import { BANK_PX, createBank } from './bank'
import { BANK_KINDS } from './bankArt'
import { bridge, type HopStatus } from './bridge'
import { createClumps } from './clumps'
import { type Clump, clumpsOf, cornerOf, type Frame, monthName, type Pond, shownGuests, type Snapshot } from './data'
import { playCroak } from '../pet/croak'
import { createHome } from './home'
import { metreAt } from './far'
import { CURIOUS_S, Hand, SLANT } from './hand'
import { createGame } from './hopview'
import { hazeOver } from './depth'
import { leafFace } from './leafButton'
import { createLife } from './life'
import { createMouth } from './mouth'
import { blend, type PondColors, readBoth } from './palette'
import { type Job, jobsOf, Queue } from './queue'
import { createShore } from './shore'
import { SWEEP } from './turn'
import { SHOWCASE } from './showcase'
import { createSkipper } from './skipview'
import { closeSound, knock, plop } from './sound'
import { dayOf } from './lives'
import { createVisitors } from './visitors'
import { createWords } from './words'
import { nightness, skyAt, where, shineThrough } from './sky'
import { frosty, hemisphereOf, luminance, mix, raining, seasonOf, weatherOf } from './weather'

/**
 * The big pond (architecture §10): one screen, every year of breaks on it.
 *
 * Opened from the tray or a double-click on the leaf; the window stays hidden
 * until this page has drawn a frame, then it is revealed as a circle growing
 * out of the leaf. What is waiting plays first, one job at a time
 * (`queue.ts`), and then the pond is somebody's to look at: hover for whose
 * clump this is, click the water, poke a guest, look back over the year.
 * Esc or the leaf with the arrows on it close it, and nothing else does: it is
 * open for as long as they like.
 */

const HORIZON = 0.66
const FRAME_S = 0.14

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!

async function main() {
  const b = await bridge()
  const prefs = await b.prefs()
  const lang = prefs.lang
  const lines = await linesFor(lang)
  const last = new Map<string, number>()
  const say = (key: string, params: Record<string, string | number> = {}) => {
    const line = pick(lines, key, last)
    return line === null ? null : format(line, params, lang)
  }
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const query = new URLSearchParams(location.search)
  /** A pond that is only for trying things out on (`show.ts`): its hour, its weather and who is there are chosen. */
  const show_ = SHOWCASE && query.has('show') ? await import('./show').then((m) => m.createShow(m.showQuery(query))) : null
  const clock = () => {
    if (show_) return show_.clock()
    if (b.inApp || !query.get('today')) return new Date()
    const [h, m] = (query.get('hour') ?? '12').split(':')
    return new Date(`${query.get('today')}T${h.padStart(2, '0')}:${m ?? '00'}:00`)
  }

  let snap: Snapshot = await b.snapshot()
  const thisYear = Number(snap.today.slice(0, 4)) || new Date().getFullYear()
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  const hemi = hemisphereOf(zone)
  const place = where((!b.inApp && query.get('zone')) || zone, clock(), hemi)
  const nightTheme = resolveTheme(prefs.theme) === 'dark'
  const weather = show_?.weather ?? weatherOf(snap.pond.seed, clock(), hemi)
  const cast = show_?.cast(snap.pond.seed, snap.pond.born) ?? null

  // ── Colour: noon's and midnight's, mixed by the hour ──
  const both = readBoth()
  let night = 0
  let colors: PondColors = both.day
  function tint(): PondColors {
    const d = clock()
    night = nightness(skyAt(d, place).sun.alt, nightTheme)
    const c = blend(both, night)
    if (frosty(weather, d)) {
      // Rime: the leaves go pale towards the moon's white.
      c.pad = mix(c.pad, c.moon, 0.3)
      c.padVein = mix(c.padVein, c.moon, 0.22)
    }
    // The bubble and the controls go with the light, not with the theme.
    document.documentElement.dataset.theme = night >= 0.5 ? 'dark' : 'light'
    return c
  }
  colors = tint()

  // ── The scene ──
  const canvas = $<HTMLCanvasElement>('.pond-canvas')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  const scene = new THREE.Scene()
  const haze = new THREE.Fog(colors.far)
  scene.fog = haze
  const camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1000, 1000)
  // The frog's lights (`pet.ts`), so it is the same frog in here.
  const key = new THREE.DirectionalLight(0xffffff, 1.9)
  key.position.set(-0.45, 1, 0.85)
  const fill = new THREE.DirectionalLight(0xffffff, 0.45)
  fill.position.set(0.7, 0.2, 0.6)
  scene.add(key, fill, new THREE.AmbientLight(0xffffff, 0.9))

  const paints = lotusPaints(colors, { size: 2048, most: 3 })
  const backdrop = createBackdrop(snap.pond.seed, calm)
  const clumps = createClumps(paints, calm)
  const shore = createShore(snap.pond.seed, calm, {
    ripple: (x, y, s) => backdrop.ripple(x, y, s),
    stir: (x, y, wide, hard) => backdrop.stir(x, y, wide, hard),
    // A boat's length to either side; and what stands before it is tall enough to hide it from further off.
    taken: (x, y) => mouth.covers(x, y) || clumps.spots().some((c) => Math.abs(c.x - x) < c.r + 26 && c.y - y < 12 && c.y - y > -26),
    hump: () => 58 * BANK_PX * bank.path().hump.s,
    // It leaves the frog the water beside its leaf to dive in.
    lying: () => [...bank.landmarks(), ...clumps.spots(), { x: home.pad.x, y: home.pad.surfaceY(), r: 170 }],
    has: (kind) => bank.has(kind),
    // What a boat being rowed goes round: all that stays where it is.
    round: () => [...bank.standing(), ...clumps.spots(), { x: home.pad.x, y: home.pad.surfaceY(), r: 96 }],
  })
  /** Which way the day's wind takes what drifts, and how hard. */
  const drive = (weather.wind === 'calm' ? 0.35 : weather.wind === 'breezy' ? 0.8 : 1.3) * weather.dir
  // The log goes round the clumps, the frog's leaf and the boats.
  const bank = createBank(paints, calm, drive, () => {
    return [...clumps.spots().map((c) => ({ ...c, r: c.r * 0.9 })), { x: home.pad.x, y: home.pad.surfaceY(), r: 96 }, ...shore.afloat().map((at) => ({ x: at.x, y: at.y, r: 2.6 * at.metre })), ...mouth.floats()]
  }, ({ x, y, hard, vx, vo }) => {
    // What it runs into gives a little, and the water shows it.
    const k = metreAt(1 - y / horizon)
    backdrop.ripple(x, y, Math.min(0.5, 0.1 + 0.8 * hard))
    const [sx, sy] = [vx * k * 2.4, vo * k * 2.4 * SLANT]
    const side = 7 * Math.sign(vx)
    clumps.drag({ a: { x: x - side, y, t: 0 }, b: { x: x + side, y, t: 0 }, vx: sx, vy: sy, speed: Math.hypot(sx, sy) })
  })
  const life = createLife(paints, bank, calm)
  const size = PET_SIZES[prefs.size] ?? PET_SIZES.normal
  const home = createHome(colors, paints, size, calm, {
    ripple: (x, y, s) => backdrop.ripple(x, y, s),
    plop: (s) => plop(s, sound()),
    croak: (plan) => {
      if (sound()) playCroak(plan)
    },
  })
  scene.add(backdrop.root, shore.root, home.root)
  clumps.setSeason(seasonOf(clock(), hemi))
  const wind = new Wind({ seed: snap.pond.seed, kind: weather.wind, dir: weather.dir, mode: 'pond', span: [0, 1], reduced: calm })
  // What grows by the leaf in the corner stands in its month's clump here, and
  // the leaf has only the frog. The corner knows how long the break behind each
  // flower was; the pond's own word for it does not.
  const askCorner = () =>
    b.corner().catch((cause) => {
      console.warn('[pond] corner:', cause)
      return cornerOf(snap.pond)
    })
  let corner = await askCorner()
  b.onGrown(() => {
    // The month's clump takes the break, before their eyes.
    void b.snapshot().then(async (s) => {
      snap = s
      corner = await askCorner()
      if (!playing) clumps.set(clumpsOf(snap.pond, corner), layoutYear, { grow: true })
    }).catch((cause) => console.warn('[pond] grown:', cause))
  })
  const sound = () => prefs.sound
  life.onSplash((x, y, s) => backdrop.ripple(x, y, s))

  // ── Leaf Hop and the stones (architecture §9) ──
  let hop: HopStatus = await b.hopStatus()
  // Who comes down to the stones: the children, and years on, two who are not.
  const visitors = createVisitors(colors, calm, {
    path: () => bank.path(),
    view: () => ({ middle: width / 2, horizon }),
    ripple: (x, y, s) => backdrop.ripple(x, y, s),
    plop: (s) => plop(s, sound()),
  })
  const mouth = createMouth(paints, calm, {
    // What a leaf coming out of the canal goes round: the clumps, the bank's things, the log; not itself.
    round: () => {
      const [own, log] = [new Set(mouth.floats()), bank.drifting()]
      return [...bank.round().filter((o) => !own.has(o)), ...(log ? [log] : [])]
    },
    // What it runs into gives: the lotus leaves are pushed, and the water shows it.
    ripple: (x, y, s) => backdrop.ripple(x, y, s),
    push: (s) => clumps.drag(s),
  })
  const skipper = createSkipper(paints, {
    view: () => ({ middle: width / 2, horizon }),
    solids: () => [...bank.solids(), ...clumps.solids(), ...home.solids(), ...shore.solids()],
    knock: (on, s) => knock(on, s, sound()),
    ripple: (x, y, s) => backdrop.ripple(x, y, s),
    plop: (s) => plop(s, sound()),
    watch: (at) => home.look(at),
    sank: async (n) => {
      const record = n > 0 && (await b.skipBest(n))
      if (record) home.cheer()
      return record
    },
    past(x, y, h, sx) {
      life.scare(x, y + h, 34)
      visitors.past(x, y)
      // Coming at the frog, and a fifth of a second off: it jumps, and it goes by underneath.
      const dx = home.pad.x - x
      if (Math.abs(y - home.pad.surfaceY()) < 40 && h < 70 && dx * sx > 0 && Math.abs(dx) < 50 + 0.26 * Math.abs(sx)) home.hop()
    },
    before: (x, y) => y < home.pad.surfaceY() && Math.abs(x - home.pad.x) < 140,
    how: (on) => words.say('how', on ? say('pond.skip') : null),
    known: hop.skips > 0,
    calm,
  })
  // The day's wind along the river: a tailwind or a headwind, never both in one day.
  const riverWind = (weather.wind === 'calm' ? 0.03 : weather.wind === 'breezy' ? 0.07 : 0.12) * weather.dir
  const game = createGame({
    colors,
    paints,
    size,
    calm,
    bank: () => BANK_KINDS,
    wind: riverWind,
    breeze: () => wind.along(width / 2, performance.now() / 1000),
    rain: () => (raining(weather, clock()) ? 1 : 0),
    weather: () => ({ night, wet: backdrop.wet }),
    ripple: (x, y, s) => backdrop.ripple(x, y, s),
    plop: (s) => plop(s, sound()),
    say: (key, vars) => speak(say(key, vars)),
    best: (pads) => words.say('how', pads === null ? null : say('game.best', { pads })),
    home: () => ({ x: home.pad.x, y: home.pad.surfaceY() }),
    start: () => b.hopStart(),
    played: (s) => void b.hopPlayed(s),
    round: (pads) => b.hopRound(pads),
    exit: () => leaveRiver(),
  })
  const pondEl = document.getElementById('pond')!
  const words = createWords(pondEl, lang, isRtl(lang))
  const leaves = [leafFace($('.pond-lookback'), 5), leafFace($('.pond-close'), 8)]
  scene.add(game.root)
  // What lies on the pond, near enough to go by as they turn away from it.
  const pondside = new THREE.Group()
  pondside.add(clumps.root, bank.root, life.root, mouth.root, skipper.root, visitors.root, shore.boat)
  scene.add(pondside)

  let width = 1
  let height = 1
  let horizon = 1
  /** The year laid out as "this year": last year, until a pending recede has played. */
  let layoutYear = snap.recede !== undefined ? snap.recede : thisYear

  function show(pond: Pond, year: number, opts: { grow?: boolean; move?: boolean } = {}) {
    clumps.set(clumpsOf(pond, corner), year, opts)
    bank.set(pond.born, snap.today, { grow: opts.grow })
    shore.age(yearsOld(pond.born, snap.today))
    life.set(shownGuests(pond.guests.filter((g) => g.seen || !snap.newGuests.includes(g.id))))
  }

  function resize() {
    width = window.innerWidth
    height = window.innerHeight
    horizon = Math.round((height - GROUND_PX) * HORIZON)
    renderer.setSize(width, height, true)
    camera.left = 0
    camera.right = width
    camera.top = height - GROUND_PX
    camera.bottom = -GROUND_PX
    camera.updateProjectionMatrix()
    backdrop.layout(width, height - GROUND_PX, horizon)
    shore.layout(width, horizon, height - GROUND_PX)
    home.layout(width, height, horizon)
    clumps.layout(width, horizon, { x: home.pad.x, y: horizon - home.pad.surfaceY() })
    bank.layout(width, horizon)
    life.layout(width, horizon)
    mouth.layout(width, height - GROUND_PX, horizon)
    game.layout(width, height - GROUND_PX, horizon)
    wind.options.span = [0, width]
    setHaze()
    sky()
  }

  let sunAlt = 90
  /** On battery the water stops showing what stands in it. */
  let saving = false
  const power = (navigator as { getBattery?: () => Promise<EventTarget & { charging: boolean }> }).getBattery
  void power?.call(navigator).then((battery) => {
    const read = () => {
      saving = !battery.charging
      clumps.setMirror(!saving)
      bank.setMirror(!saving)
      life.setMirror(!saving)
      visitors.setMirror(!saving)
    }
    battery.addEventListener('chargingchange', read)
    read()
  }, () => {})

  /** Over the pond, not over the river: that has a camera of its own, and depths that are not the pond's. */
  function setHaze() {
    const { near, far } = hazeOver(horizon)
    haze.near = near
    haze.far = far
  }

  function sky() {
    const d = clock()
    const now = skyAt(d, place)
    const wet = raining(weather, d)
    backdrop.setSky(now, night)
    backdrop.setRain(wet)
    shore.setTime(now.sun.alt, d.getHours() + d.getMinutes() / 60, wet ? 1 : 0, { sunday: d.getDay() === 0, breeze: weather.dir, boats: (cast?.day ?? dayOf(snap.pond.seed, snap.pond.born, snap.today)).boats, on: d.getTime() - d.getTimezoneOffset() * 6e4 })
    visitors.setTime({ seed: snap.pond.seed, born: snap.pond.born, today: snap.today, sun: now.sun.alt, hour: d.getHours() + d.getMinutes() / 60, wet, cast })
    sunAlt = now.sun.alt
  }

  function recolour() {
    colors = tint()
    paints.setColors(colors)
    home.setColors(colors, night)
    visitors.setColors(colors)
    game.setColors(colors, night)
    mouth.setLamp(colors.moon)
    for (const paintLeaf of leaves) paintLeaf(colors)
    // The stones' numbers: dark on the pale water of a day, pale on a night's.
    const day = luminance(colors.near) > 0.16
    const [ink, edge] = day ? [colors.line, colors.eye] : [colors.eye, colors.line]
    pondEl.style.setProperty('--count-top', mix(ink, colors.near, day ? 0.3 : 0))
    pondEl.style.setProperty('--count-foot', mix(ink, colors.near, day ? 0 : 0.3))
    pondEl.style.setProperty('--count-edge', mix(edge, colors.near, 0.25))
    // Where words stand it lies quiet, and as pale or as dark as it can be there.
    pondEl.style.setProperty('--words-water', mix(colors.near, day ? colors.eye : colors.line, day ? 0.42 : 0.35))
    backdrop.setColors(colors, night)
    bank.setColors(colors, night)
    shore.setColors(colors, night)
    haze.color.set(colors.far)
    clumps.setMirror(!saving)
    bank.setMirror(!saving)
    life.setMirror(!saving)
    sky()
  }

  show(snap.pond, layoutYear)
  resize()
  recolour()

  // ── The bubble: the frog's speech, and only that ──
  const bubble = createBubble({
    anchor: () => (game.active ? game.anchor() : home.anchor()),
    petPx: () => size,
    calm,
    onBeat: () => {},
  })
  const rtl = isRtl(lang)
  const speak = (text: string | null) => {
    if (!text) return
    bubble.say({ kind: 'speech', text, lang, rtl })
  }

  // ── Words on the page ──
  const closeBtn = $<HTMLButtonElement>('.pond-close')
  closeBtn.setAttribute('aria-label', say('pond.close') ?? 'Esc')
  const lookBtn = $<HTMLButtonElement>('.pond-lookback')
  lookBtn.setAttribute('aria-label', say('pond.rewind') ?? 'Look back')
  // What a button is for is said where everything is said.
  for (const [btn, key] of [[closeBtn, 'pond.close'], [lookBtn, 'pond.rewind']] as const) {
    btn.addEventListener('pointerenter', () => words.say('hover', say(key)))
    btn.addEventListener('pointerleave', () => words.say('hover', null))
  }

  // ── The rewind bar ──
  const bar = $<HTMLDivElement>('.pond-rewind')
  const track = $<HTMLDivElement>('.pond-rewind-track')
  const dateEl = $<HTMLDivElement>('.pond-rewind-date')
  $<HTMLDivElement>('.pond-rewind-label').textContent = say('pond.rewind') ?? ''
  let playing: { frames: Frame[]; i: number; t: number; dragging: boolean; resolve: () => void } | null = null

  function frameYear(f: Frame) {
    return Number(f.at.slice(0, 4))
  }
  function seek(i: number) {
    if (!playing) return
    const p = playing
    const was = p.frames[p.i]
    p.i = Math.max(0, Math.min(p.frames.length - 1, i))
    const f = p.frames[p.i]
    // A new year, played through and not dragged to: the old ones move back to make room.
    const move = !p.dragging && frameYear(f) === frameYear(was) + 1
    clumps.set(clumpsOf(f.pond), frameYear(f), { grow: true, move })
    bank.set(f.pond.born, f.at, { grow: true })
    shore.age(yearsOld(f.pond.born, f.at))
    life.set(shownGuests(f.pond.guests))
    track.style.setProperty('--at', `${(100 * p.i) / Math.max(1, p.frames.length - 1)}%`)
    bar.style.setProperty('--at', `${(100 * p.i) / Math.max(1, p.frames.length - 1)}%`)
    try {
      dateEl.textContent = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(f.at))
    } catch {
      dateEl.textContent = f.at.slice(0, 10)
    }
  }
  function playHistory(from?: string, to?: string): { done: Promise<void>; stop: () => void } {
    let resolveIt: () => void = () => {}
    const done = new Promise<void>((resolve) => (resolveIt = resolve))
    void b.history().then((all) => {
      const frames = all.filter((f) => (!from || f.at.slice(0, 10) >= from) && (!to || f.at.slice(0, 10) <= to))
      if (!frames.length) return resolveIt()
      playing = { frames, i: 0, t: 0, dragging: false, resolve: resolveIt }
      bar.hidden = false
      lookBtn.hidden = true
      seek(0)
    })
    return {
      done,
      stop: () => {
        if (!playing) return resolveIt()
        endPlay()
      },
    }
  }
  function endPlay() {
    const p = playing
    if (!p) return
    playing = null
    bar.hidden = true
    lookBtn.hidden = queue !== null && !queue.finished
    show(snap.pond, layoutYear)
    p.resolve()
  }
  function trackAt(event: PointerEvent) {
    const r = track.getBoundingClientRect()
    return (event.clientX - r.left) / Math.max(1, r.width)
  }
  track.addEventListener('pointerdown', (event) => {
    if (!playing) return
    playing.dragging = true
    track.setPointerCapture(event.pointerId)
    seek(Math.round(trackAt(event) * (playing.frames.length - 1)))
  })
  track.addEventListener('pointermove', (event) => {
    if (playing?.dragging) seek(Math.round(trackAt(event) * (playing.frames.length - 1)))
  })
  track.addEventListener('pointerup', () => {
    if (playing) playing.dragging = false
  })

  // ── What is waiting ──
  let mode: 'look' | 'tet' = 'look'
  /** The year the seed being sown belongs to: its band is where it goes. */
  let sowYear = thisYear
  let onPlant: ((at: { x: number; y: number }) => void) | null = null
  const wait = (ms: number) => {
    let timer = 0
    let cancel = () => {}
    const p = new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, ms)
      cancel = () => {
        window.clearTimeout(timer)
        resolve()
      }
    })
    return { p, cancel }
  }

  function run(job: Job, done: () => void): (() => void) | void {
    switch (job.kind) {
      case 'rewind': {
        const play = playHistory(job.from, job.to)
        void play.done.then(() => b.rewound(job.year)).then(done)
        return play.stop
      }
      case 'recede': {
        layoutYear = thisYear
        show(snap.pond, layoutYear, { move: true })
        const w = wait(calm ? 300 : 3200)
        void w.p.then(() => b.receded(job.year)).then(done)
        return w.cancel
      }
      case 'say': {
        speak(say(job.key))
        const w = wait(4500)
        void w.p.then(done)
        return w.cancel
      }
      case 'envelope': {
        mode = 'tet'
        sowYear = job.year
        document.getElementById('pond')!.classList.add('is-sowing')
        home.holdEnvelope(true)
        speak(say('tet.seed'))
        // The question stays up until it is answered: faded, it leaves a quiet
        // pond and nothing saying a click is wanted.
        bubble.hold(true)
        const end = () => {
          bubble.hold(false)
          mode = 'look'
          onPlant = null
          home.holdEnvelope(false)
          document.getElementById('pond')!.classList.remove('is-sowing')
        }
        onPlant = (at) => {
          end()
          void b.plantTet(at).then(async (ok) => {
            if (ok) {
              snap = await b.snapshot()
              clumps.set(clumpsOf(snap.pond, corner), layoutYear, { grow: true })
            }
            done()
          })
        }
        return end
      }
      case 'heron': {
        const heron = snap.pond.guests.find((g) => g.kind === 'heron')
        const text = heron
          ? captionFor({ kind: 'guest', guest: heron, years: job.years }, clock(), lang, lines, last)
          : null
        speak(text)
        if (heron) home.look(life.where(heron.id))
        const w = wait(5000)
        void w.p.then(() => b.heronBack(thisYear)).then(done)
        return w.cancel
      }
      case 'guests': {
        const all = shownGuests(snap.pond.guests)
        life.set(all, { arrive: job.ids })
        speak(say('pond.guest'))
        const first = job.ids[0]
        if (first !== undefined) window.setTimeout(() => home.look(life.where(first)), 900)
        const w = wait(4800)
        void w.p.then(() => b.seen(job.ids)).then(() => {
          home.look(null)
          done()
        })
        return w.cancel
      }
    }
  }

  let queue: Queue | null = null
  afterQueue = () => {
    if (!playing) lookBtn.hidden = false
    // Opened from the invitation: straight out to the river.
    if (hop.river) {
      hop.river = false
      void enterRiver()
      return
    }
    words.say('hello', say('pond.close'), 5200)
    // Once the pond is theirs, whoever has never thrown a stone is shown how.
    for (const at of [3500, 26000])
      window.setTimeout(() => {
        if (mode === 'look' && !playing && !game.active && !document.hidden) skipper.teach()
      }, at)
  }

  // ── The river: Leaf Hop takes the whole window, and gives it back ──
  const mouthState = () => mouth.setOpen(hop.on && hop.left > 0)
  mouthState()
  async function enterRiver() {
    if (game.active || playing || (queue && !queue.finished)) return
    hop = await b.hopStatus()
    mouthState()
    if (hop.left <= 0) return
    words.say('hover', null)
    bubble.clear()
    lookBtn.hidden = true
    pondEl.classList.remove('is-pointing', 'is-grabbing')
    pondEl.classList.add('is-river')
    if (!(await game.enter(hop.best?.pads ?? 0, hop.rounds, hop.left))) return leaveRiver()
    home.setShown(false)
  }
  function leaveRiver() {
    // A line said on the river belongs there; it does not follow the frog home.
    bubble.clear()
    home.setShown(true)
    pondEl.classList.remove('is-river')
    if (!playing) lookBtn.hidden = false
    void b.hopStatus().then((s) => {
      hop = s
      mouthState()
    })
  }
  // A break ended while the pond was open: the mouth opens, and the frog looks at it.
  b.onHop(() => {
    void b.hopStatus().then((s) => {
      hop = s
      mouthState()
      if (mouth.open && !game.active) lookAtMouth()
    })
  })
  let lookingAtMouth = 0
  function lookAtMouth() {
    home.look(mouth.centre())
    lookingAtMouth = 1.6
  }
  function poleCaption(): string | null {
    if (!hop.best) return null
    const day = new Date(`${hop.best.day}T12:00:00`)
    const when = Number.isNaN(day.getTime())
      ? hop.best.day
      : new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long' }).format(day)
    return say('hover.pole', { when, pads: hop.best.pads })
  }

  // ── Pointer ──
  const toWorld = (e: { clientX: number; clientY: number }) => ({ x: e.clientX, y: height - GROUND_PX - e.clientY })
  const hand = new Hand()
  /** A finger held on the water: small rings about its tip. */
  let pressed = false
  let trembleIn = 0
  let hovered: string | null = null

  let swallowClick = false
  /** The stone has gone out of a hand that is still moving. */
  let thrown = false
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    if (game.active) {
      event.preventDefault()
      game.press()
      return
    }
    if (mode !== 'look' || playing) return
    const at = toWorld(event)
    if (skipper.grab(at.x, at.y)) {
      canvas.setPointerCapture(event.pointerId)
      words.say('hover', null)
      return
    }
    pressed = at.y < horizon
    trembleIn = 0.45
  })
  canvas.addEventListener('pointerup', (event) => {
    pressed = false
    if (game.active) {
      game.release()
      return
    }
    if (skipper.holding || thrown) {
      if (!thrown) skipper.drop()
      thrown = false
      swallowClick = true
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    }
  })

  canvas.addEventListener('pointermove', (event) => {
    if (game.active) return
    const at = toWorld(event)
    if (thrown) return
    if (skipper.holding) {
      thrown = skipper.move(at.x, at.y)
      return
    }
    const stroke = hand.move(at.x, at.y, performance.now() / 1000)
    // The past is not something to put a hand in: looking back, nothing answers.
    if (stroke && !playing) {
      clumps.brush(at.x, at.y, stroke.vx)
      clumps.drag(stroke)
      bank.drag(stroke)
      if (mode === 'look') life.drag(stroke)
      if (!calm && at.y < horizon) backdrop.push(stroke.a, stroke.b, stroke.b.t - stroke.a.t)
    }
    if (mode === 'look' && !playing) home.look(at)
    if (mode !== 'look') {
      pondEl.classList.toggle('is-sowing', clumps.sowAt(at.x, at.y, sowYear) !== null)
      return
    }
    const atBasket = !playing && skipper.hit(at.x, at.y)
    skipper.point(atBasket)
    const g = atBasket ? null : life.hit(at.x, at.y)
    const atMouth = !g && mouth.hit(at.x, at.y)
    const c = g || atMouth || atBasket ? null : clumps.hit(at.x, at.y)
    const own = c?.own
    const frog = home.hit(at.x, at.y)
    pondEl.classList.toggle('is-pointing', !!g || frog === 'frog' || (atMouth && mouth.open))
    pondEl.classList.toggle('is-grabbing', atBasket)
    const keyNow = g
      ? `g${g.guest.id}`
      : atMouth
        ? 'mouth'
        : own
          ? own.kind === 'plant'
            ? `plant${own.plant.id}`
            : `pod${own.pod.id}`
          : c
            ? `${c.kind}${c.year}${c.clump ? c.clump.shape : ''}`
            : null
    if (keyNow === hovered) return
    hovered = keyNow
    if (frog || (!g && !c && !atMouth)) {
      words.say('hover', null)
      return
    }
    let text: string | null = null
    if (atMouth) {
      // Open, it needs no words; shut, it shows the record if there is one.
      text = mouth.open ? null : poleCaption()
    } else if (g) {
      text = captionFor({ kind: 'guest', guest: g.guest }, clock(), lang, lines, last)
    } else if (c && own) {
      text = captionFor(own, clock(), lang, lines, last)
    } else if (c?.kind === 'clump' && c.clump) {
      text = clumpCaption(c.clump)
    } else if (c?.kind === 'year') {
      text = say('hover.year', { year: c.year })
    }
    words.say('hover', text)
  })
  canvas.addEventListener('pointerleave', () => {
    hand.lift()
    skipper.point(false)
    pressed = false
    hovered = null
    words.say('hover', null)
    home.look(null)
  })

  function clumpCaption(c: Clump): string | null {
    if (c.tet !== undefined) return say('hover.clump.tet', { year: c.tet })
    if (!c.month) return null
    if (c.grown !== undefined) return say('hover.clump.growing', { month: monthName(c.month, lang) })
    // A month too short to gather a seed has no number of seeds to speak of.
    if (!c.seeds) return say('hover.clump.plain', { month: monthName(c.month, lang) })
    return say('hover.clump', { seeds: c.seeds, month: monthName(c.month, lang) })
  }

  canvas.addEventListener('click', (event) => {
    if (game.active) return
    if (swallowClick) {
      swallowClick = false
      return
    }
    const at = toWorld(event)
    if (mode === 'look' && !playing && mouth.open && mouth.hit(at.x, at.y)) {
      void enterRiver()
      return
    }
    if (mode !== 'look') {
      const spot = clumps.sowAt(at.x, at.y, sowYear)
      if (spot && onPlant) {
        backdrop.ripple(at.x, at.y, 1)
        plop(1, sound())
        onPlant(spot)
      }
      return
    }
    const g = playing ? null : life.hit(at.x, at.y)
    if (g) {
      life.poke(g.guest.id)
      return
    }
    if (playing) return
    if (home.hit(at.x, at.y) === 'frog' && home.poke()) return
    // A child on the stones waves back.
    if (visitors.tap(at.x, at.y)) return
    clumps.tap(at.x, at.y)
    bank.tap(at.x, at.y)
    // A tap on a flower is a finger on the flower: no water is touched.
    if (clumps.hit(at.x, at.y)?.own) return
    if (at.y < horizon) {
      life.call(at.x, at.y)
      backdrop.ripple(at.x, at.y, 0.8)
      plop(0.7, sound())
    }
  })

  lookBtn.addEventListener('click', () => {
    if (playing || (queue && !queue.finished)) return
    playHistory()
  })

  // ── Opening and closing ──
  let closing = false
  async function close() {
    if (closing) return
    // The time played in an unfinished round still counts.
    if (game.active) game.escape()
    closing = true
    const c = home.opensFrom()
    pondEl.classList.remove('is-revealing')
    pondEl.classList.add('is-closing')
    pondEl.style.setProperty('--reveal-x', `${c.x}px`)
    pondEl.style.setProperty('--reveal-y', `${c.y}px`)
    pondEl.style.setProperty('--reveal', '0px')
    await new Promise((r) => window.setTimeout(r, calm ? 0 : 440))
    closeSound()
    await b.close()
    // There is no corner to go back to here: the pond opens again.
    if (show_) location.reload()
  }
  closeBtn.addEventListener('click', () => void close())
  document.addEventListener('keydown', (event) => {
    if (game.active && event.key === ' ') {
      event.preventDefault()
      if (!event.repeat) game.press()
      return
    }
    if (event.key !== 'Escape') return
    event.preventDefault()
    // In the river, Esc leaves the round and comes back to the pond.
    if (game.active) return game.escape()
    // Esc ends what is playing first, and only then the pond.
    if (playing && !queue?.current) return endPlay()
    if (queue?.skip()) {
      if (queue.finished) afterQueue()
      return
    }
    void close()
  })
  document.addEventListener('keyup', (event) => {
    if (game.active && event.key === ' ') game.release()
  })
  window.addEventListener('resize', resize)

  // ── The frame ──
  let then = performance.now()
  let recolourIn = 60
  let frames = 0
  let fpsAt = then
  const stats = { fps: 0, calls: 0, triangles: 0 }
  // For checking from a console: the frame rate, and what a point hits.
  ;(window as unknown as { __pond: unknown }).__pond = {
    stats,
    ripple: (x: number, y: number) => backdrop.ripple(x, y, 1),
    hit: (cx: number, cy: number) => clumps.hit(cx, height - GROUND_PX - cy),
    bands: () => clumps.bands(),
    visitor: () => life.visitor(),
    where: (id: number) => life.where(id),
    life: () => life.debug(),
    leaves: () => mouth.debug(),
    poke: (id: number) => life.poke(id),
    game: () => game.debug(),
    shore: () => shore.debug(),
    setOff: () => shore.setOff(),
    visitors: () => visitors.debug(),
    callVisitors: (there: boolean, evening: boolean) => visitors.call(there ? 1 : 0, evening),
    solids: () => [...bank.solids(), ...clumps.solids(), ...home.solids(), ...shore.solids()].map((s) => ({ ...s, id: undefined, hit: undefined })),
    stones: () => skipper.debug(),
    callEgrets: () => shore.callEgrets(),
    // The far bank some time later, with the sun where it would be by then.
    later: (s: number, sun: number, hour: number) => {
      shore.setTime(sun, hour, 0)
      for (let i = 0; i < s * 30; i += 1) shore.step(1 / 30, 0, 0)
    },
  }
  // Whatever is still arriving when the pond opens is let in first.
  const whenFree = (f: () => void) => void (queue && !queue.finished ? window.setTimeout(() => whenFree(f), 300) : f())
  show_?.panel({
    retime: () => recolour(),
    children: () => visitors.call(),
    pair: () => visitors.call(undefined, true),
    boats: () => shore.setOff(),
    egrets: () => shore.callEgrets(),
    throwStone: () => skipper.teach(true),
    river: () => whenFree(() => void enterRiver()),
    history: () => whenFree(() => lookBtn.click()),
    grow: () => (window as unknown as { __grow?: () => void }).__grow?.(),
    fps: () => stats.fps,
  })
  let frameError = false
  function frame(now: number) {
    // One part throwing must not stop the rest: an exception here used to end
    // the frame loop, and the pond froze on whatever it last drew.
    try {
      step(now)
    } catch (cause) {
      if (!frameError) console.error('[pond] frame', cause)
      frameError = true
    }
    if (!closing) requestAnimationFrame(frame)
  }
  function step(now: number) {
    // The first frame may be from before `then`.
    const dt = Math.min(0.033, Math.max(0, now - then) / 1000)
    then = now
    const t = now / 1000
    wind.advance(t)
    backdrop.step(dt, t)
    paints.album.setLight(shineThrough(sunAlt) * (1 - backdrop.wet), t)
    shore.step(dt, t, wind.at(width / 2, t))
    // In the canal the pond is behind them, and nothing there needs to go on.
    const here = game.gone < 1
    if (here) {
      clumps.step(dt, t, wind, backdrop.sea)
      bank.step(dt, t, wind, backdrop.sea)
    }
    // Kept still on the water, a hand is something to come and look at.
    const rest = mode === 'look' && !playing && !game.active && !skipper.holding ? hand.rest(t) : null
    life.rest(rest && rest.for >= CURIOUS_S && rest.y < horizon ? rest : null)
    if (pressed && rest && !calm) {
      trembleIn -= dt
      if (trembleIn <= 0) {
        trembleIn = 0.55
        backdrop.ripple(rest.x, rest.y, 0.22)
      }
    }
    if (here) {
      life.step(dt, night)
      home.step(dt, now, backdrop.sea)
      // The days they look back over are not days they are there.
      visitors.setShown(!playing)
      visitors.step(dt, t)
      mouth.step(dt, night, backdrop.sea)
      skipper.step(dt)
    }
    game.setOpen(mouth.parted)
    game.step(dt)
    // The far bank and the sky go by together, and the pond with them until it is left behind.
    const far = Math.round(game.pan * SWEEP * width)
    backdrop.pan(far, far + 0.9 * width * game.gone)
    shore.root.position.x = -far
    pondside.position.x = -(far + 1.1 * width * game.gone ** 2)
    pondside.visible = game.gone < 1
    // Now and then, while the mouth is open, the frog looks at it.
    if (lookingAtMouth > 0) {
      lookingAtMouth -= dt
      if (lookingAtMouth <= 0) home.look(null)
    } else if (mouth.open && !game.active && mode === 'look' && !playing && Math.random() < dt / 14) {
      lookAtMouth()
    }
    if (playing && !playing.dragging) {
      playing.t += dt
      if (playing.t >= FRAME_S) {
        playing.t = 0
        if (playing.i < playing.frames.length - 1) seek(playing.i + 1)
        else if (!clumps.busy()) endPlay()
      }
    }
    recolourIn -= dt
    if (recolourIn <= 0) {
      recolourIn = 60
      recolour()
    }
    renderer.render(scene, camera)
    frames += 1
    if (now - fpsAt >= 1000) {
      stats.fps = Math.round((frames * 1000) / (now - fpsAt))
      stats.calls = renderer.info.render.calls
      stats.triangles = renderer.info.render.triangles
      frames = 0
      fpsAt = now
    }
  }

  // The first frame is drawn before the window is shown, and the reveal
  // starts from the leaf the overlay is still showing.
  renderer.render(scene, camera)
  const c = home.opensFrom()
  pondEl.style.setProperty('--reveal-x', `${c.x}px`)
  pondEl.style.setProperty('--reveal-y', `${c.y}px`)
  pondEl.style.setProperty('--reveal', `${c.moved ? 0 : size * 0.9}px`)
  await b.shown()
  requestAnimationFrame(() => {
    pondEl.classList.add('is-revealing')
    pondEl.style.setProperty('--reveal', `${Math.hypot(width, height) * 1.05}px`)
  })
  requestAnimationFrame(frame)

  const jobs = jobsOf(snap)
  lookBtn.hidden = true
  queue = new Queue(jobs, (job, done) =>
    run(job, () => {
      done()
      if (queue?.finished) afterQueue()
    }),
  )
  window.setTimeout(
    () => {
      queue?.start()
      if (queue?.finished) afterQueue()
    },
    calm ? 50 : 700,
  )
}

/** Set by `main` once the page exists: the pond is now somebody's to look at. */
let afterQueue: () => void = () => {}

void main().catch((cause) => {
  console.error('[pond]', cause)
  // A pond that cannot be drawn must not leave an invisible window over the
  // desktop: say so in the log and go.
  void import('./bridge').then(({ bridge }) => bridge().then((b) => b.close()))
})
