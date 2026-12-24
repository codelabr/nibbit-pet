/**
 * Walking about on a small piece of ground with other people on it and a tree
 * in the middle. Whoever goes somewhere has a way there first: worked out over
 * a grid, past everybody who stands and off everybody else's way, pulled
 * straight and rounded at its corners. It is walked from one end to the other,
 * and nobody else is given a way that crosses it. So nobody ever has to be
 * pushed aside, and nobody treads on the spot against somebody who will not
 * give: there is a way, or they do not set out. Pure; metres.
 */

export interface Point {
  x: number
  z: number
}

/** The hump: half as wide and half as deep as there is ground to stand on, the tree, and where the stones come in. Metres. */
export interface Land {
  rx: number
  rz: number
  tree: { x: number; z: number; r: number }
  door: Point
}

/** Nobody stands nearer to anybody than this, metres, middle to middle; and goes by nobody nearer than that. */
export const APART = 0.38
export const PASS = 0.31
/** Half of somebody, against a trunk. */
export const HALF = 0.16
const CELL = 0.07
const EDGE = 0.97

export const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)

/** Ground, and not the tree. */
export const standable = (land: Land, p: Point) => Math.hypot(p.x / land.rx, p.z / land.rz) <= EDGE && gap(p, land.tree) >= land.tree.r + HALF

/** The nearest place to `p` there is to stand: for when the ground has changed under them. */
export function onto(land: Land, p: Point): Point {
  let { x, z } = p
  for (let i = 0; i < 4 && !standable(land, { x, z }); i += 1) {
    const e = Math.hypot(x / land.rx, z / land.rz)
    if (e > EDGE) [x, z] = [(x * EDGE * 0.995) / e, (z * EDGE * 0.995) / e]
    const d = gap({ x, z }, land.tree) || 1e-6
    const wide = (land.tree.r + HALF) * 1.01
    if (d < wide) [x, z] = [land.tree.x + ((x - land.tree.x) / d) * wide, land.tree.z + ((z - land.tree.z) / d) * wide]
  }
  return { x, z }
}

/** How near a point comes to a way. */
export function offWay(p: Point, way: readonly Point[]): number {
  let least = way.length ? gap(p, way[0]) : Infinity
  for (let i = 1; i < way.length; i += 1) {
    const [a, b] = [way[i - 1], way[i]]
    const [dx, dz] = [b.x - a.x, b.z - a.z]
    const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)))
    least = Math.min(least, Math.hypot(p.x - a.x - dx * u, p.z - a.z - dz * u))
  }
  return least
}

export const longOf = (way: readonly Point[]) => way.reduce((sum, p, i) => sum + (i ? gap(p, way[i - 1]) : 0), 0)

/** Where one is `s` metres along it, and which way it goes there. */
export function along(way: readonly Point[], s: number): Point & { dx: number; dz: number } {
  let left = Math.max(0, s)
  for (let i = 1; i < way.length; i += 1) {
    const [a, b] = [way[i - 1], way[i]]
    const long = gap(a, b)
    if (left <= long || i === way.length - 1) {
      const u = long ? Math.min(1, left / long) : 1
      return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, dx: (b.x - a.x) / (long || 1), dz: (b.z - a.z) / (long || 1) }
    }
    left -= long
  }
  return { ...way[0], dx: 0, dz: -1 }
}

/**
 * The way from one place to another past everybody in `others`, or null when
 * there is none. Whoever is nearer to them already than people go by each other
 * may still get away from them, and no nearer.
 */
export function route(land: Land, from: Point, to: Point, others: readonly Point[]): Point[] | null {
  const block = others.map((o) => ({ x: o.x, z: o.z, r: Math.min(PASS, gap(from, o) - 0.005) }))
  const trunk = Math.min(land.tree.r + HALF, gap(from, land.tree) - 0.005)
  const free = (p: Point) => Math.hypot(p.x / land.rx, p.z / land.rz) <= 0.985 && gap(p, land.tree) >= trunk && block.every((o) => gap(p, o) >= o.r)
  if (!free(to)) return null
  const clear = (a: Point, b: Point) => {
    const n = Math.max(1, Math.ceil(gap(a, b) / 0.03))
    for (let i = 1; i < n; i += 1) if (!free({ x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n })) return false
    return true
  }
  if (clear(from, to)) return [{ ...from }, { ...to }]
  const [w, h] = [Math.ceil(land.rx / CELL) * 2 + 1, Math.ceil(land.rz / CELL) * 2 + 1]
  const at = (i: number): Point => ({ x: ((i % w) - (w - 1) / 2) * CELL, z: (Math.floor(i / w) - (h - 1) / 2) * CELL })
  const cost = new Float32Array(w * h).fill(Infinity)
  const came = new Int32Array(w * h).fill(-1)
  const done = new Uint8Array(w * h)
  const open: number[] = []
  const near = (p: Point) => {
    const [i, j] = [Math.round(p.x / CELL + (w - 1) / 2), Math.round(p.z / CELL + (h - 1) / 2)]
    const out: number[] = []
    for (let dj = -1; dj <= 1; dj += 1)
      for (let di = -1; di <= 1; di += 1) {
        const [a, b] = [i + di, j + dj]
        if (a >= 0 && b >= 0 && a < w && b < h && free(at(b * w + a)) && clear(p, at(b * w + a))) out.push(b * w + a)
      }
    return out
  }
  for (const i of near(from)) {
    cost[i] = gap(from, at(i))
    open.push(i)
  }
  const ends = new Set(near(to))
  let end = -1
  while (open.length) {
    let k = 0
    for (let i = 1; i < open.length; i += 1) if (cost[open[i]] + gap(at(open[i]), to) < cost[open[k]] + gap(at(open[k]), to)) k = i
    const i = open.splice(k, 1)[0]
    if (done[i]) continue
    done[i] = 1
    if (ends.has(i)) {
      end = i
      break
    }
    const [x, z] = [i % w, Math.floor(i / w)]
    for (let dz = -1; dz <= 1; dz += 1)
      for (let dx = -1; dx <= 1; dx += 1) {
        const [a, b] = [x + dx, z + dz]
        const n = b * w + a
        if ((!dx && !dz) || a < 0 || b < 0 || a >= w || b >= h || done[n] || !free(at(n))) continue
        const c = cost[i] + Math.hypot(dx, dz) * CELL
        if (c >= cost[n]) continue
        cost[n] = c
        came[n] = i
        open.push(n)
      }
  }
  if (end < 0) return null
  const all: Point[] = [{ ...to }]
  for (let i = end; i >= 0; i = came[i]) all.push(at(i))
  all.push({ ...from })
  all.reverse()
  // Pulled straight.
  const tight = [all[0]]
  for (let i = 0; i < all.length - 1; ) {
    let j = all.length - 1
    while (j > i + 1 && !clear(all[i], all[j])) j -= 1
    tight.push(all[j])
    i = j
  }
  // And its corners rounded, where there is room to.
  let way = tight
  for (let pass = 0; pass < 2; pass += 1) {
    const next = [way[0]]
    for (let i = 1; i < way.length - 1; i += 1) {
      const [a, b, c] = [way[i - 1], way[i], way[i + 1]]
      const p = { x: b.x + (a.x - b.x) * 0.3, z: b.z + (a.z - b.z) * 0.3 }
      const q = { x: b.x + (c.x - b.x) * 0.3, z: b.z + (c.z - b.z) * 0.3 }
      if (clear(p, q)) next.push(p, q)
      else next.push(b)
    }
    next.push(way[way.length - 1])
    way = next
  }
  return way
}

/** Whether two ways, or a way and somebody who stands, come nearer to each other than people go by. */
export function crosses(a: readonly Point[], b: readonly Point[], by = PASS): boolean {
  return a.some((p) => offWay(p, b) < by) || b.some((p) => offWay(p, a) < by) || cut(a, b)
}
function cut(a: readonly Point[], b: readonly Point[]): boolean {
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x)
  for (let i = 1; i < a.length; i += 1)
    for (let j = 1; j < b.length; j += 1) if (side(a[i - 1], a[i], b[j - 1]) * side(a[i - 1], a[i], b[j]) < 0 && side(b[j - 1], b[j], a[i - 1]) * side(b[j - 1], b[j], a[i]) < 0) return true
  return false
}

/** Setting off, and coming to a stand: how fast one goes `s` metres into a way that long, metres a second. */
export function paceAt(v: number, pace: number, left: number, dt: number): number {
  const most = Math.min(pace, Math.sqrt(2 * 1.7 * Math.max(0, left)) + 0.05)
  return v < most ? Math.min(most, v + 2.4 * dt) : most
}
