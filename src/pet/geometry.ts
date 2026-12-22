/**
 * How big the frog is and how high it stands, in CSS pixels.
 *
 * On the web the frog was always 72px. On a desktop it is a setting — three
 * steps, because the difference between 70 and 74 pixels is not something
 * anybody can hold an opinion about — and changing it rebuilds the scene.
 */

export type PetSize = 'small' | 'normal' | 'large'

export const PET_SIZES: Record<PetSize, number> = { small: 56, normal: 72, large: 96 }

/** The default, and the size every other number in the pet was tuned at. */
export const PET_PX = PET_SIZES.normal

/**
 * The ground line, this far above the bottom of the overlay.
 *
 * The overlay ends where the taskbar begins, so the ground *is* the top of the
 * taskbar and the frog sits on it. 16 on the web, where the window's bottom
 * edge was a frame to stand clear of; here a frog hovering 16px over the
 * taskbar looks like it is floating. Four is enough for the contact shadow.
 */
export const GROUND_PX = 4

/** The grab box, relative to the frog's size. */
export const hitSize = (petPx: number) => ({ w: petPx * 1.35, h: petPx * 1.2 })
