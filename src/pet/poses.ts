/**
 * The frog's poses: where every joint of its four limbs goes.
 *
 * Pure: no three, no DOM, so a test can run it in Node (`poses.test.ts`).
 *
 * **Points, not angles.** Each pose says where the shoulder, elbow and wrist
 * (and hip, knee, ankle and ball of the foot) are, in the body's own space: x to
 * the frog's left (the right of the picture when it faces you), y up from its
 * feet, z towards you, one unit the frog's size. The drawings it has to match
 * are `docs/tools/cast.py` (appendix A of the UX document), which are 2D and
 * place joints, so the numbers below are those drawings' numbers divided by a
 * hundred with y turned the right way up, plus a depth chosen here. A pose
 * drawn from the front takes x and y from the front drawing; one drawn from the
 * side (a leap, a swim) takes z and y from the side drawing. Either way the
 * picture it was drawn for is reproduced exactly, and the other views follow
 * from the third coordinate.
 *
 * Points rather than joint angles also make the springs simple: every joint
 * runs to its target on its own spring, so a change of pose is a movement and
 * never a cut. A limb's segments are allowed to change length a little between
 * poses — the drawings do — which on a cartoon reads as stretch, and a frog
 * that is asked to stretch should.
 *
 * Only the frog's left limbs are written down. The right ones are mirrors,
 * unless a pose says otherwise (one hand up, one on the ground).
 */

export type V3 = readonly [number, number, number]

export interface ArmPose {
  shoulder: V3
  elbow: V3
  wrist: V3
  /** Which way the fingers point. */
  hand: V3
  /** Which way the palm faces. Kept at right angles to `hand` by the rig. */
  palm: V3
  /**
   * How far the fingers are out, 0 to 1. A hand resting on the ground is the
   * front foot the frog always had — a plain oval, as the drawings have it —
   * so its fingers are folded under; a hand in the air shows them.
   */
  fingers: number
}

export interface LegPose {
  hip: V3
  knee: V3
  ankle: V3
  /** The ball of the foot, where the toes fan from. */
  ball: V3
  /** Which way the middle toe points. */
  toe: V3
  /** Which way the sole faces. Left out: down, or back if the toes point down. */
  sole?: V3
  /** 1 is a foot pushing off, toes wide; 0.35 a foot resting. */
  spread: number
  /** The thigh's radius at the hip. Folded under a sitting frog it is the haunch. */
  thigh: number
}

export interface Pose {
  /** [left, right]: the frog's own left first, on the right of the picture. */
  arms: readonly [ArmPose, ArmPose]
  legs: readonly [LegPose, LegPose]
}

export const POSE_NAMES = [
  'sit',
  'stretch',
  'stretchSmall',
  'cheer',
  'reach',
  'holdUp',
  'swap',
  'hold',
  'dust',
  'dangle',
  'spread',
  'leap',
  'kick',
  'land',
  'touchdown',
  // Leaf Hop: the frog seen from behind (architecture §9). The view turns the
  // whole frog round, so these are the front poses that read right from the
  // back — a leap's legs, stretched out behind it, then point at you.
  'backSit',
  'backCrouch',
  'backLeap',
  'surface',
  'carryPole',
] as const

export type PoseName = (typeof POSE_NAMES)[number]

// ── helpers ─────────────────────────────────────────────────────────────────

const mirrorV = (v: V3): V3 => [-v[0], v[1], v[2]]

export function mirrorArm(a: ArmPose): ArmPose {
  return {
    shoulder: mirrorV(a.shoulder),
    elbow: mirrorV(a.elbow),
    wrist: mirrorV(a.wrist),
    hand: mirrorV(a.hand),
    palm: mirrorV(a.palm),
    fingers: a.fingers,
  }
}

export function mirrorLeg(l: LegPose): LegPose {
  return {
    ...l,
    sole: l.sole && mirrorV(l.sole),
    hip: mirrorV(l.hip),
    knee: mirrorV(l.knee),
    ankle: mirrorV(l.ankle),
    ball: mirrorV(l.ball),
    toe: mirrorV(l.toe),
  }
}

/** A cast.py front-view point: x and y from the drawing, depth given. */
const F = (x: number, y: number, z: number): V3 => [x / 100, -y / 100, z]
/** A cast.py side-view point (facing right): z and y from the drawing, x given. */
const S = (side: number, y: number, x: number): V3 => [x, -y / 100, side / 100]
/** An angle as cast.py writes it (degrees, y down), as a direction in the picture plane. */
const dir2 = (deg: number, z = 0): V3 => {
  const a = (deg * Math.PI) / 180
  return [Math.cos(a), -Math.sin(a), z]
}

// ── the sitting frog, which every other pose is a departure from ────────────
//
// Seen from the front it has to be the frog that was there before limbs: two
// haunches and two front feet, nothing else. So the thigh, folded forward under
// the body, *is* the haunch — at the haunch's place and the haunch's size — and
// the hand, palm down, *is* the front foot. The upper arm and forearm are
// tucked inside the body, and the hind foot inside the haunch.

const SIT_ARM: ArmPose = {
  shoulder: [0.27, 0.42, 0.1],
  elbow: [0.25, 0.22, 0.2],
  // The palm is centred 0.06 along the hand from here, which puts it exactly
  // where the old front foot was: (0.165, 0.068, 0.3).
  wrist: [0.172, 0.068, 0.24],
  hand: [-0.12, 0, 1],
  palm: [0, -1, 0],
  fingers: 0,
}

// Knee, shin and foot all inside the haunch: from the front a sitting frog is
// a haunch and nothing else, as the drawing has it, and anything that broke
// out of it would bring its own dark edge with it.
const SIT_LEG: LegPose = {
  hip: [0.385, 0.215, 0.03],
  knee: [0.405, 0.185, 0.09],
  ankle: [0.43, 0.08, -0.06],
  ball: [0.4, 0.05, 0],
  toe: [-0.15, 0, 1],
  spread: 0.35,
  thigh: 0.215,
}

/** Legs hanging, for a frog picked up or thrown (cast.py, legs='long'). */
const LONG_LEG: LegPose = {
  hip: F(26, -24, -0.02),
  knee: F(46, 2, 0.06),
  ankle: F(36, 28, 0.02),
  ball: F(40, 42, 0.06),
  toe: dir2(90 - 14),
  spread: 0.8,
  thigh: 0.13,
}

/** An arm from cast.py's front view: shoulder, elbow, wrist and finger angle. */
function frontArm(
  sh: [number, number],
  el: [number, number],
  wr: [number, number],
  ang: number,
  z: [number, number, number] = [0.06, 0.12, 0.16],
  palm: V3 = [0, 0, 1],
): ArmPose {
  return {
    shoulder: F(sh[0], sh[1], z[0]),
    elbow: F(el[0], el[1], z[1]),
    wrist: F(wr[0], wr[1], z[2]),
    hand: dir2(ang),
    palm,
    fingers: 1,
  }
}

const both = (a: ArmPose): readonly [ArmPose, ArmPose] => [a, mirrorArm(a)]
const pair = (l: LegPose): readonly [LegPose, LegPose] => [l, mirrorLeg(l)]

// ── the side-view poses ─────────────────────────────────────────────────────
//
// frog_side in cast.py faces right, so its x is the frog's forward (our z). The
// near limbs in that drawing are the frog's right (it shows its right flank
// when facing right). These helpers place them on the left (+x), like every
// other limb in this file, and `both`/`pair` mirror them across.

function sideLeg(
  hip: [number, number],
  knee: [number, number],
  ankle: [number, number],
  ball: [number, number],
  toeAng: number,
  spread: number,
  thigh: number,
): LegPose {
  // cast.py's toe angle is in its picture, facing right: x forward, y down.
  const a = (toeAng * Math.PI) / 180
  return {
    hip: S(hip[0], hip[1], 0.3),
    knee: S(knee[0], knee[1], 0.34),
    ankle: S(ankle[0], ankle[1], 0.33),
    ball: S(ball[0], ball[1], 0.33),
    toe: [0, -Math.sin(a), Math.cos(a)],
    spread,
    thigh,
  }
}

function sideArm(sh: [number, number], el: [number, number], wr: [number, number], ang: number): ArmPose {
  const a = (ang * Math.PI) / 180
  return {
    shoulder: S(sh[0], sh[1], 0.24),
    elbow: S(el[0], el[1], 0.3),
    wrist: S(wr[0], wr[1], 0.28),
    hand: [0, -Math.sin(a), Math.cos(a)],
    palm: [0, -1, 0],
    fingers: 1,
  }
}

const LEAP_LEG = sideLeg([-22, -36], [-54, -26], [-90, -40], [-106, -44], 192, 1, 0.13)
const KICK_LEG = sideLeg([-22, -34], [-50, -46], [-84, -34], [-98, -28], 168, 0.7, 0.13)
const FORWARD_ARM = sideArm([24, -40], [44, -46], [62, -56], -26)
/**
 * Coming down: the hind legs drawn back in under the body with the knees up and
 * the feet below the belly, the arms reaching for the ground ahead. The feet
 * are lower than the ground a sitting frog sits on, so they get there first,
 * and `plant` folds the legs up as the body comes down onto them.
 */
const LANDING_LEG = sideLeg([-20, -27], [12, -13], [-15, 6], [6, 13], 12, 0.9, 0.165)
const LANDING_ARM = sideArm([28, -35], [42, -17], [50, 5], 28)
const REACH_ARM = sideArm([26, -40], [44, -44], [60, -50], -28)
/** Arms folded back along the body, for swimming. */
const TUCK_ARM: ArmPose = {
  shoulder: [0.27, 0.4, 0.08],
  elbow: [0.32, 0.28, -0.06],
  wrist: [0.3, 0.2, 0.12],
  hand: [0, 0, 1],
  palm: [0, -1, 0],
  fingers: 0.6,
}

// ── seen from behind (Leaf Hop) ─────────────────────────────────────────────
//
// frog_back in cast.py, which is symmetrical, so its x needs no turning over;
// where a pose is not (the pole), the picture's left is the frog's own left.
// A viewer behind the frog is at -z: what the drawing puts in front has less z.

/** From behind, a sitting frog's feet show, out to either side past the haunches. */
const BACK_SIT_LEG: LegPose = {
  ...SIT_LEG,
  // The haunches stand out from its back as whole rounds.
  hip: [0.385, 0.215, -0.42],
  knee: [0.405, 0.185, -0.35],
  ankle: F(46, -6, -0.08),
  ball: F(58, -4, -0.06),
  toe: dir2(0),
  // Tipped up towards you: flat on the leaf, a webbed foot is a line.
  sole: [0, -0.6, -0.8],
  spread: 0.5,
}
/** Mid-leap: the legs stretched out towards you, below the body, toes out. */
const BACK_LEAP_LEG: LegPose = {
  hip: F(38, -21, -0.42),
  knee: F(46, 6, -0.5),
  ankle: F(50, 30, -0.52),
  ball: F(62, 40, -0.52),
  toe: dir2(0),
  sole: [0, -0.2, -1],
  spread: 0.6,
  thigh: 0.165,
}
/** Up out of the water: both arms lying out on the surface. */
const FLOAT_ARM = frontArm([36, -46], [54, -40], [70, -32], 4, [0.06, 0.1, 0.12], [0, -1, 0])
/** Round the pole on its shoulder. */
const CARRY_ARM = frontArm([36, -50], [64, -56], [54, -86], -105, [0.06, 0.08, 0.1])

// ── the table ───────────────────────────────────────────────────────────────

const UP = frontArm([34, -58], [50, -94], [54, -128], -88)
const HOLD_UP = frontArm([32, -54], [50, -86], [46, -116], -96)

export const POSES: Record<PoseName, Pose> = {
  sit: { arms: both(SIT_ARM), legs: pair(SIT_LEG) },
  /** Rung 1: both arms straight up, body long (the yawn is the face's). */
  stretch: { arms: both(UP), legs: pair(SIT_LEG) },
  /** Rung 1 while somebody is concentrating: arms out to the sides, quietly. */
  stretchSmall: {
    arms: both(frontArm([36, -50], [58, -58], [80, -62], -8, [0.06, 0.1, 0.12], [0, 1, 0])),
    legs: pair(SIT_LEG),
  },
  /** Welcome back: arms up and out. */
  cheer: { arms: both(frontArm([34, -54], [58, -70], [64, -98], -78)), legs: pair(SIT_LEG) },
  /** One hand on a bud, from the side. The left hand stays on the ground. */
  reach: { arms: [SIT_ARM, mirrorArm(REACH_ARM)], legs: pair(SIT_LEG) },
  /** A seed pod held up and shaken: the left hand up, the right on the ground. */
  holdUp: { arms: [HOLD_UP, mirrorArm(SIT_ARM)], legs: pair(SIT_LEG) },
  /** A pod kept up in the left hand while the right reaches for the row of dry ones. */
  swap: { arms: [HOLD_UP, mirrorArm(REACH_ARM)], legs: pair(SIT_LEG) },
  /** The seed pouch, held to its belly with both hands. */
  hold: {
    arms: both(frontArm([34, -52], [38, -32], [20, -38], 200, [0.12, 0.33, 0.47], [0, 0, -1])),
    legs: pair(SIT_LEG),
  },
  /** Dusting itself off: the left hand brushes the belly, the right rests. */
  dust: {
    arms: [frontArm([34, -50], [40, -30], [20, -34], 196, [0.12, 0.33, 0.46], [0, 0, -1]), mirrorArm(SIT_ARM)],
    legs: pair(SIT_LEG),
  },
  /** Picked up: everything hangs. */
  dangle: {
    arms: both(frontArm([30, -44], [40, -24], [38, -6], 96, [0.08, 0.14, 0.18], [0, 0, 1])),
    legs: pair(LONG_LEG),
  },
  /** Thrown: everything flung out. */
  spread: {
    arms: both(frontArm([34, -48], [56, -60], [76, -54], 18, [0.06, 0.1, 0.12], [0, 0, 1])),
    legs: pair(LONG_LEG),
  },
  /** A hop, drawn from the side: hind legs fully out behind, arms forward. */
  leap: { arms: both(FORWARD_ARM), legs: pair(LEAP_LEG) },
  /** Swimming, from the side: a kick, arms tucked. */
  kick: { arms: both(TUCK_ARM), legs: pair(KICK_LEG) },
  /** Landing: the sit, which the body's squash turns into a landing. */
  land: { arms: both(SIT_ARM), legs: pair(SIT_LEG) },
  /** The last moment of any fall: feet down, reaching for the ground. */
  touchdown: { arms: both(LANDING_ARM), legs: pair(LANDING_LEG) },
  backSit: { arms: both(SIT_ARM), legs: pair(BACK_SIT_LEG) },
  /** Winding up: hands tucked in, the body squashed down by the rig. */
  backCrouch: { arms: both(TUCK_ARM), legs: pair(BACK_SIT_LEG) },
  backLeap: { arms: both(FORWARD_ARM), legs: pair(BACK_LEAP_LEG) },
  /** Up out of the water, facing you again, arms out. */
  surface: { arms: both(FLOAT_ARM), legs: pair(SIT_LEG) },
  /** The record pole over its left shoulder. */
  carryPole: { arms: [CARRY_ARM, mirrorArm(SIT_ARM)], legs: pair(BACK_SIT_LEG) },
}

// ── geometry the tests and the rig both need ────────────────────────────────

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2])
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** The angle a joint is bent through, in degrees: 0 is straight. */
export function bend(a: V3, joint: V3, b: V3): number {
  const u = sub(joint, a)
  const v = sub(b, joint)
  const c = dot(u, v) / (len(u) * len(v) || 1)
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI
}

/** How far a joint may bend. A frog's knee folds nearly flat; an elbow less. */
export const LIMITS = { elbow: 165, wrist: 120, knee: 172, ankle: 175 }

// ── feet on the ground ──────────────────────────────────────────────────────

/** Half the thickness of a palm, a foot and the joints above them. */
const CLEAR = { wrist: 0.068, elbow: 0.09, ball: 0.045, ankle: 0.055, knee: 0.1 }

/**
 * Keep hands and feet out of the ground, bending the limb to do it.
 *
 * `floor` is the height of the ground in the frog's own units at a point (x, z)
 * of it — a number for a level frog, and not for one that is leaning. Whatever
 * would be under it is lifted onto it, joint by joint, so a frog coming down
 * onto outstretched legs folds them as it sinks: the feet stay where they
 * touched and the body goes on down, which is what a landing *is*.
 */
export function plant(pose: LivePose, floor: (x: number, z: number) => number) {
  const lift = (p: [number, number, number], clear: number) => {
    const under = floor(p[0], p[2]) + clear - p[1]
    if (under > 0) p[1] += under
    return Math.max(0, under)
  }
  /** Pressed on the ground, a hand or a foot goes flat along it. */
  const flatten = (along: [number, number, number], face: [number, number, number], under: number) => {
    const flat = Math.min(1, under / 0.05)
    along[1] *= 1 - flat
    face[0] *= 1 - flat
    face[1] += (-1 - face[1]) * flat
    face[2] *= 1 - flat
  }
  for (const a of pose.arms) {
    lift(a.elbow, CLEAR.elbow)
    flatten(a.hand, a.palm, lift(a.wrist, CLEAR.wrist))
  }
  for (const l of pose.legs) {
    lift(l.knee, CLEAR.knee)
    lift(l.ankle, CLEAR.ankle)
    flatten(l.toe, l.sole, lift(l.ball, CLEAR.ball))
  }
}

// ── the springs ─────────────────────────────────────────────────────────────

const ARM_KEYS = ['shoulder', 'elbow', 'wrist', 'hand', 'palm'] as const
const LEG_KEYS = ['hip', 'knee', 'ankle', 'ball', 'toe', 'sole'] as const

type Mutable<T> = { -readonly [K in keyof T]-?: Required<T>[K] extends V3 ? [number, number, number] : Required<T>[K] }
export type LiveArm = Mutable<ArmPose>
export type LiveLeg = Mutable<LegPose>
export interface LivePose {
  arms: [LiveArm, LiveArm]
  legs: [LiveLeg, LiveLeg]
}

const copy = (v: V3): [number, number, number] => [v[0], v[1], v[2]]

const soleOf = (l: LegPose): V3 => l.sole ?? (Math.abs(l.toe[1]) > 0.7 ? [0, 0, -1] : [0, -1, 0])

export function livePose(p: Pose): LivePose {
  const arm = (a: ArmPose): LiveArm => ({
    shoulder: copy(a.shoulder),
    elbow: copy(a.elbow),
    wrist: copy(a.wrist),
    hand: copy(a.hand),
    palm: copy(a.palm),
    fingers: a.fingers,
  })
  const leg = (l: LegPose): LiveLeg => ({
    hip: copy(l.hip),
    knee: copy(l.knee),
    ankle: copy(l.ankle),
    ball: copy(l.ball),
    toe: copy(l.toe),
    sole: copy(soleOf(l)),
    spread: l.spread,
    thigh: l.thigh,
  })
  return { arms: [arm(p.arms[0]), arm(p.arms[1])], legs: [leg(p.legs[0]), leg(p.legs[1])] }
}

/**
 * Every joint on a spring of its own, integrated the same semi-implicit way as
 * the pet's other springs (explicit Euler gains energy and eventually throws
 * the frog off the screen). Joints further out run a little softer, so a pose
 * change starts at the shoulder and arrives at the fingers — an arm swung by its
 * root rather than a set of points sliding to new places together.
 */
export class PoseSpring {
  readonly now: LivePose
  private vel: LivePose
  private target: LivePose
  private asked: Pose
  name: PoseName

  constructor(name: PoseName = 'sit') {
    this.name = name
    this.asked = POSES[name]
    this.target = livePose(this.asked)
    this.now = livePose(this.target)
    const zero = livePose(this.target)
    const clear = (o: Record<string, unknown>) => {
      for (const k of Object.keys(o)) {
        const v = o[k]
        if (Array.isArray(v)) v.fill(0)
        else o[k] = 0
      }
    }
    for (const a of zero.arms) clear(a as unknown as Record<string, unknown>)
    for (const l of zero.legs) clear(l as unknown as Record<string, unknown>)
    this.vel = zero
  }

  set(name: PoseName, pose: Pose = POSES[name]) {
    this.name = name
    if (pose === this.asked) return
    this.asked = pose
    this.target = livePose(pose)
  }

  /** Jump there at once: for a frog that has just been built. */
  snap() {
    const t = livePose(this.asked)
    for (let i = 0; i < 2; i += 1) {
      Object.assign(this.now.arms[i], t.arms[i])
      Object.assign(this.now.legs[i], t.legs[i])
    }
  }

  step(dt: number, stiffness = 260, damping = 24) {
    const spring = (
      now: [number, number, number],
      vel: [number, number, number],
      to: V3,
      k: number,
    ) => {
      for (let j = 0; j < 3; j += 1) {
        vel[j] += (k * (to[j] - now[j]) - damping * vel[j]) * dt
        now[j] += vel[j] * dt
      }
    }
    for (let i = 0; i < 2; i += 1) {
      const a = this.now.arms[i]
      const av = this.vel.arms[i]
      const at = this.target.arms[i]
      ARM_KEYS.forEach((key, n) => spring(a[key], av[key], at[key], stiffness * (1 - 0.12 * n)))
      av.fingers += (stiffness * (at.fingers - a.fingers) - damping * av.fingers) * dt
      a.fingers += av.fingers * dt
      const l = this.now.legs[i]
      const lv = this.vel.legs[i]
      const lt = this.target.legs[i]
      LEG_KEYS.forEach((key, n) => spring(l[key], lv[key], lt[key], stiffness * (1 - 0.1 * n)))
      for (const key of ['spread', 'thigh'] as const) {
        lv[key] += (stiffness * (lt[key] - l[key]) - damping * lv[key]) * dt
        l[key] += lv[key] * dt
      }
    }
  }
}
