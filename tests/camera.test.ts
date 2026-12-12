import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three/webgpu'
import { defaults, preferences } from '../src/core/config'
import { Simulation } from '../src/core/sim'
import { World } from '../src/core/world'
import { ChaseCamera } from '../src/render/camera'

describe('chase camera', () => {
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
      expect(camera.position.distanceTo(center)).toBeCloseTo(6.14, 4)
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
