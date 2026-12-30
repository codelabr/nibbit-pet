/**
 * The corner pond on a page (M2-12): the real frog with a stub desktop, a
 * corner to start from, and buttons for a break and for each guest. Dev only:
 * /src/dev/corner.html.
 */
import '../shared/tokens.css'
import { readColors } from './colors'
import '../overlay.css'
import type { Corner, PondStep } from '../pet/corner'
import { GUESTS } from '../pet/guestArt'
import { createPet, type PetHandle } from '../pet/pet'
import { createWorld } from '../pet/platforms'

const log = document.getElementById('log')!
const say = (line: string) => {
  log.textContent = `${line}\n${log.textContent}`.split('\n').slice(0, 14).join('\n')
}

const CORNERS: Record<string, Corner> = {
  empty: { plants: [], pods: [] },
  day: {
    plants: [
      { id: 1, slot: 0, stage: 4, born: '2027-03-10T00:00:00', bloomed: '2027-03-10T14:40:00', minutes: 8 },
      { id: 4, slot: 2, stage: 1, born: '2027-03-10T16:10:00' },
    ],
    pods: [{ id: 3, at: '2027-03-09T11:00:00', seeds: 2 }],
  },
  full: {
    plants: [
      { id: 7, slot: 0, stage: 4, born: '2027-03-08T09:00:00', bloomed: '2027-03-10T09:40:00', minutes: 6 },
      { id: 8, slot: 1, stage: 3, born: '2027-03-09T09:00:00' },
      { id: 9, slot: 2, stage: 2, born: '2027-03-10T09:00:00' },
    ],
    pods: [
      { id: 6, at: '2027-03-10T08:00:00', seeds: 3 },
      { id: 5, at: '2027-03-09T08:00:00', seeds: 1 },
      { id: 2, at: '2027-03-08T08:00:00', seeds: 2 },
    ],
  },
  // The next break in this one picks a flower, with the row of pods full.
  ready: {
    plants: [
      { id: 7, slot: 0, stage: 4, born: '2027-03-08T09:00:00', bloomed: '2027-03-10T09:40:00', minutes: 6 },
      { id: 8, slot: 1, stage: 4, born: '2027-03-09T09:00:00', bloomed: '2027-03-10T10:40:00', minutes: 6 },
      { id: 9, slot: 2, stage: 4, born: '2027-03-10T09:00:00', bloomed: '2027-03-10T11:40:00', minutes: 6 },
    ],
    pods: [
      { id: 6, at: '2027-03-10T08:00:00', seeds: 3 },
      { id: 5, at: '2027-03-09T08:00:00', seeds: 1 },
      { id: 2, at: '2027-03-08T08:00:00', seeds: 2 },
    ],
  },
}

let corner: Corner = CORNERS.day
let nextId = 100
const pet: PetHandle = createPet({
  canvas: document.querySelector('.pet-canvas')!,
  hit: document.querySelector('.pet-hit')!,
  colors: readColors(),
  sound: false,
  fart: 'off',
  fly: 'off',
  size: 72,
  pond: true,
  world: createWorld(),
  calm: new URLSearchParams(location.search).has('calm'), // corner.html?calm
  host: {
    onHit: () => {},
    onDrag: () => {},
    onPerch: () => {},
    onPadHit: () => {},
    grab: async () => null,
    onCaption: (item) => say(`caption ${item ? JSON.stringify(item) : '—'}`),
    onPadDouble: () => say('double-click: open the pond'),
    onHarvest: (seeds) => say(`harvest +${seeds}`),
  },
})
pet.setCorner(corner)
;(window as unknown as { pet: PetHandle }).pet = pet

/** One break's steps, the way Rust's `one_step` picks them. */
function stepFor(c: Corner): PondStep {
  const growing = c.plants.filter((p) => p.stage < 4).sort((a, b) => b.stage - a.stage)[0]
  const free = [0, 1, 2].find((s) => !c.plants.some((p) => p.slot === s))
  if (free !== undefined && !growing) return { step: 'sprout', plant: nextId++, slot: free, stage: 1 }
  if (growing) return { step: 'grow', plant: growing.id, to: growing.stage + 1 }
  const oldest = [...c.plants].sort((a, b) => (a.bloomed ?? '').localeCompare(b.bloomed ?? ''))[0]
  return { step: 'harvest', plant: oldest.id, pod: nextId++, seeds: 2 }
}

function brk(unprompted: boolean) {
  const steps: PondStep[] = []
  let c = corner
  for (let i = 0; i < (unprompted ? 2 : 1); i += 1) {
    const s = stepFor(c)
    steps.push(s)
    c = apply(c, s)
  }
  corner = c
  say(`steps ${JSON.stringify(steps)}`)
  pet.celebrate(unprompted ? 'unprompted' : 'prompted')
  pet.playSteps(steps, '2027-03-10T17:00:00', unprompted)
}

function apply(c: Corner, s: PondStep): Corner {
  if (s.step === 'sprout') return { ...c, plants: [...c.plants, { id: s.plant, slot: s.slot, stage: s.stage, born: 'x' }] }
  if (s.step === 'grow') return { ...c, plants: c.plants.map((p) => (p.id === s.plant ? { ...p, stage: s.to, bloomed: s.to >= 4 ? 'x' : p.bloomed } : p)) }
  return { ...c, plants: c.plants.filter((p) => p.id !== s.plant), pods: [{ id: s.pod, at: 'x', seeds: s.seeds }, ...c.pods].slice(0, 3) }
}

document.getElementById('break')!.addEventListener('click', () => brk(false))
document.getElementById('free')!.addEventListener('click', () => brk(true))
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-corner]')) {
  b.addEventListener('click', () => {
    corner = CORNERS[b.dataset.corner!]
    pet.setCorner(corner)
  })
}
const guests = document.getElementById('guests')!
for (const kind of GUESTS) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = kind
  b.addEventListener('click', () => pet.playSteps([], '2027-03-10T17:00:00', false, kind))
  guests.append(b)
}
let tet = false
document.getElementById('tet')!.addEventListener('click', () => {
  tet = !tet
  pet.setFestive({ blossom: tet, envelope: tet })
  say(`festive ${tet}`)
})
document.getElementById('boxes')!.addEventListener('click', () => document.body.classList.toggle('boxes'))
const html = document.documentElement
document.getElementById('theme')!.addEventListener('click', (e) => {
  const dark = html.dataset.theme !== 'dark'
  if (dark) html.dataset.theme = 'dark'
  else delete html.dataset.theme
  ;(e.target as HTMLButtonElement).textContent = dark ? 'Paper' : 'Night'
  pet.setColors(readColors())
})
