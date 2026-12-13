import { describe, it, expect } from 'vitest'
import { defaults } from '../src/core/config'
import { Simulation, HZ, neutral } from '../src/core/sim'
import { World } from '../src/core/world'
import { rideInput } from '../src/core/ride'
import { RideRecorder } from '../src/core/recording'
import { readReplay } from '../src/runtime/replay'

describe('manual phone recordings', () => {
  for (const family of ['salt', 'wind'] as const) {
    it('replays a wrapped ' + family + ' ride from its oldest intact checkpoint', () => {
      const world = new World(defaults[family])
      const sim = new Simulation(world, world.launch(), family === 'wind' ? 0.79 : 0.38)
      const record = new RideRecorder()
      // Save inside an ongoing turn. Vary sensitivity and brake in flight.
      const last = 87 * HZ + 73
      let midway
      for (let i = 0; i < last; i++) {
        const input = rideInput(family, Math.floor(i / 60))
        input.brake = i % 1121 < 32
        input.jump = i % 747 < 55
        input.burst = i % (8 * HZ) < 2 * HZ
        const sensitivity = i % 2300 < 530 ? 1.83 : 0.87
        record.write(sim, input, sensitivity)
        sim.step(input, sensitivity)
        if (i === 74 * HZ - 1) midway = { ...sim.p }
      }
      const payload = JSON.parse(JSON.stringify({ world: world.spec, replay: record.export() }))
      expect(payload.replay.ticks).toBe(29 * HZ + 73)
      expect(payload.replay.start.tick).toBe(58 * HZ)
      expect(payload.replay.runs.length).toBeLessThan(80)
      expect(payload.replay.runs.some((run: number[]) => run[4] & 4)).toBe(true)
      const copy = sim.fromStart()
      readReplay(payload, copy.p, 16 * HZ).play(copy)
      expect(copy.p).toEqual(midway)
      readReplay(payload, copy.p).play(copy)
      expect(copy.p).toEqual(sim.p)
      expect(copy.distance).toBe(sim.distance)
      expect(copy.tick).toBe(last)
      expect(copy.impactSpeed).toBe(sim.impactSpeed)
      expect(copy.impactPosition).toEqual(sim.impactPosition)
      expect(copy.trace.ago(0)).toEqual(sim.trace.ago(0))
      record.clear()
      expect(record.export()).toBeUndefined()
    })
  }
  it('handles a full ring, a single change of stick and bad input', () => {
    const world = new World(defaults.salt)
    const s = new Simulation(world, world.launch())
    const r = new RideRecorder(),
      input = neutral()
    for (let i = 0; i < HZ * 30; i++) {
      r.write(s, input, 1)
      s.step(input)
    }
    const clip = r.export()!
    expect(clip.runs).toEqual([[HZ * 30, 0, 0, 0.4, 0]])
    input.drive = 0.1
    r.write(s, input, 1)
    expect(r.export()?.runs).toEqual([
      [29 * HZ, 0, 0, 0.4, 0],
      [1, 0, 0.1, 0.4, 0],
    ])
    const report = { world: world.spec, replay: clip }
    expect(() => readReplay(report, s.p, -1)).toThrow()
    expect(() => readReplay(report, s.p, 30 * HZ + 1)).toThrow()
    clip.runs[0][0] = 1e8
    expect(() => readReplay(report, s.p)).toThrow()
    clip.runs[0][0] = clip.ticks
    clip.runs[0][2] = Infinity
    expect(() => readReplay(report, s.p)).toThrow()
    clip.runs[0][2] = 0
    clip.start.pose.x = NaN
    expect(() => readReplay(report, s.p)).toThrow()
  })
})
