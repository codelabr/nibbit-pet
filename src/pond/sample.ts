/**
 * A pond to look at outside the app: `pond.html?years=6&jobs=sow,tet,rewind,guests`
 * in a browser, where there is no Rust to ask. Built the way the real one
 * grows — a clump a month, a bank item a month, a guest most weeks — so the
 * page meets the shapes it will meet in the app, and the performance check
 * (M2-22) has something heavy to draw.
 *
 * Never loaded in the app: `bridge.ts` only reaches for it without Tauri.
 */

import { BANK_KINDS } from './bankArt'
import type { BankItem, Clump, Frame, Guest, Plant, Pod, Pond, Snapshot } from './data'
import { dice } from './weather'

const KINDS: Guest['kind'][] = ['dragonfly', 'butterfly', 'fish', 'snail', 'firefly', 'tadpole', 'turtle', 'kingfisher']

const pad2 = (n: number) => String(n).padStart(2, '0')

export interface Sample {
  snapshot: () => Snapshot
  history: () => Frame[]
  plant: (x: number | null, y: number | null, tet: boolean) => boolean
  seen: (ids: number[]) => void
  done: (what: 'rewind' | 'recede' | 'heron') => void
  /** A break: every plant by the leaf up a stage, a new one in a free place. */
  grow: () => void
}

export function samplePond(years: number, jobs: string[], today = new Date()): Sample {
  const r = dice(years * 131 + 7)
  const now = today.getFullYear()
  const month = today.getMonth() + 1
  const first = now - years + 1
  const frames: Frame[] = []
  const clumps: Clump[] = []
  const bank: BankItem[] = []
  const guests: Guest[] = []
  let plants: Plant[] = []
  let pods: Pod[] = []
  let id = 1
  let breaks = 0
  const pond = (): Pond => ({
    seed: 77,
    born: `${first}-01-04`,
    breaks,
    plants: plants.map((p) => ({ ...p, log: [...p.log] })),
    pods: pods.map((p) => ({ ...p })),
    clumps: clumps.map((c) => ({ ...c })),
    pendingPlant: null,
    pendingTet: null,
    heronBack: 0,
    bank: bank.map((b) => ({ ...b, grown: [...b.grown] })),
    guests: guests.map((g) => ({ ...g })),
  })
  /** What stands by the home leaf: another stage of each every time it is asked. */
  function beside(at: string) {
    const stages = [1 + (id % 4), 1 + ((id + 2) % 4), 1 + ((id + 1) % 4)]
    plants = stages.map((stage, slot) => ({ id: 1000 + id * 3 + slot, slot, stage, born: at, log: [[at, stage]] }))
    pods = [0, 1].map((n) => ({ id: 5000 + id * 2 + n, at, seeds: 2 }))
  }
  // Months until this one, one frame a month (the real history is weekly).
  for (let y = first; y <= now; y += 1) {
    for (let m = 1; m <= 12; m += 1) {
      if (y === now && m >= month) break
      const key = `${y}-${pad2(m)}`
      breaks += 20 + Math.floor(r() * 40)
      if (r() < 0.92) clumps.push({ month: key, seeds: 1 + Math.floor(r() * 8), x: r(), y: r(), shape: Math.floor(r() * 1e9) })
      const kind = BANK_KINDS[(m - 1) % 12]
      const have = bank.find((b) => b.kind === kind)
      if (!have) bank.push({ kind, month: key, grown: [] })
      else if (have.grown.length < 2) have.grown.push(key)
      if (r() < 0.6) {
        guests.push({
          id: id++,
          kind: KINDS[Math.floor(r() * KINDS.length)],
          week: `${key}-${pad2(1 + Math.floor(r() * 27))}`,
          why: { count: 5 + Math.floor(r() * 20), minutes: 30 + Math.floor(r() * 90), days: 3 },
          seen: true,
          born: `${key}-10T10:00:00`,
        })
      }
      beside(`${key}-28T10:00:00`)
      frames.push({ at: `${key}-28T18:00:00`, pond: pond() })
    }
    if (jobs.includes('tet') || y < now) {
      if (y < now) clumps.push({ tet: y, seeds: 1, x: 0.5 + 0.3 * r(), y: r(), shape: Math.floor(r() * 1e9) })
    }
  }
  const iso = `${now}-${pad2(month)}-${pad2(today.getDate())}`
  // `years=0` is a pond in its first week: nothing sown yet, one flower open.
  plants = [
    { id: 9002, slot: 0, stage: 3, born: `${iso}T10:49:00`, log: [[`${iso}T10:49:00`, 1], [`${iso}T11:35:00`, 3]] },
    { id: 9001, slot: 1, stage: 4, born: `${iso}T08:21:00`, log: [[`${iso}T08:21:00`, 2], [`${iso}T10:32:00`, 4]] },
    { id: 9003, slot: 2, stage: 1, born: `${iso}T11:35:00`, log: [[`${iso}T11:35:00`, 1]] },
  ]
  pods = years ? [{ id: 9000, at: `${iso}T08:00:00`, seeds: 2 }] : []
  const state = pond()
  if (jobs.includes('sow')) {
    const m = month === 1 ? `${now - 1}-12` : `${now}-${pad2(month - 1)}`
    state.pendingPlant = { month: m, seeds: 5 }
    state.clumps = state.clumps.filter((c) => c.month !== m)
  }
  if (jobs.includes('tet')) state.pendingTet = now
  const fresh: number[] = []
  if (jobs.includes('guests')) {
    for (const kind of ['heron', 'kingfisher'] as const) {
      const g: Guest = { id: id++, kind, week: iso, why: { count: 12, minutes: 70 }, seen: false, born: `${iso}T09:00:00` }
      state.guests.push(g)
      fresh.push(g.id)
    }
  }
  frames.push({ at: `${iso}T12:00:00`, pond: state })
  const done = new Set<string>()
  return {
    snapshot: () => ({
      pond: state,
      today: iso,
      ...(jobs.includes('rewind') && !done.has('rewind') ? { rewind: { year: now - 1, from: `${first}-01-04`, to: iso } } : {}),
      ...(jobs.includes('recede') && !done.has('recede') ? { recede: now - 1 } : {}),
      ...(jobs.includes('heron') && !done.has('heron') ? { heronBack: years } : {}),
      newGuests: fresh.filter((g) => !state.guests.find((x) => x.id === g)?.seen),
    }),
    history: () => frames,
    plant(x, y, tet) {
      if (tet) {
        if (state.pendingTet === null) return false
        state.clumps.push({ tet: state.pendingTet, seeds: 1, x: x ?? 0.5, y: y ?? 0.5, shape: Math.floor(r() * 1e9) })
        state.pendingTet = null
        return true
      }
      if (!state.pendingPlant) return false
      state.clumps.push({ month: state.pendingPlant.month, seeds: state.pendingPlant.seeds, x: x ?? 0.5, y: y ?? 0.5, shape: Math.floor(r() * 1e9) })
      state.pendingPlant = null
      return true
    },
    seen(ids) {
      for (const g of state.guests) if (ids.includes(g.id)) g.seen = true
    },
    done(what) {
      done.add(what)
    },
    grow() {
      for (const p of state.plants) p.stage = Math.min(4, p.stage + 1)
    },
  }
}
