import './settings.css'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import type { PetSize } from './pet/geometry'
import { HABITS, type Habit } from './pet/settings'
import { isRtl, LANGS, langOf, stringsFor, type Lang, type Strings } from './shared/i18n'
import { getVersion } from '@tauri-apps/api/app'
import { getPrefs, onPrefs, onSystemTheme, resolveTheme, setPrefs, type Prefs } from './shared/prefs'
import { morph } from './shared/morph'
import { linesFor } from './care/lines'
import { format } from './care/text'

/**
 * The settings window: a form over the preferences the Rust side keeps.
 *
 * Every control writes straight through (`set_settings`) and the form is then
 * redrawn from the `settings` event that comes back, so what is on screen is
 * always what is stored — including changes made from the tray or with the
 * shortcut while this window is open.
 *
 * It is drawn the way the frog is drawn: a heavy ink outline round flat fills,
 * the fills taken from the frog's skin and the leaf it lives on. The window has
 * no Windows title bar (see `open_settings` in lib.rs); the bar at the top is
 * this page's own, and it is the drag region.
 *
 * The whole form is written out again on every change, which keeps it honest,
 * and `morph` puts in only what is different, so a control somebody is pressing
 * is still the same control when they let go.
 *
 * Five tabs, each short enough to be seen whole. It was one long page, and
 * finding a switch meant scrolling past all the others.
 */

const bar = document.getElementById('bar')!
const tabs = document.getElementById('tabs')!
const app = document.getElementById('app')!
const scroller = document.getElementById('scroller')!
const win = getCurrentWindow()

let prefs: Prefs | null = null
/** Waiting for a key combination to be pressed for the shortcut. */
let listening = false
let hotkeyError = ''
/** The language list is open, and which entry the keyboard is on. */
let langOpen = false
let langActive = 0

const TABS = ['care', 'frog', 'sound', 'look', 'app'] as const
type Tab = (typeof TABS)[number]
/** The tab last looked at, in this page's own storage: a place, not a setting. */
const TAB_KEY = 'nib-set-tab'
let tab: Tab = 'care'
try {
  const was = localStorage.getItem(TAB_KEY) as Tab | null
  if (was && TABS.includes(was)) tab = was
} catch {
  // Private storage: it opens on the first one.
}

/** This week's breaks, unprompted breaks and reminders, from `care_week`. */
interface Week {
  breaks: number
  unprompted: number
  nudges: number
}
let week: Week | null = null
let version = ''
/** The care lines in the page's language: the version line lives there. */
let lines: Record<string, string[]> = {}

/** Rust's `care::Lunar`: whether the lunar new year is kept, and why. */
interface Lunar {
  on: boolean
  by: 'region' | 'language' | 'setting'
  code?: string
  region: string | null
}
let lunar: Lunar | null = null

async function refreshLunar() {
  try {
    lunar = await invoke<Lunar>('care_lunar')
    render()
  } catch {
    // Not fatal: the row says what the setting is for instead.
  }
}

/** A region or language code as the reader would say it. */
function named(type: 'region' | 'language', code: string, lang: string): string {
  try {
    return new Intl.DisplayNames([lang], { type }).of(code) ?? code
  } catch {
    return code
  }
}

/** Under "Lunar New Year": on Auto, what decided it; otherwise what it is. */
function tetHint(prefs: Prefs): string {
  const about = lines['settings.tet.about']?.[0] ?? ''
  if (!lunar || prefs.lunarNewYear !== 'auto') return about
  const say = (key: string, i: number, params: Record<string, string>) => {
    const raw = lines[key]?.[i]
    return raw ? format(raw, params, prefs.lang) : about
  }
  if (lunar.by === 'region' && lunar.code)
    return say('settings.tet.byRegion', 0, { region: named('region', lunar.code, prefs.lang) })
  if (lunar.by === 'language' && lunar.code)
    return say('settings.tet.byLanguage', 0, { language: named('language', lunar.code, prefs.lang) })
  if (!lunar.on && lunar.region)
    return say('settings.tet.byRegion', 1, { region: named('region', lunar.region, prefs.lang) })
  return about
}

function tetRow(prefs: Prefs): string {
  const label = lines['settings.tet']?.[0] ?? 'Lunar New Year'
  const modes = lines['settings.tet.modes']?.[0]?.split(' · ') ?? []
  const [auto, on, off] = modes.length === 3 ? modes : ['Auto', 'On', 'Off']
  return `<div class="row stacked" data-k="lunarNewYear">
      <span class="text"><span class="label">${esc(label)}</span><span class="hint">${esc(tetHint(prefs))}</span></span>
      ${steps(
        'lunarNewYear',
        prefs.lunarNewYear,
        [
          ['auto', auto],
          ['on', on],
          ['off', off],
        ],
        label,
      )}
    </div>`
}
/** The Store build: the Store updates it, so there is no switch for it. */
let packaged = true
/** macOS, run from the dmg: the Applications folder's name, to say "move it there". */
let moveTo: string | null = null

// ── Drawings ────────────────────────────────────────────────────────────────

/**
 * The mark, as `Frog.tsx` draws it. `filled` paints it the way the desktop frog
 * looks — skin body, white eyes — instead of the web app's outline wash.
 */
const frog = (cls = '', attrs = '') => `
<svg class="frog ${cls}" ${attrs} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path class="frog-body" fill-opacity="0.07" d="M5.2 8.6C4.2 10.6 3.6 12.5 3.5 14.4c-1.2 1.1-1.7 2.9-1.3 4.3.4 1.3 2.1 1.9 3.5 1.5.8-.3 1.3-.7 1.4-1.3.1 1.1 1 1.7 2.1 1.7s2-.5 2.2-1.2c.2-.4 1-.4 1.2 0 .2.7 1.1 1.2 2.2 1.2s2-.6 2.1-1.7c.1.6.6 1 1.4 1.3 1.4.4 3.1-.2 3.5-1.5.4-1.4-.1-3.2-1.3-4.3-.1-1.9-.7-3.8-1.7-5.8C17.2 8 14.6 7.9 12 7.9S6.8 8 5.2 8.6Z"/>
  <path class="frog-leg" fill-opacity="0.1" stroke="none" d="M3.5 14.4C2.3 15.5 1.8 17.3 2.2 18.7c.4 1.3 2.1 1.9 3.5 1.5.8-.3 1.3-.7 1.4-1.3 0-2-1.1-3.5-2.9-3.9-.3-.2-.5-.4-.7-.6Z"/>
  <path class="frog-leg" fill-opacity="0.1" stroke="none" d="M20.5 14.4c1.2 1.1 1.7 2.9 1.3 4.3-.4 1.3-2.1 1.9-3.5 1.5-.8-.3-1.3-.7-1.4-1.3 0-2 1.1-3.5 2.9-3.9.3-.2.5-.4.7-.6Z"/>
  <path fill="none" d="M4.2 15c1.8.4 2.9 1.9 2.9 3.9"/>
  <path fill="none" d="M19.8 15c-1.8.4-2.9 1.9-2.9 3.9"/>
  <g class="frog-spots" fill-opacity="0.3" stroke="none"><circle cx="6.4" cy="12.6" r="0.6"/><circle cx="17.6" cy="12.9" r="0.6"/></g>
  <g class="frog-eyes" fill="none"><circle cx="8.3" cy="6.2" r="3.2"/><circle cx="15.7" cy="6.2" r="3.2"/></g>
  <g class="frog-pupils" stroke="none"><circle cx="8.3" cy="6.5" r="1.3"/><circle cx="15.7" cy="6.5" r="1.3"/></g>
  <path class="frog-mouth" fill="none" d="M8.2 11.6c1.6 2.2 6 2.2 7.6 0"/>
</svg>`

/**
 * The frog on its leaf, for the top of the page. The leaf is the desktop pad
 * seen from the side: an ellipse with its wedge cut out and veins running from
 * the stem, on two rings of water.
 */
const POND = `
<svg class="pond" viewBox="0 0 132 92" aria-hidden="true">
  <ellipse class="ripple" cx="66" cy="70" rx="62" ry="17"/>
  <ellipse class="ripple" cx="66" cy="70" rx="52" ry="13"/>
  <path class="leaf" d="M66 68 L111.6 66.1 A46 14 0 1 1 107.7 62.1 Z"/>
  <g class="vein">
    <path d="M66 68 L28 72"/><path d="M66 68 L44 59"/><path d="M66 68 L82 56"/>
    <path d="M66 68 L60 81"/><path d="M66 68 L96 79"/>
  </g>
  ${frog('filled', 'x="38" y="14" width="56" height="56"')}
</svg>`

/** Lucide-weight icons, 24 grid, all `currentColor`. */
const ICON = {
  speaker:
    '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.4 5.6a9 9 0 0 1 0 12.8"/>',
  fly: '<ellipse cx="12" cy="14" rx="3" ry="4.5"/><path d="M12 9.5c-2-4-7-5-8-2s3 4.5 8 4.5c5 0 9-1.5 8-4.5s-6-2-8 2"/><path d="M10 4.5 12 7l2-2.5"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4.1-4-7.6-9-7.6Z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="14.5" cy="7" r="1.2"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11h14V9"/><path d="M10 20v-6h4v6"/>',
  laugh: '<circle cx="12" cy="12" r="9"/><path d="M7.5 13.5a4.5 4.5 0 0 0 9 0Z"/><path d="M8.5 9h.01M15.5 9h.01"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  minimize: '<path d="M6 12h12"/>',
  close: '<path d="M7 7l10 10M17 7 7 17"/>',
  power: '<path d="M12 3v8"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/>',
  /** A figure stretching, arms up: what the reminder asks for. */
  stretch:
    '<circle cx="12" cy="4.5" r="2"/><path d="M5 6.5 9.5 10h5L19 6.5"/><path d="M12 10v5"/><path d="m8.5 21 3.5-6 3.5 6"/>',
  page: '<path d="M6 3h8l4 4v14H6Z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01"/>',
}

const icon = (name: keyof typeof ICON, cls = 'icon') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`

const esc = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

// ── Components ──────────────────────────────────────────────────────────────

/**
 * An on/off switch, and its knob is the frog's eye: half shut while off, the
 * way the frog dozes, wide open when on. A real checkbox underneath, so it is
 * a switch to a screen reader and to the space bar as well as to a mouse.
 */
function toggle(name: keyof Prefs, label: string, hint: string, on: boolean) {
  return `
    <label class="row" data-k="${name}">
      <span class="text">
        <span class="label">${esc(label)}</span>
        <span class="hint">${esc(hint)}</span>
      </span>
      <input class="sr" type="checkbox" role="switch" data-pref="${name}" data-focus="${name}"
        ${on ? 'checked' : ''} />
      <span class="switch" aria-hidden="true"><span class="eye"><span class="pupil"></span><span class="lid"></span></span></span>
    </label>`
}

/**
 * A row of steps for a small closed choice — the web app's `HabitPicker`. A
 * radio group to the keyboard: one tab stop, arrows move the choice.
 */
function steps<T extends string>(
  name: keyof Prefs,
  value: T,
  options: [T, string, string?][],
  label: string,
) {
  return `
    <div class="seg" role="radiogroup" aria-label="${esc(label)}">
      ${options
        .map(([key, text, art]) => {
          const on = key === value
          return `<button type="button" role="radio" class="seg-opt ${on ? 'on' : ''}"
            aria-checked="${on}" tabindex="${on ? 0 : -1}" data-pref="${name}" data-value="${key}"
            data-focus="${name}:${key}">${art ?? ''}<span>${esc(text)}</span></button>`
        })
        .join('')}
    </div>`
}

/** "This week": three plain counts, never compared with last week (UX 12). */
function weekRow(t: Strings, lang: Lang) {
  const w = week ?? { breaks: 0, unprompted: 0, nudges: 0 }
  const figure = (text: string, n: number) => {
    const said = format(text, { n }, lang)
    const shown = new Intl.NumberFormat(lang).format(n)
    // The number set large, the words after it small, whatever order the
    // language puts them in: split the sentence round the number.
    const at = said.indexOf(shown)
    if (at < 0) return `<li><span class="fig-words">${esc(said)}</span></li>`
    return `<li>${esc(said.slice(0, at))}<span class="fig">${esc(shown)}</span>${esc(said.slice(at + shown.length))}</li>`
  }
  return `
    <div class="row stacked week">
      <span class="text"><span class="label">${esc(t.care.week)}</span></span>
      <ul class="figures" aria-live="polite">
        ${figure(t.care.breaks, w.breaks)}
        ${figure(t.care.unprompted, w.unprompted)}
        ${figure(t.care.nudges, w.nudges)}
      </ul>
      <p class="privacy">${esc(t.care.privacy)}</p>
    </div>`
}

function button(action: string, text: string, art: string, cls = '') {
  return `<button type="button" class="btn ${cls}" data-action="${action}" data-focus="act:${action}">
    ${art}<span>${esc(text)}</span></button>`
}

/** The shortcut as keycaps, one per key, the way it is pressed. */
function keycaps(t: Strings, prefs: Prefs) {
  if (listening) return `<span class="keys listening" aria-live="polite">${esc(t.hotkeyListening)}</span>`
  if (!prefs.hotkey) return `<span class="keys none">${esc(t.hotkeyNone)}</span>`
  const parts = prefs.hotkey.split('+')
  return `<span class="keys" dir="ltr">${parts
    .map((k) => `<kbd>${esc(k)}</kbd>`)
    .join('<span class="plus">+</span>')}</span>`
}

/**
 * The language picker: a button that opens a list of all twenty, each named
 * in itself. A listbox to the keyboard — arrows, Home/End, a letter jumps to
 * the next language starting with it, Enter picks, Escape closes.
 */
function langPicker(t: Strings, current: Lang) {
  const here = langOf(current)
  return `
    <div class="picker">
      <button type="button" class="picker-btn" id="lang-btn" data-focus="lang"
        aria-haspopup="listbox" aria-expanded="${langOpen}" aria-controls="lang-list"
        aria-label="${esc(t.lang)}: ${esc(here.name)}">
        ${icon('globe')}
        <span class="picker-name" lang="${here.tag}">${esc(here.name)}</span>
        ${icon('chevron', 'icon chev')}
      </button>
      ${
        langOpen
          ? `<ul class="picker-list" id="lang-list" role="listbox" tabindex="-1"
              aria-label="${esc(t.lang)}" aria-activedescendant="lang-${LANGS[langActive].tag}">
              ${LANGS.map(
                (l, i) => `
                <li role="option" id="lang-${l.tag}" data-lang="${l.tag}"
                  aria-selected="${l.tag === current}"
                  class="${i === langActive ? 'active' : ''} ${l.tag === current ? 'chosen' : ''}">
                  <span class="nm" lang="${l.tag}" ${'rtl' in l ? 'dir="rtl"' : ''}>${esc(l.name)}</span>
                  <span class="en" lang="en">${esc(l.english)}</span>
                  ${l.tag === current ? icon('check', 'icon tick') : ''}
                </li>`,
              ).join('')}
            </ul>`
          : ''
      }
    </div>`
}

/** A card. Without a title when it is the only one: the tab has said it. */
function card(body: string, art = '', title = '') {
  return `
    <section class="card" ${title ? `data-k="${esc(title)}"` : ''}>
      ${title ? `<h2><span class="badge">${art}</span>${esc(title)}</h2>` : ''}
      ${body}
    </section>`
}

// ── Page ────────────────────────────────────────────────────────────────────

function renderBar(t: Strings) {
  morph(bar, `
    <div class="brand" data-tauri-drag-region>
      ${frog('filled mark')}
      <span class="brand-name">Nibbit Pet</span>
      <span class="brand-sub">${esc(t.title)}</span>
    </div>
    <div class="caption">
      <button type="button" class="cap" data-action="minimize" aria-label="${esc(t.window.minimize)}"
        title="${esc(t.window.minimize)}">${icon('minimize')}</button>
      <button type="button" class="cap close" data-action="close" aria-label="${esc(t.window.close)}"
        title="${esc(t.window.close)}">${icon('close')}</button>
    </div>`)
}

function renderTabs(t: Strings) {
  const about: Record<Tab, [string, string]> = {
    care: [icon('stretch'), t.care.section],
    frog: [frog('filled tab-frog'), t.sectionPet],
    sound: [icon('speaker'), t.sectionSound],
    look: [icon('palette'), t.sectionLook],
    app: [icon('info'), t.app.section],
  }
  tabs.setAttribute('aria-label', t.title)
  morph(tabs, TABS.map((k) => {
    const [art, name] = about[k]
    const on = k === tab
    return `<button type="button" role="tab" id="tab-${k}" class="tab ${on ? 'on' : ''}" data-k="${k}" data-tab="${k}"
      aria-selected="${on}" aria-controls="app" tabindex="${on ? 0 : -1}">${art}<span>${esc(name)}</span></button>`
  }).join(''))
  app.setAttribute('aria-labelledby', `tab-${tab}`)
}

function openTab(next: Tab) {
  if (next === tab) return
  tab = next
  langOpen = false
  listening = false
  hotkeyError = ''
  try {
    localStorage.setItem(TAB_KEY, tab)
  } catch {
    // Only remembered while the window is open, then.
  }
  render()
  scroller.scrollTop = 0
}

function render() {
  if (!prefs) return
  const t = stringsFor(prefs.lang)
  const root = document.documentElement
  root.lang = prefs.lang
  root.dir = isRtl(prefs.lang) ? 'rtl' : 'ltr'
  root.dataset.theme = resolveTheme(prefs.theme)
  void win.setTitle(`Nibbit Pet — ${t.title}`).catch(() => {})
  renderBar(t)
  renderTabs(t)

  const focused = (document.activeElement as HTMLElement | null)?.dataset?.focus
  const habits = HABITS.map((h) => [h, t.habits[h]] as [Habit, string])
  const sizes = (
    [
      ['small', 'tiny'],
      ['normal', 'mid'],
      ['large', 'big'],
    ] as [PetSize, string][]
  ).map(([s, cls]) => [s, t.sizes[s], frog(`filled step-frog ${cls}`)] as [PetSize, string, string])

  const pages: Record<Tab, () => string> = {
    care: () => `
      ${card(`
      ${toggle('careMove', t.care.move, t.care.moveHint, prefs!.careMove)}
      ${
        prefs!.careMove
          ? `<div class="row stacked" data-k="careLevel">
              <span class="text"><span class="label">${esc(t.care.level)}</span><span class="hint">${esc(t.care.levelHint)}</span></span>
              ${steps(
                'careLevel',
                prefs!.careLevel,
                [
                  ['light', t.care.levels.light],
                  ['medium', t.care.levels.medium],
                  ['diligent', t.care.levels.diligent],
                ],
                t.care.level,
              )}
            </div>`
          : ''
      }
      ${toggle('hopInvite', t.care.hop, t.care.hopHint, prefs!.hopInvite)}`)}
      ${card(weekRow(t, prefs!.lang))}`,

    frog: () => card(`
      ${toggle('shown', t.show, t.showHint, prefs!.shown)}
      <div class="row">
        <span class="text"><span class="label">${esc(t.size)}</span></span>
        ${steps('size', prefs!.size, sizes, t.size)}
      </div>
      ${toggle('pond', t.pond, t.pondHint, prefs!.pond)}
      ${prefs!.pond ? tetRow(prefs!) : ''}
      ${toggle('blocks', t.blocks, t.blocksHint, prefs!.blocks)}
      <div class="row actions">${button('home', t.home, icon('home'))}</div>`),

    sound: () => `
      ${card(`
      ${toggle('sound', t.sound, t.soundHint, prefs!.sound)}
      ${
        prefs!.sound
          ? `<div class="row actions">
              ${button('croak', t.tryCroak, icon('speaker'))}
              ${button('laugh', t.tryLaugh, icon('laugh'))}
            </div>`
          : ''
      }`, icon('speaker'), t.sectionSound)}
      ${card(`
      <div class="row stacked" data-k="fart">
        <span class="text"><span class="label">${esc(t.fart)}</span><span class="hint">${esc(t.fartHint)}</span></span>
        ${steps('fart', prefs!.fart, habits, t.fart)}
      </div>
      <div class="row stacked" data-k="fly">
        <span class="text"><span class="label">${esc(t.fly)}</span><span class="hint">${esc(t.flyHint)}</span></span>
        ${steps('fly', prefs!.fly, habits, t.fly)}
      </div>`, icon('fly'), t.sectionHabits)}`,

    look: () => `
      ${card(`
      <div class="row stacked">
        <span class="text"><span class="label">${esc(t.theme)}</span></span>
        ${steps(
          'theme',
          prefs!.theme,
          [
            ['system', t.themes.system],
            ['paper', t.themes.paper],
            ['night', t.themes.night],
          ],
          t.theme,
        )}
      </div>
      <div class="row">
        <span class="text"><span class="label">${esc(t.lang)}</span></span>
        ${langPicker(t, prefs!.lang)}
      </div>`, icon('palette'), t.sectionLook)}
      ${card(`
      ${toggle('hideFullscreen', t.hideFullscreen, t.hideFullscreenHint, prefs!.hideFullscreen)}
      <div class="row stacked">
        <span class="text"><span class="label">${esc(t.hotkey)}</span></span>
        <div class="hotkey">
          ${keycaps(t, prefs!)}
          ${button('hotkey', t.hotkeyChange, '', 'small')}
          ${prefs!.hotkey && !listening ? button('hotkey-clear', t.hotkeyClear, '', 'small ghost') : ''}
        </div>
        ${hotkeyError ? `<span class="error" role="alert">${esc(hotkeyError)}</span>` : ''}
      </div>`, icon('monitor'), t.sectionDesktop)}`,

    app: () => `
      <div class="hero">
        ${POND}
        <div class="hero-text">
          <h1>Nibbit Pet</h1>
          <p class="lead">${esc(t.lead)}</p>
          ${
            version
              ? `<p class="hint version" dir="auto">${esc(
                  format(lines['settings.version']?.[0] ?? 'Version {version}', { version }, prefs!.lang),
                )}</p>`
              : ''
          }
        </div>
      </div>
      ${card(`
      ${toggle('autostart', t.autostart, t.autostartHint, prefs!.autostart)}
      ${
        packaged
          ? ''
          : `<label class="row" data-k="autoUpdate">
              <span class="text"><span class="label">${esc(lines['settings.update']?.[0] ?? 'Update by itself')}</span>${
                moveTo
                  ? `<span class="hint" dir="auto">${esc(
                      format(
                        lines['settings.update.move']?.[0] ?? 'Move the app to {folder} to get updates.',
                        { folder: moveTo },
                        prefs!.lang,
                      ),
                    )}</span>`
                  : ''
              }</span>
              <input class="sr" type="checkbox" role="switch" data-pref="autoUpdate" data-focus="autoUpdate"
                ${prefs!.autoUpdate ? 'checked' : ''} />
              <span class="switch" aria-hidden="true"><span class="eye"><span class="pupil"></span><span class="lid"></span></span></span>
            </label>`
      }
      <div class="row actions">${button('licenses', t.app.licences, icon('page'))}</div>`)}
      <footer class="foot">
        <div class="tip">
          ${frog('filled tip-frog')}
          <p class="bubble">${esc(t.footer)}</p>
        </div>
        ${button('quit', t.quit, icon('power'), 'danger')}
      </footer>`,
  }
  morph(app, `<div class="page" data-k="${tab}">${pages[tab]()}</div>`)

  if (focused && (document.activeElement as HTMLElement | null)?.dataset?.focus !== focused) {
    const again = app.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focused)}"]`)
    again?.focus({ preventScroll: true })
  }
  if (langOpen) placeList()
  fit()
}

/**
 * The window is as tall as the open tab and no taller. Measured here and set
 * by the app (`settings_fit`), which also shows the window the first time: a
 * hidden page is not painted and gets no resize events, so the first measure
 * is taken by the first `render`, not by the observer.
 */
let fitted = ''
function fit() {
  const page = app.querySelector('.page')
  if (!page) return
  const height = Math.ceil([bar, tabs, page].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0))
  const paper = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? []).slice(0, 3).map(Number)
  const now = `${height} ${paper}`
  if (now === fitted || paper.length < 3) return
  fitted = now
  void invoke('settings_fit', { height, paper }).catch(() => {})
}
const grown = new ResizeObserver(fit)
for (const el of [bar, tabs, app]) grown.observe(el)

/**
 * The list is `fixed`, placed against its button, so neither the card nor the
 * scroller can clip it; and it opens upwards when there is no room below,
 * which near the bottom of the window is always.
 */
function placeList() {
  const btn = document.getElementById('lang-btn')
  const list = document.getElementById('lang-list')
  if (!btn || !list) return
  const r = btn.getBoundingClientRect()
  const gap = 8
  const room = { below: window.innerHeight - r.bottom - gap - 12, above: r.top - gap - 56 }
  const up = room.below < 260 && room.above > room.below
  const height = Math.min(list.scrollHeight, Math.max(160, up ? room.above : room.below))
  list.style.maxHeight = `${height}px`
  list.style.width = `${Math.max(260, r.width)}px`
  const rtl = document.documentElement.dir === 'rtl'
  const left = rtl ? r.left : r.right - Math.max(260, r.width)
  list.style.left = `${Math.max(12, Math.min(left, window.innerWidth - 12 - Math.max(260, r.width)))}px`
  list.style.top = up ? `${r.top - gap - height}px` : `${r.bottom + gap}px`
  list.classList.toggle('up', up)
  list.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  list.focus({ preventScroll: true })
}

function openLang() {
  if (!prefs) return
  langOpen = true
  langActive = Math.max(
    0,
    LANGS.findIndex((l) => l.tag === prefs!.lang),
  )
  render()
}

function closeLang(refocus = true) {
  if (!langOpen) return
  langOpen = false
  render()
  if (refocus) document.getElementById('lang-btn')?.focus({ preventScroll: true })
}

function chooseLang(tag: string) {
  langOpen = false
  void setPrefs({ lang: tag as Lang })
  render()
  document.getElementById('lang-btn')?.focus({ preventScroll: true })
}

/** Move the keyboard's place in the open list without redrawing the page. */
function moveActive(to: number) {
  const list = document.getElementById('lang-list')
  if (!list) return
  langActive = (to + LANGS.length) % LANGS.length
  list.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === langActive))
  list.setAttribute('aria-activedescendant', `lang-${LANGS[langActive].tag}`)
  list.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
}

// ── Input ───────────────────────────────────────────────────────────────────

app.addEventListener('change', (event) => {
  const input = event.target as HTMLInputElement
  const name = input.dataset.pref as keyof Prefs | undefined
  if (!name || input.type !== 'checkbox') return
  void setPrefs({ [name]: input.checked })
})

app.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const option = target.closest<HTMLElement>('[data-lang]')
  if (option) {
    chooseLang(option.dataset.lang!)
    return
  }
  const button = target.closest('button')
  if (!button) return
  if (button.id === 'lang-btn') {
    if (langOpen) closeLang()
    else openLang()
    return
  }
  const name = button.dataset.pref as keyof Prefs | undefined
  if (name && button.dataset.value) {
    void setPrefs({ [name]: button.dataset.value })
    return
  }
  switch (button.dataset.action) {
    case 'home':
    case 'croak':
    case 'laugh':
      void invoke('preview', { kind: button.dataset.action })
      break
    case 'hotkey':
      listening = true
      hotkeyError = ''
      render()
      break
    case 'hotkey-clear':
      hotkeyError = ''
      void setPrefs({ hotkey: '' })
      break
    case 'licenses': {
      const title = `Nibbit Pet — ${stringsFor(prefs!.lang).app.licences}`
      void invoke('open_licenses', { title, dark: resolveTheme(prefs!.theme) === 'dark' })
      break
    }
    case 'quit':
      void invoke('quit')
      break
  }
})

tabs.addEventListener('click', (event) => {
  const to = (event.target as HTMLElement).closest<HTMLElement>('[data-tab]')
  if (to) openTab(to.dataset.tab as Tab)
})

bar.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (button?.dataset.action === 'minimize') void win.minimize()
  if (button?.dataset.action === 'close') void win.close()
})

// A click anywhere outside the open list closes it.
document.addEventListener('pointerdown', (event) => {
  if (!langOpen) return
  const target = event.target as HTMLElement
  if (target.closest('#lang-list') || target.closest('#lang-btn')) return
  closeLang(false)
})

scroller.addEventListener('scroll', () => langOpen && placeList(), { passive: true })
window.addEventListener('resize', () => langOpen && placeList())

/** Arrows move the choice within a row of steps, the way a radio group does. */
function onStepsKey(event: KeyboardEvent): boolean {
  const opt = (event.target as HTMLElement).closest<HTMLElement>('.seg-opt')
  if (!opt) return false
  const rtl = document.documentElement.dir === 'rtl'
  const keys: Record<string, number> = {
    ArrowRight: rtl ? -1 : 1,
    ArrowDown: 1,
    ArrowLeft: rtl ? 1 : -1,
    ArrowUp: -1,
  }
  const step = keys[event.key]
  if (!step) return false
  const all = [...opt.parentElement!.querySelectorAll<HTMLElement>('.seg-opt')]
  const next = all[(all.indexOf(opt) + step + all.length) % all.length]
  event.preventDefault()
  void setPrefs({ [next.dataset.pref!]: next.dataset.value })
  next.focus()
  return true
}

/** Arrows go from tab to tab, Home and End to the ends. */
function onTabKey(event: KeyboardEvent): boolean {
  if (!(event.target as HTMLElement).closest('[data-tab]')) return false
  const rtl = document.documentElement.dir === 'rtl'
  const i = TABS.indexOf(tab)
  const to: Record<string, number> = {
    ArrowRight: i + (rtl ? -1 : 1),
    ArrowLeft: i + (rtl ? 1 : -1),
    Home: 0,
    End: TABS.length - 1,
  }
  if (!(event.key in to)) return false
  event.preventDefault()
  openTab(TABS[(to[event.key] + TABS.length) % TABS.length])
  document.getElementById(`tab-${tab}`)?.focus()
  return true
}

function onLangKey(event: KeyboardEvent): boolean {
  const onButton = (event.target as HTMLElement).id === 'lang-btn'
  if (!langOpen) {
    if (onButton && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      openLang()
      return true
    }
    return false
  }
  switch (event.key) {
    case 'ArrowDown':
      moveActive(langActive + 1)
      break
    case 'ArrowUp':
      moveActive(langActive - 1)
      break
    case 'Home':
      moveActive(0)
      break
    case 'End':
      moveActive(LANGS.length - 1)
      break
    case 'Enter':
    case ' ':
      chooseLang(LANGS[langActive].tag)
      break
    case 'Escape':
      closeLang()
      break
    case 'Tab':
      closeLang(false)
      return false
    default: {
      // A letter jumps to the next language whose name, in itself or in
      // English, starts with it.
      if (event.key.length !== 1) return false
      const k = event.key.toLocaleLowerCase()
      for (let i = 1; i <= LANGS.length; i += 1) {
        const l = LANGS[(langActive + i) % LANGS.length]
        if (l.name.toLocaleLowerCase().startsWith(k) || l.english.toLowerCase().startsWith(k)) {
          moveActive((langActive + i) % LANGS.length)
          break
        }
      }
    }
  }
  event.preventDefault()
  return true
}

/**
 * The shortcut, as Tauri's accelerator syntax: modifiers, then one key.
 *
 * At least one modifier, because a global shortcut on a bare letter would eat
 * that letter in every other program on the machine.
 */
function accelerator(event: KeyboardEvent): string | null {
  const key = event.key
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return null
  let main: string
  if (/^[a-z0-9]$/i.test(key)) main = key.toUpperCase()
  else if (/^F\d{1,2}$/.test(key)) main = key
  else if (event.code.startsWith('Key')) main = event.code.slice(3)
  else if (event.code.startsWith('Digit')) main = event.code.slice(5)
  else if (['Space', 'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'Delete'].includes(event.code))
    main = event.code
  else return null
  const mods = [
    event.ctrlKey && 'Ctrl',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
  ].filter(Boolean)
  return mods.length ? [...mods, main].join('+') : ''
}

function onHotkeyKey(event: KeyboardEvent) {
  if (!prefs) return
  event.preventDefault()
  const t = stringsFor(prefs.lang)
  if (event.key === 'Escape') {
    listening = false
    render()
    return
  }
  const accel = accelerator(event)
  if (accel === null) return // a modifier on its own: keep waiting
  if (accel === '') {
    hotkeyError = t.hotkeyNeedsModifier
    render()
    return
  }
  listening = false
  hotkeyError = ''
  setPrefs({ hotkey: accel }).catch(() => {
    hotkeyError = t.hotkeyTaken
    render()
  })
  render()
}

document.addEventListener('keydown', (event) => {
  if (listening) {
    onHotkeyKey(event)
    return
  }
  if (onLangKey(event) || onTabKey(event)) return
  onStepsKey(event)
})

// ── Start ───────────────────────────────────────────────────────────────────

/** The week's counts, again: on opening, on coming back to the window, and
 *  once a minute while it is open, since a break can land while it is. */
async function refreshWeek() {
  try {
    week = await invoke<Week>('care_week')
    render()
  } catch {
    // Not fatal: the row shows zeros until the next try.
  }
}

/** The lines for `lang`, for the version line; once per language. */
let linesLang = ''
async function loadLines(lang: string) {
  if (lang === linesLang) return
  linesLang = lang
  lines = await linesFor(lang)
  if (prefs?.lang === lang) render()
}

async function start() {
  await onPrefs((next) => {
    prefs = next
    render()
    void loadLines(next.lang)
    void refreshLunar()
  })
  onSystemTheme(render)
  prefs = await getPrefs()
  render()
  void loadLines(prefs.lang)
  void getVersion().then((v) => {
    version = v
    render()
  })
  void invoke<{ packaged: boolean; moveTo: string | null }>('app_info').then((info) => {
    packaged = info.packaged
    moveTo = info.moveTo
    render()
  })
  void refreshWeek()
  void refreshLunar()
  window.addEventListener('focus', () => void refreshWeek())
  setInterval(() => void refreshWeek(), 60_000)
}

void start()
