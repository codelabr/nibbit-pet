import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { PetSize } from '../pet/geometry'
import type { Habit } from '../pet/settings'
import type { Lang } from './i18n'

/**
 * The preferences, as the Rust side keeps them (`settings.rs`).
 *
 * Neither window holds its own copy beyond the last one it was sent: both ask
 * for them at start and then follow the `settings` event, so the tray, the
 * shortcut and the settings window can never disagree about what is on.
 */
export interface Prefs {
  shown: boolean
  sound: boolean
  fart: Habit
  fly: Habit
  size: PetSize
  pond: boolean
  /** Sit on the big blocks inside the window in use, not only on window edges. */
  blocks: boolean
  theme: 'system' | 'paper' | 'night'
  /** A tag from `LANGS` in `i18n`; English unless somebody chose otherwise. */
  lang: Lang
  hideFullscreen: boolean
  hotkey: string
  autostart: boolean
  /** Remind me to get up and move. */
  careMove: boolean
  /** Due after 50, 45 or 40 minutes of sitting. */
  careLevel: 'light' | 'medium' | 'diligent'
  /** Fetch and put in new builds by itself; off means no network at all. */
  autoUpdate: boolean
  /** After each break, the frog invites you to two minutes of Leaf Hop. */
  hopInvite: boolean
  /** Keep the lunar new year: from the region and language, always, never. */
  lunarNewYear: 'auto' | 'on' | 'off'
}

export const getPrefs = () => invoke<Prefs>('get_settings')

/** Merge a partial change. Rejects with a message when the shortcut is taken. */
export const setPrefs = (patch: Partial<Prefs>) => invoke<Prefs>('set_settings', { patch })

export const onPrefs = (run: (prefs: Prefs) => void): Promise<UnlistenFn> =>
  listen<Prefs>('settings', (event) => run(event.payload))

/** Paper or Night, with "system" resolved against Windows' own setting. */
export function resolveTheme(theme: Prefs['theme']): 'light' | 'dark' {
  if (theme === 'paper') return 'light'
  if (theme === 'night') return 'dark'
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** Calls `run` when Windows switches between light and dark. */
export function onSystemTheme(run: () => void) {
  try {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', run)
  } catch {
    // An engine without matchMedia change events keeps the theme it started in.
  }
}
