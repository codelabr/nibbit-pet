/**
 * English: the default, and the shape every other language must match.
 *
 * Same line as the web app's rule 18: these are words to read, not words to
 * learn — so every language gets the whole interface, and none of it is
 * studied.
 */
export const en = {
  title: 'Settings',
  lead: "Nibbit's frog, let loose on your desktop. It sits on the top edges of windows, hops from one to another, and goes home to its lily pad, wherever you put it.",
  window: { minimize: 'Minimise', close: 'Close' },
  tray: { show: 'Show the frog', home: 'Call it home', settings: 'Settings…', quit: 'Quit' },
  menu: { settings: 'Settings', hide: 'Hide the frog', soon: 'Coming soon', more: 'More…' },
  sectionPet: 'The frog',
  show: 'Show the frog',
  showHint: 'Also toggled with the shortcut below, or from the tray icon.',
  size: 'Size',
  sizes: { small: 'Small', normal: 'Medium', large: 'Large' },
  pond: 'Lily pond',
  pondHint:
    "The frog's home: a lily pad, bottom right to begin with. Drag the leaf to put it somewhere else; the frog finds its way to the new spot.",
  blocks: 'Sit on blocks inside windows',
  blocksHint:
    'Toolbars, web pages, cards, pictures… in the window you are using. Only where they are is read, never their text. Switch to another window and the frog drops.',
  home: 'Call it home',
  sectionSound: 'Sound',
  sound: 'Allow sound',
  soundHint: 'Off to begin with. On, the frog croaks, flies buzz, and… other noises happen.',
  tryCroak: 'Hear the croak',
  tryLaugh: 'Hear the laugh',
  sectionHabits: 'Habits',
  fart: 'Farting',
  fartHint: 'How often it lets one go. Off is a real setting, if you like the frog and not the joke.',
  fly: 'Passing flies',
  flyHint: 'Now and then a fly comes by; the frog watches it, then takes it with its tongue.',
  habits: { off: 'Off', low: 'Rarely', normal: 'Sometimes', high: 'Often' },
  sectionLook: 'Appearance',
  theme: 'Colours',
  themes: { system: 'Follow Windows', paper: 'Paper (light)', night: 'Night (dark)' },
  lang: 'Language',
  sectionDesktop: 'Desktop',
  hideFullscreen: 'Hide while an app is fullscreen',
  hideFullscreenHint:
    'Films, games, slideshows, screen sharing: the frog ducks out and comes back afterwards.',
  hotkey: 'Show/hide shortcut',
  hotkeyNone: 'None',
  hotkeyChange: 'Change',
  hotkeyClear: 'Clear',
  hotkeyListening: 'Press the keys… (Esc to cancel)',
  hotkeyNeedsModifier: 'Needs at least one of Ctrl, Alt or Shift with it.',
  hotkeyTaken: 'Could not register that shortcut — another app may be using it.',
  autostart: 'Start with Windows',
  autostartHint: 'The frog is there as soon as you sign in.',
  footer: 'Drag the frog to throw it. Click it to poke it. Right-click it to open this window.',
  quit: 'Quit Nibbit Pet',
}

/** The shape of one language, with every literal widened to `string`. */
type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> }
export type Strings = Widen<typeof en>
