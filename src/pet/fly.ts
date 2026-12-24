import * as THREE from 'three'

/**
 * A fly, and the way a fly moves.
 *
 * Six pixels of insect, which is all it can be: the frog is 72px tall and a
 * housefly is a tenth of that. At this size the drawing is five marks — a dark
 * body and head, a glint on its back, two pale wings with no edge — and everything that makes it read as *alive* is in the
 * flight, not in the mesh.
 *
 * Flies do not travel, they dash. A straight line at constant speed reads as a
 * bee, a drifting curve reads as a moth, and neither is funny. So the path is
 * waypoints: pick a point, go at it hard, stop nearly dead, hang there a beat,
 * pick another. The jitter on top is what is left of the wings.
 *
 * It is drawn well in front of everything else and never depth-tested against
 * the frog, because a fly disappearing behind an ear at 6px looks like a
 * dropped frame rather than like something passing behind something.
 */

/** Dash speed, in px/s. Fast: a fly crosses its own body length in 20ms. */
const DASH = 520
/** How hard it turns towards the waypoint. A fly has no inertia worth the name. */
const STEER = 9.5
/** Close enough to count as arrived. */
const REACHED = 14
/** How long it buzzes around before it may be dinner. */
const CIRCLE = 5.5

const rand = (low: number, high: number) => low + Math.random() * (high - low)

export interface FlyBox {
  left: number
  right: number
  top: number
}

export interface Fly {
  root: THREE.Group
  readonly x: number
  readonly y: number
  /** On screen and catchable. */
  readonly active: boolean
  /** Hanging at a waypoint — the moment a tongue can actually reach it. */
  readonly hovering: boolean
  /** 0 while hovering, 1 flat out. The buzz rides on this. */
  readonly dash: number
  /**
   * Long enough in the room to be worth eating.
   *
   * Until this, the waypoints keep it out in the open and the frog is not
   * allowed to strike — so what happens first is a fly doing laps and a frog
   * turning its head, which is the part anybody would stop to watch. The catch
   * is the punchline, and a punchline two seconds in is not one.
   */
  readonly settled: boolean
  /**
   * On the end of a tongue, so it does not fly.
   *
   * Kept here and not by the frog, because it is a fact about *this* fly: the
   * frog's own note of having caught one outlived the meal, and the next fly
   * to come in was taken for stuck and hung in the air for ever.
   */
  readonly carried: boolean
  /** Send one in. `near` is the frog, which most waypoints are chosen around. */
  enter: (box: FlyBox, near: { x: number; y: number }) => void
  /** Stuck to a tongue, and going where the tongue goes. */
  carry: (x: number, y: number) => void
  /** Gone, this instant, with no fade: something ate it. */
  eaten: () => void
  /** Hanging still at (x, y), past its laps: for the dev page. */
  hang: (x: number, y: number) => void
  step: (dt: number, now: number) => void
  setColors: (body: string, wing: string) => void
  dispose: () => void
}

export function buildFly(bodyColor: string, wingColor: string): Fly {
  const root = new THREE.Group()
  root.visible = false
  // In front of everything, and out of the depth test entirely — see above.
  root.renderOrder = 10

  const bodyGeom = new THREE.SphereGeometry(1, 12, 10)
  // Clear at the edge: at 200Hz a wing is a blur.
  const wingGeom = new THREE.RingGeometry(0.001, 1, 16, 3)
  const spread = wingGeom.getAttribute('position')
  wingGeom.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(
      Array.from({ length: spread.count }, (_, i) => [1, 1, 1, 1 - Math.min(1, Math.hypot(spread.getX(i), spread.getY(i))) ** 3]).flat(),
      4,
    ),
  )
  const bodyPaint = new THREE.MeshBasicMaterial({ depthTest: false })
  const wingPaint = new THREE.MeshBasicMaterial({
    depthTest: false,
    transparent: true,
    opacity: 0.72,
    vertexColors: true,
  })

  const insect = new THREE.Mesh(bodyGeom, bodyPaint)
  insect.scale.set(3.1, 2.3, 2.3)
  root.add(insect)
  const head = new THREE.Mesh(bodyGeom, bodyPaint)
  head.scale.setScalar(1.5)
  head.position.set(3.2, 0.2, 0)
  const glintPaint = new THREE.MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.45 })
  const glint = new THREE.Mesh(bodyGeom, glintPaint)
  glint.scale.set(1, 0.5, 0.5)
  glint.position.set(-0.7, 1, 0)
  glint.renderOrder = 11
  root.add(head, glint)

  const wings = [-1, 1].map((side) => {
    const wing = new THREE.Mesh(wingGeom, wingPaint)
    wing.scale.set(3.4, 1.5, 1)
    wing.position.set(-0.6, 1.6, -0.4)
    wing.rotation.z = side * 0.5
    root.add(wing)
    return wing
  })

  let x = 0
  let y = 0
  let vx = 0
  let vy = 0
  let toX = 0
  let toY = 0
  let hold = 0
  let life = 0
  let age = 0
  let leaving = false
  let carried = false
  let box: FlyBox = { left: 0, right: 0, top: 0 }
  let near = { x: 0, y: 0 }

  bodyPaint.color.set(bodyColor)
  wingPaint.color.set(wingColor)
  glintPaint.color.set(wingColor)

  function waypoint() {
    // Early on, deliberately wide: it is doing laps of the room. Afterwards
    // most of them are near the frog, because a fly that never comes within
    // reach is one the frog can only ever watch.
    if (age > CIRCLE && Math.random() < 0.62) {
      const angle = rand(-0.4, Math.PI + 0.4)
      const away = rand(38, 132)
      toX = near.x + Math.cos(angle) * away
      toY = near.y + 34 + Math.sin(angle) * away
    } else {
      toX = rand(box.left, Math.min(box.right, box.left + 620))
      toY = rand(30, Math.min(box.top, 360))
    }
    toX = Math.min(Math.max(toX, box.left - 30), box.right + 30)
    toY = Math.min(Math.max(toY, 22), box.top)
  }

  return {
    root,
    get x() {
      return x
    },
    get y() {
      return y
    },
    get active() {
      return root.visible
    },
    get hovering() {
      return hold > 0
    },
    get dash() {
      return Math.min(1, Math.hypot(vx, vy) / DASH)
    },
    get settled() {
      return age > CIRCLE
    },
    get carried() {
      return carried
    },

    enter(nextBox, nextNear) {
      box = nextBox
      near = nextNear
      const fromLeft = Math.random() < 0.5
      x = fromLeft ? box.left - 40 : box.right + 40
      y = rand(60, Math.min(box.top, 300))
      vx = fromLeft ? DASH : -DASH
      vy = 0
      life = rand(9, 16) + CIRCLE
      age = 0
      leaving = false
      hold = 0
      carried = false
      // Put there now: until its first step it would be drawn where the last one ended.
      root.position.set(x, y, 0)
      root.visible = true
      waypoint()
    },

    hang(atX, atY) {
      x = atX
      y = atY
      vx = 0
      vy = 0
      box = { left: 0, right: window.innerWidth, top: window.innerHeight }
      near = { x: atX, y: atY }
      life = 20
      age = CIRCLE + 1
      leaving = false
      hold = 1.1
      carried = false
      root.visible = true
    },

    carry(toX, toY) {
      x = toX
      y = toY
      vx = 0
      vy = 0
      hold = 0
      carried = true
      root.position.set(x, y, 0)
    },

    eaten() {
      root.visible = false
      carried = false
      life = 0
    },

    step(dt, now) {
      if (!root.visible || carried) return
      age += dt
      life -= dt

      if (life <= 0 && !leaving) {
        // Off it goes, the way it came in: out of the side of the window.
        leaving = true
        toX = x < (box.left + box.right) / 2 ? box.left - 80 : box.right + 80
        toY = rand(120, Math.min(box.top, 340))
        hold = 0
      }

      if (hold > 0) {
        hold -= dt
        // Hovering is not stillness: it is a small fast scribble in the air.
        vx *= 0.82
        vy *= 0.82
        x += Math.sin(now / 41) * 14 * dt + vx * dt
        y += Math.cos(now / 33) * 13 * dt + vy * dt
      } else {
        const dx = toX - x
        const dy = toY - y
        const away = Math.hypot(dx, dy) || 1
        vx += ((dx / away) * DASH - vx) * Math.min(1, STEER * dt)
        vy += ((dy / away) * DASH - vy) * Math.min(1, STEER * dt)
        x += vx * dt
        y += vy * dt
        if (away < REACHED) {
          if (leaving) {
            root.visible = false
            return
          }
          hold = rand(0.35, 1.1)
          waypoint()
        }
      }

      if (leaving && (x < box.left - 70 || x > box.right + 70)) {
        root.visible = false
        return
      }

      root.position.set(x, y, 0)
      // It faces where it is going, which at this size is one visible fact
      // about it — and the only one that survives the body being three pixels.
      if (Math.abs(vx) > 6) root.rotation.z = vx > 0 ? -0.2 : 0.2
      // Wings: not animated frame by frame, because at 200Hz there is nothing
      // to animate. They flicker, which is what a wing at 200Hz looks like.
      const flick = 0.55 + 0.45 * Math.sin(now / 9)
      wings[0].scale.y = 1.5 * flick
      wings[1].scale.y = 1.5 * (1.0 - 0.45 * flick)
    },

    setColors(body, wing) {
      bodyPaint.color.set(body)
      wingPaint.color.set(wing)
      glintPaint.color.set(wing)
    },

    dispose() {
      bodyGeom.dispose()
      wingGeom.dispose()
      bodyPaint.dispose()
      wingPaint.dispose()
      glintPaint.dispose()
    },
  }
}
