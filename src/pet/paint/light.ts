import * as THREE from 'three'
import type { PetColors } from '../model.ts'

/**
 * How light becomes colour, for everything painted: four of the theme's own
 * inks along the way from dark to light. Mixed as they are seen (sRGB) and not
 * as light adds up, because these are the shades of a drawing and the tokens
 * were picked by eye.
 */
export const STOPS = [0, 0.42, 0.74, 1] as const

/** The halo on the desktop: how dark at its darkest. In the big pond there is none. */
export const HALO = 0.5
/** How far out it reaches, px on screen. */
export const HALO_PX = 2.4

export interface Inks {
  /** From dark to light, as they are seen. */
  uInk: { value: THREE.Vector3[] }
  uHalo: { value: number }
  /** How much blurrier a copy of the picture the halo is cut from. */
  uHaloBias: { value: number }
  /** How much of a low sun comes through what is thin, 0..1. */
  uThrough: { value: number }
  /** Seconds, for a picture lying upside down in moving water. */
  uTime: { value: number }
}

export function inks(colors: PetColors, halo: number, dpr: number): Inks {
  const out: Inks = {
    uInk: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
    uHalo: { value: halo },
    uHaloBias: { value: Math.log2(HALO_PX * dpr) },
    uThrough: { value: 0 },
    uTime: { value: 0 },
  }
  setInks(out, colors)
  return out
}

const mixer = new THREE.Color()
export function setInks(to: Inks, colors: PetColors) {
  ;[colors.line, colors.pad, colors.belly, colors.eye].forEach((c, i) => {
    const { r, g, b } = mixer.setStyle(c).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace)
    to.uInk.value[i].set(r, g, b)
  })
}

export const INK_GLSL = `
uniform vec3 uInk[4];
vec3 inked(float l) {
  vec3 c = mix(uInk[0], uInk[1], clamp(l / ${STOPS[1].toFixed(2)}, 0.0, 1.0));
  c = mix(c, uInk[2], clamp((l - ${STOPS[1].toFixed(2)}) / ${(STOPS[2] - STOPS[1]).toFixed(2)}, 0.0, 1.0));
  return mix(c, uInk[3], clamp((l - ${STOPS[2].toFixed(2)}) / ${(STOPS[3] - STOPS[2]).toFixed(2)}, 0.0, 1.0));
}`
