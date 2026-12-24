import type { PetColors } from '../pet/model'

/** The pet's tokens as they are now. */
export function readColors(): PetColors {
  const style = getComputedStyle(document.documentElement)
  const token = (name: string) => style.getPropertyValue(name).trim() || '#808080'
  return {
    skin: token('--pet-skin'),
    belly: token('--pet-belly'),
    line: token('--pet-line'),
    eye: token('--pet-eye'),
    pupil: token('--pet-pupil'),
    spot: token('--pet-spot'),
    puff: token('--pet-puff'),
    shadow: token('--pet-shadow'),
    pad: token('--pet-pad'),
    padVein: token('--pet-pad-vein'),
    water: token('--pet-water'),
  }
}
