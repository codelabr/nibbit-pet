import * as THREE from 'three'
import { type Bead, MAX_BEADS, radius } from './dew.ts'

/**
 * The drops of `dew.ts`, drawn: one instanced mesh of camera-facing quads, a
 * small shader, `MAX_BEADS` at most (architecture §"Sương và mưa trên lá").
 *
 * A drop of water on a leaf is clear, so it is drawn as `bead()` in
 * `docs/tools/cast.py` draws it — mostly the leaf seen through it, its weight
 * at the bottom as a darker lower rim, a hard highlight top left where it
 * catches the sky, and a small shadow thrown down and to the right. Without
 * the shadow it floats; without the rim it is a sequin. Every one of those is
 * a mix of two of the pet's tokens, worked out here rather than blended on
 * screen, so a drop is the right colour whatever is drawn behind it.
 *
 * Drawn after the leaf and writing no depth, so a drop never cuts a hole in
 * whatever is drawn after it — the frog stands among them, not behind them.
 */

export interface BeadColors {
  /** The leaf under the drops (`--pet-pad`). */
  leaf: string
  /** The sky caught in them (`--pet-eye`). */
  eye: string
  /** Ink (`--pet-line`). */
  line: string
}

export interface BeadsMesh {
  mesh: THREE.InstancedMesh
  /**
   * Draws `beads` where `place` puts them: it is handed a drop's leaf
   * coordinates and its height above the leaf, and writes the world position.
   */
  update: (beads: Bead[], place: (u: number, v: number, h: number, out: THREE.Vector3) => void) => void
  setColors: (colors: BeadColors) => void
  dispose: () => void
}

/**
 * How far in front of its spot on the leaf a drop is drawn, px. The leaf is
 * tilted, so the leaf just *below* a drop on screen is nearer the camera than
 * the drop's centre — about 1.9px nearer for every pixel down — and a drop
 * depth-tested honestly loses its bottom half and its shadow to the leaf it is
 * sitting on. The frog stands 150px in front of the pond, so this costs nothing.
 */
const LIFT = 14

/** The quad's half-size in drop radii: room for the shadow below and to the right. */
const SPAN = 1.8

const VERTEX = /* glsl */ `
varying vec2 vP;
varying float vR;
void main() {
  vP = position.xy * ${SPAN.toFixed(1)};
  // The instance matrix is a translation and a uniform scale: the scale is the radius.
  vR = length(instanceMatrix[0].xyz);
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position.xy * ${SPAN.toFixed(1)}, 0.0, 1.0);
}`

const FRAGMENT = /* glsl */ `
uniform vec3 uLeaf;
uniform vec3 uEye;
uniform vec3 uLine;
varying vec2 vP;
varying float vR;

// Coverage of an ellipse centred at c with radii ab, antialiased over a pixel.
float ell(vec2 p, vec2 c, vec2 ab) {
  float d = length((p - c) / ab) - 1.0;
  float w = fwidth(d);
  return 1.0 - smoothstep(-w, w, d);
}

void main() {
  vec2 p = vP;
  vec3 body = mix(uLeaf, uEye, 0.5);
  // The shadow, a flat ellipse down and to the right (y is up here).
  float shadow = ell(p, vec2(0.45, -0.75), vec2(0.95, 0.4));
  float inside = ell(p, vec2(0.0), vec2(1.0, 0.86));
  // The heavy lower rim: a band inside the edge, on the lower half only.
  float edge = length(p / vec2(1.0, 0.86));
  float band = max(0.28, 0.6 / vR);
  float rim = step(1.0 - band, edge) * smoothstep(0.15, -0.25, p.y);
  float shine = ell(p, vec2(-0.35, 0.38), vec2(0.3, 0.22));
  vec3 colour = mix(uLeaf, uLine, 0.22);
  colour = mix(colour, body, inside);
  colour = mix(colour, mix(body, uLine, 0.6), rim * inside);
  colour = mix(colour, uEye, shine * inside);
  float alpha = max(inside, shadow);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(colour, alpha);
}`

export function buildBeads(colors: BeadColors): BeadsMesh {
  const geometry = new THREE.PlaneGeometry(2, 2)
  const uniforms = {
    uLeaf: { value: new THREE.Color() },
    uEye: { value: new THREE.Color() },
    uLine: { value: new THREE.Color() },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
  })
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_BEADS)
  mesh.count = 0
  mesh.frustumCulled = false
  // After the leaf it sits on.
  mesh.renderOrder = 2
  const m = new THREE.Matrix4()
  const at = new THREE.Vector3()
  const scale = new THREE.Vector3()
  const turn = new THREE.Quaternion()

  const setColors = (c: BeadColors) => {
    uniforms.uLeaf.value.set(c.leaf)
    uniforms.uEye.value.set(c.eye)
    uniforms.uLine.value.set(c.line)
  }
  setColors(colors)

  return {
    mesh,
    update(beads, place) {
      let n = 0
      for (const b of beads) {
        if (n >= MAX_BEADS) break
        const r = radius(b)
        place(b.u, b.v, (b.z ?? 0) + r * 0.6, at)
        at.z += LIFT
        m.compose(at, turn, scale.setScalar(r))
        mesh.setMatrixAt(n, m)
        n += 1
      }
      mesh.count = n
      mesh.instanceMatrix.needsUpdate = true
    },
    setColors,
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
