import { describe, expect, it } from 'vitest'
import { defaults } from '../src/core/config'
import { synthesize } from '../src/core/atlas'
import { carry } from '../src/core/crossing'
import { World } from '../src/core/world'
import { neutral, Simulation, speed } from '../src/core/sim'
import { approaching, threaded, type Threshold } from '../src/core/threshold'

function point(g: Threshold, d: number, x = 0, y = g.y - 0.91) {
  return { x: g.x + d * g.az + x * g.ax, y, z: g.z - d * g.ax + x * g.az, yaw: Math.atan2(g.az, g.ax) }
}
const surge = { ...neutral(), burst: true }
describe('passages in the rock', () => {
  it('only threads the inside of a ring, in either direction, on a fresh Surge crossing', () => {
    const field = new World(defaults.salt).arches!
    const gate = field.get(1, 2).threshold!
    const front = point(gate, -0.52),
      back = point(gate, 0.25)
    expect(threaded(field, front, back, neutral())).toBeUndefined()
    expect(threaded(field, front, back, { ...surge, brake: true })).toBeUndefined()
    expect(threaded(field, front, front, surge)).toBeUndefined()
    expect(threaded(field, front, back, surge)).toBe(gate)
    expect(threaded(field, back, front, surge)).toBe(gate)
    expect(
      threaded(field, point(gate, -0.52, gate.radius + 1), point(gate, 0.25, gate.radius + 1), surge),
    ).toBeUndefined()
    expect(
      threaded(
        field,
        point(gate, -0.52, 0, gate.y + gate.radius),
        point(gate, 0.25, 0, gate.y + gate.radius),
        surge,
      ),
    ).toBeUndefined()
    // Both endpoints are outside, but the segment passes through.
    expect(
      threaded(field, point(gate, -10, gate.radius * 1.5), point(gate, 10, -gate.radius * 1.5), surge),
    ).toBe(gate)
  })
  it('reaches the two trailheads from rest even if one thumb lands half a second late', () => {
    for (const [code, destination] of [
      [1799, 1852097756],
      [3452207199, 3456763911],
    ]) {
      const world = new World(synthesize(code))
      const tune = world.sea > 1 ? 0.5 : world.wing > 0.5 ? 0.79 : 0.38
      for (const delay of code === 1799 ? [0] : [-60, -30, 0, 30, 60]) {
        const sim = new Simulation(world, world.launch(), tune)
        const input = neutral(tune)
        let found: Threshold | undefined
        for (let i = 0; i < 960 && !found; i++) {
          input.drive = code === 1799 ? 0 : +(i >= delay)
          input.burst = i >= -delay
          sim.step(input)
          found = threaded(world.arches!, sim.previous, sim.p, input)
        }
        expect(found?.code).toBe(destination)
        expect(speed(sim.p)).toBeGreaterThan(60)
        expect(sim.recoveries).toBe(0)
      }
    }
  })
  it('retains the destination and leaves room at the feet and crown after streaming', () => {
    let count = 0
    for (const spec of [defaults.salt, defaults.wind, synthesize(19195)]) {
      const world = new World(spec),
        field = world.arches!
      for (let i = -3; i <= 3; i++)
        for (let j = -3; j <= 3; j++) {
          const gate = field.get(i, j).threshold
          if (!gate) continue
          count++
          expect(gate.code).not.toBe(spec.atlas)
          expect(gate.y + gate.radius).toBeLessThan(field.column(gate.x, gate.z)!.bottom)
          expect(gate.y - gate.radius).toBeLessThan(Math.max(world.sea, world.height(gate.x, gate.z)))
          field.get(i + 13, j + 13)
          expect(field.get(i, j).threshold).toEqual(gate)
        }
    }
    expect(count).toBeGreaterThan(16)
  })
  it('carries a real charge through the throat at the same tick under different display rates', () => {
    function ride(group: number) {
      const w = new World(defaults.salt),
        field = w.arches!,
        g = field.get(1, 2).threshold!
      const start = point(g, -54, 0, 0)
      const s = new Simulation(w, start, 0.34)
      s.place(start, { x: g.az * 26, y: 0, z: -g.ax * 26 })
      expect(approaching(field, s.p)).toBe(g)
      expect(approaching(field, { ...s.p, vx: -s.p.vx, vz: -s.p.vz })).toBeUndefined()
      for (let frame = 0; frame < 300; frame += group)
        for (let i = 0; i < group; i++) {
          s.step(surge)
          const found = threaded(field, s.previous, s.p, surge)
          if (!found) continue
          expect(speed(s.p)).toBeGreaterThan(50)
          const dest = new World(synthesize(found.code))
          const next = new Simulation(dest, dest.launch(), 0.79)
          carry(s, next)
          expect(speed(next.p)).toBeCloseTo(speed(s.p), 7)
          expect(next.p.reserve).toBe(s.p.reserve)
          return { tick: s.tick, target: found.code, next: next.p }
        }
      throw Error('Missed the opening')
    }
    const result = ride(1)
    expect(ride(2)).toEqual(result)
    expect(ride(5)).toEqual(result)
  })
})
