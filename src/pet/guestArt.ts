/**
 * What is known about the ponds' guests before any of them is painted or
 * moved: who they are, how big, and which way they look. Their paintings are
 * `paint/beasts.ts`, their joints `beast.ts`, and what they do is `guests.ts`
 * in the corner and `pond/life.ts` in the big pond.
 */

export type GuestKind =
  | 'dragonfly'
  | 'butterfly'
  | 'fish'
  | 'snail'
  | 'firefly'
  | 'tadpole'
  | 'turtle'
  | 'kingfisher'
  | 'heron'

export const GUESTS: GuestKind[] = [
  'dragonfly',
  'butterfly',
  'fish',
  'snail',
  'firefly',
  'tadpole',
  'turtle',
  'kingfisher',
  'heron',
]

/**
 * Which way each is painted looking, + to the right. Whoever moves one turns
 * it by this as well as by where it is going, or it goes there backwards.
 */
export const FACING: Record<GuestKind, 1 | -1> = {
  dragonfly: 1,
  butterfly: 1,
  firefly: -1,
  kingfisher: 1,
  fish: -1,
  tadpole: -1,
  turtle: 1,
  heron: 1,
  snail: -1,
}

/**
 * How big each guest is beside a 72px frog: Appendix A's "Cỡ" for each, as
 * pixels per painted unit at the normal pet size. The firefly really is a
 * speck; that is the point of it in daylight.
 */
export const GUEST_PX: Record<GuestKind, number> = {
  dragonfly: 0.42,
  butterfly: 0.4,
  fish: 0.6,
  snail: 0.3,
  firefly: 0.16,
  tadpole: 0.27,
  turtle: 0.72,
  kingfisher: 0.6,
  heron: 0.62,
}
