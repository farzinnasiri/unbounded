import { chromium } from 'playwright-core'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

const url = process.env.QA_URL ?? 'http://localhost:8081'
const output = process.env.QA_OUT ?? 'artifacts/browser'
const mode = process.argv[2] ?? 'check'
const desktop = !!process.env.QA_DESKTOP
const viewport = desktop ? { width: 1180, height: 736 } : { width: 402, height: 874 }
const dpr = Number(process.env.QA_DPR ?? (desktop ? 1 : 2))
const seconds = Number(process.env.QA_SECONDS ?? 12)
const production = mode === 'production'
await mkdir(output, { recursive: true })
const browser = await chromium.launch({
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
  headless: !process.env.QA_HEADFUL,
  args: ['--enable-unsafe-webgpu', '--disable-background-timer-throttling'],
})
const errors = []
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: dpr,
  hasTouch: !desktop,
  isMobile: !desktop,
})
const page = await context.newPage()
const snapshot = async (name) =>
  page.screenshot({
    path: path.join(output, name + '.png'),
    scale: process.env.QA_SMALL ? 'css' : 'device',
  })
const json = async (name, data) =>
  writeFile(path.join(output, name + '.json'), JSON.stringify(data, null, 2))
const report = (message) => {
  console.error(message.slice(0, 700))
  errors.push(message)
}
page.on('pageerror', (err) => report('Exception ' + err.message))
page.on('console', (msg) => {
  if (msg.type() === 'error') report(msg.text())
  if (msg.type() === 'warning' && /GPU|WGSL|Three|shader|texture/.test(msg.text()))
    console.warn(msg.text().slice(0, 380))
})

const controls = page.getByTestId('controls')
const open = async () => {
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await Promise.race([
    controls.waitFor({ timeout: 30000 }),
    page
      .getByText('Try again', { exact: true })
      .waitFor()
      .then(() => {
        throw Error('World did not load')
      }),
  ])
  const dev = await page.evaluate(() => !!globalThis.__unbounded)
  assert.equal(dev, !production, 'Development probe exposed on the wrong build')
}
const api = (method, ...args) =>
  page.evaluate(([method, args]) => globalThis.__unbounded[method](...args), [method, args])
const choose = async (title) => {
  await page.getByLabel('Worlds', { exact: true }).click()
  await page.getByText(title, { exact: true }).last().click()
  await controls.waitFor()
}
const timing = async (name) => {
  await api('resume')
  await page.keyboard.down('w')
  await page.waitForTimeout(1400)
  await api('startMetrics')
  const start = Date.now()
  let steer = ''
  while (Date.now() - start < seconds * 1000) {
    const t = (Date.now() - start) / 1000
    const next = t % 6 < 1 ? 'a' : t % 6 > 4.5 ? 'd' : ''
    if (steer !== next) {
      if (steer) await page.keyboard.up(steer)
      if (next) await page.keyboard.down(next)
      steer = next
    }
    await page.waitForTimeout(200)
  }
  await page.keyboard.up('w')
  if (steer) await page.keyboard.up(steer)
  const metrics = await api('metrics')
  const state = await api('state')
  console.log(
    name,
    metrics.samples,
    'frames',
    metrics.latest.width + '×' + metrics.latest.height,
    metrics.submittedMs,
    'ms',
    metrics.renderCpuMs,
    'CPU',
    metrics.gpuMs,
    'GPU',
  )
  await json(name + '-perf', { viewport, dpr, seconds, metrics, state })
}
const stepUI = async () => {
  page.setDefaultTimeout(7000)
  const click = (name) => page.getByLabel(name, { exact: true }).click()
  const waitInput = (fn) => page.waitForFunction(fn)
  const grabWorld = () => api('state')
  const goLab = () => click('Developer mode')
  await page.waitForFunction(() => globalThis.__unbounded.metrics().latest.hz > 0)
  if (!desktop) {
    const touch = await context.newCDPSession(page)
    const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
    const left = { x: 72, y: 779, id: 5 },
      right = { x: 364, y: 753, id: 7 }
    await send('touchStart', [left])
    await send('touchStart', [left, right])
    await send('touchMove', [{ ...left, y: 729, x: 91 }, right])
    await waitInput(() => {
      const i = globalThis.__unbounded.state().input
      return i.drive > 0.66 && i.steer > 0.13 && i.tune > 0.62
    })
    await send('touchMove', [
      { ...left, y: 727 },
      { ...right, x: 330, y: 779 },
    ])
    await waitInput(() => globalThis.__unbounded.state().input.brake)
    await send('touchEnd', [])
    await waitInput(() => {
      const i = globalThis.__unbounded.state().input
      return !i.drive && !i.steer && !i.brake
    })
    await touch.detach()
    console.log('Simultaneous steering, tuning, brake and release passed')
  }
  await page.keyboard.press('r')
  await page.keyboard.down('w')
  await page.waitForFunction(() => globalThis.__unbounded.state().distance > 7)
  await page.keyboard.up('w')
  await click('Worlds')
  await snapshot('worlds')
  const marked = await grabWorld()
  await click('Mark this spot')
  await page.keyboard.press('r')
  await page.waitForFunction(() => globalThis.__unbounded.state().distance < 1)
  await click('Worlds')
  await click('Return to mark')
  await api('pause')
  const returned = await grabWorld()
  assert.ok(
    Math.hypot(returned.pose.x - marked.pose.x, returned.pose.z - marked.pose.z) < 4,
    'Could not return to mark',
  )
  await goLab()
  await snapshot('lab')
  await click('Increase Gravity')
  await click('Edit world JSON')
  const box = page.getByLabel('World JSON', { exact: true })
  const draft = JSON.parse(await box.inputValue())
  assert.ok(draft.gravity > marked.world.gravity)
  await box.fill('{"seed":-3}')
  assert.equal(await page.getByLabel('Import JSON', { exact: true }).isEnabled(), false)
  draft.seed = 9912
  await box.fill(JSON.stringify(draft))
  await click('Import JSON')
  await click('Apply world')
  await controls.waitFor()
  assert.deepEqual((await grabWorld()).world, draft)
  await goLab()
  await click('View')
  await click('Balanced')
  await click('Increase Field of view')
  await click('Decrease Draw distance')
  await snapshot('view')
  await click('Debug')
  await click('Live')
  for (const name of [
    'Collision',
    'Surface normals',
    'Wind vectors',
    'Motion vectors',
    'Terrain chunks',
    'Level of detail',
  ])
    await click(name)
  await snapshot('debug')
  await click('Stats')
  await snapshot('stats')
  await click('Resume')
  const settings = await grabWorld()
  assert.equal(settings.options.fov, 64)
  assert.equal(settings.options.distance, 1225)
  assert.equal(settings.options.quality, 'balanced')
  assert.ok(Object.values(settings.flags).every(Boolean))
  await api('resume')
  await page.waitForFunction(() => globalThis.__unbounded.metrics().samples > 36)
  await snapshot('live')
  await goLab()
  await click('Debug')
  await click('Off')
  await click('Resume')
  assert.equal(await page.getByLabel('Developer mode', { exact: true }).count(), 0)
  await click('Worlds')
  await click('Field lab')
  await click('Debug')
  await click('FPS')
  await click('Resume')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await controls.waitFor()
  const saved = await grabWorld()
  assert.deepEqual(saved.world, draft)
  assert.equal(saved.options.quality, 'balanced')
  assert.ok(
    Object.values(saved.flags).every((value) => !value),
    'Debug lines must reset on fresh launch',
  )
  await api('pause')
  await api('advance', 172, { drive: 1, steer: 0.42 })
  const raw = await api('capture', true)
  const source = await api('capture')
  for (const [name, data] of [
    ['readback', raw],
    ['canvas', source],
  ]) {
    assert.ok(data.length > 10000)
    await writeFile(path.join(output, name + '.png'), Buffer.from(data.split(',')[1], 'base64'))
  }
  const state = await grabWorld()
  const v = state.pose
  await api('camera', {
    eye: { x: v.x + 3, y: v.y + 5, z: v.z + 4 },
    target: { x: v.x, y: v.y + 1, z: v.z },
    fov: 51,
  })
  const ndc = await api('project', { x: v.x, y: v.y + 1, z: v.z })
  assert.ok(Math.abs(ndc.x - 0.5) < 0.00001 && Math.abs(ndc.y - 0.5) < 0.00001 && ndc.visible)
  await api('camera', null)
  await api('seed', 412)
  assert.equal((await grabWorld()).world.seed, 412)
  console.log('Mark, lab, JSON, save, debug, HUD, capture and test camera passed')
}
try {
  await open()
  console.log(
    await page.evaluate(async () => {
      const a = await navigator.gpu.requestAdapter()
      return [navigator.userAgent, a?.info?.vendor, a?.info?.architecture].join(' ')
    }),
  )
  if (mode === 'ui') await stepUI()
  else if (production) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await snapshot('web')
    await choose('Wind Loom')
    await context.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await controls.waitFor()
    await snapshot('offline')
    await context.setOffline(false)
  } else {
    for (const family of ['salt', 'wind']) {
      if (family === 'wind') await choose('Wind Loom')
      if (process.env.QA_FAMILY && process.env.QA_FAMILY !== family) continue
      await api('pause')
      await api('reset')
      if (process.env.QA_SEED) await api('seed', Number(process.env.QA_SEED))
      if (mode === 'timing') {
        await timing(family)
        continue
      }
      if (mode === 'check') {
        await api('resume')
        await page.keyboard.down('w')
        await page.waitForFunction(() => globalThis.__unbounded.state().distance > 1)
        await page.keyboard.up('w')
        await api('pause')
        await api('reset')
      }
      const initial = await api('state')
      assert.equal(initial.world.family, family)
      await snapshot(family + '-launch')
      const route =
        family === 'salt'
          ? [
              { ticks: 338, input: { drive: 1, tune: 0.68 } },
              { ticks: 82, input: { steer: 0.79, drive: 0.46, tune: 0.77 } },
            ]
          : [
              { ticks: 322, input: { drive: 1, tune: 0.84 } },
              { ticks: 123, input: { steer: -0.36, drive: 0.03, tune: 0.88 } },
            ]
      const end = await api('replay', route)
      await snapshot(family + '-ride')
      await json(family + '-ride', { initial, route, end, metrics: await api('metrics') })
      assert.ok(end.distance > 7, 'Unexpectedly short ride')
      console.log(
        family,
        Math.round(end.distance) + 'm',
        end.pose.grounded ? 'ground' : 'air',
        Math.round(end.pose.y) + 'm elevation',
      )
      if (mode === 'check') {
        assert.deepEqual((await api('replay', route)).pose, end.pose)
        const info = await api('inspect', end.pose.x, end.pose.z)
        assert.ok(info.height <= end.pose.y + 0.00001)
        const capture = await api('capture')
        assert.match(capture, /^data:image\/png;base64,/)
      }
    }
  }
  assert.equal(errors.length, 0, 'Browser errors')
} catch (error) {
  if (!page.isClosed()) {
    await snapshot('failure').catch(() => {})
    console.log((await page.locator('body').innerText()).slice(0, 550))
  }
  throw error
} finally {
  await context.close()
  await browser.close()
}
