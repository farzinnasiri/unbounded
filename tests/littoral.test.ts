import { describe, it, expect } from 'vitest'
import { PerspectiveCamera } from 'three/webgpu'
import { World } from '../src/core/world'
import { synthesize } from '../src/core/atlas'
import { Simulation } from '../src/core/sim'
import { PITCH } from '../src/core/stance'
import { defaults } from '../src/core/config'
import { DriftPatch } from '../src/render/littoral'
import { Landscape } from '../src/render/scene'

describe('shore streaming', () => {
  it('allows reeds on warm valley floors while leaving salt and ice sheets open', () => {
    const patch = new DriftPatch()
    for (const spec of [defaults.wind, defaults.salt, synthesize(40), synthesize(47)]) {
      const field = new World(spec)
      field.bed = () => -2
      patch.settle(field, 0, 0)
      if (spec === defaults.wind) {
        expect(patch.count).toBeGreaterThan(5)
        for (let i = 0; i < patch.count; i++) {
          expect(patch.roots[4 * i + 1]).toBe(0)
          expect(patch.flow[4 * i + 2]).toBe(0)
        }
      } else expect(patch.count).toBe(0)
    }
  })
  it('pins repeatable roots to the visible surface and keeps fronds underwater', () => {
    const patch = new DriftPatch()
    const seen = new Set<number>()
    for (const spec of [defaults.salt, defaults.wind, synthesize(5), synthesize(6), synthesize(47)]) {
      const world = new World(spec)
      const start = world.launch()
      const a = Math.floor(start.x / 12)
      const b = Math.floor(start.z / 12)
      for (let j = b - 3; j <= b + 3; j++) {
        for (let i = a - 3; i <= a + 3; i++) {
          patch.settle(world, i, j)
          const count = patch.count
          expect(count).toBeLessThanOrEqual(49)
          const roots = patch.roots.slice(0, count * 4)
          const flow = patch.flow.slice(0, count * 4)
          if (!count) continue
          patch.settle(world, i + 11, j - 33)
          patch.settle(world, i, j)
          expect(patch.count).toBe(count)
          expect(patch.roots.slice(0, count * 4)).toEqual(roots)
          expect(patch.flow.slice(0, count * 4)).toEqual(flow)
          for (let offset = 0; offset < roots.length; offset += 4) {
            const x = roots[offset],
              y = roots[offset + 1],
              z = roots[offset + 2],
              h = roots[offset + 3]
            const style = flow[offset + 2]
            seen.add(style)
            expect(Number.isInteger(x / PITCH) && Number.isInteger(z / PITCH)).toBe(true)
            expect(y).toBe(Math.fround(world.height(x, z)))
            if (style === 2 || style === 3) expect(y + h).toBeLessThan(world.sea)
            else expect(y).toBeGreaterThanOrEqual(world.sea - 0.731)
          }
        }
      }
    }
    expect(seen).toEqual(new Set([0, 1, 2, 3, 4]))
  })
  it('converges to the same packed draw after turns, teleports and tile replacement', () => {
    const w = new World(synthesize(5))
    const { x, y, z } = w.launch()
    const scene = new Landscape(w)
    try {
      const p = new Simulation(w, w.launch()).p
      const lens = new PerspectiveCamera(65, 0.5, 0.08, 1900)
      const shore = scene.littoral
      const buffer = shore.mesh.geometry
      const frame = (dx: number, dz: number, immediate = false) => {
        lens.position.set(x + dx, y + 4, z + dz + 5)
        lens.lookAt(x + dx, y - 4, z + dz - 14)
        lens.updateMatrixWorld()
        shore.update(x + dx, z + dz, p, lens, 'ultra', immediate)
        expect(buffer.instanceCount).toBeLessThanOrEqual(121 * 49)
      }
      const read = () =>
        ['anchor', 'clump'].map((key) =>
          buffer.getAttribute(key).array.slice(0, buffer.instanceCount * 4),
        )
      frame(0, 0, true)
      const initial = read()
      expect(buffer.instanceCount).toBeGreaterThan(0)
      for (let i = 1; i <= 27; i++) frame(0.59 * i, -0.41 * i)
      for (let i = 0; i < 42; i++) frame(15.93, -11.07)
      const shifted = read()
      expect(shifted).not.toEqual(initial)
      frame(-1298, 3891)
      frame(15.93, -11.07)
      expect(read()).toEqual(shifted)
      frame(0, 0)
      expect(read()).toEqual(initial)
    } finally {
      scene.dispose()
    }
  })
})
