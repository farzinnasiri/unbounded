import { describe, expect, it } from 'vitest'
import { sightlines } from '../scripts/sightlines'
import { synthesize } from '../src/core/atlas'
import { rideInput } from '../src/core/ride'
import { Vector3 } from 'three/webgpu'
import { defaults, preferences } from '../src/core/config'
import { angle, set, unit } from '../src/core/math'
import { Simulation, neutral } from '../src/core/sim'
import { World, type Environment } from '../src/core/world'
import { ChaseCamera } from '../src/render/camera'

describe('chase camera', () => {
  it('keeps the direction of travel in frame when pressing forward on a long flat approach', () => {
    const w = new World(synthesize(3452207199))
    const f = w.recurrence!
    const s = new Simulation(w, w.launch(), 0.5)
    let target: Vector3 | undefined
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++) {
        const g = f.get(i, j).threshold
        if (g?.code === 3456763911) target = new Vector3(g.x, g.y, g.z)
      }
    const c = new ChaseCamera()
    // The camera is blind to the destination. A change to a dive view
    // must not push an attainable opening off either side of the phone.
    for (let i = 0; i < 776; i++) {
      s.step({ ...neutral(0.5), drive: 1, burst: true })
      if (i % 2 !== 1) continue
      c.update(w, s.p, preferences, 1 / 60, 402 / 874)
      if (i < 220) continue
      const screen = target!.clone().project(c.lens)
      expect(Math.abs(screen.x)).toBeLessThan(0.54)
      expect(Math.abs(screen.y)).toBeLessThan(0.53)
    }
  })
  it('finds the start of the longest obstruction between saved images', () => {
    const w = new World(defaults.salt)
    const s = new Simulation(w, w.launch())
    const { report, sample } = sightlines(w, preferences)
    for (let tick = 1; tick <= 20; tick++) {
      s.step(neutral())
      // Inject two short occlusions in the view only. Neither affects
      // the following tick or the traveler's actual path.
      const y = s.p.y
      if (tick === 4 || (tick >= 10 && tick <= 15)) s.p.y -= 5
      sample(s)
      s.p.y = y
    }
    expect(report.samples).toBe(10)
    for (const point of report.joints)
      expect(point).toMatchObject({ blocked: 4, longest: 3, sinceTick: 10 })
  })
  it('holds a chosen orbit while parked, then comes behind the moving rider', () => {
    const w = new World(defaults.salt)
    const s = new Simulation(w, w.launch())
    const c = new ChaseCamera()
    const frame = () => c.update(w, s.p, preferences, 1 / 60, 402 / 874)
    const bearing = () => Math.atan2(s.p.x - c.lens.position.x, c.lens.position.z - s.p.z)
    frame()
    const b = bearing()
    c.look(2.79, 0.37, true)
    frame()
    c.look(0, 0, false)
    for (let i = 0; i < 300; i++) frame()
    expect(angle(bearing() - b)).toBeCloseTo(2.79, 3)
    const input = { ...neutral(), drive: 1 }
    for (let i = 0; i < 176; i++) {
      s.step(input)
      s.step(input)
      frame()
    }
    expect(Math.abs(angle(bearing() - s.p.yaw))).toBeLessThan(0.05)
    c.reset()
    frame()
    expect(Math.abs(angle(bearing() - s.p.yaw))).toBeLessThan(0.02)
  })
  it('looks along the incoming cliff without overriding a held bearing or reduced motion', () => {
    const world: Environment = {
      spec: defaults.wind,
      height: (x) => Math.max(0, 10 * x),
      grip: () => 0.1,
      normal: (x, _z, n) => unit(set(n, x > 0 ? -10 : 0, 1, 0)),
      windAt: (_x, _y, _z, v) => set(v, 0, 0, 0),
    }
    const yaw = Math.atan2(12, -5)
    const p = new Simulation(world, { x: -20, y: 10, z: 0, yaw }).p
    Object.assign(p, { airTime: 3, airborneBlend: 1, spread: 0.86, vx: 12, vz: 5 })
    const follow = new ChaseCamera(),
      manual = new ChaseCamera(),
      quiet = new ChaseCamera()
    const reduced = { ...preferences, reducedMotion: true }
    const bearing = (c: ChaseCamera) => Math.atan2(p.x - c.lens.position.x, c.lens.position.z - p.z)
    let prior = yaw
    for (let i = 0; i <= 104; ++i) {
      p.x = -20 + (12 * i) / 60
      p.z = (5 * i) / 60
      p.clearance = p.y - world.height(p.x, p.z)
      follow.update(world, p, preferences, 1 / 60, 402 / 874)
      manual.update(world, p, preferences, 1 / 60, 402 / 874)
      quiet.update(world, p, reduced, 1 / 60, 402 / 874)
      if (i === 0) manual.look(-0.45, 0.04, true)
      else {
        expect(angle(bearing(manual) - yaw)).toBeCloseTo(-0.45, 4)
        expect(Math.abs(angle(bearing(follow) - prior))).toBeLessThan(0.026)
      }
      expect(angle(bearing(quiet) - yaw)).toBeCloseTo(0, 4)
      prior = bearing(follow)
    }
    expect(angle(prior - yaw)).toBeGreaterThan(0.75)
  })
  it('looks out across the open side while running along either face of a gorge', () => {
    for (const side of [-1, 1]) {
      const world: Environment = {
        spec: defaults.wind,
        height: (x) => Math.max(0, side * x * 5),
        grip: () => 0.1,
        normal: (_x, _z, n) => unit(set(n, -side * 5, 1, 0)),
        windAt: (_x, _y, _z, v) => set(v, 0, 0, 0),
      }
      const p = new Simulation(world, { x: side * 0.8, y: 4, z: 0, yaw: 0 }).p
      Object.assign(p, { airTime: 3, airborneBlend: 1, spread: 0.82, vx: 0, vz: -11 })
      const c = new ChaseCamera()
      for (let i = 0; i < 120; i++) {
        p.z -= 11 / 60
        c.update(world, p, preferences, 1 / 60, 402 / 874)
      }
      const eye = c.lens.position
      const position = new Vector3(p.x, p.y + 1.02, p.z).project(c.lens)
      const sight = c.lens.getWorldDirection(new Vector3())
      expect((p.x - eye.x) * side).toBeGreaterThan(0.21)
      expect(side * position.x).toBeGreaterThan(0.12)
      expect(side * position.x).toBeLessThan(0.36)
      expect(-side * sight.x).toBeGreaterThan(0.01)
      expect(Math.abs(sight.y)).toBeLessThan(0.32)
      expect(eye.y - world.height(eye.x, eye.z)).toBeGreaterThan(0.4)
    }
  })
  it('sees through the first inside turn on the steep shelf in sea 49', () => {
    // Preserve this earlier launch even if the preferred spawning depth changes.
    const w = new World(synthesize(49))
    const c = new ChaseCamera()
    const s = new Simulation(w, { x: -32, y: w.sea - 11.25, z: -452, yaw: 4.50109134628793 }, 0.5)
    let clearance = Infinity
    for (let i = 0; i < 1620; i++) {
      const t = Math.floor(i / 30)
      const input = rideInput(w.spec.family, t)
      input.jump = i % 977 < 49
      input.tune = 0.5 + 0.42 * Math.sin(t * 0.16)
      s.step(input)
      s.step(input)
      const p = s.p
      c.update(w, p, preferences, 1 / 60, 402 / 874)
      const eye = c.lens.position
      for (let k = 1; k <= 37; k++) {
        const f = k / 37
        const base = p.y + 1.02 - 0.185 * p.landing
        const floor = w.height(p.x + f * (eye.x - p.x), p.z + f * (eye.z - p.z))
        clearance = Math.min(clearance, base + f * (eye.y - base) - floor)
      }
    }
    expect(clearance).toBeGreaterThan(0.12)
  })
  it('eases through the downhill reversal when the stick is released', () => {
    for (const grade of [1.6, 3.3]) {
      const world: Environment = {
        spec: { ...defaults.wind, density: 0, wind: 0 },
        height: (_x: number, z: number) => -z * grade,
        grip: () => 0.19,
        normal: (_x, _z, n) => unit(set(n, 0, 1, grade)),
        windAt: (_x, _y, _z, v) => set(v, 0, 0, 0),
      }
      const s = new Simulation(world, { x: 0, y: 0, z: 0, yaw: 0 }, 0.53),
        camera = new ChaseCamera()
      const forward = 8 / Math.hypot(1, grade)
      Object.assign(s.p, { vz: -forward, vy: grade * forward })
      const input = neutral(0.53)
      let turn = 0,
        pitchRate = 0,
        prevYaw = 0,
        prevPitch = 0
      for (let i = 0; i < 480; i++) {
        s.step(input)
        s.step(input)
        camera.update(world, s.p, preferences, 1 / 60, 402 / 874)
        const v = camera.target.clone().sub(camera.lens.position).normalize()
        const yaw = Math.atan2(v.x, -v.z),
          pitch = Math.asin(v.y)
        if (i > 0) {
          turn = Math.max(turn, Math.abs(angle(yaw - prevYaw)) * 60)
          pitchRate = Math.max(pitchRate, Math.abs(pitch - prevPitch) * 60)
        }
        prevPitch = pitch
        prevYaw = yaw
      }
      expect(turn).toBeLessThan(1.43)
      expect(pitchRate).toBeLessThan(1.5)
      expect(s.p.vz).toBeGreaterThan(0)
      expect(Math.abs(angle(prevYaw - Math.atan2(s.p.vx, -s.p.vz)))).toBeLessThan(0.08)
    }
  })
  it('keeps constant scale and a clear sight line descending a steep canyon', () => {
    const world = new World(defaults.wind)
    const chase = new ChaseCamera()
    // Reproduce a near-vertical landing from the two-thumb playtest.
    const point = { x: 508.694175, y: 0, z: 729.689754, yaw: 0.00197 }
    point.y = world.height(point.x, point.z)
    const sim = new Simulation(world, point)
    const { p } = sim
    const center = new Vector3(p.x, p.y + 1.02, p.z)
    const camera = chase.lens
    for (let frame = 0; frame < 360; frame++) {
      p.pitch = -1.2166 * Math.cos(frame * 0.021)
      p.yaw = point.yaw + (frame / 360) * 2 * Math.PI
      chase.update(world, p, preferences, 1 / 60, 402 / 874)
      expect(camera.position.distanceTo(center)).toBeCloseTo(7.57, 4)
      const focus = center.clone().project(camera)
      expect(Math.abs(focus.y)).toBeLessThan(0.49)
      expect(focus.z).toBeLessThan(1)
      for (let i = 1; i <= 25; i++) {
        const eye = center.clone().lerp(camera.position, i / 25)
        expect(eye.y - world.height(eye.x, eye.z)).toBeGreaterThan(0.1)
      }
    }
  })
})
