import { describe, expect, it } from 'vitest'
import { synthesize } from '../src/core/atlas'
import { defaults, signature } from '../src/core/config'
import { ContactCues, Resonance, type Cue } from '../src/core/feedback'
import { iceCover, liquidLevel, rideBank } from '../src/core/fluid'
import { length, v3 } from '../src/core/math'
import { HZ, Simulation, speed, neutral } from '../src/core/sim'
import { World } from '../src/core/world'
const reef = {
  ...defaults.salt,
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
const salt = (1 / 0.985 - 1) / 0.088
const still = (salinity = salt, h = 50) => {
  const w = new World({ ...reef, salinity, relief: 0, wind: 0, convection: 0, tide: 85 })
  return new Simulation(w, { x: 0, y: h, z: 0, yaw: 0 }, 0.5)
}
describe('moving through a fluid boundary', () => {
  it('exposes liquid only while temperature, salinity and heat flux permit it', () => {
    expect(liquidLevel(reef)).toEqual(49)
    expect(liquidLevel({ ...reef, temperature: -38 })).toEqual(0)
    expect(liquidLevel({ ...reef, temperature: -7, salinity: 0.8 })).toEqual(49)
    expect(liquidLevel({ ...reef, geothermal: 1 })).toEqual(0)
    expect(() => signature({ ...reef, tide: -1 })).toThrow('tide')
  })
  it('planes on shallow impact, sheds energy, then springs from the skim or sinks at closed trim', () => {
    function splash(down: number, trim: number) {
      const w = new World({
        ...defaults.salt,
        tide: 30,
        temperature: 12,
        drag: 0.8,
        wind: 0,
        density: 0,
        convection: 0,
        relief: 0,
        undercut: 0,
      })
      const start = { x: 0, y: 30.17, z: 0, yaw: 0 }
      const s = new Simulation(w, start, trim)
      s.place(start, v3(0, -down, -30))
      const energy = () => 0.5 * speed(s.p) ** 2 + w.spec.gravity * s.p.y
      for (let i = 0; i < 3 * HZ; i++) {
        const e = energy()
        s.step(neutral(trim))
        if (trim === 0.55 && down === 2) expect(energy() - e).toBeLessThan(1e-7)
      }
      return s
    }
    const ride = splash(2, 0.55)
    expect(ride.p.planing).toBeGreaterThan(0.99)
    expect(ride.p.y).toBeGreaterThan(29.8)
    expect(ride.trace.ago(0).skim).toBeGreaterThan(0.99)
    expect(speed(ride.p)).toBeGreaterThan(25)
    ride.step({ ...neutral(0.55), jump: true })
    expect(ride.p.vy).toBeGreaterThan(5)
    for (let i = 0; i < 16; i++) ride.step(neutral(0.55))
    expect(ride.trace.ago(0).skim).toBe(0)
    expect(splash(15, 0.55).p.y).toBeLessThan(24)
    expect(splash(4, 0.04).p.y).toBeLessThan(25)
  })
  it('records entry and breach in world space at the crossing time, never across relocation', () => {
    const s = still(salt, 85.11)
    const start = { ...s.p }
    s.place(start, v3(2, -6, -2))
    for (let i = 0; i < 5; i++) s.step(neutral(0.5))
    const hit = { ...s.trace.splash }
    expect(hit.time).toBeCloseTo(0.018, 3)
    expect(hit.x).toBeCloseTo(2 * hit.time, 5)
    expect(hit.z).toBeCloseTo(-2 * hit.time, 5)
    expect(hit.vy).toBeLessThan(-5)
    for (let i = 0; i < 16; i++) s.step(neutral(0.5))
    expect(s.trace.splash).toEqual(hit)
    for (let i = 0; i < 4 * HZ; i++) s.step({ ...neutral(0.8), jump: true })
    expect(s.trace.splash.vy).toBeGreaterThan(0.6)
    expect(s.trace.splash.time).toBeGreaterThan(hit.time)
    s.place(start, v3())
    expect(s.trace.splash.time).toBe(-Infinity)
  })
  it('rolls up a bevel from a loaded skim without borrowing speed from the bank', () => {
    const world = new World(synthesize(19195))
    const sim = new Simulation(world, world.launch())
    const hold = { ...neutral(0.49), drive: 1 }
    const energy = () => 0.5 * speed(sim.p) ** 2 + sim.p.y * world.spec.gravity
    for (let i = 0; i < 7 * HZ; i++) {
      const wasSkimming = sim.p.planing > 0.93
      const before = speed(sim.p)
      const energyIn = energy()
      sim.step(hold)
      if (!wasSkimming || !sim.p.grounded) continue
      expect(sim.p.vy).toBeGreaterThan(10)
      expect(speed(sim.p)).toBeGreaterThan(0.89 * before)
      expect(energy()).toBeLessThan(energyIn)
      return
    }
    throw new Error('No planing contact with the far bank')
  })
  it('keeps cross-slope speed and rejects vertical or unloaded contacts', () => {
    for (const ny of [0, 0.2, 0.5, 0.6, 0.78, 0.91, 0.99, 1]) {
      const nx = Math.sqrt(1 - ny * ny)
      for (const pressure of [0, 0.25, 0.63, 1]) {
        const v = v3(-ny * 16, nx * 16, 3),
          force = v3()
        const before = length(v)
        const vn = -12
        rideBank(v, v3(nx, ny, 0), vn, pressure, 0.65, 0.14, force)
        expect(v.z).toBe(3)
        expect(v.x * nx + v.y * ny).toBeCloseTo(0, 8)
        expect(length(v) ** 2).toBeLessThan(before ** 2 + vn ** 2)
        if (pressure < 0.32 || ny <= 0.53 || ny === 1) expect(length(force)).toBe(0)
        else expect(length(force)).toBeGreaterThan(0)
      }
    }
  })
  it('forms connected ice shelves over unfrozen brine and supports a dry to wet to dry run', () => {
    const s = synthesize(19195),
      world = new World(s)
    expect(iceCover(s)).toBeGreaterThan(0.9)
    expect(world.mirror && world.sea > 5).toBe(true)
    expect(iceCover({ ...s, salinity: 0 })).toBe(0)
    expect(iceCover({ ...s, temperature: 6 })).toBe(0)
    expect(iceCover({ ...s, geothermal: 1 })).toBe(0)
    const start = world.launch()
    expect(start.y - world.sea).toBeGreaterThan(0.26)
    expect(start).toEqual(new World(s).launch())
    const sim = new Simulation(world, start, 0.57)
    let ice = 0,
      skim = 0,
      back = 0
    for (let i = 0; i < 1200; i++) {
      sim.step({ ...neutral(0.57), drive: 1 })
      if (sim.p.grounded && sim.surface.ice > 0.5) {
        if (!skim) ice++
        else back++
      }
      if (sim.p.planing > 0.5 && sim.p.y < world.sea) skim++
      expect(sim.p.y).toBeGreaterThanOrEqual(world.height(sim.p.x, sim.p.z) - 1e-5)
    }
    expect(ice).toBeGreaterThan(80)
    expect(skim).toBeGreaterThan(80)
    expect(back).toBeGreaterThan(10)
    expect(sim.recoveries).toBe(0)
  })
  it('stays exactly at equilibrium and can settle in a moving fluid without adding speed', () => {
    const s = still()
    for (let i = 0; i < 5 * HZ; i++) s.step(neutral(0.5))
    expect(speed(s.p)).toBeLessThan(1e-8)
    expect(s.p.y).toBeCloseTo(50, 9)
    s.place({ ...s.p }, v3(9, -7, 11))
    for (let i = 0; i < 3 * HZ; i++) {
      const before = speed(s.p)
      s.step(neutral(0.5))
      expect(speed(s.p)).toBeLessThan(before)
      expect(length(s.forces.lift) + length(s.forces.drag)).toEqual(0)
    }
    const moving = still()
    moving.world.windAt = (_x, _y, _z, out) => Object.assign(out, v3(2, -1, -3))
    moving.place({ ...moving.p }, v3(2, -1, -3))
    for (let i = 0; i < 2 * HZ; i++) moving.step(neutral(0.5))
    expect(length(moving.forces.resistance)).toBeLessThan(1e-8)
    expect(moving.p.z).toBeCloseTo(-6, 6)
  })
  it('uses the same displacement for buoyancy, salinity and trim without an invisible floor', () => {
    const down = still(),
      up = still(),
      brine = still(0.96),
      fresh = still(0),
      bottom = still(0.43, 0)
    for (let i = 0; i < 2 * HZ; i++) {
      down.step({ ...neutral(0), drive: 1 })
      up.step({ ...neutral(1), drive: 1 })
      brine.step(neutral(0.5))
      fresh.step(neutral(0.5))
      bottom.step({ ...neutral(0.88), jump: true })
    }
    expect(up.p.y).toBeGreaterThan(58)
    expect(down.p.y).toBeLessThan(42)
    expect(brine.p.vy).toBeGreaterThan(fresh.p.vy + 0.5)
    expect(bottom.p.clearance).toBeGreaterThan(8)
    expect(bottom.p.grounded).toBe(false)
    expect(new Resonance().sample(bottom).water).toBeGreaterThan(0.9)
  })
  it('crosses once each way, hands off to gravity and makes one sound per crossing', () => {
    const s = still(salt, 71)
    const events: Cue[] = []
    const cues = new ContactCues()
    let peak = 0
    for (let i = 0; i < 6 * HZ; i++) {
      s.step({ ...neutral(0.5), jump: i < 2.2 * HZ, drive: i < 2.2 * HZ ? 1 : 0 })
      cues.update(s, (kind) => events.push(kind))
      if (s.p.y > s.sea + 0.26) {
        expect(length(s.forces.buoyancy) + length(s.forces.stroke) + length(s.forces.resistance)).toEqual(
          0,
        )
      }
      peak = Math.max(peak, s.p.y - s.sea)
    }
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThan(6)
    expect(s.p.immersion).toBeGreaterThan(0.9)
    expect(events.filter((e) => e === 'splash' || e === 'breach')).toEqual(['breach', 'splash'])
    expect(s.recoveries).toEqual(0)
  })
  it('can ride from a sea into rising air on one press without airborne thrust', () => {
    const world = new World(synthesize(6534))
    const start = world.launch()
    const launch = () => {
      const s = new Simulation(world, start, 0.5)
      const input = { ...neutral(0.5), jump: true }
      expect(s.p.immersion).toBe(1)
      let peak = 0,
        thrust = 0,
        takeoff = -1
      for (let i = 0; i < 18 * HZ; i++) {
        s.step(input)
        peak = Math.max(peak, s.p.y - start.y)
        if (s.p.y >= s.sea && takeoff < 0) takeoff = s.tick
        if (s.p.y > s.sea + 1) {
          thrust = Math.max(thrust, length(s.forces.jump) + length(s.forces.stroke))
        }
      }
      expect(s.recoveries).toBe(0)
      expect(thrust).toBe(0)
      return { peak, takeoff }
    }
    const ride = launch()
    expect(ride.takeoff).toBeGreaterThan(HZ)
    expect(ride.takeoff).toBeLessThan(3 * HZ)
    expect(ride.peak).toBeGreaterThan(150)
    // Keep the bed, launch point and air density fixed. Changing the
    // world's wind law would also change erosion and the shape of the bed.
    world.windAt = (_x, _y, _z, out) => {
      out.x = out.y = out.z = 0
      return out
    }
    expect(launch().peak).toBeLessThan(16)
  })
  it('pushes off the rock once at a steep, partly submerged shore', () => {
    // At 13:33 in the Amlis Sea ride the swimmer used to tread water
    // against the same rock even with Kick held and trim fully open.
    const w = new World(synthesize(5))
    const x = 896.24,
      z = 224.27
    const s = new Simulation(w, { x, y: w.height(x, z), z, yaw: 2.71 }, 0.44)
    expect(s.p.immersion).toBeGreaterThan(0.45)
    expect(s.n.y).toBeLessThan(0.42)
    const input = { ...neutral(1), jump: true }
    let pushes = 0
    for (let i = 0; i < 5 * HZ; i++) {
      s.step(input)
      if (length(s.forces.jump) > 0) pushes++
      if (i === HZ - 1) expect(s.p.clearance).toBeGreaterThan(6)
    }
    expect(pushes).toBe(1)
    expect(Math.hypot(s.p.x - x, s.p.z - z)).toBeGreaterThan(12)
    const floating = still()
    floating.step(input)
    expect(length(floating.forces.jump)).toBe(0)
    expect(length(floating.forces.stroke)).toBeGreaterThan(0)
  })
  it('finds a repeatable submerged starting point over the actual field', () => {
    const world = new World(reef)
    const start = world.launch()
    expect(start).toEqual(new World(reef).launch())
    expect(world.sea - start.y).toBeGreaterThan(3)
    expect(start.y - world.height(start.x, start.z)).toBeGreaterThan(3)
    const s = new Simulation(world, start, 0.5)
    expect(s.p.immersion).toBe(1)
    expect(s.p.airborneBlend).toBe(1)
    expect(s.trace.count).toBe(0)
  })
})
