import { ar } from './ar'
import { de } from './de'
import { en, type Strings } from './en'
import { es } from './es'
import { fr } from './fr'
import { hi } from './hi'
import { id } from './id'
import { it } from './it'
import { ja } from './ja'
import { ko } from './ko'
import { nl } from './nl'
import { pl } from './pl'
import { pt } from './pt'
import { ru } from './ru'
import { th } from './th'
import { tr } from './tr'
import { uk } from './uk'
import { vi } from './vi'
import { zhHans } from './zh-Hans'
import { zhHant } from './zh-Hant'

export type { Strings }

/**
 * The interface languages, in the order the picker lists them.
 *
 * The tags are BCP 47 and go straight onto `<html lang>`, which is what makes
 * the right font come up for each script (`:lang()` in settings.css) and the
 * right glyphs for Chinese and Japanese, which share code points and differ in
 * shape. `settings.rs` keeps the same list to validate what it stores: add a
 * language in both places.
 *
 * Each is named in itself, because a list of languages written in the language
 * you cannot read is a list you cannot use. The English name beside it is for
 * somebody looking for a word they know.
 */
export const LANGS = [
  { tag: 'en', name: 'English', english: 'English', strings: en },
  { tag: 'vi', name: 'Tiếng Việt', english: 'Vietnamese', strings: vi },
  { tag: 'es', name: 'Español', english: 'Spanish', strings: es },
  { tag: 'fr', name: 'Français', english: 'French', strings: fr },
  { tag: 'de', name: 'Deutsch', english: 'German', strings: de },
  { tag: 'pt', name: 'Português (Brasil)', english: 'Portuguese', strings: pt },
  { tag: 'it', name: 'Italiano', english: 'Italian', strings: it },
  { tag: 'nl', name: 'Nederlands', english: 'Dutch', strings: nl },
  { tag: 'pl', name: 'Polski', english: 'Polish', strings: pl },
  { tag: 'ru', name: 'Русский', english: 'Russian', strings: ru },
  { tag: 'uk', name: 'Українська', english: 'Ukrainian', strings: uk },
  { tag: 'tr', name: 'Türkçe', english: 'Turkish', strings: tr },
  { tag: 'ar', name: 'العربية', english: 'Arabic', strings: ar, rtl: true },
  { tag: 'hi', name: 'हिन्दी', english: 'Hindi', strings: hi },
  { tag: 'id', name: 'Bahasa Indonesia', english: 'Indonesian', strings: id },
  { tag: 'th', name: 'ไทย', english: 'Thai', strings: th },
  { tag: 'zh-Hans', name: '简体中文', english: 'Chinese (Simplified)', strings: zhHans },
  { tag: 'zh-Hant', name: '繁體中文', english: 'Chinese (Traditional)', strings: zhHant },
  { tag: 'ja', name: '日本語', english: 'Japanese', strings: ja },
  { tag: 'ko', name: '한국어', english: 'Korean', strings: ko },
] as const satisfies readonly {
  tag: string
  name: string
  english: string
  strings: Strings
  rtl?: boolean
}[]

export type Lang = (typeof LANGS)[number]['tag']

const BY_TAG = new Map<string, (typeof LANGS)[number]>(LANGS.map((l) => [l.tag, l]))

/** A language's entry; anything unknown falls back to English. */
export function langOf(tag: string) {
  return BY_TAG.get(tag) ?? LANGS[0]
}

export const stringsFor = (tag: string): Strings => langOf(tag).strings

export const isRtl = (tag: string) => 'rtl' in langOf(tag)
