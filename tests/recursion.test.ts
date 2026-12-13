import { describe, expect, it } from 'vitest'
import { synthesize } from '../src/core/atlas'
import { signature, defaults } from '../src/core/config'
import { liquidLevel, planing, swim } from '../src/core/fluid'
import { v3, dot } from '../src/core/math'
import { World } from '../src/core/world'
import { Simulation, neutral, speed } from '../src/core/sim'
import { currentSpot, restoreSpot } from '../src/core/journal'
import { threaded } from '../src/core/threshold'

function lab(roundness: number, polarity = 0.77) {
  const world = new World({
    ...synthesize(3241070133),
    recursion: 0.97,
    roundness,
    temperature: 0,
    freezeAt: 0,
    gravity: 5,
    polarity,
    wind: 0,
    density: 0,
    convection: 0,
    drag: 0,
    tide: 0,
    relief: 0,
  })
  const field = world.recurrence!
  const a = field.get(0, 0)
  expect(a.active).toBe(true)
  return { world, field, a }
}

describe('spaces with multiple solid intervals', () => {
  it('migrates published signatures without adding wells, chambers or new fluid laws', () => {
    const old = { ...synthesize(47), version: 5 } as Record<string, unknown>
    for (const k of ['recursion', 'roundness', 'polarity', 'specificGravity', 'viscosity', 'freezeAt'])
      delete old[k]
    expect(signature(old)).toEqual(synthesize(47))
    expect(new World(signature(old)).recurrence).toBeUndefined()
    expect(() => signature({ ...defaults.wind, polarity: 1.04 })).toThrow('polarity')
  })

  it('surveys repeatable, unobstructed arrivals, including very large unsigned addresses', () => {
    for (const code of [0xa0000000, 2853008715, 3241070133, 3271682946, 0xffffffff]) {
      const spec = synthesize(code),
        w = new World(spec),
        f = w.recurrence!
      const a = w.launch()
      expect(f.contains(a.x, a.y, a.z, 2)).toBe(false)
      expect(a.y).toBeGreaterThanOrEqual(w.height(a.x, a.z))
      expect(new World(JSON.parse(JSON.stringify(spec))).launch()).toEqual(a)
      // Force eviction from both dimensions of the bounded cache.
      const snapshot = (i: number, j: number) => {
        const c = f.get(i, j)
        return c.orbs ? Array.from(c.bodies.slice(0, 4 * c.count)) : Array.from(c.mask)
      }
      const before = snapshot(0, 0)
      snapshot(-13, 13)
      expect(snapshot(0, 0)).toEqual(before)
    }
  })
  it('makes every rendered lattice leaf solid, with open windows on every axis', () => {
    const { a, field } = lab(0)
    let blocks = 0,
      mismatch = 0
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 9; j++)
        for (let k = 0; k < 9; k++) {
          const occupied = (a.mask[i + 9 * j] & (1 << k)) !== 0
          const u = (i - 4) * a.spacing,
            v = (j - 4) * a.spacing
          const actual = field.contains(a.xAt(u, v), a.y + (k - 4) * a.spacing, a.zAt(u, v))
          if (occupied !== actual) mismatch++
          if (occupied) blocks++
          if (+(i === 4) + +(j === 4) + +(k === 4) >= 2) expect(actual).toBe(false)
        }
    expect(mismatch).toBe(0)
    expect(blocks).toBeGreaterThan(110)
    expect(blocks).toBeLessThanOrEqual(400)
    const ring = a.threshold!
    const at = (d: number) => v3(a.xAt(0, d), a.y - 0.91, a.zAt(0, d))
    expect(threaded(field, at(-1.1), at(0.3), { ...neutral(), burst: true })).toBe(ring)
    expect(threaded(field, at(-1.1), at(0.3), neutral())).toBeUndefined()
  })
  it('distinguishes stacked floors, lands on one and rejects jumping off the ceiling', () => {
    const { world, field, a } = lab(0, 0)
    const x = a.xAt(-4 * a.spacing, -4 * a.spacing),
      z = a.zAt(-4 * a.spacing, -4 * a.spacing)
    const roof = field.column(x, z, a.y + a.span)!.top
    const ceiling = field.column(x, z, roof)!.bottom
    const lower = field.column(x, z, ceiling - 0.8 * a.spacing)!.top
    expect(lower).toBeLessThan(ceiling - 2)
    expect(world.height(x, z, lower)).toBeCloseTo(lower, 7)
    const start = { x, z, yaw: 0, y: roof + 2 }
    const s = new Simulation(world, start)
    s.place(start, v3(0, -29, 0))
    for (let i = 0; i < 37; i++) s.step(neutral())
    expect(s.p.y).toBeCloseTo(roof, 3)
    expect(s.p.grounded).toBe(true)
    s.place({ ...start, y: ceiling - 3 }, v3(0, 37, 0))
    for (let i = 0; i < 8; i++) {
      s.step(neutral())
      expect(field.contains(x, s.p.y, z, 1.88)).toBe(false)
    }
    expect(s.p.vy).toBeLessThan(0)
    s.step({ ...neutral(), jump: true })
    expect(s.forces.jump.y).toBe(0)
    const stop = currentSpot(s)
    const t = s.fromStart()
    restoreSpot(t, stop)
    expect(t.p.y).toBeCloseTo(s.p.y, 7)
  })
  it('does not convert the height of a deck to kinetic energy on leaving its edge', () => {
    const { world, a } = lab(0, 0)
    const u = -a.span + 0.21,
      v = -4 * a.spacing
    const start = { x: a.xAt(u, v), z: a.zAt(u, v), yaw: 0, y: a.y + 3.5 * a.spacing }
    const s = new Simulation(world, start)
    s.place(start, v3(-a.ax * 20, 0, -a.az * 20))
    for (let i = 0; i < 14; i++) s.step(neutral())
    expect(s.p.grounded).toBe(false)
    expect(s.p.y).toBeGreaterThan(start.y - 0.12)
    expect(speed(s.p)).toBeLessThan(20.3)
  })
  it('keeps moons disjoint and uses the sphere surface for normals and height', () => {
    const { a, world, field } = lab(1)
    const b = a.bodies
    expect(a.count).toBeGreaterThan(10)
    for (let i = 0; i < a.count * 4; i += 4) {
      expect(field.contains(b[i], b[i + 1], b[i + 2])).toBe(true)
      const roof = b[i + 1] + b[i + 3]
      expect(world.height(b[i], b[i + 2], roof)).toBeCloseTo(roof, 6)
      const n = world.normal(b[i], b[i + 2], v3(), roof)
      expect(n.y).toBeCloseTo(1, 6)
      for (let j = 0; j < i; j += 4) {
        const d = Math.hypot(b[i] - b[j], b[i + 1] - b[j + 1], b[i + 2] - b[j + 2])
        expect(d - b[i + 3] - b[j + 3]).toBeGreaterThanOrEqual(2.64)
      }
    }
  })
  it('threads moon gates with no intervening mass and no mandatory travel', () => {
    const { field } = lab(1)
    let count = 0
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++) {
        const g = field.get(i, j).threshold
        if (!g) continue
        count++
        expect(Math.hypot(g.ax, g.az)).toBeCloseTo(1, 6)
        expect(field.gap(g.x, g.y, g.z, v3(), g.radius + 1)).toBeGreaterThan(g.radius)
      }
    expect(count).toBeGreaterThan(3)
  })
})

describe('fields and fluid response', () => {
  it('reverses an orbital updraft on the other side and lets both scales of shaft vent', () => {
    for (const roundness of [0, 1]) {
      const w = new World({ ...lab(roundness).world.spec, convection: 18 })
      const f = w.recurrence!,
        a = f.get(0, 0)
      const flow = (u: number) => f.flow(a.xAt(u * a.span, 0), a.y, a.zAt(u * a.span, 0), v3())
      if (roundness) {
        expect(Math.abs(flow(1.42).y)).toBeGreaterThan(3)
        expect(flow(1.42).y).toBeCloseTo(-flow(-1.42).y, 8)
      } else {
        expect(flow(0).y).toBeGreaterThan(flow(2 / 3).y)
        expect(flow(2 / 3).y).toBeGreaterThan(flow(0.97).y)
      }
    }
  })
  it('uses the exact gradient of a smooth compact well and reverses the pull on a negative source', () => {
    const { a, field } = lab(1)
    const other = lab(1, -0.77).field
    const d = 0.0001
    const x = a.x + a.span * 1.6,
      y = a.y - 17,
      z = a.z + 7
    const g = v3(),
      anti = v3()
    const u = field.potential(x, y, z, g)
    expect(u).toBeLessThan(0)
    expect(other.potential(x, y, z, anti)).toBeCloseTo(-u, 7)
    expect(g.x).toBeLessThan(0)
    expect(g.x).toBeCloseTo(-anti.x, 8)
    expect(g.x).toBeCloseTo((field.potential(x - d, y, z) - field.potential(x + d, y, z)) / (2 * d), 5)
    expect(g.z).toBeCloseTo((field.potential(x, y, z - d) - field.potential(x, y, z + d)) / (2 * d), 5)
    expect(field.potential(field.pitch, a.y, a.z)).toBe(0)
  })
  it('bends a still-air flyby while conserving kinetic and both potential energies', () => {
    for (const polarity of [-0.77, 0.77]) {
      const { world, field, a } = lab(1, polarity)
      const start = {
        x: a.xAt(-a.span * 0.68, a.span * 1.72),
        z: a.zAt(-a.span * 0.68, a.span * 1.72),
        y: a.y + 12,
        yaw: 0,
      }
      const s = new Simulation(world, start)
      s.place(start, v3(25 * a.ax, 5, 25 * a.az))
      const p = s.p
      const energy = () => 0.5 * speed(p) ** 2 + world.spec.gravity * p.y + field.potential(p.x, p.y, p.z)
      const before = energy()
      let drift = 0
      for (let i = 0; i < 240; i++) {
        s.step(neutral())
        drift = Math.max(drift, Math.abs(energy() - before))
      }
      expect(drift).toBeLessThan(1e-7)
      expect((a.v(p.x, p.z) - 1.72 * a.span) * polarity).toBeLessThan(-2)
      expect(s.recoveries).toBe(0)
    }
  })

  it('separates the freezing line, displacement, planing and viscosity', () => {
    const s = { ...synthesize(2853008715), temperature: -228, freezeAt: -242, salinity: 0 }
    expect(liquidLevel(s)).toBeCloseTo(s.tide, 6)
    expect(liquidLevel({ ...s, freezeAt: -215 })).toBe(0)
    const compare = (specificGravity: number, viscosity: number) => {
      const v = v3(0, 0, 15),
        buoyancy = v3(),
        drag = v3()
      const skim = planing(0.1, 0.6, false, v, v3(), specificGravity)
      swim(
        { ...s, specificGravity, viscosity },
        1,
        0,
        0.5,
        0,
        false,
        false,
        v3(),
        v,
        buoyancy,
        v3(),
        drag,
        0,
      )
      return { buoyancy, loss: -dot(v, drag), skim }
    }
    const thin = compare(0.1, 0.7),
      dense = compare(1.6, 0.7),
      viscous = compare(1.6, 2)
    expect(thin.buoyancy.y).toBeCloseTo(dense.buoyancy.y / 16, 6)
    expect(thin.skim).toBe(0)
    expect(dense.skim).toBe(1)
    expect(viscous.buoyancy).toEqual(dense.buoyancy)
    expect(viscous.loss).toBeGreaterThan(dense.loss)
  })
})
