import { describe, it, expect } from 'vitest'
import { Controls, pads, mediumAt } from '../src/core/controls'
import { defaults } from '../src/core/config'
import { currentSpot, readJournal, restoreSpot } from '../src/core/journal'
import { Simulation, neutral } from '../src/core/sim'
import { World } from '../src/core/world'
import { v3 } from '../src/core/math'
import { Metrics } from '../src/runtime/metrics'
import { RenderTimer, spanMs } from '../src/render/timer'

describe('portrait steering', () => {
  it('keeps simultaneous steering, tuning, and looking independent even across the screen', () => {
    const c = new Controls(),
      p = pads(393, 852, 34)
    c.resize(p)
    let yaw = 0,
      pitch = 0,
      held = false
    c.look = (x, y, down) => {
      yaw += x
      pitch += y
      held = down
    }
    c.down(5, p.x, p.y - p.radius)
    c.down(11, p.slider, p.center)
    c.down(3, 27, 90)
    expect(c.read()).toMatchObject({ drive: 1, tune: 0.4 })
    c.drag(5, p.slider, p.y)
    c.drag(11, p.action, p.center - p.rail * 0.36)
    c.drag(3, p.action, p.brake)
    expect(c.read()).toMatchObject({ steer: 1, brake: false, jump: false })
    expect(c.input.tune).toBeCloseTo(0.76)
    expect(held).toBe(true)
    expect(Math.abs(yaw)).toBeGreaterThan(1.7)
    expect(Math.abs(pitch)).toBeGreaterThan(1)
    c.release(11)
    expect(c.read().steer).toBe(1)
    c.cancel()
    expect(held).toBe(false)
    expect(c.read()).toEqual(neutral(c.input.tune))
  })
  it('accepts taps along the rail without snapping on a drag or a cancelled touch', () => {
    const c = new Controls()
    const p = pads(402, 874, 34)
    c.resize(p)
    c.down(3, p.x, p.y - p.radius)
    const { drive } = c.read()
    expect(drive).toBeCloseTo(1)
    c.down(7, p.slider, p.center - p.rail / 2 - 18)
    c.drag(7, p.slider + 1, p.center - p.rail / 2 - 15)
    expect(c.read().tune).toBe(0.4)
    c.release(7)
    expect(c.read()).toMatchObject({ drive, tune: 1 })
    c.down(8, p.slider, p.center)
    c.release(8, false)
    expect(c.read().tune).toBe(1)
    c.down(9, p.slider, p.center + p.rail / 4)
    c.release(9)
    expect(c.read().tune).toBeCloseTo(0.25)
    c.down(10, p.slider, p.center + p.rail / 4 + 6)
    c.release(10)
    expect(c.read().tune).toBeCloseTo(0.25)
    c.down(4, p.slider, p.center + p.rail / 2 + 18)
    c.drag(4, p.slider, p.center + p.rail / 2)
    c.release(4)
    expect(c.read().tune).toBeCloseTo(0.25 + 18 / p.rail)
    c.down(5, p.slider, p.center + p.rail / 2 + 18)
    c.release(5)
    expect(c.read()).toMatchObject({ drive, tune: 0 })
    expect(c.visual.tuning).toBe(false)
  })
  it('keeps a charged release separate from steering, trim, Jump and loss of touch', () => {
    for (const [w, h, b] of [
      [320, 568, 0],
      [390, 844, 34],
      [430, 932, 34],
    ]) {
      const p = pads(w, h, b),
        c = new Controls()
      c.resize(p)
      c.down(3, p.x, p.y - p.radius)
      c.down(6, p.action, p.burst)
      c.drag(6, p.action, p.jump)
      expect(c.read()).toMatchObject({ burst: true, drive: 1, jump: false })
      c.release(6, false)
      expect(c.read().burst).toBe(false)
      c.key('KeyF', true)
      expect(c.visual.bursting).toBe(true)
      c.cancel()
      expect(c.input).toEqual(neutral())
    }
  })
  it('charges only on a deliberate upward sweep from Jump, independent of steering and other fingers', () => {
    for (const w of [320, 390, 430]) {
      const c = new Controls(),
        p = pads(w, w * 2.15, 34)
      c.resize(p)
      c.down(3, p.x, p.y - p.radius * 1.1)
      c.down(4, p.action, p.jump)
      c.drag(4, p.action, p.jump - p.button)
      expect(c.read()).toMatchObject({ jump: true, burst: false, drive: 1 })
      c.drag(4, p.action, p.burst)
      expect(c.read()).toMatchObject({ jump: true, burst: true, drive: 1 })
      expect(c.visual.bursting).toBe(true)
      c.drag(4, p.action, p.burst + 1.1 * p.button)
      expect(c.read().burst).toBe(true)
      c.drag(4, p.action, p.jump)
      expect(c.read()).toMatchObject({ jump: true, burst: false, drive: 1 })
      c.drag(4, p.action, p.burst)
      c.down(5, p.action, p.burst)
      c.release(4, false)
      expect(c.read()).toMatchObject({ jump: false, burst: true, drive: 1 })
      c.release(5)
      expect(c.read()).toMatchObject({ jump: false, burst: false, drive: 1 })
      c.down(4, p.action, p.jump)
      c.drag(4, p.action, p.burst)
      c.cancel()
      expect(c.read()).toEqual(neutral())
    }
  })
  it('changes the thumb legends on sustained flight and at the waterline without flashing on ripples', () => {
    const world = new World(defaults.wind)
    const p = new Simulation(world, world.launch()).p
    Object.assign(p, { grounded: false, airTime: 0.1, clearance: 2, immersion: 0, planing: 0 })
    expect(mediumAt(p, 1, 'foot')).toBe('foot')
    p.airTime = 0.42
    expect(mediumAt(p, 1, 'foot')).toBe('air')
    expect(mediumAt(p, 0, 'foot')).toBe('foot')
    p.planing = 0.78
    expect(mediumAt(p, 1, 'air')).toBe('skim')
    p.planing = 0.41
    expect(mediumAt(p, 1, 'skim')).toBe('skim')
    p.immersion = 0.61
    expect(mediumAt(p, 1, 'skim')).toBe('swim')
    p.immersion = 0.29
    expect(mediumAt(p, 1, 'swim')).toBe('swim')
    Object.assign(p, { planing: 0, immersion: 0.08, airTime: 0.04 })
    expect(mediumAt(p, 1, 'swim')).toBe('foot')
  })
  it('has a relative linear rail and separate jump and brake targets on short and tall phones', () => {
    for (const [w, h, b] of [
      [320, 568, 0],
      [402, 874, 34],
      [430, 932, 34],
      [768, 1024, 24],
    ]) {
      const c = new Controls(),
        p = pads(w, h, b)
      c.resize(p)
      expect(p.button * 2 - 4).toBeGreaterThanOrEqual(44)
      expect(p.action - p.button).toBeGreaterThan(p.x + p.radius)
      expect(p.brake + p.button).toBeLessThan(h - b)
      c.down(3, p.slider, p.center + p.rail * 0.48)
      expect(c.read().tune).toBe(0.4)
      c.drag(3, p.action, p.center)
      expect(c.read().tune).toBeCloseTo(0.88)
      c.drag(3, p.action, p.center + p.rail * 0.25)
      expect(c.read().tune).toBeCloseTo(0.63)
      c.release(3)
      c.down(1, p.action, p.brake)
      c.drag(1, p.action, p.jump)
      expect(c.read()).toMatchObject({ brake: true, jump: false })
      c.release(1)
      c.down(6, p.action, p.jump)
      c.release(6)
      expect(c.read()).toMatchObject({ jump: true, brake: false })
      expect(c.read().jump).toBe(false)
      c.key('Space', true)
      c.key('Space', false)
      expect(c.read().jump).toBe(true)
      expect(c.read().jump).toBe(false)
    }
  })
  it('provides useful analogue travel and preserves drive through a turn', () => {
    const c = new Controls(),
      p = pads(402, 874)
    c.resize(p)
    c.down(1, p.x, p.y)
    c.drag(1, p.x + 4, p.y - 32)
    expect(c.read().drive).toBeLessThan(0.5)
    expect(c.read().drive).toBeGreaterThan(0.31)
    expect(c.read().steer).toBe(0)
    c.drag(1, p.x + 48, p.y - 74)
    expect(c.read().drive).toBe(1)
    expect(c.read().steer).toBeGreaterThan(0.67)
  })
  it('handles a floating stick, dead zone, keyboard repeat and brake', () => {
    const c = new Controls()
    c.down(1, 71, 720)
    c.drag(1, 72, 720)
    expect(c.read().steer).toBe(0)
    c.drag(1, 71, 785)
    expect(c.read().drive).toBeLessThan(-0.9)
    c.release(1)
    c.keys.add('KeyW')
    c.keys.add('KeyE')
    c.keys.add('ShiftLeft')
    for (let i = 0; i < 200; i++) c.read()
    expect(c.read()).toMatchObject({ drive: 1, brake: true, tune: 1 })
    expect(c.visual).toMatchObject({ active: true, x: 0, y: 1, braking: true, tuning: true })
    c.wheel(-1.3)
    c.keys.clear()
    expect(c.read()).toEqual(neutral(0))
  })
})
describe('offline visits', () => {
  it('reconstructs the current height above a changed surface and keeps the motion vector', () => {
    const a = new World(defaults.wind),
      spot = a.launch(),
      s = new Simulation(a, spot)
    s.place({ ...spot, y: spot.y + 75 }, v3(2, -3, 15))
    const bookmark = currentSpot(s)
    const b = new World({ ...a.spec, relief: 56 }),
      t = new Simulation(b, b.launch())
    restoreSpot(t, bookmark)
    expect(currentSpot(t)).toEqual({ ...bookmark, altitude: expect.closeTo(bookmark.altitude, 10) })
    expect(t.p.grounded).toBe(false)
    expect(t.p.spread).toBeGreaterThan(0)
  })
  it('persists two signatures and discards malformed saves, out-of-range preferences and unusable marks', () => {
    const journal = readJournal(null)
    journal.current = 'wind'
    journal.hud = 'full'
    journal.options.quality = 'balanced'
    journal.pages.wind.world = { ...defaults.wind, seed: 34 }
    const json = JSON.stringify(journal)
    expect(readJournal(json)).toEqual(journal)
    expect(readJournal(json.slice(0, 20))).toEqual(readJournal(null))
    const stored = JSON.parse(json)
    stored.pages.wind.world.basin = 'infinite'
    stored.pages.salt.mark = { x: 9 }
    stored.options.fov = -4
    const safe = readJournal(JSON.stringify(stored))
    expect(safe.pages.salt.mark).toBeUndefined()
    expect(safe.pages.wind.world).toEqual(defaults.wind)
    expect(safe.options.fov).toBeGreaterThanOrEqual(45)
  })
})
describe('telemetry', () => {
  it('counts submitted frames and ticks separately with honest, sparse GPU samples', () => {
    const m = new Metrics()
    for (let i = 0; i < 2400; i++) {
      if (i % 15 === 0) m.recordGpu(7)
      m.append(1000 / 60, 2, 0.07, 2.1, true)
    }
    const report = m.report()
    expect(report.samples).toBe(1800)
    expect(report.session.submissions).toBe(2400)
    expect(report.session.averageHz).toBeCloseTo(60)
    m.append(29, 3, 0.1, 0.95, true)
    m.append(62, 7, 0.9, 2.1, true)
    expect(m.report().session).toMatchObject({ submissions: 2402, over25Ms: 2, over50Ms: 1, worstMs: 62 })
    expect(report.gpuMs.samples).toBe(120)
    expect(report.gpuMs.p50).toBe(7)
    expect(report.latest.hz).toBeCloseTo(60)
    expect(report.latest.ticks).toBeCloseTo(120)
    expect(report.displayPresentMs).toBeNull()
    m.live.dropped = 0.13
    m.beginSample()
    expect(m.report().latest.dropped).toBe(0)
    expect(m.report().session.submissions).toBe(0)
    expect(m.report().session.averageHz).toBe(0)
    expect(m.report().gpuMs.samples).toBe(0)
    expect(m.report().gpuMs.p95).toBeNull()
  })
  it('times overlapping GPU passes once and retains gaps, even beyond safe integer precision', () => {
    const clock = 2n ** 57n
    const render = (...times: number[]) =>
      spanMs(BigUint64Array.from(times.map((n) => clock + BigInt(n))))
    // Scene and output overlapped by 7.584 ms in the sampled Metal frame.
    expect(render(0, 1470937, 1528686, 9300692, 1722849, 10377842)).toBeCloseTo(10.377842, 6)
    expect(render(10, 20, 50, 60)).toBeCloseTo(0.00005, 7)
    expect(render(2, 12, 1, 7)).toBeCloseTo(0.000011, 8)
    expect(render(10, 4)).toBeUndefined()
    expect(render(1, 2, 3)).toBeUndefined()
    expect(spanMs(new BigUint64Array(6))).toBeUndefined()
  })
  it('ignores late GPU results across a clear and reports missing measurements as unavailable', () => {
    const m = new Metrics()
    expect(RenderTimer.create({ features: new Set() } as unknown as GPUDevice, {})).toBeUndefined()
    const old = m.epoch
    m.beginSample()
    m.recordGpu(25, old)
    m.append(17, 2, 0.1, 2, true)
    expect(m.report().gpuMs.samples).toBe(0)
    m.recordGpu(9, m.epoch)
    m.recordGpu(undefined, old)
    expect(m.live.gpu).toBe(9)
    m.append(17, 2, 0.1, 2, true)
    m.recordGpu(undefined, m.epoch)
    expect(m.live.gpu).toBeNull()
    m.append(17, 2, 0.1, 2, true)
    expect(m.report().gpuMs).toMatchObject({ samples: 1, p95: 9 })
    expect(m.report().gpuScope).toBe('render-pass-span')
  })
  it('only reports active GPU passes and does not add overlapping durations', () => {
    const m = new Metrics()
    const sample = new Float32Array([-1, 0.41, 5, -1, 9.3, 10.1])
    m.recordGpu(11, m.epoch, sample)
    sample.fill(0)
    m.append(17, 2, 0.1, 2, true)
    m.append(17, 2, 0.1, 2, true)
    const timing = m.report()
    expect(timing.gpuMs.p50).toBe(11)
    expect(timing.gpuPassMs.Mirror).toMatchObject({ samples: 1, p50: 5 })
    expect(timing.gpuPassMs.Air).toBeUndefined()
    m.recordGpu(4, m.epoch, sample)
    m.beginSample()
    m.append(17, 2, 0.1, 2, true)
    expect(m.report().gpuPassMs).toEqual({})
  })
  it('splits drawing stages without inferring screen presentation', () => {
    const m = new Metrics()
    m.prepare = 0.75
    m.encode = 1.5
    m.append(17, 2, 0.2, 2.4, false)
    expect(m.report().presentCallMs.samples).toBe(0)
    m.present = 3.25
    m.append(18, 2, 0.1, 5.7, false)
    expect(m.report().prepareCpuMs.p50).toBe(0.75)
    expect(m.report().encodeCpuMs.p95).toBe(1.5)
    expect(m.report().presentCallMs).toMatchObject({ samples: 1, p50: 3.25 })
    expect(m.report().displayPresentMs).toBeNull()
  })
  it('retains the stages of the same slow draw after the interval trace wraps', () => {
    const m = new Metrics()
    Object.assign(m, {
      tick: 43,
      newTiles: 17,
      terrain: 2.4,
      offscreen: 4.7,
      main: 22,
      encode: 29.1,
      present: 1.9,
    })
    m.append(17, 2, 0.1, 33, true)
    Object.assign(m, {
      tick: 49,
      newTiles: 0,
      terrain: 0,
      offscreen: 12,
      main: 3,
      encode: 15,
      present: 0.2,
    })
    for (let i = 0; i < 1900; i++) m.append(20, 2, 0.1, 16, true)
    expect(m.report().slowestDraw).toMatchObject({
      tick: 43,
      drawMs: 33,
      newTiles: 17,
      tileDispatchMs: 2.4,
      offscreenMs: 4.7,
      mainMs: 22,
      presentMs: 1.9,
    })
    expect(m.report().renderCpuMs.worst).toBe(16)
    m.beginSample()
    expect(m.report().slowestDraw).toBeNull()
  })
  it('distinguishes callbacks, submissions, ticks and a GPU backlog', () => {
    const m = new Metrics()
    for (let i = 0; i < 180; i++) {
      m.callback()
      m.callback()
      if (i % 15 === 0) m.recordGpu(22)
      m.append(1000 / 60, 2, 0.12, 2, true)
    }
    expect(m.live.callbacks).toBeCloseTo(120)
    expect(m.live.hz).toBeCloseTo(60)
    expect(m.live.ticks).toBeCloseTo(120)
    expect(m.scale).toBeLessThan(1)
    const scale = m.scale
    for (let i = 0; i < 600; i++) {
      if (i % 15 === 0) m.recordGpu(7)
      m.append(1000 / 60, 2, 0.1, 2, true)
    }
    expect(m.scale).toBeGreaterThan(scale)
  })
  it('steps down under sustained load and restores the requested scale in fixed mode', () => {
    const m = new Metrics()
    for (let i = 0; i < 360; i++) m.append(1000 / 32, 4, 0.5, 5, true)
    expect(m.scale).toBeLessThan(0.9)
    expect(m.scale).toBeGreaterThanOrEqual(0.52)
    m.append(16.7, 2, 0.04, 1.3, false)
    expect(m.scale).toBe(1)
  })
})
