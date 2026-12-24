import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const page = read('../public/licenses.html')
const listed = [...page.matchAll(/<li data-name="([^"]+)" data-version="([^"]*)"/g)].map(([, name, version]) => ({ name, version }))
const AGAIN = 'public/licenses.html is out of date: npm run licenses'

test('every library on the licences page is the one the app is built with', () => {
  const locked = new Set([...read('../src-tauri/Cargo.lock').matchAll(/name = "(.+)"\nversion = "(.+)"/g)].map(([, n, v]) => `${n} ${v}`))
  const npm = JSON.parse(read('../package-lock.json')).packages as Record<string, { version: string }>
  for (const [path, p] of Object.entries(npm)) locked.add(`${path.replace(/^.*node_modules\//, '')} ${p.version}`)
  assert.ok(listed.length > 200, AGAIN)
  for (const { name, version } of listed) if (version) assert.ok(locked.has(`${name} ${version}`), `${name} ${version}: ${AGAIN}`)
})

test('everything the app asks for by name is on the licences page', () => {
  const names = new Set(listed.map((l) => l.name))
  const toml = read('../src-tauri/Cargo.toml')
  const wanted = Object.keys(JSON.parse(read('../package.json')).dependencies)
  for (const [, body] of toml.matchAll(/^\[(?:target\..+\.)?dependencies\]\n((?:(?!\[).*\n?)*)/gm))
    for (const [, name] of body.matchAll(/^([\w-]+)\s*=/gm)) wanted.push(name)
  assert.ok(wanted.length > 8)
  for (const name of wanted) assert.ok(names.has(name), `${name}: ${AGAIN}`)
})

test('the page asks for nothing from the network', () => {
  assert.doesNotMatch(page, /<(?:script|img|link|iframe|a)\s[^>]*(?:src|href)=/i)
})
