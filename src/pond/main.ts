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
import { createBackdrop } from './backdrop'
import { createBank } from './bank'
import { BANK_KINDS } from './bankArt'
import { bridge, type HopStatus } from './bridge'
import { createClumps } from './clumps'
import { type Clump, clumpsOf, cornerOf, type Frame, monthName, type Pond, shownGuests, type Snapshot } from './data'
import { createHome } from './home'
import { CURIOUS_S, Hand } from './hand'
import { createGame } from './hopview'
import { hazeOver } from './depth'
import { leafFace } from './leafButton'
import { createLife } from './life'
import { createMouth } from './mouth'
import { blend, type PondColors, readBoth } from './palette'
import { type Job, jobsOf, Queue } from './queue'
import { createShore } from './shore'
import { createSkipper } from './skipview'
import { closeSound, plop } from './sound'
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
 * Esc, the leaf with the arrows on it, or ten minutes somewhere else close it.
 */

const HORIZON = 0.66
const BLUR_CLOSE_MS = 10 * 60 * 1000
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
  const clock = () => {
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
  const weather = weatherOf(snap.pond.seed, clock(), hemi)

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
    taken: (x, y) => clumps.spots().some((c) => Math.abs(c.x - x) < c.r + 26 && c.y - y < 12 && c.y - y > -26),
  })
  const bank = createBank(paints, calm)
  const life = createLife(paints, bank, calm)
  const size = PET_SIZES[prefs.size] ?? PET_SIZES.normal
  const home = createHome(colors, paints, size, calm)
  scene.add(backdrop.root, shore.root, clumps.root, bank.root, life.root, home.root)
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
  const mouth = createMouth(paints, colors, calm)
  const skipper = createSkipper(paints, {
    horizon: () => horizon,
    ripple: (x, y, s) => backdrop.ripple(x, y, s),
    plop: (s) => plop(s, sound()),
    watch: (at) => home.look(at),
    sank: async (n) => {
      const record = n > 0 && (await b.skipBest(n))
      if (record) home.cheer()
      return record
    },
    brush: (x, y, vx) => clumps.brush(x, y, vx),
    howTo: say('pond.skip'),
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
    ripple: (x, y, s) => backdrop.ripple(x, y, s),
    plop: (s) => plop(s, sound()),
    say: (key, vars) => speak(say(key, vars)),
    start: () => b.hopStart(),
    played: (s) => void b.hopPlayed(s),
    round: (pads) => b.hopRound(pads),
    exit: () => leaveRiver(),
  })
  const pondEl = document.getElementById('pond')!
  const leaves = [leafFace($('.pond-lookback'), 5), leafFace($('.pond-close'), 8)]
  scene.add(mouth.root, skipper.root, game.root)

  let width = 1
  let height = 1
  let horizon = 1
  /** The year laid out as "this year": last year, until a pending recede has played. */
  let layoutYear = snap.recede !== undefined ? snap.recede : thisYear

  function show(pond: Pond, year: number, opts: { grow?: boolean; move?: boolean } = {}) {
    clumps.set(clumpsOf(pond, corner), year, opts)
    bank.set(pond.born, snap.today, { grow: opts.grow })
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
    shore.layout(width, horizon)
    home.layout(width, height)
    clumps.layout(width, horizon, { x: home.pad.x, y: horizon - home.pad.surfaceY() })
    bank.layout(width, horizon)
    life.layout(width, horizon)
    mouth.layout(width, horizon)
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
    }
    battery.addEventListener('chargingchange', read)
    read()
  }, () => {})

  /** Over the pond, not over the river: that has a camera of its own, and depths that are not the pond's. */
  function setHaze() {
    const { near, far } = game.active ? { near: 5000, far: 6000 } : hazeOver(horizon)
    haze.near = near
    haze.far = far
  }

  function sky() {
    const d = clock()
    const now = skyAt(d, place)
    const wet = raining(weather, d)
    backdrop.setSky(now, night)
    backdrop.setRain(wet)
    shore.setTime(now.sun.alt, d.getHours() + d.getMinutes() / 60, wet ? 1 : 0)
    sunAlt = now.sun.alt
  }

  function recolour() {
    colors = tint()
    paints.setColors(colors)
    home.setColors(colors)
    game.setColors(colors)
    mouth.setColors(colors)
    for (const paintLeaf of leaves) paintLeaf(colors)
    // The stones' numbers: dark on the pale water of a day, pale on a night's.
    const day = luminance(colors.near) > 0.16
    const [ink, edge] = day ? [colors.line, colors.eye] : [colors.eye, colors.line]
    pondEl.style.setProperty('--count-top', mix(ink, colors.near, day ? 0.3 : 0))
    pondEl.style.setProperty('--count-foot', mix(ink, colors.near, day ? 0 : 0.3))
    pondEl.style.setProperty('--count-edge', mix(edge, colors.near, 0.25))
    // And the way back, read against the sky as it is now, half dark at dusk too.
    const bright = luminance(colors.sky) > 0.18
    pondEl.style.setProperty('--hint-ink', mix(bright ? colors.line : colors.eye, colors.sky, bright ? 0.12 : 0.25))
    pondEl.style.setProperty('--hint-sky', colors.sky)
    backdrop.setColors(colors, night)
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

  // ── The bubble: the frog's speech, and captions on whatever is pointed at ──
  let captionAt: { x: number; y: number } | null = null
  const bubble = createBubble({
    anchor: () => {
      if (captionAt) {
        const top = height - GROUND_PX - captionAt.y
        return { x: captionAt.x, y: top, feet: top + 8, flying: false }
      }
      return game.active ? game.anchor() : home.anchor()
    },
    petPx: () => size,
    calm,
    onBeat: () => {},
  })
  const rtl = isRtl(lang)
  const speak = (text: string | null) => {
    if (!text) return
    captionAt = null
    bubble.caption(null)
    bubble.say({ kind: 'speech', text, lang, rtl })
  }

  // ── Words on the page ──
  const hint = $<HTMLDivElement>('.pond-hint')
  let hintTimer = 0
  function flashHint(text: string | null, ms = 4500) {
    if (!text) return
    // The key is a pebble with its name cut into it; the words stand by it.
    hint.dir = rtl ? 'rtl' : 'ltr'
    hint.replaceChildren(
      ...text.split(/(Esc|Échap)/).map((part, i) => {
        const el = document.createElement(i % 2 ? 'kbd' : 'span')
        // What joined the words to the key in a sentence has nothing to join here.
        el.textContent = part.replace(/^[\s,—–-]+/, '').trim()
        return el
      }).filter((el) => el.textContent),
    )
    hint.classList.add('is-shown')
    window.clearTimeout(hintTimer)
    hintTimer = window.setTimeout(() => hint.classList.remove('is-shown'), ms)
  }
  const closeBtn = $<HTMLButtonElement>('.pond-close')
  closeBtn.setAttribute('aria-label', say('pond.close') ?? 'Esc')
  closeBtn.title = say('pond.close') ?? 'Esc'
  const lookBtn = $<HTMLButtonElement>('.pond-lookback')
  lookBtn.setAttribute('aria-label', say('pond.rewind') ?? 'Look back')
  lookBtn.title = say('pond.rewind') ?? 'Look back'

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
    flashHint(say('pond.close'))
    // Once the pond is theirs, whoever has never thrown a stone is shown how.
    for (const at of [3500, 26000])
      window.setTimeout(() => {
        if (mode === 'look' && !playing && !game.active && !document.hidden) skipper.teach()
      }, at)
  }

  // ── The river: Leaf Hop takes the whole window, and gives it back ──
  const pondParts = [clumps.root, bank.root, life.root, mouth.root, shore.boat]
  const mouthState = () => mouth.setOpen(hop.on && hop.left > 0)
  mouthState()
  async function enterRiver() {
    if (game.active || playing || (queue && !queue.finished)) return
    hop = await b.hopStatus()
    mouthState()
    if (hop.left <= 0) return
    captionAt = null
    bubble.caption(null)
    bubble.clear()
    for (const r of pondParts) r.visible = false
    home.setShown(false)
    skipper.setShown(false)
    lookBtn.hidden = true
    pondEl.classList.remove('is-pointing', 'is-grabbing')
    pondEl.classList.add('is-river')
    if (!(await game.enter(hop.best?.pads ?? 0, hop.rounds, hop.left))) return leaveRiver()
    setHaze()
  }
  function leaveRiver() {
    // A line said on the river belongs there; it does not follow the frog home.
    bubble.clear()
    setHaze()
    for (const r of pondParts) r.visible = true
    home.setShown(true)
    skipper.setShown(true)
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
      captionAt = null
      bubble.caption(null)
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
    if (skipper.holding) {
      skipper.drop()
      swallowClick = true
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
    }
  })

  canvas.addEventListener('pointermove', (event) => {
    if (game.active) return
    const at = toWorld(event)
    if (skipper.holding) {
      skipper.move(at.x, at.y)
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
    pondEl.classList.toggle('is-pointing', !!g || (atMouth && mouth.open))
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
    if (bubble.busy() && !captionAt) return
    if (frog || (!g && !c && !atMouth)) {
      captionAt = null
      bubble.caption(null)
      return
    }
    let text: string | null = null
    if (atMouth) {
      // Open, it needs no words; shut, it shows the record if there is one.
      const m = mouth.centre()
      captionAt = { x: m.x, y: m.y + 24 }
      text = mouth.open ? null : poleCaption()
    } else if (g) {
      captionAt = { x: g.x, y: g.y }
      text = captionFor({ kind: 'guest', guest: g.guest }, clock(), lang, lines, last)
    } else if (c && own) {
      captionAt = { x: c.x, y: c.y }
      text = captionFor(own, clock(), lang, lines, last)
    } else if (c?.kind === 'clump' && c.clump) {
      captionAt = { x: c.x, y: c.y }
      text = clumpCaption(c.clump)
    } else if (c?.kind === 'year') {
      captionAt = { x: c.x, y: c.y }
      text = say('hover.year', { year: c.year })
    }
    bubble.caption(text ? { kind: 'caption', text, lang, rtl } : null)
  })
  canvas.addEventListener('pointerleave', () => {
    hand.lift()
    skipper.point(false)
    pressed = false
    hovered = null
    captionAt = null
    bubble.caption(null)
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
    const c = home.centre()
    pondEl.classList.remove('is-revealing')
    pondEl.classList.add('is-closing')
    pondEl.style.setProperty('--reveal-x', `${c.x}px`)
    pondEl.style.setProperty('--reveal-y', `${c.y}px`)
    pondEl.style.setProperty('--reveal', '0px')
    await new Promise((r) => window.setTimeout(r, calm ? 0 : 440))
    closeSound()
    await b.close()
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
  let blurTimer = 0
  window.addEventListener('blur', () => {
    window.clearTimeout(blurTimer)
    blurTimer = window.setTimeout(() => void close(), BLUR_CLOSE_MS)
  })
  document.addEventListener('keyup', (event) => {
    if (game.active && event.key === ' ') game.release()
  })
  window.addEventListener('focus', () => window.clearTimeout(blurTimer))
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
    poke: (id: number) => life.poke(id),
    game: () => game.debug(),
    shore: () => shore.debug(),
    setOff: () => shore.setOff(),
    callEgrets: () => shore.callEgrets(),
    // The far bank some time later, with the sun where it would be by then.
    later: (s: number, sun: number, hour: number) => {
      shore.setTime(sun, hour, 0)
      for (let i = 0; i < s * 30; i += 1) shore.step(1 / 30, 0, 0)
    },
  }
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
    const dt = Math.min(0.033, (now - then) / 1000)
    then = now
    const t = now / 1000
    wind.advance(t)
    backdrop.step(dt, t)
    paints.album.setLight(shineThrough(sunAlt) * (1 - backdrop.wet), t)
    shore.step(dt, t, wind.at(width / 2, t))
    clumps.step(dt, t, wind)
    bank.step(dt, t, wind)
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
    life.step(dt, night)
    home.step(dt, now)
    mouth.step(dt, (x, y, s) => backdrop.ripple(x, y, s))
    skipper.step(dt)
    game.step(dt)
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
  const c = home.centre()
  pondEl.style.setProperty('--reveal-x', `${c.x}px`)
  pondEl.style.setProperty('--reveal-y', `${c.y}px`)
  pondEl.style.setProperty('--reveal', `${size * 0.9}px`)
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
