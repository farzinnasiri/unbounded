import { describe, it, expect } from 'vitest'
import { PerspectiveCamera } from 'three/webgpu'
import { World } from '../src/core/world'
import { synthesize } from '../src/core/atlas'
import { Simulation } from '../src/core/sim'
import { PITCH } from '../src/core/stance'
import { debugFlags, preferences, defaults } from '../src/core/config'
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
  it('shows the leading edge of a channel at depth, consistently through seeks', () => {
    const w = new World(synthesize(5))
    const site = w.launch()
    const sim = new Simulation(w, site, 0.5)
    const land = new Landscape(w)
    const sample = (t: number, reducedMotion = false) => {
      land.prepare(sim.p, sim, t, { ...preferences, reducedMotion }, debugFlags, 402 / 874, -1)
      const g = land.passage.flecks.mesh.geometry
      const style = g.getAttribute('style'),
        particle = g.getAttribute('particle')
      const markers = []
      expect(g.instanceCount).toBeLessThanOrEqual(particle.count)
      for (let j = 0; j < g.instanceCount; j++) {
        if (style.getX(j) > -12) continue
        expect(particle.getY(j)).toBeLessThan(w.sea - 0.4)
        markers.push([particle.getX(j), particle.getY(j), particle.getZ(j), style.getX(j)])
      }
      return markers
    }
    const before = sample(1)
    expect(before.length).toBeGreaterThan(8)
    expect(sample(1.7)).not.toEqual(before)
    expect(sample(1, true)).toHaveLength(0)
    sim.place({ ...site, x: site.x + 420, y: w.sea + 9 })
    expect(sample(2)).toHaveLength(0)
    sim.place(site)
    expect(sample(1)).toEqual(before)
    land.dispose()
  })
  it('advects nearby seed heads from the meadow, bounded and repeatable on a seek', () => {
    const world = new World(defaults.wind),
      x = -1773,
      z = 1170,
      y = world.height(x, z)
    const p = { x, y, z, yaw: 0 }
    const s = new Simulation(world, p)
    const land = new Landscape(world)
    const draw = (time: number, reducedMotion = false) => {
      land.prepare(s.p, s, time, { ...preferences, reducedMotion }, debugFlags, 402 / 874, -1)
      const g = land.passage.flecks.mesh.geometry
      const style = g.getAttribute('style'),
        pos = g.getAttribute('particle')
      expect(g.instanceCount).toBeLessThanOrEqual(pos.count)
      const seeds = []
      for (let i = 0; i < g.instanceCount; i++)
        if (style.getX(i) < -7.5) seeds.push([pos.getX(i), pos.getY(i), pos.getZ(i)])
      return seeds
    }
    const a = draw(1)
    expect(a.length).toBeGreaterThan(9)
    expect(draw(1.7)).not.toEqual(a)
    expect(draw(1, true)).toHaveLength(0)
    s.place({ ...p, x: x + 2400 })
    draw(10)
    s.place(p)
    expect(draw(1)).toEqual(a)
    land.dispose()
  })
  it('pins repeatable roots to the visible surface and keeps fronds underwater', () => {
    const patch = new DriftPatch()
    const seen = new Set<number>()
    for (const spec of [defaults.salt, defaults.wind, synthesize(5), synthesize(6), synthesize(47)]) {
      const world = new World(spec)
      // Caldera launches can be a hundred metres above the basin.
      // Inspect a patch spanning the edge of a hot channel.
      const start = spec.atlas === 6 ? { x: -470, z: -380 } : world.launch()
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
            if (style === 2 || style === 3 || style === 5) expect(y + h).toBeLessThan(world.sea)
            else expect(y).toBeGreaterThanOrEqual(world.sea - 0.731)
          }
        }
      }
    }
    expect(seen).toEqual(new Set([0, 1, 2, 3, 4, 5]))
  })
  it('settles the visible shore immediately and can fill the rest behind the lens', () => {
    const w = new World(synthesize(5))
    const { x, y, z } = w.launch()
    const scene = new Landscape(w)
    try {
      const p = new Simulation(w, w.launch()).p
      const lens = new PerspectiveCamera(65, 0.46, 0.08, 1900)
      lens.position.set(x, y + 3, z + 5)
      lens.lookAt(x, y - 3, z - 11)
      lens.updateMatrixWorld()
      const a = scene.littoral
      const visible = (immediate: boolean) => {
        a.update(x, z, p, lens, 'ultra', immediate)
        const g = a.mesh.geometry
        return g.getAttribute('anchor').array.slice(0, g.instanceCount * 4)
      }
      const first = visible(false)
      expect(first.length).toBeGreaterThan(0)
      expect(visible(true)).toEqual(first)
    } finally {
      scene.dispose()
    }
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

it('weaves a bounded number of ribbons per frame and resolves the same curves on a seek', () => {
  const w = new World(defaults.wind),
    at = w.launch()
  const scene = new Landscape(w)
  const original = w.windAt.bind(w)
  let calls = 0
  w.windAt = (x, y, z, v) => {
    calls++
    return original(x, y, z, v)
  }
  try {
    const air = scene.air!
    const cam = new PerspectiveCamera(67, 0.46, 0.08, 1900)
    cam.position.set(at.x, at.y + 4, at.z + 5)
    cam.lookAt(at.x + 29 * Math.sin(at.yaw), at.y - 6, at.z - 29 * Math.cos(at.yaw))
    cam.updateMatrixWorld()
    const g = air.root.geometry
    const visible = () => g.getAttribute('stream').array.slice(0, g.instanceCount * 4)
    for (let i = 0; i < 320; i++) {
      calls = 0
      air.update(at.x, at.z, cam, false, i / 60)
      expect(calls).toBeLessThanOrEqual((i === 0 ? 12 : 1) * 42)
      if (!i) expect(calls).toBeGreaterThan(0)
    }
    const gradual = visible()
    expect(gradual.length).toBeGreaterThan(0)
    air.update(at.x, at.z, cam, true)
    expect(visible()).toEqual(gradual)
    air.update(at.x + 771, at.z - 819, cam, true)
    air.update(at.x, at.z, cam, true)
    expect(visible()).toEqual(gradual)
    const start = g.getAttribute('born').array.slice(0, g.instanceCount)
    for (const t of start) expect(t).toBeLessThan(-0.3)
  } finally {
    scene.dispose()
  }
})
