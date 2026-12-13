import { describe, it, expect } from 'vitest'
import { synthesize } from '../src/core/atlas'
import { defaults, signature } from '../src/core/config'
import { v3, unit } from '../src/core/math'
import { surface, classify, substance } from '../src/core/surface'
import { World } from '../src/core/world'
import { HZ, Simulation, speed, neutral } from '../src/core/sim'
import { MARKS } from '../src/core/marks'
import { ContactCues, Resonance, type Cue } from '../src/core/feedback'

const salt = defaults.salt
const up = v3(0, 1, 0),
  air = v3(1, 0, 0)
const here = { x: 0, y: 0, z: 0, yaw: 0 }

// Isolate the material response on the same level plane. The full
// rolling surface is covered by the browser's "surfaces" replay.
function level(patch = {}, bed = -4, velocity = 20) {
  const w = new World({ ...salt, wind: 0, density: 0, convection: 0, undercut: 0, ...patch })
  w.bed = () => bed
  const p = { ...here, y: Math.max(0, bed) }
  const s = new Simulation(w, p)
  s.place(p, v3(0, 0, -velocity))
  return s
}
describe('phase and mechanical response', () => {
  it('migrates older shared world addresses without silently repairing invalid current laws', () => {
    const old: Record<string, unknown> = { ...salt, version: 1 }
    for (const key of ['temperature', 'precipitation', 'salinity', 'geothermal']) delete old[key]
    expect(signature(old)).toEqual({ ...salt, uplift: 0, undercut: 0, faulting: 0 })
    expect(signature({ ...salt, version: 3, undercut: undefined })).toEqual({
      ...salt,
      undercut: 0,
      faulting: 0,
    })
    const v2 = { ...salt, version: 2, uplift: undefined }
    expect(signature(v2)).toEqual({ ...salt, uplift: 0, undercut: 0, faulting: 0 })
    expect(signature({ ...salt, version: 4, faulting: undefined })).toEqual({ ...salt, faulting: 0 })
    expect(() => signature({ ...salt, faulting: 1.02 })).toThrow()
    expect(() => signature({ ...salt, temperature: 99 })).toThrow('temperature')
    expect(() => signature({ ...salt, precipitation: undefined })).toThrow()
    expect(() => signature({ ...salt, salinity: 1.021 })).toThrow()
    expect(() => signature({ ...salt, geothermal: -0.01 })).toThrow()
  })
  it('collects fresh powder in shelter, scours faces clear and keeps the saline basin wet', () => {
    const s = { ...salt, wind: 18 }
    const at = (bed: number, x: number) => classify(s, bed, unit(v3(x, 1, 0)), up, air, surface())
    expect(substance(at(-2, 0))).toEqual('Brine')
    expect(substance(at(9, 0))).toEqual('Powder')
    expect(substance(at(9, -0.85))).toEqual('Ice')
    expect(at(19, 0.65).powder).toBeGreaterThan(at(19, -0.65).powder + 0.61)
    expect(substance(at(80, -4))).toBe('Rock')
    for (let i = -20; i <= 30; i++) {
      const m = at(0.075 * i, i * 0.04)
      expect(m.stone + m.brine + m.ice + m.powder + m.melt).toBeCloseTo(1, 10)
    }
  })
  it('loads one edge at a time on ice and settles both boots when coasting', () => {
    const s = level({ salinity: 0, temperature: -13 }, -6, 9)
    const drive = { ...neutral(), drive: 1 }
    let left = 0,
      right = 0,
      strokes = 0,
      side = 0
    for (let i = 0; i < 5 * HZ; i++) {
      s.step(drive)
      const mark = s.trace.ago(0)
      if (!mark) continue
      const a = mark.a.lift > 0.05,
        b = mark.b.lift > 0.05
      if (a) left++
      if (b) right++
      if (a || b) {
        expect(a && b).toBe(false)
        if ((a ? 1 : -1) !== side) strokes++
        side = a ? 1 : -1
      }
    }
    expect(left).toBeGreaterThan(50)
    expect(right).toBeGreaterThan(50)
    expect(strokes).toBeGreaterThan(5)
    let before = speed(s.p)
    for (let i = 0; i < HZ; i++) {
      s.step(neutral())
      const next = speed(s.p)
      expect(next).toBeLessThanOrEqual(before + 1e-8)
      before = next
    }
    expect(s.p.skate).toBeLessThan(0.001)
    expect(s.trace.ago(0).a.lift + s.trace.ago(0).b.lift).toBeLessThan(0.001)
  })
  it('distinguishes ice, liquid, a loaded powder edge and hot viscous melt without creating speed', () => {
    const ice = level({ salinity: 0, temperature: -8 })
    const wet = level(),
      snow = level({}, 7),
      hot = level({ geothermal: 1 })
    for (const s of [ice, wet, snow, hot]) {
      let v = speed(s.p)
      for (let i = 0; i < 2 * HZ; i++) {
        s.step({ ...neutral(0.72), steer: i < 72 ? 0.85 : 0 })
        expect(speed(s.p)).toBeLessThanOrEqual(v + 1e-8)
        v = speed(s.p)
      }
    }
    expect(new Resonance().sample(ice).ice).toBe(1)
    expect(speed(ice.p)).toBeGreaterThan(speed(wet.p))
    expect(speed(wet.p) - speed(snow.p)).toBeGreaterThan(2)
    expect(speed(snow.p)).toBeGreaterThan(speed(hot.p))
    expect(ice.p.x).toBeLessThan(snow.p.x)
  })
  it('changes the currents, light pass and contact with laws alone', () => {
    const w = level({ geothermal: 1, convection: 14 })
    const cold = level({ convection: 14 })
    expect(w.world.windAt(2, 0, 0, v3()).y - cold.world.windAt(2, 0, 0, v3()).y).toBeGreaterThan(5)
    const mixed = new World({ ...salt, density: 2, lift: 1 })
    expect(mixed.mirror && mixed.streams).toBe(true)
    const same = new World({ ...mixed.spec, family: 'wind' })
    expect(same.launch()).toEqual(mixed.launch())
    expect(same.glacial).toBe(mixed.glacial)
    expect(same.surfaceAt(9, -3, up, surface())).toEqual(mixed.surfaceAt(9, -3, up, surface()))
  })
  it('heats air and resists sliding more above an open fissure than on its cooling crust', () => {
    const w = level({ geothermal: 1, convection: 14 }, -4, 0).world as World
    const lava = w.surfaceAt(0, -47, up, surface())
    const crust = w.surfaceAt(0, 0, up, surface())
    expect(substance(lava)).toBe('Lava')
    expect(substance(crust)).toBe('Rock')
    expect(lava.plough).toBeGreaterThan(2 * crust.plough)
    expect(lava.brine + crust.brine).toBe(0)
    expect(w.windAt(0, 0, -47, v3()).y).toBeGreaterThan(w.windAt(0, 0, 0, v3()).y + 3)
  })
  it('raises the cool flank of a molten channel on the collision field', () => {
    const world = new World(synthesize(6))
    const x = -470,
      z = -380
    const bank = world.height(x + 12, z)
    expect(world.height(x, z)).toBe(0)
    expect(bank).toBeGreaterThan(3)
    expect(substance(world.surfaceAt(x, z, up, surface()))).toBe('Lava')
    expect(substance(world.surfaceAt(x + 12, z, up, surface()))).toBe('Rock')
    expect(world.windAt(x, 1, z, v3()).y - world.windAt(x + 12, bank + 1, z, v3()).y).toBeGreaterThan(6)
    // Crossing a stress-lattice seam may change the gradient. It
    // must not introduce a step in the surface.
    for (let i = 1; i <= 240; i++) {
      const a = x + i * 0.05
      expect(Math.abs(world.height(a, z) - world.height(a - 0.05, z))).toBeLessThan(0.18)
    }
  })
  it('plays one change of texture across a boundary and keeps melt separate from splashes', () => {
    const sim = level()
    const w = sim.world as World
    w.bed = (_x, z) => (z > -8 ? -3 : 5)
    // A flat motion fixture with one chemical boundary.
    w.height = () => 0
    const cues = new ContactCues()
    const struck: Cue[] = []
    for (let i = 0; i < 185; i++) {
      sim.step(neutral())
      cues.update(sim, (k) => struck.push(k))
    }
    expect(struck.filter((k) => k === 'crush')).toHaveLength(1)
    expect(struck.filter((k) => k === 'splash')).toHaveLength(0)
    const hot = level({ geothermal: 0.99 }, -4, 0)
    // The test bed is flat. Fall onto a fissure, not a basalt plate.
    hot.place({ ...here, z: -47, y: 4 })
    expect(substance(hot.surface)).toBe('Lava')
    for (let i = 0; i < HZ * 2; i++) {
      hot.step(neutral())
      cues.update(hot, (k) => struck.push(k))
    }
    expect(struck.filter((k) => k === 'sizzle')).toHaveLength(1)
  })
})
describe('prints in ground coordinates', () => {
  it('cuts at both soles, breaks at a jump and forgets the previous site on a teleport', () => {
    const s = level({}, 12)
    const m = s.trace.marks
    for (let i = 0; i < 90; i++) s.step(neutral(0.7))
    const row = s.trace.ago(0)
    for (const [i, f] of [row.a, row.b].entries()) {
      const k = (m.count - 2 + i) * 4
      expect(m.segments[k + 2]).toBeCloseTo(f.x, 4)
      expect(m.segments[k + 3]).toBeCloseTo(f.z, 4)
    }
    const before = m.count
    for (let i = 0; i < 120; i++) s.step({ ...neutral(), jump: i === 0 })
    expect(s.p.grounded).toBe(false)
    expect(m.count).toBe(before)
    s.place({ ...here, y: 12, x: 73 })
    expect(m.count).toBe(0)
  })
  it('distinguishes planted steps from a continuous groove and bounds both storage and lifetime', () => {
    const s = level({}, 8, 0)
    const m = s.trace.marks
    const input = { ...neutral(0.5), drive: 0.3 }
    for (let i = 0; i < 3 * HZ; i++) s.step(input)
    expect(m.count).toBeGreaterThan(4)
    expect(m.count).toBeLessThan(14)
    expect(m.expires - s.tick).toBeGreaterThan(13 * HZ)
    input.drive = 1
    for (let i = 0; i < 33 * HZ; i++) s.step(input)
    expect(m.count).toBe(MARKS)
    expect(m.ink.length).toBe(MARKS * 4)
    for (let i = 0; i < 19 * HZ; i++) s.step({ ...input, drive: 0, brake: true })
    expect(m.expires).toBeLessThan(s.tick)
  })
})
