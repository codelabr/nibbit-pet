import * as THREE from 'three'
import { type Bead, MAX_BEADS, radius } from './dew.ts'

/**
 * The drops of `dew.ts`, drawn: one instanced mesh of camera-facing quads, a
 * small shader, `MAX_BEADS` at most (architecture §"Sương và mưa trên lá").
 *
 * A drop of water on a leaf is clear: the leaf's own veins are seen through
 * it. What is seen of the water is what it does to the light, which is to
 * gather it — so a drop is darker on the side the light comes from, brightest
 * on the side away from it, and has one hard point of sky up to the left. Its
 * shadow falls down and to the right, soft. Without the shadow it floats;
 * without the dark side it is a sequin.
 *
 * Drawn after the leaf and writing no depth, so a drop never cuts a hole in
 * whatever is drawn after it — the frog stands among them, not behind them.
 */

export interface BeadColors {
  /** The leaf under the drops (`--pet-pad`). */
  leaf: string
  /** The sky caught in them (`--pet-eye`). */
  eye: string
  /** The dark of it (`--pet-line`). */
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
  // The shadow, a flat ellipse down and to the right (y is up here).
  float shadow = 0.5 * smoothstep(1.35, 0.5, length((p - vec2(0.34, -0.5)) / vec2(1.05, 0.62)));
  float inside = ell(p, vec2(0.0), vec2(1.0, 0.86));
  float edge = length(p / vec2(1.0, 0.86));
  // Dark where the light goes in, and round the edge, where you look along the skin of it.
  float across = dot(p, normalize(vec2(-0.62, 0.78)));
  float dark = 0.42 * smoothstep(-0.2, 0.9, across) + 0.34 * smoothstep(0.62, 1.0, edge);
  // Light where it has been gathered.
  float lit = 0.72 * smoothstep(0.1, -0.75, across) * smoothstep(1.02, 0.7, edge);
  float shine = ell(p, vec2(-0.36, 0.36), vec2(0.27, 0.2));
  vec3 colour = mix(uLine, uEye, lit / max(lit + dark, 1e-3));
  float body = max(lit, dark);
  // A veil of its own over all of it, or a small one is lost on a pale vein.
  colour = mix(mix(uLeaf, uEye, 0.4), colour, body);
  body = max(body, 0.3);
  colour = mix(colour, uEye, shine);
  body = max(body, shine);
  float alpha = mix(shadow, body, inside);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(mix(uLine, colour, inside), alpha);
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
