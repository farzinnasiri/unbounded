import { describe, expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three/webgpu'
import { defaults, preferences } from '../src/core/config'
import { rideInput } from '../src/core/ride'
import { Simulation } from '../src/core/sim'
import { World } from '../src/core/world'
import { Landscape } from '../src/render/scene'

describe('portrait view on steep approaches', () => {
  // The salt lip at 58.6 s and the canyon wall at 52.5 s used to rotate
  // the view 44 and 29 degrees in a single frame. The first bank on 421
  // also let the rear foot cross the front foot in screen space.
  for (const [family, seed] of [
    ['salt', 421],
    ['salt', 1957],
    ['wind', 1],
  ] as const) {
    it('holds a clear, stable view across ' + family + ' ' + seed, () => {
      const field = new World({ ...defaults[family], seed })
      const sim = new Simulation(field, field.launch(), family === 'wind' ? 0.79 : 0.38)
      const scene = new Landscape(field)
      const { camera, traveler, pigments } = scene
      const { lens } = camera
      const last = new Quaternion()
      const origin = new Vector3()
      const foot = new Vector3()
      const projected = (side: number) => {
        const { x, y, z } = pigments.soles[side].value
        return foot.set(x, z, y).project(lens).x
      }
      let maxAngle = 0,
        tightest = Infinity,
        available = Infinity,
        bootSpan = Infinity
      for (let frame = 0; frame < 60 * 60; frame++) {
        const input = rideInput(family, Math.floor(frame / 30))
        sim.step(input)
        sim.step(input)
        const p = sim.p
        camera.update(field, p, preferences, 1 / 60, 402 / 874)
        if (frame) maxAngle = Math.max(maxAngle, last.angleTo(lens.quaternion))
        last.copy(lens.quaternion)
        const eye = lens.position
        tightest = Math.min(tightest, eye.y - field.height(eye.x, eye.z))
        if (frame % 3 !== 0) continue
        traveler.update(p, sim.wind, sim.n, sim.tick / 120, lens)
        if (p.grounded && p.airborneBlend < 0.02) {
          bootSpan = Math.min(bootSpan, projected(1) - projected(0))
        }
        // The illustration plane is parallel to the lens. Project just
        // its lateral extremes to bound the hem through every edge change.
        const g = traveler.mesh.geometry
        const positions = g.getAttribute('position'),
          indices = g.getIndex()!
        origin.copy(traveler.mesh.position).applyMatrix4(lens.matrixWorldInverse)
        const halfFrame = -origin.z / lens.projectionMatrix.elements[0]
        for (let i = 0; i < g.drawRange.count; i++) {
          available = Math.min(
            available,
            halfFrame - Math.abs(origin.x + positions.getX(indices.getX(i))),
          )
        }
      }
      scene.dispose()
      expect((maxAngle * 180) / Math.PI).toBeLessThan(3)
      expect(tightest).toBeGreaterThan(0.1)
      expect(available).toBeGreaterThan(0)
      expect(bootSpan).toBeGreaterThan(0)
    })
  }
})
