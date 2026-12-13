import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three/webgpu'
import { defaults, preferences } from '../src/core/config'
import { angle, set, unit } from '../src/core/math'
import { Simulation, neutral } from '../src/core/sim'
import { World, type Environment } from '../src/core/world'
import { ChaseCamera } from '../src/render/camera'

describe('chase camera', () => {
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
