import { World } from '../src/core/world.ts'
import { defaults } from '../src/core/config.ts'
import { Simulation, neutral } from '../src/core/sim.ts'
import { synthesize, chartTitle, region } from '../src/core/atlas.ts'
import { pads } from '../src/core/controls.ts'
import { rideInput } from '../src/core/ride.ts'
import { testEndurance, testResidency } from './qa-endurance.mjs'
import { inspectFigures } from './qa-figure.mjs'
import { takeFilm } from './take.mjs'
import { planRide } from './roam.ts'
import { recordSound } from './record-sound.mjs'
import { chromium, webkit } from 'playwright-core'
import { createHash } from 'node:crypto'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'

const url = process.env.QA_URL ?? 'http://localhost:8081'
const output = process.env.QA_OUT ?? 'artifacts/browser'
const mode = process.argv[2] ?? 'check'
const desktop = !!process.env.QA_DESKTOP
const viewport = desktop
  ? { width: 1180, height: 736 }
  : { width: Number(process.env.QA_WIDTH ?? 402), height: Number(process.env.QA_HEIGHT ?? 874) }
const dpr = Number(process.env.QA_DPR ?? (desktop ? 1 : 2))
const seconds = Number(process.env.QA_SECONDS ?? 12)
const recording = mode === 'record' || mode === 'record-site'
const lattice = process.env.QA_TAKE === 'lattice'
const crossingFilm = lattice || process.env.QA_TAKE === 'gate'
const startAddress = lattice ? 3452207199 : 1799
const destination = lattice ? 3456763911 : 1852097756
const endurance = mode === 'endurance-site'
const production = endurance || mode === 'production' || mode === 'record-site' || mode === 'trial-site'
await mkdir(output, { recursive: true })
const safari = process.env.QA_BROWSER === 'webkit'
const browser = safari
  ? await webkit.launch({ headless: true })
  : await chromium.launch({
      ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
      headless: !process.env.QA_HEADFUL,
      args: [
        '--enable-unsafe-webgpu',
        '--disable-background-timer-throttling',
        ...(mode === 'timing' || endurance ? ['--enable-precise-memory-info'] : []),
      ],
    })
const errors = []
const context = await browser.newContext({
  viewport,
  ...(recording ? { recordVideo: { dir: output, size: viewport } } : {}),
  deviceScaleFactor: dpr,
  hasTouch: !desktop,
  isMobile: !desktop,
})
const page = await context.newPage()
// A long profile represents the bundle we started with. Ignore Metro's
// hot-reload socket if a developer edits a file mid-ride.
if ((mode === 'timing' && seconds > 90) || mode === 'journey')
  await page.routeWebSocket(/\/hot\?/, () => {})
const sound = recording ? await recordSound(page, output) : null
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
  if (msg.type() === 'error') {
    report(msg.text())
    // A disconnected GPU process may leave a pending evaluation unresolved.
    if (msg.text().startsWith('WebGPU device lost')) void page.close().catch(() => {})
  }
  if (msg.type() === 'warning' && /GPU|WGSL|Three|shader|texture/.test(msg.text()))
    console.warn(msg.text().slice(0, 380))
})

if (mode === 'check') {
  // Count pipeline creation at the actual WebGPU boundary. The mirror can
  // otherwise churn pipelines without changing the number of shader modules.
  await page.addInitScript(() => {
    if (!globalThis.GPUDevice) return
    const gpu = GPUDevice.prototype
    globalThis.pipelineCreations = 0
    for (const key of ['createRenderPipeline', 'createRenderPipelineAsync']) {
      const create = gpu[key]
      gpu[key] = function (descriptor) {
        globalThis.pipelineCreations++
        return create.call(this, descriptor)
      }
    }
  })
}
const controls = page.getByTestId('controls')
const open = async () => {
  const launch = new URL(url)
  if (endurance) {
    launch.searchParams.set('world', '3271682946')
    launch.searchParams.set('traveler', 'sirocco')
  }
  if (recording && crossingFilm) {
    launch.searchParams.set('world', String(startAddress))
    launch.searchParams.set('traveler', lattice ? 'ibis' : 'sirocco')
  }
  if (recording && process.env.QA_TAKE === 'ascent') {
    launch.searchParams.set('world', '6534')
    launch.searchParams.set('traveler', 'kite')
  }
  await page.goto(launch.toString(), { waitUntil: 'domcontentloaded' })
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
  const opts = await api('options', {
    quality: process.env.QA_QUALITY ?? 'ultra',
    adaptive: process.env.QA_ADAPTIVE !== '0',
    resolution: Number(process.env.QA_RESOLUTION ?? 1),
  })
  const wind = name === 'wind'
  if (wind) await api('atmosphere', !process.env.QA_NO_AIR, !process.env.QA_NO_CLOUDS)
  const launch = await api('state')
  const longRide = process.env.QA_ROAM ? planRide(launch.world, seconds, launch.pose.tune) : null
  const route =
    longRide?.route ??
    Array.from({ length: Math.ceil(seconds * 2) }, (_, i) => ({
      ticks: Math.min(60, Math.round(seconds * 120) - i * 60),
      input: rideInput(name, i),
    }))
  const first = await api('rehearse', [{ ticks: 168, input: { drive: 1, tune: wind ? 0.83 : 0.44 } }])
  await page.waitForFunction(() => globalThis.__unbounded.state().tick >= 12)
  await page.keyboard.press('ArrowUp')
  await page.waitForFunction((t) => globalThis.__unbounded.state().tick >= t, first, { polling: 100 })
  const feedback = (await api('state')).feedback
  assert.ok(feedback.peak > 0 && feedback.state === 'running', JSON.stringify(feedback))
  await api('pause')
  await api('reset')
  await api('startMetrics')
  const start = Date.now()
  const last = await api('rehearse', route, { pauseAtEnd: true })
  // The HUD retains a moving 1,800-frame trace. Save periodic windows
  // on longer rides without putting browser reads in the render loop.
  const windows = []
  for (let second = 20; second < seconds; second += 20) {
    await page.waitForFunction((t) => globalThis.__unbounded.state().tick >= t, second * 120, {
      polling: 100,
      timeout: 60000,
    })
    const t = await api('metrics')
    const s = await api('state')
    windows.push({
      seconds: second,
      wallMs: Date.now() - start,
      tick: s.tick,
      distance: s.distance,
      pose: s.pose,
      recoveries: s.recoveries,
      feedback: s.feedback,
      heapBytes: await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null),
      metrics: t,
    })
    assert.equal(s.recoveries, 0)
    assert.equal(s.feedback.state, 'running')
    assert.ok(t.latest.chunks <= 448 && t.latest.chunks > 0)
    if (seconds > 90)
      console.log(
        name,
        second + 's',
        Math.round(s.distance) + 'm',
        t.latest.hz.toFixed(1) + ' submissions/s',
        (t.latest.bytes / 1048576).toFixed(1) + ' MiB tracked',
      )
  }
  await page.waitForFunction((t) => globalThis.__unbounded.state().tick >= t, last, {
    polling: 50,
    timeout: Math.max(30000, seconds * 2200),
  })
  const wallMs = Date.now() - start
  const metrics = await api('metrics')
  const state = await api('state')
  console.log(
    name,
    metrics.session.submissions,
    'timed submissions',
    metrics.latest.width + '×' + metrics.latest.height,
    metrics.submittedMs,
    'ms',
    metrics.renderCpuMs,
    'CPU',
    metrics.gpuMs,
    'GPU',
  )
  assert.equal(state.recoveries, 0)
  const planned = longRide?.summary
  if (planned)
    console.log('Planned route', planned, 'recorded distance', state.distance, 'ticks', state.tick)
  await json(name + '-perf', {
    viewport,
    dpr,
    seconds,
    wallMs,
    opts,
    route,
    planned,
    metrics,
    state,
    windows,
  })
  assert.ok(state.suspended, 'The display loop did not stop at the scheduled tick')
  assert.equal(state.tick, last)
  if (planned) {
    assert.equal(state.tick, planned.ticks)
    assert.equal(state.distance, planned.distance)
    assert.deepEqual(state.pose, planned.finalPose)
  }
}
// The unmodified page, real display loop and actual DOM touch dispatch.
// This recording intentionally includes loading, the HUD and the switch.
async function recordRun() {
  const pointer = await context.newCDPSession(page)
  const send = (type, touchPoints) => pointer.send('Input.dispatchTouchEvent', { type, touchPoints })
  const {
    x,
    y,
    radius: r,
    slider,
    center,
    action,
    jump,
    rail,
    brake: brakeY,
  } = pads(viewport.width, viewport.height)
  const stick = (steer, drive) => ({ x: x + r * steer, y: y - r * drive, id: 1 })
  const dial = (tune) => ({
    x: slider,
    y: center + (0.5 - tune) * rail,
    id: 2,
  })
  const gestures = async (family, duration) => {
    await sound.start()
    const start = Date.now()
    let last = 0,
      held = false
    const frames = []
    await send('touchStart', [stick(0, 0)])
    await send('touchStart', [stick(0, 0), dial(0.55)])
    while (Date.now() - start < duration * 1000) {
      const t = (Date.now() - start) * 0.001
      const salt = family === 'salt'
      const lean = salt
        ? 0.51 * Math.sin(t * 0.96 - 1.6) * Math.min(1, Math.max(0, t - 1.8))
        : 0.46 * Math.sin(t * 0.74 - 2.1) * Math.min(1, Math.max(0, t - 2.8))
      const drive = salt
        ? t < 9
          ? Math.min(1, 0.22 + t * 0.65)
          : t < 11
            ? 0.0
            : t < duration - 2.5
              ? 1
              : 0
        : t < 4
          ? 1
          : t < 7
            ? 0.02
            : t < 10
              ? 0.93
              : t < 13
                ? -0.52
                : 0.015
      const tune = salt ? 0.47 + 0.25 * Math.sin(t * 0.69) : 0.8 + 0.16 * Math.cos(t * 0.75)
      const brake = salt && t > duration - 2.5
      if (brake !== held) {
        await send('touchEnd', [])
        await send('touchStart', [stick(lean, drive)])
        await send('touchStart', [stick(lean, drive), { x: action, y: brakeY, id: 2 }])
        held = brake
      }
      await send('touchMove', [stick(lean, drive), brake ? { x: action, y: brakeY, id: 2 } : dial(tune)])
      if (!production && t >= last) {
        const { tick, speed, agl, wind, pose } = await api('state')
        frames.push({ t, tick, speed, agl, wind, pose })
        last = t + 0.25
      }
      await page.waitForTimeout(20)
    }
    await send('touchEnd', [])
    await page.waitForTimeout(330)
    await sound.stop(family)
    if (!production) await json(family + '-touch', { frames, metrics: await api('metrics') })
  }
  await page.waitForTimeout(750)
  if (crossingFilm) {
    // No staging or teleport. Every address has its own surveyed launch.
    // The title and action label are visible to a production player.
    const from = chartTitle(synthesize(startAddress))
    await page.getByText(from, { exact: true }).waitFor()
    await sound.start()
    const { burst } = pads(viewport.width, viewport.height)
    const start = Date.now()
    const watch = await page.evaluateHandle(() => {
      const samples = []
      const began = performance.now()
      const frame = () => {
        samples.push(performance.now() - began)
        if (samples.at(-1) < 15000) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
      return samples
    })
    const power = { x: action, y: burst, id: 2 }
    if (lattice) await send('touchStart', [stick(0, 1.14)])
    await send('touchStart', lattice ? [stick(0, 1.14), power] : [power])
    await page.getByText('CROSS', { exact: true }).waitFor({ timeout: lattice ? 11000 : 5600 })
    const ring = Date.now() - start
    const to = chartTitle(synthesize(destination))
    await page.getByText(to, { exact: true }).waitFor({ timeout: 6200 })
    const crossed = Date.now() - start
    await send('touchEnd', [])
    await page.waitForTimeout(1530)
    if (!production) {
      const state = await api('state')
      assert.equal(state.world.atlas, destination)
      assert.equal(state.recoveries, 0)
      assert.equal(state.crossing, false)
      assert.equal(state.feedback.cues.cross, 1)
      assert.ok(state.speed > 15)
      await json('arrived', state)
    }
    await send('touchStart', [stick(0.13, 0.96)])
    await page.waitForTimeout(2330)
    await send('touchMove', [stick(-0.49, -0.65)])
    await page.waitForTimeout(1890)
    await send('touchEnd', [])
    await page.waitForTimeout(700)
    await sound.stop('gate')
    const raf = await watch.jsonValue()
    await watch.dispose()
    const longest = Math.max(...raf.slice(1).map((t, i) => t - raf[i]))
    console.log(from, 'to', to, 'in', crossed, 'ms. Longest browser rAF gap', longest.toFixed(1), 'ms')
    await json('gate', { ring, crossed, raf })
    await pointer.detach()
    return
  }
  if (process.env.QA_TAKE === 'ascent') {
    // All input goes through the on-screen controls. Holding the kick
    // should stay latched while the action changes and a second finger
    // sweeps across the scene. The release page has no debug controller.
    await page.getByText('KICK', { exact: true }).waitFor()
    await sound.start()
    const leap = { x: action, y: jump, id: 2 }
    const start = Date.now()
    const until = (ms) => page.waitForTimeout(Math.max(0, start + ms - Date.now()))
    const tap = async (target) => {
      await send('touchStart', [target])
      await page.waitForTimeout(70)
      await send('touchEnd', [])
    }
    await send('touchStart', [leap])
    await page.getByText('CATCH', { exact: true }).waitFor({ timeout: 8000 })
    await until(5100)
    const orbit = (v) => ({
      x: viewport.width * (0.25 + 0.39 * v),
      y: viewport.height * (0.56 - 0.24 * v),
      id: 4,
    })
    await send('touchStart', [leap, orbit(0)])
    while (Date.now() - start < 17700) {
      const t = (Date.now() - start - 5100) / 12600
      await send('touchMove', [leap, orbit(Math.sin(Math.PI * t) ** 2)])
      await page.waitForTimeout(24)
    }
    await until(18000)
    if (!production) {
      const state = await api('state')
      assert.ok(state.input.jump && state.pose.y - state.world.tide > 135)
      await json('above', state)
    }
    await send('touchEnd', [])
    await tap(dial(-0.16))
    await send('touchStart', [stick(0, 1)])
    await until(26000)
    if (!production) {
      const state = await api('state')
      assert.ok(state.input.tune === 0 && state.pose.vy < -15)
      await json('dive', state)
    }
    await send('touchEnd', [])
    await tap(dial(1.16))
    await send('touchStart', [stick(0, -0.85)])
    await until(28100)
    await send('touchEnd', [])
    await until(31500)
    if (!production) {
      const state = await api('state')
      assert.ok(state.input.tune === 1 && state.pose.immersion < 0.01 && state.recoveries === 0)
      await json('recovery', state)
    }
    await sound.stop('ascent')
    await pointer.detach()
    return
  }
  await gestures('salt', 18)
  await page.waitForTimeout(500)
  await choose('Wind Loom')
  await page.waitForTimeout(780)
  await gestures('wind', 21)
  await pointer.detach()
}
async function atlas(family) {
  const seed = (await api('state')).world.seed
  const seeds = (
    process.env.QA_SEEDS ?? [seed, 0, 1, 7, 1122, 88954, 95171, 1323939, 1524, 4294967295].join(',')
  )
    .split(',')
    .map(Number)
  const data = []
  for (const value of seeds) {
    await api('seed', value)
    assert.equal((await api('state')).world.seed, value)
    await api('reset')
    const shots = family === 'salt' ? [0, 258, 622, 1197] : [0, 383, 748, 1320]
    const frames = []
    let tick = 0
    for (const at of shots) {
      const state = await api('advance', at - tick, {
        drive: family === 'salt' ? 1 : tick < 380 ? 1 : 0.04,
        tune: family === 'salt' ? 0.51 : 0.83,
      })
      tick = at
      const name = [family, value, at].join('-')
      await snapshot(name)
      frames.push({
        name,
        pose: state.pose,
        agl: state.agl,
        speed: state.speed,
        metrics: (await api('metrics')).latest,
      })
      assert.equal(state.recoveries, 0)
    }
    console.log(family, value, frames.map((f) => Math.round(f.agl)).join('/'), frames[3].metrics.bytes)
    data.push({ value, frames })
  }
  await json(family + '-atlas', data)
}
// Force changes of origin, level count, seed, weather and light across
// both families. GPU readback is a development check, never a frame cost.
async function stress(family) {
  const base = (await api('state')).world
  const inputs = [
    base,
    { ...base, seed: 0, hour: 22.25, bearing: 11.5, density: 4 },
    { ...base, seed: 4294967295, warp: 1.55, erosion: 0.19, wavelength: 175, hardness: 0.84 },
    { ...base, seed: 3911074102, hour: 6.25, relief: 210, wind: 0, convection: 0 },
    base,
  ]
  const records = []
  const fingerprints = []
  for (let i = 0; i < inputs.length; i++) {
    const spec = inputs[i]
    await api('load', spec)
    const original = (await api('state')).pose
    assert.equal((await api('state')).world.seed, spec.seed)
    for (const [x, z] of [
      [original.x, original.z],
      [-14.99, 60.3],
      [-15.04, 59.7],
      [1670, -1020],
      [-25000, 31219],
      [original.x, original.z],
    ]) {
      const far = Math.abs(x) > 10000
      const options = await api('options', {
        distance: x < 0 ? 2000 : 1250,
        adaptive: false,
        quality: far ? 'eco' : 'ultra',
      })
      const info = await api('inspect', x, z)
      await api('place', { x, y: info.height + 2, z, yaw: original.yaw })
      const field = await api('compareTerrain')
      const sunlight = await api('compareSunlight')
      assert.ok(
        sunlight.count >= 400 &&
          sunlight.max < (far ? 1.1 : 0.66) &&
          sunlight.residual < (far ? 0.88 : 0.12),
        JSON.stringify({ family, i, x, z, sunlight }),
      )
      const latest = (await api('metrics')).latest
      assert.ok(field.count > 5000)
      assert.ok(
        field.max < (far ? 0.9 : 0.15) && field.mean < (far ? 0.03 : 0.006),
        JSON.stringify({ family, i, x, z, field }),
      )
      assert.ok(latest.chunks <= 448 && latest.chunks >= 400)
      records.push({ i, seed: spec.seed, x, z, options, field, sunlight, latest })
    }
    await api('reset')
    if (i === 0 || i === inputs.length - 1) {
      await snapshot(family + '-visit-' + i)
      fingerprints.push(
        createHash('sha256')
          .update(await api('capture'))
          .digest('hex'),
      )
    }
    if (i === 1 || i === 3) await snapshot(family + '-hour-' + spec.hour)
  }
  assert.equal(fingerprints[0], fingerprints[1], 'A revisited world changed at the same camera and tick')
  await json(family + '-stress', { records, fingerprints })
  const bytes = records.map((t) => t.latest.bytes)
  const max = (rows, which) => Math.max(...rows.map((t) => t.field[which])).toFixed(5)
  const close = records.filter((t) => Math.abs(t.x) < 2000)
  console.log(
    family,
    records.length,
    'locations, max near-player vertex error (m)',
    max(close, 'near'),
    'max distant trip error (m)',
    max(records, 'max'),
    'tracked bytes',
    bytes[0],
    bytes.at(-1),
  )
  assert.ok(bytes.at(-1) <= bytes[5] + 1024 * 512, 'Unexpected retained GPU memory across resets')
}
// Compare the approach, impact and departure without a camera cut. The
// point stays fixed on the brine even after the rider leaves it.
async function landing(spec) {
  await api('load', { ...spec, seed: 421, gravity: 10.2, wind: 0, density: 0, convection: 0 })
  const { pose } = await api('state')
  assert.equal(pose.y, 0)
  await api('place', { x: pose.x, y: 5, z: pose.z, yaw: pose.yaw })
  const frames = []
  for (const [name, n] of [
    ['drop', 110],
    ['impact', 18],
    ['ripple', 38],
    ['leave', 70],
  ]) {
    const s = await api('advance', n, { drive: name === 'ripple' || name === 'leave' ? 1 : 0 })
    const png = await api('capture')
    await writeFile(path.join(output, 'salt-' + name + '.png'), Buffer.from(png.split(',')[1], 'base64'))
    frames.push(s)
  }
  assert.equal(frames[0].impact, null)
  assert.ok(frames[1].impact.speed > 9 && frames[1].pose.landing > 0.8)
  assert.equal(frames[1].impact.tick, 119)
  assert.deepEqual(frames[3].impact, frames[1].impact)
  assert.ok(frames[3].distance > frames[1].distance + 2)
  await json('salt-contact', frames)
  console.log('Brine impact at tick', frames[1].impact.tick, 'with normal speed', frames[1].impact.speed)
}
async function phoneTrial() {
  const button = (name) => page.getByLabel(name, { exact: true })
  const press = async (label) => button(label).click({ timeout: 9000 })
  const run = async () => {
    await press('Developer mode')
    await press('Stats')
    await press('Run 30 s test')
    await button('Cancel test').waitFor({ timeout: 8000 })
  }
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  const addresses = process.env.QA_CODES?.split(',') ?? ['salt', 'wind']
  for (const address of addresses) {
    const spec =
      address === 'salt' || address === 'wind' ? defaults[address] : synthesize(Number(address))
    const { family } = spec
    if (process.env.QA_FAMILY && process.env.QA_FAMILY !== family) continue
    if (spec.atlas !== undefined) {
      // Use the ordinary arrival link so this works with a release bundle too.
      const target = new URL(url)
      target.searchParams.set('world', address)
      await page.goto(target.toString(), { waitUntil: 'domcontentloaded' })
      await controls.waitFor()
      await page.getByText(chartTitle(spec), { exact: true }).waitFor()
    } else if (!(await page.getByText(chartTitle(spec), { exact: true }).isVisible())) {
      await choose(chartTitle(spec))
    }
    // Freeze an arbitrary live ride and verify that neither exit path
    // advances it or consumes its timing history.
    let before, metrics
    if (!production) {
      await page.waitForFunction(() => globalThis.__unbounded.metrics().samples >= 40)
      before = await api('advance', 204, { drive: 0.88, steer: 0.12, tune: 0.78 })
      metrics = await api('metrics')
    }
    const checkReturn = async () => {
      await controls.waitFor()
      if (production) return
      await page.waitForFunction((tick) => globalThis.__unbounded.state().tick === tick, before.tick)
      const now = await api('state')
      assert.deepEqual(now.pose, before.pose)
      assert.equal(now.distance, before.distance)
      assert.deepEqual(now.feedback.cues, before.feedback.cues)
      assert.equal(now.feedback.peak, before.feedback.peak)
      assert.equal((await api('metrics')).samples, metrics.samples)
    }
    await run()
    if (!production) await page.waitForFunction(() => globalThis.__unbounded.state().tick > 48)
    await press('Cancel test')
    await checkReturn()
    await run()
    const result = page.getByText('Ride report', { exact: true })
    await result.waitFor({ timeout: 75000 })
    await snapshot(address + '-report')
    await press('Copy run report')
    await page.getByText('Run report copied.').waitFor({ timeout: 5000 })
    const report = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))
    assert.deepEqual(report.world, JSON.parse(JSON.stringify(spec)))
    assert.equal(report.tick, 3600)
    assert.equal(report.trial.simulationTicks, report.tick)
    assert.equal(report.replay, undefined)
    assert.equal(report.trial.seconds.length, 30)
    assert.equal(report.trial.interruptions, 0)
    assert.equal(report.recoveries, 0)
    // In a local well all three components of gravity vary. Compare the
    // full ride to an independent Node run, including the final force.
    const world = new World(spec)
    const tune = world.sea > 1 ? 0.5 : world.wing > 0.5 ? 0.79 : 0.38
    const twin = new Simulation(world, world.launch(), tune)
    for (let i = 0; i < report.tick; i++)
      twin.step(rideInput(family, Math.floor(i / 60)), report.options.sensitivity)
    assert.deepEqual(report.accelerations.gravity, JSON.parse(JSON.stringify(twin.forces.gravity)))
    assert.deepEqual(report.pose, JSON.parse(JSON.stringify(twin.p)))
    assert.equal(report.distanceM, twin.distance)
    assert.equal(report.intervalsMs.length, report.timing.samples)
    assert.equal(report.timing.session.submissions, report.trial.submissions)
    assert.equal(report.timing.session.activeMs, report.trial.elapsedMs)
    assert.ok(report.distanceM > (spec.atlas === undefined ? 200 : 0) && report.trial.averageHz > 0)
    assert.equal(report.development, !production)
    assert.ok(
      report.feedback.peak > 0.001 && report.feedback.peak < 0.96 && !report.feedback.error,
      JSON.stringify(report.feedback),
    )
    console.log(
      chartTitle(spec),
      report.trial.submissions,
      'submissions',
      report.trial.averageHz.toFixed(2),
      'Hz,',
      report.distanceM.toFixed(2),
      'm',
    )
    await json(address + '-report', report)
    await press('Resume')
    await checkReturn()
    if (!production) {
      const expected = await api(
        'replay',
        Array.from({ length: 60 }, (_, i) => ({ ticks: 60, input: rideInput(family, i) })),
      )
      // The JSON clipboard format serializes both signed zeroes as 0.
      assert.deepEqual(JSON.parse(JSON.stringify(expected.pose)), report.pose)
      await api('resume')
    }
  }
}
// Follow a held sequence well beyond the launch. Keep the camera and
// contact histories live between shots. Elapsed time is simulated time.
async function journey() {
  await api('pause')
  const codes = (process.env.QA_CODES ?? '5,6,40,47').split(',').filter(Boolean).map(Number)
  const runs = [defaults.salt, defaults.wind, ...codes.map(synthesize)]
  const seconds = Number(process.env.QA_SECONDS ?? 120)
  const travelers = ['sirocco', 'ibis', 'kite']
  const step = Number(process.env.QA_INTERVAL ?? 10)
  assert.ok(Number.isInteger(seconds) && Number.isInteger(step) && step >= 1 && seconds >= step)
  for (const [i, spec] of runs.entries()) {
    const name = String(spec.atlas ?? spec.family)
    if (process.env.QA_ONLY && !process.env.QA_ONLY.split(',').includes(name)) continue
    await api('load', spec)
    await api('options', { quality: 'ultra', resolution: 1, adaptive: false, traveler: travelers[i % 3] })
    await api('reset')
    const start = await api('state')
    const { route, summary } = planRide(spec, seconds, start.pose.tune)
    const trace = []
    let frames = 0
    const photograph = async (state) => {
      await snapshot(name + '-' + String(state.tick / 120).padStart(4, '0'))
      assert.equal(state.recoveries, 0)
      assert.ok(state.pose.clearance >= -0.001)
      trace.push(state)
    }
    await photograph(start)
    let now = start
    for (const segment of route) {
      now = await api('advance', segment.ticks, segment.input)
      // The probe can submit many forced frames during one display interval.
      // Each segment is a completed render, even on a headless GPU process.
      await api('submitted')
      if (now.tick % (120 * step) === 0) {
        frames++
        await photograph(now)
      }
    }
    assert.equal(now.distance, summary.distance, 'Distance diverged for ' + name)
    assert.deepEqual(now.pose, summary.finalPose, 'Pose diverged for ' + name)
    assert.equal(frames, Math.floor(seconds / step))
    assert.equal(now.recoveries, 0)
    await json(name + '-route', { route, summary, trace })
    console.log(
      name,
      Math.round(now.distance) + ' m',
      Math.round(summary.airborneSeconds) + ' s off ground',
      Array.from(new Set(trace.map((s) => (s.pose.immersion > 0.5 ? 'Sea' : s.surface.material)))).join(
        ', ',
      ),
    )
  }
}
async function discoveries() {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const go = async (name) => {
    await click('Worlds')
    await click(name)
    await controls.waitFor()
  }
  const shots = []
  const routes = (process.env.QA_CODES ?? '5,6,40,47').split(',').map(Number)
  await api('pause')
  await click('Worlds')
  await snapshot('worlds')
  await click('Resume')
  for (const code of routes) {
    const spec = synthesize(code)
    if (process.env.QA_CODES) await api('discover', code)
    else await go(chartTitle(spec))
    const state = await api('state')
    assert.deepEqual(state.world, spec)
    assert.equal(state.recoveries, 0)
    const { x, y, z } = state.pose
    const environment = await api('inspect', x, z, y)
    const name = String(code).padStart(6, '0') + '-' + region(spec)
    await snapshot(name + '-00')
    const moving = await api('advance', 420, { drive: 1, steer: 0.13, tune: state.pose.tune })
    assert.equal(moving.recoveries, 0)
    assert.ok(moving.distance > 3)
    await snapshot(name + '-01')
    const field = await api('compareTerrain')
    if (state.pose.immersion > 0.7) {
      assert.ok(environment.depth > 1)
      assert.ok(await page.getByText('KICK', { exact: true }).isVisible())
    }
    assert.ok(field.near < 0.062 && field.mean < 0.007, JSON.stringify(field))
    shots.push({ name, env: environment, state, moving, field })
    console.log(
      name,
      chartTitle(spec),
      Math.round(moving.distance) + ' m',
      moving.surface.material,
      'depth',
      environment.depth.toFixed(2),
      'error mm',
      (1000 * field.near).toFixed(2),
    )
  }
  await json('sites', shots)
  if (process.env.QA_CODES) return
  const mark = (await api('state')).pose
  await go('Mark this spot')
  const here = (await api('advance', 320, { drive: 1 })).pose
  await go('Salt Print')
  assert.equal((await api('state')).world.seed, 421)
  await go(chartTitle(synthesize(routes.at(-1))))
  const returned = (await api('state')).pose
  for (const field of ['x', 'z', 'y', 'vx', 'vy', 'vz', 'tune'])
    assert.ok(Math.abs(returned[field] - here[field]) < 1e-6, 'Lost ' + field)
  await go('Return to mark')
  assert.equal((await api('state')).pose.x, mark.x)
  await go('Discover a new world')
  const random = (await api('state')).world
  assert.deepEqual(random, synthesize(random.atlas))
  await click('Worlds')
  await snapshot('recent')
  await click('Enter world code')
  const input = page.getByLabel('World code', { exact: true })
  await input.fill('4294967296')
  assert.ok(await button('Travel').isDisabled())
  await input.fill('0')
  await snapshot('enter')
  await click('Travel')
  await controls.waitFor()
  assert.deepEqual((await api('state')).world, synthesize(0))
  await click('Worlds')
  await click('Enter world code')
  await input.fill(String(routes[0]))
  await click('Travel')
  await controls.waitFor()
  const back = await api('state')
  assert.deepEqual(back.world, shots[0].state.world)
  assert.equal(back.pose.z, shots[0].moving.pose.z)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await controls.waitFor()
  assert.deepEqual((await api('state')).world, back.world)
  await api('pause')
  await go('Wind Loom')
  assert.equal((await api('state')).world.seed, 136)
  console.log(
    'Resumption, marks, code zero, synthesis, invalid addresses, reload and canonical worlds passed',
  )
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
    const {
      x,
      y,
      radius: r,
      slider,
      center,
      action,
      jump,
      burst,
      rail,
      brake: brakeY,
    } = pads(viewport.width, viewport.height)
    const left = { x, y, id: 5 },
      right = { x: slider, y: center + rail * 0.37, id: 7 }
    await send('touchStart', [left])
    await send('touchStart', [left, right])
    await send('touchMove', [
      { ...left, y: y - r * 0.94, x: x + 0.39 * r },
      { ...right, y: center - rail * 0.12 },
    ])
    await waitInput(() => {
      const i = globalThis.__unbounded.state().input
      return i.drive > 0.66 && i.steer > 0.13 && i.tune > 0.62
    })
    await snapshot('steering')
    const centre = { ...right, x: action, y: brakeY }
    await send('touchMove', [{ ...left, y: y - r }, centre])
    await waitInput(() => globalThis.__unbounded.state().input.steer === 0)
    assert.equal((await api('state')).input.brake, false)
    await send('touchEnd', [])
    await send('touchStart', [left])
    await send('touchStart', [left, centre])
    await waitInput(() => globalThis.__unbounded.state().input.brake)
    await send('touchMove', [left, right])
    await snapshot('braking')
    assert.equal((await api('state')).input.brake, true)
    await send('touchEnd', [])
    await waitInput(() => {
      const i = globalThis.__unbounded.state().input
      return !i.drive && !i.steer && !i.brake
    })
    await api('reset')
    // The top and bottom labels also work as one-tap extremes. A
    // cancelled pointer must release its claim without selecting a level.
    const expectTrim = async (target) => {
      await page.waitForFunction(
        ({ target, slider }) => {
          const rect = document.querySelector('[data-testid="tune-handle"]')?.getBoundingClientRect()
          return (
            rect &&
            Math.abs(rect.y + rect.height / 2 - target) < 1.5 &&
            Math.abs(rect.x + rect.width / 2 - slider) < 1.5
          )
        },
        { target, slider },
      )
    }
    const top = { x: slider, y: center - rail / 2 - 17, id: 17 }
    await send('touchStart', [top])
    await send('touchEnd', [])
    await waitInput(() => globalThis.__unbounded.state().input.tune === 1)
    await expectTrim(center - rail / 2)
    await snapshot('grip')
    await send('touchStart', [right])
    await send('touchCancel', [])
    assert.equal((await api('state')).input.tune, 1)
    await send('touchStart', [{ ...top, y: center + rail / 2 + 17 }])
    await send('touchEnd', [])
    await waitInput(() => globalThis.__unbounded.state().input.tune === 0)
    await expectTrim(center + rail / 2)
    await snapshot('drift')
    await api('reset')
    const cameraDrag = { x: 34, y: 229, id: 4 }
    await send('touchStart', [cameraDrag])
    await send('touchMove', [{ ...cameraDrag, x: viewport.width * 0.85 }])
    await send('touchEnd', [])
    await page.waitForTimeout(100)
    await snapshot('free-look')
    assert.equal((await api('state')).distance, 0)
    await send('touchStart', [left])
    await send('touchStart', [left, { ...right, x: action, y: jump }])
    await send('touchEnd', [])
    await waitInput(() => globalThis.__unbounded.state().pose.clearance > 1.25)
    await snapshot('jump')
    await api('reset')
    const gas = { ...left, y: y - r * 1.1 },
      leap = { ...right, x: action, y: jump }
    await send('touchStart', [gas])
    await send('touchStart', [gas, leap])
    await waitInput(() => globalThis.__unbounded.state().input.jump)
    await send('touchMove', [gas, { ...leap, y: burst }])
    await waitInput(() => {
      const { input, pose } = globalThis.__unbounded.state()
      return input.burst && input.drive > 0.95 && input.jump && pose.reserve < 0.93
    })
    await snapshot('jump-surge')
    await send('touchMove', [gas, leap])
    await waitInput(() => {
      const { input } = globalThis.__unbounded.state()
      return !input.burst && input.jump
    })
    await send('touchCancel', [])
    await waitInput(() => !globalThis.__unbounded.state().input.jump)
    await touch.detach()
    console.log('Simultaneous steering, tuning, brake, free look and jump passed')
  }
  // A hard restart and a key press can land in the same display interval.
  // Simulate the pair synchronously before sending the real key hold.
  const cues = await page.evaluate(() => {
    const game = globalThis.__unbounded
    const before = game.state().feedback.cues.move ?? 0
    game.reset()
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))
    return (game.state().feedback.cues.move ?? 0) - before
  })
  assert.equal(cues, 1, 'Missed the first control cue after a restart')
  await page.keyboard.press('r')
  await page.keyboard.down('w')
  await page.waitForFunction(() => globalThis.__unbounded.state().distance > 7)
  await page.keyboard.up('w')
  const sound = (await grabWorld()).feedback
  console.log('Synth after input', sound)
  assert.ok(sound.peak > 0.001 && sound.peak < 0.96 && sound.state === 'running')
  await click('Worlds')
  await snapshot('worlds')
  const original = await grabWorld()
  assert.equal(original.options.traveler, 'ibis')
  await api('pause')
  for (const [title, key] of [
    ['Sirocco', 'sirocco'],
    ['Ibis', 'ibis'],
    ['Kite', 'kite'],
  ]) {
    await click(title)
    await controls.waitFor()
    const dressed = await grabWorld()
    assert.equal(dressed.options.traveler, key)
    assert.deepEqual(dressed.pose, original.pose)
    assert.equal(dressed.tick, original.tick)
    await click('Worlds')
  }
  await api('resume')
  const marked = await grabWorld()
  const route = [{ ticks: 120, input: { drive: 1, steer: 0.3 } }]
  const mix = await api('soundtrack', route)
  assert.ok(mix.peak > 0.001 && mix.peak < 0.96)
  assert.equal(mix.rate, 48000)
  assert.equal(Buffer.from(mix.pcm, 'base64').length, mix.rate * 2 * 2)
  await api('options', { volume: 0 })
  const muted = await api('soundtrack', route)
  assert.equal(muted.peak, 0)
  assert.equal(muted.distance, mix.distance)
  await api('options', { volume: marked.options.volume })
  const after = await grabWorld()
  assert.deepEqual(after.pose, marked.pose)
  assert.equal(after.tick, marked.tick)
  assert.deepEqual(after.feedback.cues, marked.feedback.cues)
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
  const from = (await api('state')).distance
  await api('resume')
  await page.keyboard.down('w')
  await page.keyboard.down('d')
  await page.waitForFunction((d) => globalThis.__unbounded.state().distance > d + 3, from)
  await page.keyboard.up('d')
  await page.keyboard.up('w')
  await snapshot('live')
  await goLab()
  await click('Stats')
  await snapshot('populated-stats')
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  await click('Copy run report')
  await page.getByText('Run report copied.').waitFor()
  const run = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))
  assert.equal(run.world.seed, 9912)
  assert.equal(run.intervalsMs.length, run.timing.samples)
  assert.ok(run.timing.samples > 30)
  assert.ok(run.replay.ticks > 0 && run.replay.ticks <= 3600)
  assert.ok(run.distanceM > from + 3)
  assert.ok(run.timing.slowestDraw.drawMs > 0 && run.timing.slowestDraw.tick <= run.tick)
  assert.ok(run.replay.runs.some((row) => row[1] > 0 && row[2] > 0))
  await json('manual-report', run)
  await click('Clear trace')
  assert.equal((await api('metrics')).samples, 0)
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
  assert.equal(saved.options.traveler, 'kite')
  assert.ok(
    Object.values(saved.flags).every((value) => !value),
    'Debug lines must reset on fresh launch',
  )
  await api('pause')
  const replayed = await api('replayReport', run)
  assert.deepEqual(JSON.parse(JSON.stringify(replayed.pose)), run.pose)
  assert.equal(replayed.tick, run.tick)
  assert.equal(replayed.distance, run.distanceM)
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
// Reproduce a cold Metal start without an actual slow GPU. Hold the
// departing queue at its normal drain point, then let the real switch
// finish. No changes inside the app or access to the development probe.
async function slowCrossing() {
  const title = page.getByLabel('Worlds', { exact: true })
  const before = await title.innerText()
  await page.evaluate(() => {
    const queue = GPUQueue.prototype
    const submitted = queue.onSubmittedWorkDone
    const wait = new Promise((resolve) => {
      globalThis.releaseDrain = () => {
        queue.onSubmittedWorkDone = submitted
        resolve()
      }
    })
    queue.onSubmittedWorkDone = async function () {
      await submitted.call(this)
      await wait
    }
  })
  const ripple = page.getByTestId('passage')
  try {
    await page.keyboard.press('n')
    await ripple.waitFor({ timeout: 5000 })
    await page.waitForTimeout(1850)
    assert.equal(await title.innerText(), before)
    assert.ok(await controls.isVisible())
    assert.equal(await page.getByText('UNBOUNDED', { exact: true }).isVisible(), false)
    assert.equal(await ripple.evaluate((el) => getComputedStyle(el).pointerEvents), 'none')
    await snapshot('cold-crossing')
  } finally {
    await page.evaluate(() => {
      globalThis.releaseDrain()
      delete globalThis.releaseDrain
    })
  }
  await ripple.waitFor({ state: 'detached', timeout: 8500 })
  assert.notEqual(await title.innerText(), before)
  console.log('Kept the departing view and controls through a delayed GPU queue drain')
}

async function testLinks() {
  for (const [world, actor, title] of [
    ['734', 'Sirocco', chartTitle(synthesize(734))],
    ['wind', 'Ibis', 'Wind Loom'],
    ['5', 'Kite', chartTitle(synthesize(5))],
  ]) {
    const address = new URL(url)
    address.searchParams.set('world', world)
    address.searchParams.set('traveler', actor.toLowerCase())
    address.searchParams.set('check', '1')
    await page.goto(address.href, { waitUntil: 'domcontentloaded' })
    await controls.waitFor()
    await page.getByText(title, { exact: true }).waitFor()
    const result = new URL(page.url())
    assert.equal(result.searchParams.get('check'), '1')
    assert.ok(!result.searchParams.has('traveler') && !result.searchParams.has('world'))
    await snapshot('link-' + world)
    await page.getByLabel('Worlds', { exact: true }).click()
    const selected = page.getByRole('button', { name: actor, exact: true })
    await selected.waitFor()
    assert.equal(await selected.getAttribute('aria-pressed'), 'true')
    if (!production) {
      const current = await api('state')
      assert.equal(current.options.traveler, actor.toLowerCase())
      assert.equal(String(current.world.atlas ?? current.world.family), world)
    }
  }
  console.log('Opened all three travelers by link, preserving other query parameters')
}
try {
  await open()
  console.log(
    await page.evaluate(async () => {
      const a = await navigator.gpu.requestAdapter()
      return [navigator.userAgent, a?.info?.vendor, a?.info?.architecture].join(' ')
    }),
  )
  if (mode === 'trial' || mode === 'trial-site') await phoneTrial()
  else if (endurance) await testEndurance(page, output, json)
  else if (mode === 'residency') await testResidency(page, api, json)
  else if (recording) await recordRun()
  else if (mode === 'ui') await stepUI()
  else if (mode === 'links') await testLinks()
  else if (mode === 'discover') await discoveries()
  else if (mode === 'space') {
    await api('pause')
    await api('options', { traveler: 'ibis', quality: 'ultra', resolution: 1, adaptive: false })
    const reports = []
    for (const code of [3452207199, 3271682946, 2853008715, 3241070133, 3057393255, 3489661085]) {
      const world = new World(synthesize(code))
      const field = world.recurrence
      const tune = world.sea > 1 ? 0.5 : world.wing > 0.5 ? 0.79 : 0.38
      const sim = new Simulation(world, world.launch(), tune)
      await api('discover', code)
      await api('reset')
      const samples = []
      const input = { ...neutral(tune), drive: 1, burst: true }
      for (const tick of [0, 285, 630, 760, 820, 1100]) {
        const steps = tick - sim.tick
        for (let i = 0; i < steps; i++) sim.step(input)
        const state = await api('advance', steps, input)
        assert.equal(state.recoveries, 0)
        assert.deepEqual(state.pose, sim.p)
        const p = sim.p
        const local = await api('inspect', p.x, p.z, p.y)
        const g = { x: 0, y: -world.spec.gravity, z: 0 }
        const energy = world.spec.gravity * p.y + field.potential(p.x, p.y, p.z, g)
        assert.deepEqual(local.gravity, g)
        assert.equal(local.potential, energy)
        assert.equal(field.contains(p.x, p.y, p.z, 1.88), false)
        samples.push({ tick, speed: state.speed, pose: p.y, gravity: g })
        if (tick !== 630 && tick !== 820) await snapshot(code + '-' + String(tick).padStart(4, '0'))
      }
      const gpu = await api('compareTerrain')
      assert.ok(
        gpu.count >= 5000 && gpu.max < 0.16 && gpu.near < 0.03,
        'Folded bed and collision diverged',
      )
      reports.push({ code, samples, gpu })
      console.log(
        chartTitle(world.spec),
        gpu.count,
        'bed samples, max error mm',
        (gpu.max * 1000).toFixed(2),
      )
    }
    await json('folds', reports)
    // Same location, downward velocity and trim. Change just the entry
    // speed, then just the density. Height is measured at the feet.
    const prism = synthesize(2853008715)
    const landings = []
    for (const [speed, density] of [
      [20, prism.specificGravity],
      [30, prism.specificGravity],
      [20, 1],
    ]) {
      const spec = { ...prism, specificGravity: density }
      const world = new World(spec)
      const origin = { x: 0, y: world.sea + 0.08, z: 0, yaw: 0 }
      const velocity = { x: 0, y: -1.5, z: -speed }
      const input = neutral(0.6)
      const sim = new Simulation(world, origin, 0.5)
      sim.place(origin, velocity)
      await api('load', spec)
      await api('place', origin, velocity)
      for (let i = 0; i < 240; i++) sim.step(input)
      const { pose, recoveries } = await api('advance', 240, input)
      assert.deepEqual(pose, sim.p)
      assert.equal(recoveries, 0)
      landings.push({ speed, density, height: pose.y - world.sea, planing: pose.planing })
      await snapshot('entry-' + speed + '-' + density.toFixed(3))
    }
    assert.ok(landings[0].height < -5 && !landings[0].planing)
    assert.ok(landings.slice(1).every((a) => Math.abs(a.height) < 0.25 && a.planing > 0.5))
    await json('solvent', landings)
    console.log(
      'Sami Prism, metre offsets after two seconds',
      landings.map((a) => a.height.toFixed(2)),
    )
  } else if (mode === 'threshold') {
    await api('pause')
    await api('options', { traveler: 'sirocco', quality: 'ultra', resolution: 1, adaptive: false })
    const salt = new World(defaults.salt)
    const ring = salt.arches.get(1, 2).threshold
    const velocity = { x: ring.az * 26, y: 0, z: -ring.ax * 26 }
    const start = (d) => ({
      x: ring.x - d * ring.az,
      z: ring.z + d * ring.ax,
      y: 0,
      yaw: Math.atan2(ring.az, ring.ax),
    })
    for (const d of [132, 64, 28, 8]) {
      const aim = await api('place', start(d), velocity)
      await snapshot('approach-' + d)
      if (d < 90) assert.equal(aim.threshold?.code, ring.code)
    }
    await api('place', start(22), velocity)
    await api('resume')
    await page.waitForFunction(
      (g) => {
        const { pose } = globalThis.__unbounded.state()
        return (pose.x - g.x) * g.az - (pose.z - g.z) * g.ax > 9
      },
      ring,
      { timeout: 5000 },
    )
    assert.equal((await api('state')).world.atlas, undefined)
    await api('pause')
    const entry = await api('place', start(54), velocity)
    assert.equal(entry.threshold?.code, ring.code)
    await page.getByText('CROSS', { exact: true }).waitFor({ timeout: 3000 })
    await api('resume')
    await page.keyboard.down('f')
    await page.waitForFunction(() => globalThis.__unbounded.state().input.burst)
    await page.waitForFunction(() => globalThis.__unbounded.state().speed > 38)
    await snapshot('burst')
    await page.waitForFunction((code) => globalThis.__unbounded.state().world.atlas === code, ring.code, {
      timeout: 5000,
    })
    await page.keyboard.up('f')
    await page.waitForFunction(() => globalThis.__unbounded.state().tick > 48)
    await snapshot('enter')
    await page.waitForFunction(() => !globalThis.__unbounded.state().crossing)
    await api('pause')
    const arrival = await api('state')
    assert.equal(arrival.feedback.cues.cross, 1)
    assert.equal(arrival.world.atlas, ring.code)
    assert.equal(arrival.recoveries, 0)
    await snapshot('arrival')
    console.log(
      'Coast stayed in Salt Print. Held Surge traveled to',
      ring.code,
      'speed',
      arrival.speed.toFixed(2),
    )
    await json('flight', { entry, ring, arrival })
    // A real atlas address with a passage reachable in one gesture.
    // Use the ordinary sheet, then the on-screen Surge button throughout.
    const choose = (name) => page.getByRole('button', { name, exact: true }).click()
    await api('resume')
    await choose('Worlds')
    await choose(chartTitle(synthesize(1799)))
    await page.waitForFunction(() => {
      const t = globalThis.__unbounded.state()
      return t.world.atlas === 1799 && !t.crossing
    })
    // The last crossing carried our altitude. Return to this address's
    // own launch before trying the one-thumb route.
    await choose('Worlds')
    await choose('Return to start')
    await controls.waitFor()
    await snapshot('ice')
    const { action, burst } = pads(viewport.width, viewport.height)
    const touch = !desktop && !safari ? await context.newCDPSession(page) : undefined
    if (touch) {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: action, y: burst, id: 1 }],
      })
    } else {
      await page.mouse.move(action, burst)
      await page.mouse.down()
    }
    await page.waitForFunction(() => globalThis.__unbounded.state().input.burst, {}, { timeout: 2000 })
    await page.waitForFunction(
      () => globalThis.__unbounded.state().threshold !== null,
      {},
      { timeout: 5300 },
    )
    const target = (await api('state')).threshold.code
    await snapshot('ice-run')
    await page.waitForFunction((code) => globalThis.__unbounded.state().world.atlas === code, target, {
      timeout: 5600,
    })
    if (touch) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await touch.detach()
    } else await page.mouse.up()
    await page.waitForFunction(() => !globalThis.__unbounded.state().crossing)
    const exit = await api('state')
    assert.ok(!exit.input.burst)
    assert.equal(exit.feedback.cues.cross, 1)
    console.log('Button-only crossing', chartTitle(exit.world), target, exit.speed.toFixed(2))
    await snapshot('ice-sky')
    await json('single-touch', exit)
  } else if (mode === 'cross') {
    await api('pause')
    await api('options', { traveler: 'ibis', quality: 'ultra', resolution: 1, adaptive: false })
    await api('reset')
    const before = await api('advance', 236, { drive: 1, steer: 0.13, burst: true, tune: 0.32 })
    await snapshot('departure')
    const trials = []
    for (const code of [19195, 6, 40]) {
      const t0 = Date.now()
      const start = await api('state')
      await api('cross', code)
      await api('submitted')
      const took = Date.now() - t0
      const arrival = await api('state')
      assert.equal(arrival.world.atlas, code)
      assert.ok(arrival.crossing)
      assert.ok(Math.abs(start.speed - arrival.speed) < 0.00001)
      assert.equal(start.pose.reserve, arrival.pose.reserve)
      let last = 0
      for (const tick of [0, 18, 33, 51, 70, 95, 118, 154]) {
        const end = await api('advance', tick - last, { drive: 0.12, tune: arrival.pose.tune })
        last = tick
        assert.equal(end.crossing, tick < 142)
        if (code === 19195 || [33, 70, 154].includes(tick))
          await snapshot(code + '-' + String(tick).padStart(3, '0'))
      }
      console.log(code, took, arrival.speed.toFixed(2), arrival.pose.reserve.toFixed(2))
      trials.push({ start, arrival, took })
    }
    await api('options', { reducedMotion: true })
    await api('cross', 5)
    assert.equal((await api('advance', 42)).crossing, false)
    await api('options', { reducedMotion: false })
    await api('resume')
    await page.keyboard.down('w')
    await page.keyboard.press('n')
    await page.waitForFunction(() => globalThis.__unbounded.state().world.atlas !== 5)
    await page.waitForFunction(() => !globalThis.__unbounded.state().crossing)
    const hotkey = await api('state')
    assert.equal(hotkey.input.drive, 1)
    await page.keyboard.up('w')
    const chip = page.getByLabel('Worlds', { exact: true })
    const r = await chip.boundingBox()
    const button = { x: r.x + r.width * 0.5, y: r.y + r.height * 0.5, id: 2 }
    const waitForChange = () =>
      page.waitForFunction(
        (code) => globalThis.__unbounded.state().world.atlas !== code,
        hotkey.world.atlas,
        { timeout: 4200 },
      )
    if (desktop || safari) {
      await page.mouse.move(button.x, button.y)
      await page.mouse.down()
      await waitForChange()
      await page.mouse.up()
    } else {
      const touch = await context.newCDPSession(page)
      const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints })
      const { x, y, radius } = pads(viewport.width, viewport.height)
      const thumb = { x: x + radius * 0.42, y: y - radius * 0.71, id: 1 }
      await send('touchStart', [thumb])
      await send('touchStart', [thumb, button])
      await waitForChange()
      await page.waitForFunction(() => globalThis.__unbounded.state().tick >= 12)
      const result = await api('state')
      assert.ok(result.input.steer > 0.22 && result.input.drive > 0.5)
      await send('touchEnd', [])
      await touch.detach()
    }
    await page.waitForFunction(() => !globalThis.__unbounded.state().crossing)
    const held = await api('state')
    assert.ok(!held.suspended)
    assert.equal(held.feedback.cues.cross, 1)
    assert.equal(held.input.steer, 0)
    assert.equal(held.input.drive, 0)
    assert.ok(!held.feedback.error)
    assert.ok(held.feedback.peak > 0)
    await json('travel', { before, trials, hotkey, held })
  } else if (mode === 'journey') await journey()
  else if (mode === 'floes') {
    await api('pause')
    await api('options', { traveler: 'ibis', quality: 'ultra', resolution: 1, adaptive: false })
    const codes = (process.env.QA_CODES ?? '1844,7882,15727,28062,36545').split(',').map(Number)
    const frames = (process.env.QA_FRAMES ?? '0,185,425,680,1030').split(',').map(Number)
    const trials = []
    for (const code of codes) {
      await api('discover', code)
      await api('pause')
      await api('reset')
      const w = new World(synthesize(code))
      const results = []
      let last = 0
      for (const tick of frames) {
        const {
          pose: p,
          surface,
          recoveries,
        } = await api('advance', tick - last, { drive: 1, tune: 0.57 })
        last = tick
        assert.equal(recoveries, 0)
        results.push([tick, +(p.y - w.sea).toFixed(2), +p.planing.toFixed(2), surface.material])
        await snapshot(String(code) + '-' + String(tick).padStart(4, '0'))
      }
      const gpu = await api('compareTerrain')
      console.log(code, JSON.stringify(results), JSON.stringify(gpu))
      assert.ok(
        gpu.count > 5000 && gpu.max < 0.16 && gpu.near < 0.03,
        'Terrain diverged from collision on a shelf',
      )
      trials.push({ code, results, gpu })
    }
    await json('measurements', trials)
  } else if (mode === 'faults') {
    await api('pause')
    await api('options', { adaptive: false, resolution: 1, quality: 'ultra' })
    const reports = []
    for (const spec of [defaults.salt, defaults.wind, ...[19195, 5, 6, 40, 47, 6534].map(synthesize)]) {
      const w = new World(spec),
        bed = new World({ ...spec, faulting: 0 })
      let best = 0,
        x = 0,
        z = 0
      for (let i = -100; i < 100; i++)
        for (let j = -100; j < 100; j++) {
          const a = i * 27,
            b = j * 27
          const rise = w.height(a, b) - bed.height(a, b)
          if (rise > best) {
            best = rise
            x = a
            z = b
          }
        }
      const y = w.height(x, z)
      const r = Math.max(140, best * 1.95)
      let bestSide = -Infinity,
        yaw = 0
      for (let i = 0; i < 32; i++) {
        const a = i * 0.19634954084936
        const u = Math.sin(a),
          v = -Math.cos(a)
        let score = 0
        for (let j = 1; j <= 6; j++) {
          const d = (j * r) / 6
          const h = w.height(x - u * d, z - v * d)
          score += Math.min(160, y - h) / 6
          score -= Math.max(0, h - y + 25)
        }
        if (score > bestSide) {
          yaw = a
          bestSide = score
        }
      }
      const code = spec.atlas ?? spec.family
      await api('load', spec)
      const t = { x, y: y + 1, z }
      const eye = (dy, far, angle) => ({
        x: x - far * r * Math.sin(yaw + angle),
        y: y + dy * r,
        z: z + far * r * Math.cos(yaw + angle),
      })
      await api('place', { x, y, z, yaw: yaw + Math.PI })
      const gpu = await api('compareTerrain')
      assert.ok(gpu.max < 0.16 && gpu.near < 0.03, JSON.stringify(gpu))
      await api('camera', { eye: eye(0.13, 1.1, 0), target: { ...t, y: y - 0.2 * r } })
      await snapshot(code + '-edge')
      await api('camera', { eye: eye(1.37, 0.7, -0.35), target: t })
      await snapshot(code + '-map')
      await api('camera', null)
      await snapshot(code + '-crest')
      console.log(code, Math.round(best), x, z, 'error mm', (gpu.max * 1000).toFixed(2))
      reports.push({ code, x, y, z, yaw, rise: best, gpu })
    }
    await json('sites', reports)
  } else if (mode === 'gully') {
    await api('pause')
    for (const [code, t] of [
      [40, 15],
      [19195, 60],
    ]) {
      const spec = synthesize(code)
      await api('load', spec)
      await api('options', { traveler: 'ibis', adaptive: false, resolution: 1 })
      await api('reset')
      const start = await api('state')
      const { route, summary } = planRide(spec, t, start.pose.tune)
      const end = await api('replay', route)
      assert.deepEqual(end.pose, summary.finalPose)
      console.log(code, end.view)
      await snapshot(code + '-base')
      await api('shadows', false)
      await snapshot(code + '-unlit')
      const p = end.pose
      const { x, y, z } = p
      for (const [k, v] of [0, 0.5, 1, 1.5].entries()) {
        const a = p.yaw + Math.PI * v
        await api('camera', {
          eye: { x: x - 2.6 * Math.sin(a), z: z + 2.6 * Math.cos(a), y: y + 3.1 },
          target: { x, y: y + 1, z },
        })
        await snapshot(code + '-look' + k)
      }
      await api('shadows', true)
      await api('camera', null)
    }
  } else if (mode === 'figures') {
    await inspectFigures({ page, api, defaults, output })
  } else if (mode === 'soar') {
    await api('pause')
    await api('load', defaults.wind)
    await api('options', { traveler: 'kite', adaptive: false, resolution: 1 })
    await api('reset')
    const { pose: start } = await api('state')
    let top = start.y
    const samples = []
    const shot = async (label) => {
      const reading = await api('state')
      assert.equal(reading.recoveries, 0)
      await snapshot(label)
      samples.push({ label, ...reading })
    }
    await shot('opening')
    for (let i = 0; i < 36; i++) {
      const p = (
        await api('advance', 60, {
          drive: i < 2 ? 1 : i < 4 ? 0.1 : i < 14 ? -0.95 : 0,
          burst: i < 5,
          tune: 0.79,
        })
      ).pose
      top = Math.max(top, p.y)
      if ([2, 4, 8, 11, 16, 19, 24, 35].includes(i)) await shot('climb-' + String(i).padStart(2, '0'))
    }
    assert.ok(top > start.y + 160)
    // Keep the same world and look from either side of the scrolling
    // layer boundaries. Include a far jump and a return to the same air.
    for (const y of [360, 371, 550, 627, 640, 900, 1200, 961, 650, 550]) {
      await api('place', { ...start, y }, { x: -22, y: -6, z: -12 })
      await api('advance', 80, { tune: 0.85, drive: 0.15 })
      await shot('high-' + y + '-' + samples.length)
    }
    assert.deepEqual(samples.at(-1).pose, samples[11].pose)
    await json('flight', samples)
    // An unassisted takeoff from the heated ravine on the long ride.
    const gorge = new World(defaults.wind),
      x = -1773,
      z = 1170,
      y = gorge.height(x, z)
    await api('place', { x, y, z, yaw: 0 }, { x: 0, y: 0, z: 0 })
    let second = 0
    for (const t of [0, 1, 3, 7, 9, 10, 12, 15, 20]) {
      const q = await api('advance', (t - second) * 120, { jump: true, tune: 0.9 })
      second = t
      await snapshot('gorge-' + String(t).padStart(2, '0'))
      assert.equal(q.recoveries, 0)
      if (!t) assert.ok(q.wind.y > 12)
      if (t === 20) assert.ok(q.pose.y > y + 75 && q.pose.clearance > 65)
    }
    console.log('Peak gain', Math.round(top - start.y), 'm, ceiling views', samples.length)
  } else if (mode === 'traverse') {
    // Visit the difficult contacts at phone scale using real game inputs.
    await api('pause')
    await api('options', { traveler: 'sirocco', quality: 'ultra', resolution: 1, adaptive: false })
    await api('reset')
    const report = []
    async function moment(name, ticks, input) {
      if (ticks) await api('advance', ticks, input)
      const { pose: p, recoveries, world } = await api('state')
      assert.equal(recoveries, 0)
      const speed = Math.hypot(p.vx, p.vy, p.vz)
      console.log(name, ...[speed, p.y, p.reserve, p.planing].map((v) => +v.toFixed(2)))
      report.push({ name, pose: p, speed, world })
      await snapshot(name)
      return p
    }
    const charge = async () =>
      Number(await page.getByTestId('surge-gauge').getAttribute('stroke-dashoffset'))
    const baseline = await charge()
    const released = await moment('01-surge', 174, { drive: 1, burst: true })
    assert.ok(released.reserve < 0.7 && released.burst > 0.95)
    assert.ok((await charge()) > baseline + 50, 'Surge indicator must show the remaining charge')
    await moment('02-release', 86, { drive: 1, steer: 0.22 })
    await moment('03-crest', 133, { drive: 1, steer: 0.17 })
    await api('load', defaults.wind)
    await api('reset')
    const d = await moment('04-dive', 690, { tune: 0.79, jump: true, drive: 1 })
    assert.ok(d.trim > 0.95 && d.vy < -6)
    assert.ok(await page.getByText('CATCH', { exact: true }).isVisible())
    assert.ok(await page.getByText('FLARE', { exact: true }).isVisible())
    for (const id of ['sirocco', 'kite', 'ibis']) {
      await api('options', { traveler: id })
      await api('camera', {
        eye: { x: d.x + Math.cos(d.yaw) * 4.5, y: d.y + 1.25, z: d.z + Math.sin(d.yaw) * 4.5 },
        target: { x: d.x, y: d.y + 1, z: d.z },
      })
      await snapshot('04-side-' + id)
    }
    await api('camera', null)
    await moment('05-flare', 110, { drive: -1, burst: true, tune: 0.94 })
    await moment('06-climb', 170, { drive: -0.43, burst: true, tune: 0.95 })
    const level = 30
    const test = {
      ...defaults.salt,
      tide: level,
      temperature: 12,
      drag: 0.8,
      wind: 0,
      density: 0,
      convection: 0,
      relief: 30,
      undercut: 0,
    }
    await api('load', test)
    await api('pause')
    const splash = async (vy) =>
      api('place', { x: 0, z: 0, y: level + 0.17, yaw: 0 }, { x: 0, y: vy, z: -30 })
    await splash(-2)
    const skim = await moment('07-skim', 160, { tune: 0.55, steer: 0.35 })
    assert.ok(skim.planing > 0.9)
    assert.ok(await page.getByText('POP', { exact: true }).isVisible())
    const pop = await moment('08-pop', 55, { tune: 0.55, jump: true })
    assert.ok(pop.y > level + 1)
    await splash(-15)
    await moment('09-pierce', 80, { tune: 0.43 })
    await moment('10-swim', 180, { drive: 1, tune: 0.33 })
    await moment('11-kick', 120, { drive: 0.79, tune: 1, jump: true })
    await api('discover', 19195)
    await api('options', { traveler: 'sirocco' })
    const lip = {
      x: -194.70873122838728,
      y: 53.733312561714406,
      z: 83.8708275982969,
      yaw: 2.0324208044410614,
    }
    await api('place', lip, { x: 0, y: 0, z: 0 })
    await moment('12-reach', 6, { drive: 0.66, tune: 0.72 })
    const prompt = page.getByText('VAULT', { exact: true })
    assert.ok(await prompt.isVisible(), 'The lip offers a vault before the tap')
    const hand = await moment('12-palm', 14, { jump: true, drive: 0.66, tune: 0.72 })
    assert.ok(hand.vault > 0.3)
    assert.ok(!(await prompt.isVisible()))
    await api('camera', {
      eye: {
        x: hand.x + Math.cos(hand.yaw) * 4.5,
        y: hand.y + 1.6,
        z: hand.z + Math.sin(hand.yaw) * 4.5,
      },
      target: { x: hand.x, y: hand.y + 1, z: hand.z },
    })
    await snapshot('12-brace')
    await moment('13-swing', 18, { drive: 0.66, tune: 0.72 })
    await api('camera', null)
    const landed = await moment('14-shelf', 110, { drive: 0.66, tune: 0.72 })
    assert.ok(landed.y > lip.y + 0.9 && landed.vault === 0)
    await json('sequence', report)
  } else if (mode === 'arches') {
    await api('pause')
    for (const spec of [defaults.salt, defaults.wind, synthesize(5), synthesize(40)]) {
      const w = new World(spec)
      const field = w.arches
      const start = w.launch()
      await api('load', spec)
      await api('options', { quality: 'ultra', resolution: 1, adaptive: false })
      await api('reset')
      const prefix = String(spec.atlas ?? spec.family)
      await snapshot(prefix + '-launch')
      let k = 0
      for (let j = -4; j <= 4 && k < 3; j++)
        for (let i = -4; i <= 4 && k < 3; i++) {
          const s = field.get(i, j)
          if (!s.active) continue
          const base = w.height(s.x, s.z)
          const point = (along = 0, y = base, across = 0) => ({
            x: s.x - s.az * along + s.ax * across,
            z: s.z + s.ax * along + s.az * across,
            y,
          })
          const at = point(-1.41 * s.span)
          const h = w.height(at.x, at.z)
          const c = field.column(s.x, s.z)
          if (!c || c.bottom - base < 9 || h > base + 0.58 * s.height) continue
          const yaw = Math.atan2(-s.az, -s.ax)
          const entry = { ...at, y: h, yaw }
          await api('place', entry)
          await snapshot(prefix + '-entry' + k)
          const eye = point(-s.span * 2.35, Math.max(h + 7, base + 8), s.span * 0.34)
          eye.y = Math.max(eye.y, w.height(eye.x, eye.z) + 8)
          await api('camera', {
            eye,
            target: point(0, (s.crown + base) * 0.49),
          })
          await snapshot(prefix + '-across' + k)
          await api('camera', null)
          const atBase = await api('inspect', s.x, s.z, base + 1)
          const above = await api('inspect', s.x, s.z, s.height + 1)
          assert.ok(above.height - atBase.height > 6)
          await api('place', { ...point(0, base), yaw })
          await snapshot(prefix + '-under' + k)
          await api('place', { ...point(0, above.height), yaw: yaw + Math.PI * 0.5 })
          await snapshot(prefix + '-over' + k)
          if (spec === defaults.salt && k === 0) {
            const velocity = { x: 6 * s.ax, y: 0, z: 6 * s.az }
            for (const [site, height] of [
              ['crown', above.height],
              ['bed', base],
            ]) {
              await api('place', { ...point(0, height), yaw: Math.atan2(s.ax, -s.az) }, velocity)
              await api('advance', 46)
              const inks = await api('impressions')
              console.log(site, inks)
              assert.ok(inks[site] > 0 && inks.shadow > 0)
              assert.equal(inks[site === 'crown' ? 'bed' : 'crown'], 0)
              await snapshot(prefix + '-trace-' + site)
            }
          }
          console.log(prefix, k, i, j, Math.round(s.span), Math.round(s.crown), Math.round(atBase.height))
          k++
        }
      assert.ok(k > 0)
    }
    // A player's route with ordinary controls, straight from the default
    // launch. Neither the headings nor the bridge positions are authored.
    for (const [code, traveler] of [
      [734, 'ibis'],
      [421, 'sirocco'],
      [480, 'kite'],
    ]) {
      await api('options', { traveler })
      await api('discover', code)
      await api('reset')
      const start = await api('state')
      assert.equal(start.world.atlas, code)
      let passage = 0
      for (let f = 0; f <= 32; f++) {
        const s = await api('advance', f ? 60 : 0, { drive: 1, tune: start.pose.tune })
        const { x, y, z } = s.pose
        const local = await api('inspect', x, z, y)
        assert.equal(s.recoveries, 0)
        if (local.rock && local.rock.bottom > y + 1.88) passage++
        if (f % 4 === 0 || f === 21 || f === 23)
          await snapshot('through-' + code + '-' + String(f).padStart(2, '0'))
      }
      console.log(code, passage, 'samples below the span')
      assert.ok(passage > 0)
    }
  } else if (mode === 'tide') {
    await api('pause')
    const { world: spec } = await api('state')
    const reef = {
      ...spec,
      temperature: 23,
      salinity: 0.37,
      density: 1.55,
      gravity: 8,
      drag: 0.78,
      wind: 4.7,
      tide: 49,
      relief: 94,
      hardness: 0.53,
      erosion: 0.31,
      basin: -0.23,
      convection: 3,
    }
    await api('options', { quality: 'ultra', resolution: 1, adaptive: false, traveler: 'kite' })
    await api('load', reef)
    await api('pause')
    await api('reset')
    const start = await api('state')
    assert.ok(start.pose.immersion > 0.95 && !start.pose.grounded)
    await snapshot('00-start')
    for (const [name, n, input] of [
      ['01-cruise', 408, { drive: 1, tune: 0.5 }],
      ['02-dive', 310, { drive: 1, tune: 0.16, steer: 0.49 }],
      ['03-kick', 156, { drive: 0.84, tune: 0.73, jump: true }],
      ['04-rise', 100, { drive: 0.84, tune: 0.73, jump: true }],
      ['05-breach', 97, { drive: 0.84, tune: 0.73, jump: true }],
      ['06-air', 110, { drive: 0.32, tune: 0.52 }],
      ['07-return', 125, { drive: 0.84, tune: 0.5 }],
      ['08-depth', 202, { drive: 0.8, tune: 0.43 }],
    ]) {
      await api('advance', n, input)
      const now = await api('state')
      console.log(
        name,
        [now.pose.y - reef.tide, now.pose.clearance, now.pose.vy, now.pose.immersion].map(
          (n) => +n.toFixed(2),
        ),
      )
      assert.equal(now.recoveries, 0)
      const depth = reef.tide - now.pose.y
      if (name === '02-dive') assert.ok(depth > 15 && now.pose.vy < -4, 'trim down should dive')
      if (name === '03-kick')
        assert.ok(now.pose.vy > 5 && now.pose.immersion > 0.99, 'first kick reverses the dive')
      if (name === '05-breach')
        assert.ok(Math.abs(depth) < 1 && now.pose.immersion > 0.05 && now.pose.immersion < 0.95)
      if (name === '06-air') assert.ok(depth < -1 && now.pose.immersion < 0.01)
      if (name === '08-depth') assert.ok(depth > 3 && now.pose.immersion > 0.99)
      await snapshot(name)
      await json(name, now)
    }
    await api('reset')
    const { x, y, z } = start.pose
    for (const [name, eye, target] of [
      ['09-above', { x, y: y + 30, z: z + 23 }, { x, y, z }],
      ['10-sunlight', { x: x + 2, y: y - 5, z: z + 2 }, { x, y: y + 1, z }],
      ['11-atoll', { x: x + 97, y: y + 117, z: z + 17 }, { x, y: y - 25, z }],
    ]) {
      await api('camera', { eye, target })
      await snapshot(name)
    }
    // Hold the same physical pointer across the liquid boundary. The
    // action label changes under it without cancelling the finger.
    await api('camera', null)
    await api('discover', 6534)
    await api('reset')
    const { pose: below } = await api('state')
    const { action, jump } = pads(viewport.width, viewport.height)
    await page.getByText('KICK', { exact: true }).waitFor()
    await snapshot('12-neki-reef')
    await page.mouse.move(action, jump)
    await page.mouse.down()
    try {
      await api('resume')
      await page.getByText('CATCH', { exact: true }).waitFor({ timeout: 8000 })
      await page.waitForFunction(() => globalThis.__unbounded.state().tick >= 480)
      const above = await api('state')
      assert.equal(above.input.jump, true)
      assert.ok(above.pose.y > below.y + 24 && above.pose.immersion < 0.001)
      await snapshot('13-neki-air')
    } finally {
      await page.mouse.up()
    }
    await page.waitForFunction(() => !globalThis.__unbounded.state().input.jump)
    await api('pause')
  } else if (mode === 'surfaces') {
    await api('pause')
    const { world: spec, pose: open } = await api('state')
    const snow = { x: -160, z: -306, yaw: 0 }
    const pan = { x: open.x, z: open.z, yaw: open.yaw }
    await api('options', { quality: 'ultra', resolution: 1, adaptive: false })
    for (const [name, law, at] of [
      ['Powder', {}, snow],
      ['Ice', { temperature: -31 }, pan],
      ['Brine', {}, pan],
      ['Rock', { temperature: 25, precipitation: 0.06 }, snow],
      [
        'Lava',
        {
          geothermal: 0.99,
          temperature: 57,
          convection: 15,
          precipitation: 0.03,
          salinity: 0,
          hour: 17.6,
        },
        // Open melt between two raised pieces of basalt, same salt seed.
        { x: -352, z: -28, yaw: 0 },
      ],
    ]) {
      await api('pause')
      await api('load', { ...spec, ...law })
      await api('pause')
      const y = (await api('inspect', at.x, at.z)).height
      const start = { ...at, y }
      await api('place', start, { x: Math.sin(at.yaw) * 18, y: 0, z: -Math.cos(at.yaw) * 18 })
      await api('advance', 90, { tune: 0.8 })
      const { surface, pose } = await api('state')
      console.log(
        name,
        surface.material,
        surface.grip.toFixed(3),
        'friction',
        Math.hypot(pose.vx, pose.vy, pose.vz).toFixed(2),
        'm/s',
      )
      assert.equal(surface.material, name)
      await snapshot(name)
      const rear = async () => {
        const { pose: p } = await api('state')
        await api('camera', {
          eye: { x: p.x - 4 * Math.sin(at.yaw), y: p.y + 9, z: p.z + 4 * Math.cos(at.yaw) },
          target: { x: p.x - 3 * Math.sin(at.yaw), y: p.y, z: p.z + 3 * Math.cos(at.yaw) },
        })
      }
      await rear()
      await snapshot(name + '-line')
      if (name === 'Powder') {
        await api('camera', null)
        await api('place', start)
        await api('advance', 414, { tune: 0.71, drive: 0.34 })
        await rear()
        await snapshot(name + '-walk')
        await api('advance', 180, { brake: true })
        await snapshot(name + '-pause')
      }
      await api('camera', null)
    }
    await api('discover', 6)
    const caldera = new World(synthesize(6))
    for (const [x, side, material] of [
      [-470, 1, 'Lava'],
      [-458, -1, 'Rock'],
    ]) {
      const z = -380
      await api('place', { x, y: caldera.height(x, z), z, yaw: side * 1.55 }, { x: 0, y: 0, z: 0 })
      const q = await api('state')
      assert.equal(q.surface.material, material)
      const gpu = await api('compareTerrain')
      assert.ok(gpu.count >= 5000 && gpu.max < 0.16 && gpu.near < 0.03, JSON.stringify(gpu))
      console.log(
        'Caldera',
        material,
        gpu.count,
        'samples, worst error in mm',
        (gpu.max * 1000).toFixed(2),
      )
      await snapshot('caldera-' + material)
    }
  } else if (mode === 'replay') {
    // The test context is disposable. Keep device metadata outside the page.
    assert.ok(
      ['localhost', '127.0.0.1', '[::1]'].includes(new URL(page.url()).hostname),
      'Replay on local Metro',
    )
    const { world, replay, options, pose, distanceM } = JSON.parse(
      await readFile(process.env.REPORT, 'utf8'),
    )
    assert.ok(replay, 'Copy a manual ride from Stats after moving. A test ride uses the built-in recipe.')
    await api('pause')
    await api('options', { ...options, sensitivity: 1, adaptive: false })
    const end = await takeFilm({
      page,
      api,
      family: world.family,
      output,
      json,
      report: { world, replay },
    })
    if (!process.env.QA_STILLS && pose) {
      const error = Math.hypot(end.pose.x - pose.x, end.pose.y - pose.y, end.pose.z - pose.z)
      console.log(
        'Final position difference',
        error,
        'm. Distance difference',
        end.distance - distanceM,
        'm.',
      )
    }
  } else if (production) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await snapshot('web')
    await choose('Wind Loom')
    await context.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await controls.waitFor()
    await snapshot('offline')
    assert.ok(await page.getByText('Wind Loom', { exact: true }).isVisible())
    const offlineClick = async (name) => {
      await page.getByLabel('Worlds', { exact: true }).click()
      await page.getByRole('button', { name, exact: true }).click()
      await controls.waitFor()
    }
    await offlineClick('Kite')
    await offlineClick(chartTitle(synthesize(5)))
    await page.getByText('KICK', { exact: true }).waitFor()
    await snapshot('offline-sea')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await controls.waitFor()
    assert.ok(await page.getByText(chartTitle(synthesize(5)), { exact: true }).isVisible())
    assert.equal(await page.evaluate(() => typeof globalThis.__unbounded), 'undefined')
    await slowCrossing()
    await testLinks()
    await context.setOffline(false)
    console.log('Offline app, switching, generated sea, restart, and release API boundary passed')
  } else if (mode === 'film' && process.env.QA_TAKE === 'voyage') {
    await api('pause')
    const codes = process.env.QA_CODES?.split(',') ?? ['734', 'wind', '5', 'salt', '40', '47', '6']
    for (const id of codes) {
      const spec = id === 'wind' || id === 'salt' ? defaults[id] : synthesize(Number(id))
      const traveler =
        id === '5' || id === '47' || id === '6534'
          ? 'kite'
          : id === 'wind' || id === '40'
            ? 'ibis'
            : 'sirocco'
      await api('load', spec)
      await api('options', { traveler })
      await takeFilm({ page, api, family: spec.family, code: spec.atlas, output, json })
    }
  } else {
    for (const family of ['salt', 'wind']) {
      if (family === 'wind') await choose('Wind Loom')
      if (process.env.QA_FAMILY && process.env.QA_FAMILY !== family) continue
      await api('pause')
      await api('reset')
      if (process.env.QA_SEED) await api('seed', Number(process.env.QA_SEED))
      if (mode === 'wardrobe') {
        const { pose: startPose } = await api('state')
        const camera = async (angle, pitch = 0.075, reach = 4.2, at = startPose) => {
          const x = at.x,
            y = at.y + 1.03,
            z = at.z,
            yaw = at.yaw + angle
          return api('camera', {
            eye: { x: x - Math.sin(yaw) * reach, y: y + reach * pitch, z: z + Math.cos(yaw) * reach },
            target: { x, y, z },
          })
        }
        for (const id of ['ibis', 'sirocco', 'kite']) {
          await api('options', { traveler: id, quality: 'ultra', resolution: 1, adaptive: false })
          const shot = (pose) => snapshot(family + '-' + id + '-' + pose)
          await api('reset')
          await shot('rear')
          if (family === 'salt') {
            for (const [pose, angle] of [
              ['face', Math.PI + 0.36],
              ['profile', -1.42],
              ['back', 0],
            ]) {
              await camera(angle)
              await shot(pose)
            }
            await api('reset')
            await api('advance', 255, { drive: 1, tune: 0.9 })
            await shot('run')
            await api('advance', 96, { drive: 0.64, tune: 0.83, steer: -0.87 })
            await shot('lean')
            await api('advance', 49, { jump: true, tune: 0.88 })
            await shot('pop')
          } else {
            await api('advance', 185, { jump: true, tune: 0.8 })
            await shot('lift')
            await api('advance', 200, { drive: 0.83, tune: 0.75 })
            await shot('dive')
            await api('advance', 87, { steer: 0.82, drive: -0.53, tune: 0.97 })
            await shot('bank')
            if (process.env.QA_ORBITS) {
              await api('reset')
              await api('advance', 197, { jump: true, tune: 0.86 })
              await api('advance', 314, { drive: 1, tune: 0.74 })
              const { pose } = await api('state')
              for (const [poseName, yaw, pitch, d] of [
                ['side', -Math.PI / 2, 0.08, 5.6],
                ['above', 0.1, 0.98, 8],
                ['under', 0.38, -0.6, 8.5],
                ['approach', 2.92, -0.13, 8.5],
                ['sidefront', 2.21, 0.38, 7.7],
              ]) {
                await camera(yaw, pitch, d, pose)
                await shot(poseName)
              }
              await api('camera', null)
            }
          }
        }
        continue
      }
      if (mode === 'film') {
        await takeFilm({ page, api, family, output, json })
        continue
      }
      if (mode === 'stress') {
        await stress(family)
        continue
      }
      if (mode === 'atlas') {
        await atlas(family)
        continue
      }
      if (mode === 'timing') {
        await timing(family)
        continue
      }
      if (mode === 'check') {
        await api('resume')
        if (!desktop) {
          const stick = pads(viewport.width, viewport.height)
          await page.touchscreen.tap(stick.x, stick.y)
          await page.waitForFunction(
            () => globalThis.__unbounded.state().feedback.state === 'running',
            null,
            { timeout: 5000 },
          )
          assert.ok((await api('state')).feedback.cues.move >= 1)
        }
        await page.keyboard.down('w')
        await page.waitForFunction(() => globalThis.__unbounded.state().distance > 1)
        await page.waitForFunction(() => globalThis.__unbounded.state().feedback.peak > 0.001, null, {
          timeout: 5000,
        })
        await page.keyboard.up('w')
        await api('pause')
        await api('reset')
      }
      const initial = await api('state')
      console.log('GPU bed', family, await api('compareTerrain'))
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
        // The moving pass can reveal an unseen material. Identical views
        // after warm-up must reuse all pipelines, including mirror and sky.
        await api('submitted')
        const before = await page.evaluate(() => globalThis.pipelineCreations)
        assert.ok(before > 0, 'No WebGPU render pipeline observed')
        for (let frame = 0; frame < 10; frame++) {
          await api('advance', 0)
          await api('submitted')
        }
        const after = await page.evaluate(() => globalThis.pipelineCreations)
        assert.equal(after, before, family + ' rebuilt a pipeline at rest')
        console.log(family, 'reused all pipelines across ten forced frames')
        const info = await api('inspect', end.pose.x, end.pose.z)
        assert.ok(info.height <= end.pose.y + 0.00001)
        const field = await api('compareTerrain')
        assert.ok(field.max < 0.12 && field.mean < 0.004 && field.near < 0.035, JSON.stringify(field))
        const capture = await api('capture')
        assert.match(capture, /^data:image\/png;base64,/)
        if (family === 'salt') await landing(initial.world)
        // Force a final single tick on the usual two-tick display loop.
        // Poll slowly so an accidental return to live input cannot hide.
        await api('reset')
        const stop = await api('rehearse', [{ ticks: 29, input: { drive: 0.5, tune: 0.61 } }], {
          pauseAtEnd: true,
        })
        await page.waitForFunction((t) => globalThis.__unbounded.state().tick >= t, stop, {
          polling: 100,
        })
        const stopped = await api('state')
        assert.ok(stopped.suspended)
        assert.equal(stopped.tick, stop)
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
  const video = page.video()
  await context.close()
  if (video) {
    await video.saveAs(path.join(output, 'touch.webm'))
    await video.delete()
  }
  await browser.close()
}
if (sound) await sound.merge(path.join(output, 'touch.webm'))
