// node scripts/latest.mjs <version> <out.json> <platform>=<url>,<sig file> ...
//
// Writes the file the app reads to learn about a new build (architecture,
// "Cập nhật"): the tauri-plugin-updater format, one entry per platform. The
// release workflow attaches it to the draft release; publishing the release
// and then committing it as updates/latest.json is what makes copies of the
// app take the new build. Committing it is the only step that reaches users,
// and reverting that commit is how a release is pulled back.
//
//   node scripts/latest.mjs 0.2.0 latest.json \
//     windows-x86_64=https://github.com/…/NibbitPet-0.2.0-windows-x64.exe,NibbitPet-0.2.0-windows-x64.exe.sig
import { readFileSync, writeFileSync } from 'node:fs'

const [version, out, ...entries] = process.argv.slice(2)
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !out || entries.length === 0) {
  console.error('usage: node scripts/latest.mjs <x.y.z> <out.json> <platform>=<url>,<sig file> ...')
  process.exit(2)
}

const platforms = {}
for (const entry of entries) {
  const eq = entry.indexOf('=')
  const comma = entry.lastIndexOf(',')
  if (eq < 1 || comma < eq) {
    console.error(`not <platform>=<url>,<sig file>: ${entry}`)
    process.exit(2)
  }
  const platform = entry.slice(0, eq)
  const url = entry.slice(eq + 1, comma)
  const signature = readFileSync(entry.slice(comma + 1), 'utf8').trim()
  if (!url.startsWith('https://')) {
    // A release build refuses anything else, and would say nothing about it.
    console.error(`the download address must be https: ${url}`)
    process.exit(2)
  }
  if (!signature) {
    console.error(`empty signature for ${platform}`)
    process.exit(2)
  }
  platforms[platform] = { url, signature }
}

const latest = {
  version,
  pub_date: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  notes: `Nibbit Pet ${version}`,
  platforms,
}
writeFileSync(out, JSON.stringify(latest, null, 2) + '\n')
console.log(`wrote ${out}: ${Object.keys(platforms).join(', ')}`)
