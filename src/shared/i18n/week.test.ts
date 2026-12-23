import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { format } from '../../care/text.ts'

// The settings window sets the number in "this week" large and the words
// round it small, by finding the number inside the sentence. A plural form
// that writes the count out in words ("one break") loses the figure, so every
// form in every language has to carry `#` or `{n}`.
test('every count in "this week" shows its number', async () => {
  const files = readdirSync(new URL('.', import.meta.url)).filter(
    (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'index.ts',
  )
  assert.equal(files.length, 20)
  for (const file of files) {
    const mod = await import(new URL(file, import.meta.url).href)
    const [lang, s] = Object.entries(mod)[0] as [string, { care: Record<string, string> }]
    const tag = lang.replace('zhHans', 'zh-Hans').replace('zhHant', 'zh-Hant')
    for (const key of ['breaks', 'unprompted', 'nudges']) {
      for (let n = 0; n <= 112; n++) {
        const said = format(s.care[key], { n }, tag)
        const shown = new Intl.NumberFormat(tag).format(n)
        assert.ok(said.includes(shown), `${file} ${key} n=${n}: ${said}`)
      }
    }
  }
})
