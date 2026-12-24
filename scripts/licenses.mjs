// The page of other people's licences (`public/licenses.html`), which the App
// tab opens. Their licences ask for it wherever the app goes, so it is inside
// the app and not only on GitHub.
//
//   npm run licenses
//
// Run it after any dependency has changed; `src/licenses.test.ts` says when
// that was forgotten. It lists what is linked into the Windows and the Mac
// builds: not the build tools, and not procedural macros, which stay behind in
// the compiler.

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').trim()
const kept = (name) => read(join(root, 'scripts/licenses', name))

const TARGETS = ['x86_64-pc-windows-msvc', 'aarch64-apple-darwin', 'x86_64-apple-darwin']

/** Published without the text: kept in `scripts/licenses`, from each one's own repository. */
const MISSING = [
  [/^webview2-com(-sys)?$/, () => [kept('webview2-rs.txt')]],
  [/^(objc2|block2|dispatch2)(-|$)/, () => [kept('objc2.txt')]],
  [/^alloc-stdlib$/, () => [kept('alloc-stdlib.txt')]],
  // The Mozilla licence has nobody's name in it: its neighbour's copy will do.
  [/^selectors$/, (all) => all.find((p) => p.name === 'cssparser').texts],
]

const isLicence = (file) => /^(un)?licen[sc]e|^copying|^copyright|^notice/i.test(file)

function textsIn(folder) {
  return readdirSync(folder)
    .filter((f) => isLicence(f) && statSync(join(folder, f)).isFile())
    .sort()
    .map((f) => read(join(folder, f)))
    .filter(Boolean)
}

/** Every crate linked into one target's build, by package id. */
function crates(target) {
  const meta = JSON.parse(
    execFileSync(
      'cargo',
      ['metadata', '--locked', '--format-version', '1', '--filter-platform', target],
      { cwd: join(root, 'src-tauri'), encoding: 'utf8', maxBuffer: 1 << 28 },
    ),
  )
  const packages = new Map(meta.packages.map((p) => [p.id, p]))
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]))
  const found = new Map()
  const todo = [meta.resolve.root]
  while (todo.length) {
    const id = todo.pop()
    const p = packages.get(id)
    if (found.has(id) || p.targets.some((t) => t.kind.includes('proc-macro'))) continue
    found.set(id, p)
    for (const d of nodes.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) todo.push(d.pkg)
  }
  found.delete(meta.resolve.root)
  return found
}

const all = []
const seen = new Set()
for (const target of TARGETS)
  for (const [id, p] of crates(target)) {
    if (seen.has(id)) continue
    seen.add(id)
    all.push({
      name: p.name,
      version: p.version,
      license: p.license ?? 'see below',
      url: p.repository ?? `https://crates.io/crates/${p.name}`,
      texts: textsIn(dirname(p.manifest_path)),
    })
  }

const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages
for (const [path, p] of Object.entries(lock)) {
  if (!path || p.dev || p.optional) continue
  const folder = join(root, path)
  const about = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const url = typeof about.repository === 'string' ? about.repository : about.repository?.url
  all.push({
    name: about.name,
    version: about.version,
    license: about.license,
    url: (url ?? `https://www.npmjs.com/package/${about.name}`).replace(/^git\+/, '').replace(/\.git$/, ''),
    texts: textsIn(folder),
  })
}

for (const p of all) {
  if (p.texts.length) continue
  const from = MISSING.find(([name]) => name.test(p.name))
  if (!from) throw new Error(`${p.name} ${p.version} (${p.license}) came without its licence: add it to MISSING`)
  p.texts = from[1](all)
}

// Two that no package manager lists.
all.push({
  name: 'Microsoft Edge WebView2 SDK',
  version: '',
  license: 'BSD-3-Clause',
  url: 'https://www.nuget.org/packages/Microsoft.Web.WebView2',
  texts: [kept('webview2-sdk.txt')],
})
const rust = join(execFileSync('rustc', ['--print', 'sysroot'], { encoding: 'utf8' }).trim(), 'share/doc/rust/licenses')
if (!existsSync(join(rust, 'MIT.txt'))) throw new Error(`no licences in ${rust}: rustup component add rust-docs`)
all.push({
  name: 'The Rust standard library',
  version: '',
  license: 'MIT OR Apache-2.0',
  url: 'https://github.com/rust-lang/rust',
  texts: [read(join(rust, 'MIT.txt')), read(join(rust, 'Apache-2.0.txt'))],
})

all.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'en') || a.version.localeCompare(b.version, 'en'))

// ── One of each text ────────────────────────────────────────────────────────

const flat = (text) => text.replace(/\s+/g, ' ').trim()
const TERMS_END = 'END OF TERMS AND CONDITIONS'
const apache = read(join(root, 'LICENSE')).split(TERMS_END)[0] + TERMS_END
const apacheFlat = flat(apache)

const groups = new Map()
for (const p of all)
  for (const text of p.texts) {
    let key = flat(text)
    let shown = text
    let after = ''
    // Two hundred copies of the Apache licence differ only in what follows it.
    if (key.startsWith(apacheFlat)) {
      after = text.slice(text.indexOf(TERMS_END) + TERMS_END.length)
      after = after.split('\n').map((l) => l.trim()).filter((l) => /^copyright/i.test(l) && !/[[{]/.test(l)).join('; ')
      key = apacheFlat
      shown = apache
    }
    const g = groups.get(key) ?? { text: shown, by: new Map() }
    g.by.set(`${p.name} ${p.version}`.trim(), after)
    groups.set(key, g)
  }
const texts = [...groups.values()].sort((a, b) => b.by.size - a.by.size)

// ── The page ────────────────────────────────────────────────────────────────

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<!-- Made by scripts/licenses.mjs: npm run licenses. Not by hand. -->
<title>Nibbit Pet: open source licences</title>
<script>document.documentElement.dataset.theme = location.search === '?dark' ? 'dark' : 'light'</script>
<style>
  :root { --paper: #f4f2ec; --ink: #1c1b18; --soft: #5d584f; --line: #d5d0c4; color-scheme: light }
  [data-theme='dark'] { --paper: #1b1b1e; --ink: #ece9e1; --soft: #a8a399; --line: #3b3a3d; color-scheme: dark }
  body { margin: 0; padding: 28px 32px 48px; background: var(--paper); color: var(--ink);
    font: 14px/1.55 'Segoe UI', -apple-system, system-ui, sans-serif }
  h1 { font-size: 22px; margin: 0 0 8px }
  h2 { font-size: 16px; margin: 36px 0 10px }
  p { margin: 0 0 8px; max-width: 70ch }
  ul { margin: 0; padding: 0; list-style: none }
  li { padding: 6px 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere }
  .soft, .by { color: var(--soft) }
  .url { display: block; color: var(--soft); font-size: 12px }
  section { border-top: 1px solid var(--line); padding-top: 14px; margin-top: 22px }
  .by { overflow-wrap: anywhere }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.5 Consolas, ui-monospace, Menlo, monospace; margin: 10px 0 0 }
</style>
</head>
<body>
<h1>Open source licences</h1>
<p>Nibbit Pet is built with the work of many other people. Thank you, all of you.</p>
<p class="soft">First everything that is inside the app, then the full text of each licence. The source of each one is at the address under its name.</p>
<h2>What is inside</h2>
<ul>
${all
  .map((p) => `<li data-name="${esc(p.name)}" data-version="${esc(p.version)}">${esc(p.name)} ${esc(p.version)} <span class="soft">· ${esc(p.license)}</span><span class="url">${esc(p.url)}</span></li>`)
  .join('\n')}
</ul>
<h2>The licences</h2>
${texts
  .map(
    (g) => `<section>
<p class="by">${[...g.by].map(([name, after]) => esc(after ? `${name} (${after})` : name)).join(', ')}</p>
<pre>${esc(g.text)}</pre>
</section>`,
  )
  .join('\n')}
</body>
</html>
`
writeFileSync(join(root, 'public/licenses.html'), page)
console.log(`${all.length} libraries, ${texts.length} texts, ${Math.round(page.length / 1024)} KB`)
