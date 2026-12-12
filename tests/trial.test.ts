import { describe, it, expect } from 'vitest'
import { defaults, type Family } from '../src/core/config'
import { Clock, HZ, Simulation, neutral } from '../src/core/sim'
import { World } from '../src/core/world'
import { Metrics } from '../src/runtime/metrics'
import { Trial } from '../src/runtime/trial'
import { rideInput, testSeconds } from '../src/core/ride'

describe('on-device traversal benchmark', () => {
  for (const family of ['salt', 'wind'] as Family[]) {
    it(
      'can replay the ' + family + ' gestures at an uneven cadence without touching the live ride',
      () => {
        const field = new World(defaults[family])
        const sim = new Simulation(field, field.launch(), family === 'salt' ? 0.38 : 0.79)
        const live = { ...neutral(), drive: 0.93, steer: 0.34 }
        for (let k = 0; k < 117; k++) sim.step(live)
        const saved = { ...sim.p }
        const trial = new Trial(
          { sim, clock: new Clock(), metrics: new Metrics(), frame: 59, playing: true },
          () => {},
        )
        const test = sim.fromStart(),
          reference = sim.fromStart()
        const clock = new Clock(),
          metrics = new Metrics()
        let frame = 0
        while (test.tick < trial.ticks) {
          const delta = [8, 24, 21, 33, 11][frame++ % 5]
          const before = test.tick
          clock.advance(delta / 1e3, () => {
            if (test.tick < trial.ticks) test.step(trial.input(test.tick))
          })
          metrics.append(delta, test.tick - before, 0, 0, false)
          trial.record(delta, test.tick, metrics)
        }
        for (let i = 0; i < 2 * testSeconds; i++) {
          const input = rideInput(family, i)
          for (let k = 0; k < HZ / 2; k++) reference.step(input)
        }
        expect(test.p).toEqual(reference.p)
        expect(test.recoveries).toBe(0)
        expect(test.tick).toBe(testSeconds * HZ)
        expect(trial.samples).toHaveLength(testSeconds)
        expect(trial.frames).toBe(frame)
        expect(trial.elapsedMs).toBeGreaterThanOrEqual(1000 * testSeconds)
        expect(trial.elapsedMs).toBeLessThan(1000 * testSeconds + 34)
        expect(trial.report().averageHz).toBeCloseTo((frame * 1000) / trial.elapsedMs)
        expect(sim.p).toEqual(saved)
        expect(sim.tick).toBe(117)
      },
    )
  }
})
