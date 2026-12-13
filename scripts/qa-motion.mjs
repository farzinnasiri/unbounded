import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium, webkit } from 'playwright-core'
import { trajectories } from './trajectories.ts'

const seconds = Number(process.env.QA_SECONDS ?? 120)
assert.ok(Number.isInteger(seconds) && seconds > 0 && seconds <= 3600)
const expected = trajectories(seconds)
if (process.argv.includes('--reference')) {
  for (const name of Object.keys(expected)) console.log(name, expected[name].join(','))
} else {
  const { outputFiles } = await build({
    entryPoints: ['scripts/trajectories.ts'],
    globalName: 'Motion',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    minify: true,
    write: false,
  })
  const safari = process.env.QA_BROWSER === 'webkit'
  const browser = safari
    ? await webkit.launch()
    : await chromium.launch({
        ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
      })
  try {
    const page = await browser.newPage()
    await page.addScriptTag({ content: outputFiles[0].text })
    const actual = await page.evaluate((n) => globalThis.Motion.trajectories(n), seconds)
    for (const [name, trace] of Object.entries(expected)) {
      for (let i = 0; i < seconds; i++)
        assert.equal(actual[name][i], trace[i], name + ' diverged in second ' + (i + 1))
    }
    console.log(
      safari ? 'WebKit' : 'Chrome',
      browser.version(),
      'matched Node',
      process.version,
      'across',
      Object.keys(expected).length,
      'rides of',
      seconds,
      'seconds each',
    )
  } finally {
    await browser.close()
  }
}
