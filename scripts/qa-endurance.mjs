import { World } from '../src/core/world.ts'
import { Simulation } from '../src/core/sim.ts'
import { readReplay } from '../src/runtime/replay.ts'
import assert from 'node:assert/strict'
import path from 'node:path'

// One minute of ordinary controls. Use the same sequence in radically
// different worlds and keep the same renderer alive throughout the trip.
const checkpoints = [
  [0, ['w']],
  [1.3, ['w', 'f']],
  [3.6, ['d', 'w']],
  [4.4, ['w']],
  [6.3, ['w', 'Space']],
  [9.1, ['s', 'Space']],
  [10.4, ['Space', 'a']],
  [12.2, []],
  [14.5, ['w', 'd']],
  [15.35, ['w']],
  [17.7, ['w', 'a']],
  [18.9, ['w']],
  [22.3, ['Space', 'w']],
  [23.6, ['f', 'Space']],
  [25.6, ['a']],
  [26.3, ['s']],
  [27.2, ['w']],
  [30.4, ['w', 'd']],
  [32.4, ['w']],
  [34.6, ['w', 'e']],
  [35.3, ['d', 'Space']],
  [36.6, ['Space']],
  [38.1, ['w']],
  [39.6, ['w', 'q']],
  [40.35, ['w']],
  [43.2, ['a', 'Space']],
  [44.9, ['w']],
  [46.1, ['d']],
  [47.4, ['Space', 'w', 'f']],
  [48.9, ['Space']],
  [50.3, ['d', 'Space']],
  [51.8, ['w']],
  [55.2, ['a', 'w']],
  [56.25, ['w']],
  [58.95, []],
]

export function verifyRide(report) {
  const world = new World(report.world)
  const sim = new Simulation(world, world.launch(), report.pose.tune)
  readReplay(report, sim.p).play(sim)
  assert.equal(report.tick, sim.tick)
  assert.equal(report.distanceM, sim.distance)
  // JSON normalizes -0 to 0.
  assert.deepEqual(report.pose, JSON.parse(JSON.stringify(sim.p)))
}

export async function testEndurance(page, output, json) {
  const duration = Number(process.env.QA_SECONDS ?? 60)
  const steps = Number(process.env.QA_WORLDS ?? 20)
  assert.ok(Number.isInteger(steps) && steps > 0, 'Use a positive whole number of worlds')
  assert.ok(duration >= 5 && duration <= 60, 'Use 5–60 seconds per world')
  const context = page.context()
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  const button = (name) => page.getByLabel(name, { exact: true })
  const press = (name) => button(name).click({ timeout: 8000 })
  const worlds = button('Worlds')
  await page.getByText('Velis Orrery', { exact: true }).waitFor()
  await page.waitForFunction(() => navigator.serviceWorker?.controller, undefined, { timeout: 30000 })
  await context.setOffline(true)

  const visits = []
  let held = new Set()
  async function drive(keys) {
    const next = new Set(keys)
    for (const k of held) if (!next.has(k)) await page.keyboard.up(k)
    for (const k of next) if (!held.has(k)) await page.keyboard.down(k)
    held = next
  }
  for (let i = 0; i < steps; i++) {
    const k = String(i).padStart(2, '0')
    let gapMs = 0
    if (i > 0) {
      const prior = await worlds.innerText()
      const before = Date.now()
      await page.keyboard.press('n')
      await page.waitForFunction(
        (t) => {
          const label = document.querySelector('[aria-label="Worlds"]')?.innerText
          return label && label !== t
        },
        prior,
        { timeout: 8500 },
      )
      // Input to first change of HUD title. Exclude this from scene timings.
      gapMs = Date.now() - before
    }
    const title = await worlds.innerText()
    const start = Date.now()
    const until = (t) => page.waitForTimeout(Math.max(0, start + t * 1000 - Date.now()))
    for (const [t, keys] of checkpoints) {
      if (t >= duration) break
      await until(t)
      await drive(keys)
      if (t === 4.4 || t === 32.4 || t === 55.2)
        await page.screenshot({
          path: path.join(output, k + '-' + t + '.jpg'),
          quality: 90,
          scale: 'css',
          type: 'jpeg',
        })
    }
    await until(duration)
    await drive([])
    const end = await worlds.innerText()
    await press('Developer mode')
    await press('Stats')
    await press('Copy run report')
    await page.getByText('Run report copied.').waitFor({ timeout: 6000 })
    const { report, js } = await page.evaluate(async () => ({
      report: JSON.parse(await navigator.clipboard.readText()),
      js: performance.memory?.usedJSHeapSize,
    }))
    const m = report.timing.session
    const item = {
      i,
      title,
      end,
      code: report.world.atlas,
      gapMs,
      sec: m.activeMs / 1000,
      distance: report.distanceM,
      rate: m.averageHz,
      late: m.over25Ms,
      worst: m.worstMs,
      gpu: report.timing.gpuMs?.p95,
      scale: report.adaptiveScale,
      js,
      recoveries: report.recoveries,
      ticksReplayed: report.replay?.ticks,
    }
    await json(k + '-report', report)
    assert.equal(report.development, false)
    assert.equal(report.recoveries, 0)
    assert.ok(report.tick > 0 && m.submissions > 0)
    verifyRide(report)
    visits.push(item)
    await json('results', visits)
    console.log(
      k,
      end,
      Math.round(item.distance),
      'm',
      item.rate.toFixed(2),
      'Hz',
      item.late,
      'late',
      item.ticksReplayed,
      'matching ticks',
    )
    await press('Resume')
    await worlds.waitFor()
    await page.waitForTimeout(300)
  }
}

// Sample one identical view at the end of each lap. The collector stalls
// the page, so this run is never used for frame timing.
export async function testResidency(page, api, json) {
  const count = Number(process.env.QA_ROUNDS ?? 8)
  assert.ok(Number.isInteger(count) && count > 0)
  const cdp = await page.context().newCDPSession(page)
  const cards = [5, 6, 1799, 3452207199, 3271682946, 2853008715, 3489661085, 19195]
  const laps = []
  const mib = (bytes) => (bytes / (1024 * 1024)).toFixed(2)
  await api('pause')
  await api('options', { adaptive: false, resolution: 1, quality: 'ultra', traveler: 'sirocco' })
  let last
  try {
    for (let i = 0; i < count; i++) {
      for (const code of cards) {
        await api('cross', code)
        await api('advance', 60, { drive: 0.7, tune: 0.52 })
        const at = await api('advance', 120, { drive: 0.8, steer: 0.25, tune: 0.63 })
        assert.equal(at.world.atlas, code)
        assert.equal(at.recoveries, 0)
        assert.ok(!at.crossing)
        await api('submitted')
      }
      await api('reset')
      const cur = await api('advance', 240, { drive: 1, tune: 0.53 })
      if (last) assert.deepEqual(cur.pose, last)
      last = cur.pose
      await api('submitted')
      // Allow frame-end handlers and view updates to complete first.
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
          ),
      )
      await cdp.send('HeapProfiler.collectGarbage')
      const heap = await cdp.send('Runtime.getHeapUsage')
      const dom = await cdp.send('Memory.getDOMCounters')
      const { latest } = await api('metrics')
      const lap = {
        worlds: (i + 1) * cards.length,
        ...heap,
        ...dom,
        tracked: latest.bytes,
        chunks: latest.chunks,
      }
      laps.push(lap)
      await json('retained', { cards, laps })
      console.log(
        lap.worlds,
        'crossings',
        mib(heap.usedSize),
        'MiB JS',
        mib(heap.backingStorageSize),
        'MiB backing',
        mib(lap.tracked),
        'MiB tracked GPU',
        lap.nodes,
        'nodes',
      )
    }
  } finally {
    await cdp.detach()
  }
}
