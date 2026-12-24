import * as THREE from 'three'
import { frame, subject } from './catalog.ts'
import type { Album } from './sprites.ts'

/** An album with nothing painted in it, for tests: every picture is the whole of the first page. */
export function blankAlbum(): Album {
  const material = new THREE.ShaderMaterial()
  const bending = () => ({ material: new THREE.ShaderMaterial(), bend: { value: 0 }, height: { value: 1 }, foot: { value: 0 } })
  return {
    sprite: (name) => ({ page: 0, uv: [0, 0, 1, 1], frame: frame(name), box: subject(name).box }),
    material: () => material,
    stem: bending,
    stand: bending,
    afloat: () => ({ over: new THREE.ShaderMaterial(), mirror: new THREE.ShaderMaterial(), line: { value: new THREE.Vector2() } }),
    sheet: () => material,
    parts: () => material,
    mirror: () => material,
    setColors: () => {},
    setLight: () => {},
    ready: true,
    pages: [],
    dispose: () => {},
  }
}
