import { describe, it, expect } from 'vitest'
import { type Signature, defaults } from '../src/core/config'
import { dot, length, unit, v3, set, type V3 } from '../src/core/math'
import { World, type Environment } from '../src/core/world'
import {
  Simulation,
  Clock,
  neutral,
  DT,
  HZ,
  speed,
  aerodynamics,
  interpolate,
  type Input,
} from '../src/core/sim'
import { HISTORY } from '../src/core/trace'

const origin = { x: 0, y: 0, z: 0, yaw: 0 }
function field(
  opts: Partial<Signature> = {},
  height = (x: number, z: number) => 0 * (x + z),
  wind = v3(),
): Environment {
  const spec = { ...defaults.salt, friction: 0, density: 0, wind: 0, ...opts }
  return {
    spec,
    height,
    grip: () => spec.friction,
    normal: (x, z, out) =>
      unit(
        set(
          out,
          height(x - 0.001, z) - height(x + 0.001, z),
          0.002,
          height(x, z - 0.001) - height(x, z + 0.001),
        ),
      ),
    windAt: (_x, _y, _z, out) => set(out, wind.x, wind.y, wind.z),
  }
}
function run(s: Simulation, seconds: number, patch: Partial<Input> = {}) {
  const input = { ...neutral(s.p.tune), ...patch }
  for (let i = 0; i < Math.round(seconds * HZ); i++) s.step(input)
  return s.p
}
const energy = (s: Simulation) => 0.5 * speed(s.p) ** 2 + s.p.y * s.world.spec.gravity

describe('fixed-step integrator', () => {
  it('spends only the available cloak work, including a partial final tick', () => {
    const s = new Simulation(field(), origin)
    const input = { ...neutral(), burst: true }
    for (let i = 0; i < 5 * HZ; i++) {
      const before = energy(s),
        charge = s.p.reserve
      s.step(input)
      expect(energy(s) - before).toBeLessThanOrEqual((charge - s.p.reserve) * 4050 + 1e-8)
      expect(s.p.reserve).toBeGreaterThanOrEqual(0)
    }
    expect(s.p.reserve).toBe(0)
    expect(speed(s.p)).toBeGreaterThan(70)
    expect(length(s.forces.release)).toBe(0)
    run(s, 2, { steer: 0.51 })
    expect(s.p.reserve).toBeGreaterThan(0.1)
    const before = s.p.reserve
    run(s, 0.3, { brake: true, burst: true })
    expect(s.p.reserve).toBe(before)
    s.place({ ...origin, y: 100 }, v3(0, -1, -21))
    const airborneCharge = s.p.reserve
    run(s, 0.7, { burst: true })
    expect(s.p.reserve).toBe(airborneCharge)
    expect(length(s.forces.release)).toBe(0)
  })
  it('permits a committed dive while still holding Jump after the catch', () => {
    const w = new World(defaults.wind),
      start = w.launch()
    const a = new Simulation(w, start, 0.79),
      b = new Simulation(w, start, 0.79)
    const free = run(a, 5.75, { drive: 1 })
    const held = run(b, 5.75, { drive: 1, jump: true })
    expect(speed(held)).toBeGreaterThan(24)
    expect(Math.abs(speed(held) - speed(free))).toBeLessThan(3)
    expect(start.y - held.y).toBeGreaterThan(45)
    expect(held.trim).toBeGreaterThan(0.95)
  })
  it('rolls a charged climb over on full forward, leaving fine trim to coast through the peak', () => {
    const over = (drive: number) => {
      const s = new Simulation(field(defaults.wind), origin, 0.8)
      s.place({ ...origin, y: 190 }, v3(0, 26, -40))
      s.p.spread = 1
      s.p.airTime = 3
      const start = energy(s)
      run(s, 2, { drive })
      expect(energy(s)).toBeLessThan(start)
      return s.p
    }
    const strong = over(1)
    expect(strong.vy).toBeLessThan(-4)
    expect(strong.vz).toBeLessThan(-33)
    const gentle = over(0.77)
    expect(gentle.vy).toBeGreaterThan(7)
    expect(gentle.y - strong.y).toBeGreaterThan(12)
  })
  it('banks toward the outside hand on either face of a loaded wing without spending kinetic energy', () => {
    const w = field({ ...defaults.wind, drag: 0 })
    const s = new Simulation(w, origin)
    s.p.spread = 0.83
    for (const direction of [-1, 1]) {
      s.p.roll = direction * 0.67
      for (const pressure of [0, 1.16]) {
        const v = v3(0, 12, -32),
          start = length(v)
        const lift = v3()
        aerodynamics(w, s.p, v3(), v, pressure, lift, v3())
        expect(lift.x * direction).toBeGreaterThan(0.5)
        expect(lift.y * (pressure > 0 ? -1 : 1)).toBeGreaterThan(0.5)
        expect(length(v)).toBeCloseTo(start, 10)
      }
    }
  })
  it('keeps descending at high dynamic pressure until the rider asks for a pullout', () => {
    const s = new Simulation(field(defaults.wind), origin, 1)
    s.place({ ...origin, y: 520 }, v3(0, -29, -56))
    s.p.airTime = 3
    s.p.trim = 1
    s.p.spread = 1
    const e = energy(s)
    run(s, 2, { drive: 1 })
    expect(s.p.vy).toBeLessThan(-20)
    expect(s.p.y).toBeLessThan(470)
    expect(energy(s)).toBeLessThan(e)
    run(s, 2.1, { drive: -1 })
    expect(s.p.vy).toBeGreaterThan(5)
    expect(s.p.vz).toBeLessThan(-10)
    expect(energy(s)).toBeLessThan(e)
  })
  it('directs a single kick away from the face that caught the rider', () => {
    const s = new Simulation(
      field({}, (x) => Math.max(0, 5 * x)),
      { ...origin, x: -1, y: 3 },
    )
    s.place({ ...origin, x: -1, y: 3 }, v3(15, 0, -6))
    for (let i = 0; i < 40 && !s.p.plant; i++) s.step(neutral())
    expect(s.p.plant).toBeGreaterThan(0)
    expect(s.p.wallX).toBeLessThan(-0.9)
    const before = s.p.vx
    run(s, DT, { jump: true })
    expect(s.p.vx - before).toBeLessThan(-5)
    expect(s.p.vy).toBeGreaterThan(3)
    run(s, 0.3, { jump: true })
    expect(length(s.forces.jump)).toBe(0)
  })
  it('replays an identical clocked sequence at 24, 30, 60, 90, 120 and 144 Hz', () => {
    const world = new World(defaults.salt)
    const start = world.launch()
    const sample = (fps: number) => {
      const s = new Simulation(world, start)
      const clock = new Clock()
      const i = neutral(0.64)
      const tick = () => {
        i.steer = Math.sin(s.tick * 0.006) * 0.86
        i.drive = s.tick < 798 ? 1 : 0
        s.step(i)
      }
      for (let j = 0; j < fps * 15; j++) clock.advance(1 / fps, tick)
      expect(s.tick).toEqual(1800)
      return [s.p, s.distance, s.trace.ago(22)]
    }
    const ref = sample(60)
    for (const hz of [24, 30, 90, 120, 144]) expect(sample(hz)).toEqual(ref)
  })
  it('caps catch-up during a long interruption and reports lost time', () => {
    const c = new Clock()
    expect(c.advance(1.7, () => {})).toBe(12)
    expect(c.dropped).toBeCloseTo(1.6)
    expect(c.alpha).toBeCloseTo(0)
  })
  it('interpolates yaw across the short arc', () => {
    const s = new Simulation(field(), origin)
    s.previous.yaw = 3.12
    s.p.yaw = -3.12
    expect(interpolate(s.previous, s.p, 0.5, s.frame).yaw).toBeCloseTo(Math.PI)
  })
  it('uses the exact ballistic trajectory in vacuum for different gravity', () => {
    for (const gravity of [3.7, 9.81, 22]) {
      const s = new Simulation(field({ gravity }), origin)
      s.place({ ...origin, y: 110 }, v3(2, 7, -4))
      const p = run(s, 2)
      expect(p.y).toBeCloseTo(110 + 7 * 2 - gravity * 2, 8)
      expect(p.vy).toBeCloseTo(7 - 2 * gravity, 8)
      expect(p.x).toBeCloseTo(4, 8)
    }
  })
  it('restores a safe pose without propagating NaN or impossible velocity', () => {
    const s = new Simulation(field(), origin)
    s.p.z = NaN
    run(s, 0.1)
    expect(s.p.z).toBe(0)
    s.p.vx = 99999
    run(s, 0.1)
    expect(s.recoveries).toEqual(2)
    expect(speed(s.p)).toBe(0)
  })
})
describe('edge and contact', () => {
  it('holds still without input and responds to a light push in both regimes', () => {
    for (const family of ['salt', 'wind'] as const) {
      const world = new World(defaults[family])
      const sim = new Simulation(world, world.launch())
      run(sim, 4)
      expect(sim.distance).toBeLessThan(0.02)
      const floor = new Simulation(
        field({ friction: world.spec.friction, gravity: world.spec.gravity }),
        origin,
      )
      run(floor, 3, { drive: 0.2 })
      expect(speed(floor.p)).toBeGreaterThan(0.45)
      expect(speed(floor.p)).toBeLessThan(2.2)
    }
  })
  it('stalls on a steep face under full drive but keeps momentum up to the lip', () => {
    const grade = 2
    const bank = field({}, (_x, z) => -grade * z)
    const s = new Simulation(bank, origin)
    const initial = 18 / Math.sqrt(1 + grade * grade)
    Object.assign(s.p, { vz: -initial, vy: grade * initial })
    run(s, 0.7, { drive: 1 })
    expect(s.p.y).toBeGreaterThan(7)
    expect(s.p.vy).toBeGreaterThan(6)
    run(s, 2.1, { drive: 1 })
    expect(s.p.vy).toBeLessThan(0)
    expect(s.p.y).toBeLessThan(20)
    const slope = new Simulation(
      field({}, (_x, z) => -0.28 * z),
      origin,
    )
    run(slope, 1.8, { drive: 1 })
    expect(slope.p.y).toBeGreaterThan(2)
  })
  it('coasts under low friction, brakes, then stays stopped', () => {
    const s = new Simulation(field({ friction: 0.014 }), origin)
    s.place(origin, v3(0, 0, -18))
    run(s, 6)
    expect(speed(s.p)).toBeGreaterThan(16)
    run(s, 2, { brake: true })
    expect(speed(s.p)).toBe(0)
    const z = s.p.z
    run(s, 2)
    expect(s.p.z).toBe(z)
  })
  it('steers velocity with the edge while charging a small friction cost', () => {
    const turn = (tune: number) => {
      const s = new Simulation(field(), origin, tune)
      s.place(origin, v3(0, 0, -21))
      run(s, 0.84, { steer: 0.87 })
      return s
    }
    const skid = turn(0),
      edge = turn(1)
    expect(speed(skid.p)).toBeCloseTo(21, 8)
    expect(speed(edge.p)).toBeLessThanOrEqual(21)
    expect(edge.p.vx).toBeGreaterThan(skid.p.vx + 5)
    expect(speed(edge.p)).toBeGreaterThan(20.3)
  })
  it('turns potential energy into speed downhill, then climbs a bank', () => {
    const bowl = (x: number, z: number) => 0.01 * z * z + x * 0
    const s = new Simulation(field({ gravity: 9.81 }, bowl), origin)
    s.place({ x: 0, z: 25, y: 6.25, yaw: 0 }, v3(0, -1, -2))
    const e = energy(s)
    let fastest = 0
    for (let i = 0; i < 5 * HZ; i++) {
      s.step(neutral(0))
      fastest = Math.max(fastest, speed(s.p))
      expect(energy(s)).toBeLessThanOrEqual(e + 1e-6)
    }
    expect(fastest).toBeGreaterThan(11)
    expect(s.p.z).toBeLessThan(-10)
    expect(s.p.y).toBeGreaterThan(1)
  })
  it('launches at a real convex lip and returns without adding energy', () => {
    const h = (_x: number, z: number) => 14 * Math.exp((-z * z) / 450)
    const s = new Simulation(field({ gravity: 9.81 }, h), origin)
    s.place({ ...origin, y: 14 }, v3(0, 0, -19))
    const e = energy(s)
    let gap = 0
    for (let i = 0; i < 6 * HZ; i++) {
      s.step(neutral(0))
      const d = s.p.y - h(s.p.x, s.p.z)
      gap = Math.max(gap, d)
      expect(d).toBeGreaterThanOrEqual(-1e-6)
      expect(energy(s)).toBeLessThanOrEqual(e + 1e-6)
    }
    expect(gap).toBeGreaterThan(1)
    expect(s.p.grounded).toBe(true)
  })
  it('reaches and lands a jump in the synthesized salt seed', () => {
    const w = new World(defaults.salt),
      s = new Simulation(w, w.launch(), 0.38)
    const input = { ...neutral(0.38), drive: 1 }
    let gap = 0,
      landed = false
    for (let i = 0; i < 21 * HZ; i++) {
      s.step(input)
      gap = Math.max(gap, s.p.y - w.height(s.p.x, s.p.z))
      if (gap > 1 && s.p.grounded) landed = true
    }
    expect(landed).toBe(true)
    expect(s.trace.count).toBe(HISTORY)
    expect(s.trace.ago(0).tick).toBe(s.tick)
    s.restart()
    expect(s.trace.count).toBe(0)
  })
})
describe('jumping and contact', () => {
  it('uses one impulse per press even when held through a landing or pressed in midair', () => {
    for (const gravity of [6, 10.2, 17]) {
      const s = new Simulation(field({ gravity }), origin)
      const input = { ...neutral(), jump: true }
      s.step(input)
      const e = energy(s)
      const v = s.p.vy
      expect(s.p.grounded).toBe(false)
      expect(v).toBeGreaterThan(6)
      let apex = 0,
        impulses = 1
      for (let i = 1; i < 4 * HZ; i++) {
        input.jump = i !== 6
        s.step(input)
        if (length(s.forces.jump) > 0) impulses++
        apex = Math.max(apex, s.p.y)
        expect(energy(s)).toBeLessThanOrEqual(e + 1e-6)
      }
      expect(apex).toBeCloseTo((v + gravity * DT) ** 2 / (2 * gravity), 3)
      expect(s.p.grounded).toBe(true)
      expect(impulses).toBe(1)
      s.step(neutral())
      s.step(input)
      expect(s.p.vy).toBeGreaterThan(6)
    }
  })
  it('remembers a tap just before touchdown but cannot jump again from empty air', () => {
    const s = new Simulation(field(), origin)
    s.place({ ...origin, y: 0.19 }, v3(0, -2, 0))
    s.step({ ...neutral(), jump: true })
    expect(s.p.vy).toBeLessThan(0)
    run(s, 0.12)
    expect(s.p.vy).toBeGreaterThan(5)
    expect(s.p.grounded).toBe(false)
  })
  it.each([136, 1957])('can open into the local flow with a single press in Wind Loom %i', (seed) => {
    const w = new World({ ...defaults.wind, seed }),
      s = new Simulation(w, w.launch(), 0.79)
    const start = s.p.y
    run(s, 0.12, { jump: true })
    let up = 0,
      height = 0
    for (let i = 0; i < 18 * HZ; i++) {
      s.step(neutral(0.79))
      up = Math.max(up, s.wind.y)
      height = Math.max(height, s.p.y - start)
      expect(length(s.forces.jump)).toBe(0)
    }
    expect(up).toBeGreaterThan(2)
    expect(height).toBeGreaterThan(10)
    expect(s.p.grounded).toBe(false)
  })
  it('can kick off the recorded cliff with the airfoil deployed', () => {
    const world = new World({ ...defaults.wind, seed: 1957 })
    const s = new Simulation(world, world.launch(), 0.79)
    run(s, 3, { drive: 1 })
    // Trigger off the actual strike. Stronger incoming wind can still
    // have the traveler twenty metres above the wall at twelve seconds.
    const brake = { ...neutral(0.79), brake: true }
    while (s.impactTick < 0 && s.tick < 16 * HZ) s.step(brake)
    expect(s.impactTick).toBe(s.tick)
    expect(s.p.grounded).toBe(false)
    expect(s.p.grace).toBeGreaterThan(0)
    expect(s.n.y).toBeLessThan(0.4)
    run(s, 0.22, { jump: true })
    expect(s.p.clearance).toBeGreaterThan(1.2)
    expect(s.p.spread).toBeGreaterThan(0.9)
    expect(s.p.vy).toBeGreaterThan(0)
  })
  it('does not redirect into the opposite face while carving over a sharp salt spur', () => {
    const world = new World(defaults.salt)
    const at = { x: 490.591, y: 0, z: 426.229, yaw: -0.47 }
    for (const drive of [-0.2, 0, 0.25]) {
      const s = new Simulation(world, at, 0.9)
      s.place(at, v3(20 * Math.sin(at.yaw), 0, -20 * Math.cos(at.yaw)))
      let max = 0
      for (let i = 0; i < 90; i++) {
        s.step({ steer: 1, drive, tune: 0.9, brake: false })
        max = Math.max(max, length(s.forces.carve))
        expect(s.p.y).toBeGreaterThanOrEqual(world.height(s.p.x, s.p.z) - 1e-6)
      }
      expect(max).toBeLessThan(75)
      expect(s.distance).toBeGreaterThan(8)
    }
  })
})

describe('aerodynamic response', () => {
  it('lift responds to relative airflow and bank, conserves energy without drag', () => {
    const w = field({ ...defaults.wind, drag: 0 }),
      s = new Simulation(w, origin)
    s.p.spread = 1
    function compute(wind: V3) {
      const v = v3(0, 0, -14),
        lift = v3(),
        drag = v3()
      aerodynamics(w, s.p, wind, v, 0, lift, drag)
      return { v, lift, drag }
    }
    const calm = compute(v3())
    expect(length(calm.v)).toBeCloseTo(14, 10)
    expect(dot(calm.drag, calm.drag)).toBe(0)
    expect(compute(v3(0, 0, 9)).lift.y).toBeGreaterThan(calm.lift.y)
    expect(length(compute(v3(0, 0, -14)).lift)).toBe(0)
    s.p.roll = 0.63
    expect(compute(v3()).lift.x).toBeGreaterThan(0)
  })
  it('flares under braking, glances off a cliff and lands on the gentler slope below', () => {
    // The steep landing recorded in the first phone session.
    const world = new World({ ...defaults.wind, seed: 1957 })
    const s = new Simulation(world, world.launch(), 0.79)
    const launch = run(s, 3, { drive: 1 })
    const before = speed(launch)
    expect(launch.clearance).toBeGreaterThan(15)
    run(s, 1, { brake: true })
    expect(s.p.spread).toBeGreaterThan(0.97)
    expect(speed(s.p)).toBeLessThan(before * 0.75)
    expect(s.p.vy).toBeGreaterThan(-8)
    while (s.impactTick < 0 && s.tick < 16 * HZ) {
      s.step({ ...neutral(0.79), brake: true })
      expect(length(s.forces.drive)).toBe(0)
    }
    expect(s.impactTick).toBe(s.tick)
    expect(s.impactSpeed).toBeLessThan(9)
    expect(s.n.y).toBeLessThan(0.35)
    expect(s.p.grounded).toBe(false)
    const strike = s.p.y
    run(s, 0.065, { brake: true })
    expect(s.p.landing).toBeGreaterThan(0.2)
    // A second shelf can produce a fresh contact before the first
    // compression fades. Each impulse has its own one-second envelope.
    const first = s.impactTick
    run(s, 1.1, { brake: true })
    if (s.impactTick === first) expect(s.p.landing).toBe(0)
    else {
      expect(s.p.landing).toBeGreaterThan(0)
      expect(s.tick - s.impactTick).toBeLessThan(HZ)
    }
    expect(s.p.y).toBeLessThan(strike - 4)
    run(s, 15, { brake: true })
    expect(s.p.grounded).toBe(true)
    expect(s.p.landing).toBe(0)
    expect(s.n.y).toBeGreaterThan(0.57)
    expect(speed(s.p)).toBeCloseTo(0)
  })
  it('dissipates energy with the wing flared even when coming out of low trim', () => {
    const s = new Simulation(field(defaults.wind), origin, 0.02)
    s.place({ ...origin, y: 115 }, v3(2, -13, -23))
    s.p.airTime = 3
    for (let i = 0; i < 2 * HZ; i++) {
      const before = energy(s)
      s.step({ ...neutral(0.02), drive: 1, brake: true })
      expect(energy(s)).toBeLessThanOrEqual(before + 1e-8)
    }
    expect(s.p.flare).toBeGreaterThan(0.99)
    expect(s.p.spread).toBeGreaterThan(0.99)
  })
  it('does not turn a tiny break in support into a flying pose', () => {
    const s = new Simulation(field({ gravity: 1 }), origin)
    s.place({ ...origin, y: 0.016 }, v3(0, 0, -13))
    run(s, 0.16)
    expect(s.p.grounded).toBe(false)
    expect(s.p.airborneBlend).toBe(0)
    run(s, 0.16)
    expect(s.p.grounded).toBe(true)
    expect(s.p.landing).toBe(0)
    expect(s.impactSpeed).toBe(0)
  })
  it('converts a sustained dive into a loaded pullout without pitching over backwards', () => {
    const s = new Simulation(field(defaults.wind), origin, 0.79)
    s.place({ ...origin, y: 200 }, v3(0, 0, -17))
    s.p.airTime = 3
    s.p.spread = 0.79
    let peak = -Infinity,
      load = 0,
      fastest = 0
    for (let i = 0; i < 960; i++) {
      s.step({ ...neutral(0.79), drive: i < 475 ? 1 : i < 740 ? -1 : 0 })
      load = Math.max(load, s.p.load)
      fastest = Math.max(fastest, speed(s.p))
      if (i >= 475) peak = Math.max(peak, s.p.pitch)
    }
    expect(fastest).toBeGreaterThan(22)
    expect(peak).toBeGreaterThan(0.38)
    expect(peak).toBeLessThan(0.87)
    expect(load).toBeGreaterThan(2)
    expect(speed(s.p)).toBeGreaterThan(8)
    expect(s.p.vz).toBeLessThan(0)
  })
  it('lets the opening dive clear the ridge and ride a real updraft', () => {
    const world = new World(defaults.wind),
      sim = new Simulation(world, world.launch(), 0.79)
    const start = sim.p.y
    run(sim, 5.75, { drive: 1 })
    expect(start - sim.p.y).toBeGreaterThan(50)
    expect(sim.p.vy).toBeLessThan(-11)
    expect(speed(sim.p)).toBeGreaterThan(23)
    let up = 0,
      loaded = 0
    for (let i = 0; i < 5 * HZ; i++) {
      sim.step({ ...neutral(0.79), drive: i < 1.6 * HZ ? -0.45 : 0 })
      up = Math.max(up, sim.wind.y)
      loaded = Math.max(loaded, sim.p.load)
      expect(sim.p.grounded).toBe(false)
    }
    expect(up).toBeGreaterThan(3)
    expect(loaded).toBeGreaterThan(2)
    expect(sim.p.vy).toBeGreaterThan(1)
  })
  it('trades height for speed while diving and climbs in rising air', () => {
    function flight(input: number, up: number) {
      const w = field({ ...defaults.wind }, undefined, v3(0, up, 0))
      const s = new Simulation(w, origin, 0.85)
      s.place({ ...origin, y: 155 }, v3(0, 0, -15))
      s.p.spread = 0.85
      s.p.airTime = 3
      run(s, 4, { drive: input })
      return s
    }
    const calm = flight(0, 0),
      dive = flight(1, 0),
      thermal = flight(0, 6)
    expect(dive.p.y).toBeLessThan(calm.p.y - 10)
    expect(speed(dive.p)).toBeGreaterThan(speed(calm.p) + 4)
    expect(thermal.p.y).toBeGreaterThan(158)
    expect(calm.p.y).toBeLessThan(155)
  })
  it('does not manufacture energy during an unpowered still-air glide', () => {
    const w = field({ ...defaults.wind, drag: 0 })
    const s = new Simulation(w, origin, 0.89)
    s.place({ ...origin, y: 180 }, v3(0, 0, -18))
    const start = energy(s)
    for (let i = 0; i < 12 / DT; i++) s.step({ ...neutral(0.89), steer: 0.5 * Math.sin(i / 120) })
    expect(Math.abs(energy(s) - start) / start).toBeLessThan(1e-10)
  })
  it('keeps a nearly unloaded foot stable but releases into genuine lift', () => {
    const flat = field({ ...defaults.wind, drag: 0 })
    const start = (v: number) => {
      const s = new Simulation(flat, origin, 1)
      s.place(origin, v3(0, 0, -v))
      s.p.spread = 1
      return s
    }
    const slight = start(13.62)
    for (let i = 0; i < HZ; i++) {
      slight.step(neutral(1))
      expect(slight.p.grounded).toBe(true)
      expect(slight.forces.lift.y).toBeGreaterThan(defaults.wind.gravity)
      expect(length(slight.forces.friction)).toBeCloseTo(0)
    }
    const strong = start(18)
    run(strong, 0.44, { tune: 1 })
    expect(strong.p.grounded).toBe(false)
    expect(strong.p.y).toBeGreaterThan(0.28)
  })
  it('integrates cloth phase through late speed changes and folds over multiple ticks at contact', () => {
    const s = new Simulation(field({ ...defaults.wind, density: 0 }), origin)
    s.place({ ...origin, y: 3 }, v3(0, 0, -14))
    s.tick = 20 * 60 * HZ
    s.p.flutter = 3800
    s.p.airborneBlend = 1
    while (!s.p.grounded && s.tick < 20 * 60 * HZ + 2 * HZ) {
      s.step(neutral())
      const delta = s.p.flutter - s.previous.flutter
      expect(delta).toBeGreaterThan(0)
      expect(delta).toBeLessThan(0.09)
    }
    expect(s.p.grounded).toBe(true)
    expect(s.p.airborneBlend).toBeGreaterThan(0.8)
    run(s, 0.6)
    expect(s.p.airborneBlend).toBeLessThan(0.001)
  })
  it('catches air on a synthesized Wind Loom ridge without a jump impulse', () => {
    const world = new World(defaults.wind),
      s = new Simulation(world, world.launch(), 0.79)
    const p = run(s, 4, { drive: 1 })
    expect(p.y - world.height(p.x, p.z)).toBeGreaterThan(15)
    expect(p.spread).toBeGreaterThan(0.68)
    expect(length(s.forces.drive)).toBe(0)
    expect(s.wind).toEqual(world.windAt(s.previous.x, s.previous.y + 0.9, s.previous.z, v3()))
  })
})
