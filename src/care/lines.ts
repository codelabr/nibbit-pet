/// <reference types="vite/client" />
/**
 * The frog's lines, one file per language (`lines/<tag>.json`, written from
 * docs/translations.html by docs/tools/lines.mjs — edit the page, not these).
 *
 * Loaded on demand, so a reader downloads only their own language; a key
 * missing from a translation falls back to English rather than to nothing.
 */
import type { Table } from './text.ts'

const files = import.meta.glob<Table>('./lines/*.json', { import: 'default' })

const cache = new Map<string, Promise<Table>>()

function load(tag: string): Promise<Table> {
  const known = cache.get(tag)
  if (known) return known
  const file = files[`./lines/${tag}.json`]
  const found: Promise<Table> = file ? file() : Promise.resolve({})
  cache.set(tag, found)
  return found
}

export async function linesFor(tag: string): Promise<Table> {
  const [own, en] = await Promise.all([load(tag), load('en')])
  return { ...en, ...own }
}
