/**
 * Both palettes at once. The pond's light follows the clock, not the theme —
 * dusk is dusk whichever way round somebody keeps their screen — so it needs
 * noon's colours and midnight's together and mixes every token by the hour.
 * The stylesheet holds both blocks (rule 13: no colour anywhere else); this
 * reads one, then the other, and puts the attribute back.
 */

import type { PetColors } from '../pet/model'
import { mix } from './weather.ts'

export interface PondColors extends PetColors {
  sky: string
  skyLow: string
  far: string
  near: string
  bank: string
  moon: string
  /** The page and its ink, for the ✕ and the bar. */
  bg: string
  text: string
}

const TOKENS: Record<keyof PondColors, [string, string]> = {
  skin: ['--pet-skin', '--text-2'],
  belly: ['--pet-belly', '--text-3'],
  line: ['--pet-line', '--text'],
  eye: ['--pet-eye', '--bg'],
  pupil: ['--pet-pupil', '--text'],
  spot: ['--pet-spot', '--text-3'],
  puff: ['--pet-puff', '--text-3'],
  shadow: ['--pet-shadow', '--text'],
  pad: ['--pet-pad', '--text-3'],
  padVein: ['--pet-pad-vein', '--text-2'],
  water: ['--pet-water', '--text-3'],
  sky: ['--pond-sky', '--bg'],
  skyLow: ['--pond-sky-low', '--bg'],
  far: ['--pond-far', '--text-3'],
  near: ['--pond-near', '--text-3'],
  bank: ['--pond-bank', '--text-2'],
  moon: ['--pond-moon', '--bg'],
  bg: ['--bg', '--bg'],
  text: ['--text', '--text'],
}

function read(): PondColors {
  const style = getComputedStyle(document.documentElement)
  const out = {} as PondColors
  for (const [k, [name, fallback]] of Object.entries(TOKENS) as [keyof PondColors, [string, string]][]) {
    out[k] = style.getPropertyValue(name).trim() || style.getPropertyValue(fallback).trim() || '#808080'
  }
  return out
}

/** Noon's and midnight's, read once. */
export function readBoth(): { day: PondColors; night: PondColors } {
  const root = document.documentElement
  const was = root.dataset.theme
  root.dataset.theme = 'light'
  const day = read()
  root.dataset.theme = 'dark'
  const night = read()
  if (was === undefined) delete root.dataset.theme
  else root.dataset.theme = was
  return { day, night }
}

/** `t` of the way from noon to midnight. */
export function blend(both: { day: PondColors; night: PondColors }, t: number): PondColors {
  const out = {} as PondColors
  for (const k of Object.keys(both.day) as (keyof PondColors)[]) out[k] = mix(both.day[k], both.night[k], t)
  return out
}
