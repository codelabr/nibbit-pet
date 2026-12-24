import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { cornerOf, type Frame, type Snapshot } from './data'
import type { Corner } from '../pet/corner'
import type { Prefs } from '../shared/prefs'
import { SHOWCASE } from './showcase'

/**
 * Everything the pond page asks of Rust, in one place — and, outside the app,
 * the same questions answered by `sample.ts`, so the page can be opened in a
 * browser and looked at.
 */
export interface Bridge {
  inApp: boolean
  prefs: () => Promise<Prefs>
  snapshot: () => Promise<Snapshot>
  history: () => Promise<Frame[]>
  /** The plants and pods by the home leaf, with all their captions say. */
  corner: () => Promise<Corner>
  /** Sows the lunar new year's seed. */
  plantTet: (at: { x: number; y: number } | null) => Promise<boolean>
  seen: (ids: number[]) => Promise<void>
  rewound: (year: number) => Promise<void>
  receded: (year: number) => Promise<void>
  heronBack: (year: number) => Promise<void>
  shown: () => Promise<void>
  close: () => Promise<void>
  hopStatus: () => Promise<HopStatus>
  hopStart: () => Promise<boolean>
  hopPlayed: (seconds: number) => Promise<void>
  hopRound: (pads: number) => Promise<boolean>
  skipBest: (bounces: number) => Promise<boolean>
  /** A break ended while the pond was open: the river mouth opens. */
  onHop: (f: () => void) => void
  /** A break grew the pond while it was open: a plant by the home leaf, and the month's clump. */
  onGrown: (f: () => void) => void
}

/** Leaf Hop's ticket and records, as Rust keeps them (`care::HopStatus`). */
export interface HopStatus {
  /** Seconds of play left on the ticket; 0 with none. */
  left: number
  started: boolean
  best: { pads: number; day: string } | null
  skips: number
  rounds: number
  /** Invitations are switched on. */
  on: boolean
  /** Opened from the invitation: go straight to the river. */
  river: boolean
}

const showing = SHOWCASE && new URLSearchParams(location.search).has('show')
const inApp = '__TAURI_INTERNALS__' in window && !showing

export async function bridge(): Promise<Bridge> {
  if (inApp) {
    return {
      inApp,
      prefs: () => invoke<Prefs>('get_settings'),
      snapshot: () => invoke<Snapshot>('pond_snapshot'),
      history: () => invoke<Frame[]>('pond_history'),
      corner: () => invoke<Corner>('care_corner'),
      plantTet: (at) => invoke<boolean>('pond_plant_tet', { x: at?.x ?? null, y: at?.y ?? null }),
      seen: (guests) => invoke('pond_seen', { guests }),
      rewound: (year) => invoke('pond_rewound', { year }),
      receded: (year) => invoke('pond_receded', { year }),
      heronBack: (year) => invoke('pond_heron_back', { year }),
      shown: () => invoke('pond_shown'),
      close: () => invoke('pond_close'),
      hopStatus: () => invoke<HopStatus>('hop_status'),
      hopStart: () => invoke<boolean>('hop_start'),
      hopPlayed: (seconds) => invoke('hop_played', { seconds }),
      hopRound: (pads) => invoke<boolean>('hop_round', { pads }),
      skipBest: (bounces) => invoke<boolean>('skip_best', { bounces }),
      onHop: (f) => void listen('hop', () => f()),
      onGrown: (f) => void listen('grown', () => f()),
    }
  }
  const { samplePond } = await import('./sample')
  const asked = new URLSearchParams(location.search)
  const q = showing ? (await import('./show')).showQuery(asked) : asked
  const [h, min = '00'] = (q.get('hour') ?? '12').split(':')
  const today = q.get('today') ? new Date(`${q.get('today')}T${h.padStart(2, '0')}:${min}:00`) : new Date()
  const sample = samplePond(Number(q.get('years') ?? 2), (q.get('jobs') ?? '').split(','), today, q.get('breaks') ? Number(q.get('breaks')) : undefined, Number(q.get('shape') ?? 0))
  const hop: HopStatus = {
    left: Number(q.get('ticket') ?? (q.get('river') ? 120 : 0)),
    started: false,
    best: q.get('best') ? { pads: Number(q.get('best')), day: '2026-12-20' } : null,
    skips: 0,
    rounds: Number(q.get('rounds') ?? 0),
    on: true,
    river: q.get('river') === '1',
  }
  const prefs = {
    shown: true,
    sound: showing,
    fart: 'normal',
    fly: 'normal',
    size: 'normal',
    pond: true,
    blocks: true,
    theme: q.get('theme') === 'night' ? 'night' : 'paper',
    lang: q.get('lang') ?? 'vi',
    hideFullscreen: true,
    hopInvite: true,
    hotkey: '',
    autostart: false,
    careMove: true,
    careLevel: 'medium',
    autoUpdate: false,
    lunarNewYear: 'auto',
  } as Prefs
  return {
    inApp,
    prefs: async () => prefs,
    snapshot: async () => sample.snapshot(),
    history: async () => sample.history(),
    corner: async () => cornerOf(sample.snapshot().pond),
    plantTet: async (at) => sample.plantTet(at?.x ?? null, at?.y ?? null),
    seen: async (ids) => sample.seen(ids),
    rewound: async () => sample.done('rewind'),
    receded: async () => sample.done('recede'),
    heronBack: async () => sample.done('heron'),
    shown: async () => {},
    close: async () => {
      document.body.dataset.closed = 'true'
    },
    // Outside the app the ticket is a query parameter: `ticket=120` (or
    // `river=1` to start at the river), and records last as long as the page.
    hopStatus: async () => ({ ...hop, river: hop.river && !(hop.river = false) }),
    hopStart: async () => {
      if (hop.left <= 0) return false
      hop.started = true
      hop.rounds += 1
      return true
    },
    hopPlayed: async (s) => {
      hop.left = Math.max(0, hop.left - s)
    },
    hopRound: async (pads) => {
      if (pads > 0 && pads > (hop.best?.pads ?? 0)) {
        hop.best = { pads, day: today.toISOString().slice(0, 10) }
        return true
      }
      return false
    },
    skipBest: async (n) => {
      if (n <= hop.skips) return false
      hop.skips = n
      return true
    },
    onHop: (f) => {
      ;(window as unknown as { __hop: () => void }).__hop = () => {
        hop.left = 120
        f()
      }
    },
    onGrown: (f) => {
      ;(window as unknown as { __grow: () => void }).__grow = () => {
        sample.grow()
        f()
      }
    },
  }
}
