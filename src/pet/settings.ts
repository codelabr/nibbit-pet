/**
 * The pet's own vocabulary for its habits, and the one-slot channels the web
 * app used to ask the frog for things.
 *
 * The preferences themselves are not here any more: on the desktop they live
 * on the Rust side (`settings.rs`) and arrive as events, because three of them
 * — start with Windows, the shortcut, shown — act outside any page.
 */

/**
 * How often one of the frog's occasional habits happens.
 *
 * Four steps and not a slider: the difference between a fart every four
 * minutes and every four and a half is not a thing anybody can hold an opinion
 * about. `off` is a real setting — somebody who likes the frog and not the
 * joke should be able to say so without switching the pet off.
 */
export type Habit = 'off' | 'low' | 'normal' | 'high'
export const HABITS: Habit[] = ['off', 'low', 'normal', 'high']

/** "Do the laugh, now." A one-slot channel: there is at most one pet. */
let laughing: (() => void) | null = null

export function onLaughAsked(run: (() => void) | null) {
  laughing = run
}

export function askLaugh() {
  laughing?.()
}

/**
 * "Come here and stand on this." Kept from the web app, where the
 * pronunciation coach used it; nothing on the desktop asks yet, and `pet.ts`
 * is easier to keep in step with its original with the channel left in place.
 */
export interface PresentSpot {
  x: number
  left: number
  right: number
  grip: number
  onMove?: (x: number, y: number) => void
  onOpen?: () => void
  homeAfter?: boolean
  stand?: number
}

let presenting: ((spot: PresentSpot | null) => void) | null = null

export function onPresentAsked(run: ((spot: PresentSpot | null) => void) | null) {
  presenting = run
}

/** Hand the slot back, but only if it is still yours. */
export function offPresentAsked(run: (spot: PresentSpot | null) => void) {
  if (presenting === run) presenting = null
}

export function askPresent(spot: PresentSpot | null) {
  presenting?.(spot)
}

/** A point for the frog to look at, in CSS pixels from the corner. */
export interface LookAt {
  x: number
  y: number
}

let looking: ((at: LookAt | null) => void) | null = null

export function onLookAsked(run: ((at: LookAt | null) => void) | null) {
  looking = run
}

export function offLookAsked(run: (at: LookAt | null) => void) {
  if (looking === run) looking = null
}

export function askLook(at: LookAt | null) {
  looking?.(at)
}
