/**
 * The reminders, as the overlay plays them: `care` events from Rust become
 * gestures on the frog and lines in the bubble (architecture 7 and 8).
 *
 * Rust holds the truth and this holds only what is on screen, so a reload
 * asks for it again (`care_ready` → `care-snapshot`) and a frog rebuilt for a
 * new size is put back where it was (`reapply`).
 *
 * A line counts towards teaching only once the bubble has really shown it
 * (`care_said`): sent while the overlay is hidden it was never seen, and the
 * frog has not yet explained itself.
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { PondStep } from '../pet/corner'
import type { GuestKind } from '../pet/guestArt'
import type { PetHandle, Seat } from '../pet/pet'
import { captionFor, type Captioned } from './caption.ts'
import type { Edge } from '../pet/platforms'
import { YAWN_AFTER, YAWN_LENGTH } from '../pet/yawn'
import type { Bubble } from './bubble.ts'
import type { Label, Spot } from './label.ts'
import { linesFor } from './lines.ts'
import { clockTime, format, pick, type Params, type Table } from './text.ts'

interface LineRef {
  key: string
  n: number
}

/** What one reward grew in the corner pond (Rust `garden::Part`). */
export interface PondPart {
  steps: PondStep[]
  guest?: GuestKind
}

export interface Festive {
  blossom: boolean
  envelope: boolean
}

/** What the corner pond hears about (drawn from M2-07 on). */
export type PondNews =
  | { kind: 'reward'; part: PondPart; unprompted: boolean }
  | ({ kind: 'festive' } & Festive)

type Quiet = 'call' | 'presenting' | 'fullscreen' | 'focus' | 'video' | 'user' | 'pond' | 'warmup'

type Cue =
  | { cue: 'stretch'; quiet: boolean; line: LineRef | null }
  | {
      cue: 'perch'
      line: LineRef | null
      edge?: Edge
      x?: number
      shrink?: number
    }
  | { cue: 'doze' }
  | { cue: 'release' }
  | {
      cue: 'reward'
      kind: 'prompted' | 'unprompted'
      minutes: number
      pond?: PondPart
    }
  /**
   * Said in a gap. `river`: Leaf Hop's invitation, the frog turning to the
   * edge and bobbing as it asks, and a click opens the pond at the river.
   */
  | { cue: 'invite'; key: string; river?: boolean }
  | ({ cue: 'festive' } & Festive)
  | { cue: 'say'; line: LineRef }
  | {
      cue: 'status'
      breaksToday: number
      quiet: Quiet | null
      quietUntil: string | null
    }

interface Snapshot {
  phase: string
  rung: number
  resting: boolean
  quiet: Quiet | null
  breaksToday: number
  quietUntil: string | null
  minutes: number | null
}

interface SeatOut {
  edge: Edge
  x: number
  shrink: number
}

/** A seat below this scale is a frog too small to read: it stretches instead. */
const MIN_SCALE = 0.45
/** A throw this soon before a release is why it was released: dust off, stay. */
const FLICK_MEMORY = 4000
/** An invitation stays up this long, then goes and is not repeated. */
const INVITE_S = 20
const NO_REGION = { name: 'invite', x: 0, y: 0, w: 0, h: 0 }

/** Which caption says why it is quiet (UX 10). */
const QUIET_LINE: Record<Quiet, string | null> = {
  call: 'quiet.call',
  presenting: 'quiet.focus',
  fullscreen: 'quiet.focus',
  focus: 'quiet.focus',
  video: 'quiet.media',
  user: 'quiet.snoozed',
  pond: null,
  warmup: 'quiet.warmup',
}

export interface Care {
  /** A new frog was built (start, or a new size): put it back where it was. */
  reapply: () => void
  setLang: (tag: string) => void
  /** From the pet's host. */
  hover: (on: boolean) => void
  poke: () => void
  flick: (speed: number) => void
  /** The pond's news; told the festive state at once if there is one. */
  onPond: (listener: (news: PondNews) => void) => () => void
  /** The pointer is on a plant, a pod or a guest: what and where it is, or null when it left. */
  caption: (item: Captioned | null, at?: () => Spot | null) => void
  /** A pod was shaken out: "+2 lotus seeds". */
  harvest: (seeds: number) => void
}

export function startCare(options: {
  pet: () => PetHandle | null
  bubble: Bubble
  label: Label
  petPx: () => number
  rtl: (tag: string) => boolean
}): Care {
  const { pet, bubble, label, petPx, rtl } = options
  let lang = 'en'
  let table: Table = {}
  let tableFor = ''
  const last = new Map<string, number>()
  let rung = 0
  let quiet: Quiet | null = null
  let seat: Seat | null = null
  let flickedAt = -Infinity
  let hovering = false
  /** Counts what the pointer has been on, so a late sentence is not shown for the last one. */
  let pointed = 0
  let festive: Festive = { blossom: false, envelope: false }
  let inviteTimer = 0
  let yawned = 0
  const pondListeners = new Set<(news: PondNews) => void>()
  const tellPond = (news: PondNews) => pondListeners.forEach((l) => l(news))

  async function lines(): Promise<Table> {
    if (tableFor !== lang) {
      const want = lang
      const next = await linesFor(want)
      if (want === lang) {
        table = next
        tableFor = want
      }
    }
    return table
  }

  /** Somebody is busy and the frog is not to show anything (warming up is not that). */
  const hushed = () => quiet !== null && quiet !== 'warmup'

  async function text(key: string, params: Params = {}): Promise<string | null> {
    const t = await lines()
    const raw = pick(t, key, last)
    return raw === null ? null : format(raw, params, lang)
  }

  async function speak(ref: LineRef | null) {
    if (!ref || hushed()) return
    const said = await text(ref.key)
    if (!said || hushed()) return
    bubble.say({
      kind: 'speech',
      text: said,
      lang,
      rtl: rtl(lang),
      onShown: () => void invoke('care_said', { key: ref.key }),
    })
  }

  /**
   * An invitation (UX "Nhảy lá", and the new year's): the bubble takes the
   * mouse, a click opens the pond — at the river for Leaf Hop — and left alone
   * it goes after 20 seconds and is not repeated. While it is up its box is a
   * hit region, or the click would fall through the overlay to the desktop.
   */
  async function invite(key: string, river: boolean) {
    if (hushed()) return
    const said = await text(key)
    if (!said || hushed()) return
    bubble.say({
      kind: 'speech',
      text: said,
      lang,
      rtl: rtl(lang),
      stay: INVITE_S,
      onShown: () => void invoke('care_said', { key }),
      onClick: () => void invoke('pond_open', { river }).catch(() => {}),
    })
    window.clearInterval(inviteTimer)
    let seen = false
    const until = performance.now() + (INVITE_S + 40) * 1000
    inviteTimer = window.setInterval(() => {
      const r = bubble.clickRect()
      if (r) seen = true
      void invoke('set_region', r ? { name: 'invite', x: r.left, y: r.top, w: r.width, h: r.height } : NO_REGION)
      // Gone, after having been up (a line queued behind another waits its
      // turn); or never shown at all, because quiet came first.
      if ((!r && seen) || performance.now() > until) {
        window.clearInterval(inviteTimer)
        void invoke('set_region', NO_REGION)
      }
    }, 200)
  }

  async function reward(kind: 'prompted' | 'unprompted') {
    const said = await text(`reward.${kind}`)
    if (said) bubble.say({ kind: 'reward', text: said, lang, rtl: rtl(lang) })
  }

  /**
   * Where to sit, sized to fit: a maximised window's title bar is shorter than
   * the frog, so it shrinks to fit the strip — or, if that would make it too
   * small to read, it is not a seat at all.
   */
  function toSeat(out: SeatOut | undefined | null): Seat | null {
    if (!out?.edge) return null
    const px = petPx()
    const fit = (out.edge.top - 10) / px
    const scale = Math.min(out.shrink ?? 1, fit)
    if (scale < MIN_SCALE) return null
    const margin = px * 0.5
    const x = Math.min(Math.max(out.x, out.edge.left + margin), out.edge.right - margin)
    return { id: out.edge.id, x, top: out.edge.top, scale }
  }

  /** One mouth: if it yawns, it yawns first, and then it talks. */
  function sayAfter(yawning: boolean, line: LineRef | null) {
    yawned = window.setTimeout(() => void speak(line), yawning ? (YAWN_AFTER + YAWN_LENGTH) * 1000 : 0)
  }

  function perch(out: SeatOut | null | undefined) {
    seat = toSeat(out)
    const p = pet()
    if (seat) p?.perchOn(seat)
    else p?.stretch({ yawn: true })
  }

  function onCue(c: Cue) {
    const p = pet()
    // Whatever comes next, a line still waiting for the yawn is out of date.
    // (`status` is only news of the day's count and of quiet, which `speak` asks about.)
    if (c.cue !== 'status' && c.cue !== 'festive') window.clearTimeout(yawned)
    switch (c.cue) {
      case 'stretch':
        rung = 1
        p?.stretch({ yawn: !c.quiet, small: c.quiet })
        sayAfter(!c.quiet, c.line)
        break
      case 'perch':
        rung = 2
        perch(c.edge ? { edge: c.edge, x: c.x ?? c.edge.right - 278, shrink: c.shrink ?? 1 } : null)
        sayAfter(!seat, c.line)
        break
      case 'doze':
        rung = 3
        p?.setDrowsy(drowsiness())
        break
      case 'release': {
        rung = 0
        seat = null
        const thrown = performance.now() - flickedAt < FLICK_MEMORY
        p?.release(!thrown)
        if (thrown) p?.dust()
        break
      }
      case 'reward':
        rung = 0
        seat = null
        p?.celebrate(c.kind)
        void reward(c.kind)
        if (c.pond) tellPond({ kind: 'reward', part: c.pond, unprompted: c.kind === 'unprompted' })
        break
      case 'invite':
        // Rust waited for a gap; the bubble's own `care_said` marks it said.
        if (c.river) p?.beckon()
        void invite(c.key, !!c.river)
        break
      case 'festive':
        festive = { blossom: c.blossom, envelope: c.envelope }
        tellPond({ kind: 'festive', ...festive })
        break
      case 'say':
        void speak(c.line)
        break
      case 'status': {
        const was = quiet
        quiet = c.quiet
        p?.setQuiet(quiet !== null)
        if (hushed()) bubble.clear()
        // Told to keep quiet from the tray, it naps until the hour is up.
        if ((was === 'user') !== (quiet === 'user')) p?.setDrowsy(drowsiness())
        break
      }
    }
  }

  /** Put the frog where the reminder says it should be. */
  /** Rung 3 is a doze, and so is an hour of quiet from the tray. */
  const drowsiness = () => (rung === 3 || quiet === 'user' ? 1 : 0)

  function apply() {
    const p = pet()
    if (!p) return
    p.setDrowsy(drowsiness())
    p.perchOn(seat)
  }

  function restore(s: Snapshot, out: SeatOut | null) {
    rung = s.phase === 'nudge' ? s.rung : 0
    quiet = s.quiet
    seat = rung >= 2 ? toSeat(out) : null
    apply()
    pet()?.setQuiet(quiet !== null)
  }

  async function caption() {
    const s = await invoke<Snapshot>('care_now')
    if (!hovering) return
    quiet = s.quiet
    let said: string | null
    if (s.quiet && QUIET_LINE[s.quiet]) {
      said = await text(QUIET_LINE[s.quiet]!, { time: s.quietUntil ? clockTime(s.quietUntil, lang) : '' })
    } else if (s.phase === 'nudge' && s.minutes !== null) {
      said = await text('hover.sitting', { minutes: s.minutes })
    } else said = await text('hover.idle')
    if (!hovering || !said) return
    bubble.caption({ kind: 'caption', text: said, lang, rtl: rtl(lang) })
  }

  void (async () => {
    await listen<Cue>('care', (e) => onCue(e.payload))
    await listen<{ snapshot: Snapshot; seat: SeatOut | null }>('care-snapshot', (e) =>
      restore(e.payload.snapshot, e.payload.seat),
    )
    await invoke('care_ready')
  })()

  return {
    reapply: apply,
    setLang(tag) {
      lang = tag
      void lines()
    },
    hover(on) {
      hovering = on
      bubble.hold(on)
      if (on) void caption()
      else bubble.caption(null)
    },
    poke() {
      bubble.finish()
    },
    flick() {
      if (rung === 0) return
      flickedAt = performance.now()
      void invoke('care_flicked')
    },
    caption(item, at) {
      const mine = ++pointed
      if (!item || !at) {
        label.hide()
        return
      }
      void (async () => {
        await lines()
        const said = captionFor(item, new Date(), lang, table, last)
        if (mine === pointed && said) label.show({ text: said, lang, rtl: rtl(lang) }, at)
      })()
    },
    harvest(seeds) {
      void (async () => {
        const said = await text('reward.harvest', { seeds })
        if (said) bubble.say({ kind: 'reward', text: said, lang, rtl: rtl(lang) })
      })()
    },
    onPond(listener) {
      pondListeners.add(listener)
      if (festive.blossom || festive.envelope) listener({ kind: 'festive', ...festive })
      return () => pondListeners.delete(listener)
    },
  }
}
