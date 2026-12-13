import { describe, it, expect } from 'vitest'
import {
  MeshBasicNodeMaterial,
  Mesh,
  PerspectiveCamera,
  type InstancedBufferGeometry,
} from 'three/webgpu'
import { STRIDE, CAPACITY } from '../src/render/elevation'
import { defaults, signature } from '../src/core/config'
import { random, v3, length } from '../src/core/math'
import { faultBlock } from '../src/core/province'
import { World } from '../src/core/world'
import { Simulation, HZ } from '../src/core/sim'
import { makeRider } from '../scripts/roam'
import {
  BASE,
  CELLS,
  SIDE,
  layout,
  indices,
  Terrain,
  sampleTile,
  levelsFor,
  type Tile,
} from '../src/render/terrain'

describe('world fields', () => {
  it('turns approaching wind up a cliff even when the immediate ground is level', () => {
    const field = (side: number, wind = defaults.wind.wind) => {
      const w = new World({ ...defaults.wind, convection: 0, undercut: 0, bearing: 0, wind })
      w.height = (_x, z) => (z * side < -37 ? 132 : 0)
      return (y: number) => w.windAt(0, y, 0, v3())
    }
    const plain = field(0),
      approaching = field(1),
      behind = field(-1)
    expect(approaching(28).y).toBeGreaterThan(plain(28).y + 5)
    expect(Math.abs(approaching(28).z)).toBeLessThan(Math.abs(plain(28).z) * 0.66)
    expect(behind(28).y).toBeLessThan(plain(28).y)
    expect(approaching(150)).toEqual(plain(150))
    expect(field(1, 0)(28)).toEqual(v3())
  })

  it('concentrates warm rising air in a hollow until the current clears the lower rim', () => {
    const bowl = (closed: boolean, sun = true) => {
      const w = new World({ ...defaults.wind, convection: sun ? 14.5 : 0, undercut: 0, bearing: 0 })
      w.height = (_x, z) => (z < -37 || (closed && z > 44) ? 72 : 0)
      return (y: number) => w.windAt(0, y, 0, v3())
    }
    const a = bowl(true),
      b = bowl(false)
    expect(a(48).y).toBeGreaterThan(b(48).y + 4)
    expect(Math.abs(a(48).z)).toBeLessThan(Math.abs(b(48).z))
    expect(a(128)).toEqual(b(128))
    expect(bowl(true, false)(48).y).toBeLessThan(bowl(false, false)(48).y + 0.01)
  })

  it('reaches new ground on a sustained Wind Loom ride instead of orbiting the first canyon', () => {
    const w = new World(defaults.wind),
      start = w.launch()
    const sim = new Simulation(w, start, 0.79)
    const next = makeRider(w.spec),
      cells = new Set<string>()
    let radius = 0
    for (let i = 0; i < 4 * 60 * HZ; i++) {
      sim.step(next(sim))
      if (sim.tick % HZ) continue
      const { x, z } = sim.p
      cells.add(Math.floor(x / 170) + ',' + Math.floor(z / 170))
      radius = Math.max(radius, Math.hypot(x - start.x, z - start.z))
    }
    expect(cells.size).toBeGreaterThan(18)
    expect(radius).toBeGreaterThan(1300)
    expect(sim.recoveries).toBe(0)
  })
  it('reconstructs the same elevations, normals, wetness, wind and spawn independent of sample order', () => {
    for (const family of ['salt', 'wind'] as const) {
      const a = new World(defaults[family]),
        b = new World(signature(JSON.parse(JSON.stringify(a.spec))))
      const rng = random(80391)
      const points = Array.from({ length: 110 }, () => [rng() * 7000 - 3500, rng() * 7000 - 3500])
      const inspect = (w: World, [x, z]: number[]) => {
        const n = w.normal(x, z, v3()),
          h = w.height(x, z)
        return [w.bed(x, z), h, n, w.grip(x, z, n), w.windAt(x, h + 11, z, v3())]
      }
      const first = points.map((p) => inspect(a, p))
      expect(
        points
          .reverse()
          .map((p) => inspect(b, p))
          .reverse(),
      ).toEqual(first)
      expect(a.launch()).toEqual(b.launch())
      expect(a.launch().y).toBeCloseTo(a.height(a.launch().x, a.launch().z), 6)
      const alt = new World({ ...a.spec, seed: a.spec.seed + 1 })
      expect(points.some(([x, z]) => Math.abs(a.height(x, z) - alt.height(x, z)) > 10)).toBe(true)
    }
  })
  it('keeps gravity, erosion, prevailing wind, heat and material grip coupled to their fields', () => {
    const w = new World(defaults.wind),
      spot = w.launch()
    const h = (input: Partial<typeof w.spec>) => new World({ ...w.spec, ...input }).height(spot.x, spot.z)
    expect(h({ gravity: 14 })).toBeLessThan(spot.y)
    expect(h({ erosion: 0.95 })).not.toBeCloseTo(spot.y, 2)
    // Compare a region. A single launch point can sit on a flat cap
    // under both wind bearings even when the valleys move by metres.
    const rotated = new World({ ...w.spec, bearing: 31 })
    let change = 0
    for (let i = -10; i <= 10; i++) {
      const x = spot.x + i * 18,
        z = spot.z + i * 11
      change += Math.abs(w.height(x, z) - rotated.height(x, z))
    }
    expect(change / 21).toBeGreaterThan(1)
    const night = new World({ ...w.spec, hour: 0 })
    let up = 0,
      down = 0
    for (let i = -12; i <= 12; i++)
      for (let j = -12; j <= 12; j++) {
        const drift = w.thermal(i * 25, j * 25, 22)
        up = Math.max(up, drift)
        down = Math.min(down, drift)
        expect(Math.abs(night.thermal(i * 25, j * 25, 22))).toBeLessThanOrEqual(Math.abs(drift))
      }
    expect(up).toBeGreaterThan(6)
    expect(down).toBeLessThan(-1)
    const salt = new World(defaults.salt)
    let min = Infinity,
      max = 0
    for (let i = 0; i < 200; i++) {
      const n = salt.normal(i * 8, -37, v3())
      expect(length(n)).toBeCloseTo(1, 7)
      const grip = salt.grip(i * 8, -37, n)
      min = Math.min(min, grip)
      max = Math.max(max, grip)
    }
    expect(max).toBeGreaterThan(2 * min)
  })
  it('carries lift above the thermals only where relief and cross-ridge wind can sustain a wave', () => {
    const extrema = (changes: Partial<typeof defaults.wind>) => {
      const world = new World({ ...defaults.wind, convection: 0, ...changes })
      const wind = v3()
      let up = -Infinity,
        down = Infinity
      for (let i = -20; i < 21; i++) {
        const { y } = world.windAt(i * 31, 680, -i * 25, wind)
        up = Math.max(y, up)
        down = Math.min(y, down)
      }
      return { up, down }
    }
    const waves = extrema({})
    expect(waves.up).toBeGreaterThan(5)
    expect(waves.down).toBeLessThan(-5)
    expect(extrema({ wind: 0 })).toEqual({ up: 0, down: 0 })
    expect(extrema({ relief: 0 }).up).toBeLessThan(1)
  })
  it('has a continuous wind field at thermal grid boundaries and includes still air', () => {
    const w = new World(defaults.wind)
    const still = new World({ ...w.spec, wind: 0, convection: 0 })
    for (let i = -5; i <= 5; i++) {
      const x = i * 0.56 * w.spec.wavelength + 38 * 0.022 * w.spec.wind * w.air.x
      const u = w.windAt(x - 0.00001, 38, 53, v3()),
        v = w.windAt(x + 0.00001, 38, 53, v3())
      expect(Math.hypot(u.x - v.x, u.y - v.y, u.z - v.z)).toBeLessThan(0.001)
      expect(still.windAt(x, 35, 18, v3())).toEqual(v3())
    }
  })
  it('raises resistant blocks continuously without moving old summits or the submerged bed', () => {
    const field = (faulting: number) => new World({ ...defaults.wind, faulting })
    const still = field(0),
      part = field(0.5),
      high = field(1)
    const ridge = (w: World) => w.bed(1161, 864)
    expect(ridge(high) - ridge(still)).toBeGreaterThan(100)
    expect(ridge(part)).toBeCloseTo((ridge(high) + ridge(still)) / 2, 6)
    expect(high.bed(0, 0)).toEqual(still.bed(0, 0))
    let buried = 0
    for (let x = -2000; x <= 2000; x += 53) {
      const base = still.bed(x, -x / 2)
      const raised = high.bed(x, -x / 2)
      expect(raised).toBeGreaterThanOrEqual(base)
      if (base < 0) {
        expect(raised).toBe(base)
        buried++
      }
    }
    expect(buried).toBeGreaterThan(0)
  })

  it('buries both edges of every fault domain before its hash changes', () => {
    const sample = (x: number, z: number) => {
      const d = 0.566 ** 2 + 0.237 ** 2
      return faultBlock(
        (0.566 * x - 0.237 * z) / d,
        (0.237 * x + 0.566 * z) / d,
        192,
        1,
        1,
        0.2,
        0.6,
        0.05,
        0.29,
        0,
      )
    }
    for (let i = -10; i <= 10; ++i) {
      for (const side of [-0.001, 0, 0.001]) {
        expect(sample(i + side, i - 0.42)).toBe(0.29)
        expect(sample(i + 0.57, i + side)).toBe(0.29)
      }
    }
  })

  it('keeps dissolved mineral shelves continuous across the wind-aligned grid', () => {
    const w = new World(defaults.salt)
    const f = w.air
    // Probe both axes near each seam of the unwarped field. Wind
    // shear and local fluting displace the actual fracture slightly.
    for (let i = -9; i < 10; i++)
      for (let j = -9; j < 10; j++) {
        const delta = 0.0001
        const x = ((i * f.x - j * f.z) * w.spec.wavelength) / 2.43
        const z = ((i * f.z + j * f.x) * w.spec.wavelength) / 2.43
        expect(Math.abs(w.bed(x + delta, z) - w.bed(x - delta, z))).toBeLessThan(0.009)
        expect(Math.abs(w.bed(x, z + delta) - w.bed(x, z - delta))).toBeLessThan(0.009)
      }
  })
  it('links sediment and atmospheric tint to physical laws for either world family', () => {
    const s = {
      ...defaults.wind,
      precipitation: 1,
      erosion: 0.87,
      hardness: 0.14,
      salinity: 0.73,
      temperature: -17,
      density: 0.59,
    }
    const { optics } = new World(s)
    const hard = new World({ ...s, hardness: 0.98 }).optics
    expect(optics.silt).toBeGreaterThan(hard.silt)
    expect(hard.minerals).toBeGreaterThan(optics.minerals)
    expect(optics.frost).toBeGreaterThan(0.9)
    expect(new World({ ...s, temperature: 32, precipitation: 0.04 }).optics.dust).toBeGreaterThan(0.9)
    expect(new World({ ...s, family: 'salt', seed: 543 }).optics).toEqual(optics)
    for (const s of Object.values(defaults)) {
      expect(new World(s).optics).toMatchObject({ frost: 0, dust: 0 })
    }
  })
  it('rejects invalid signatures without trusting extra fields', () => {
    for (const bad of [
      { seed: 1.55 },
      { seed: -1 },
      { seed: 2 ** 32 },
      { lift: NaN },
      { drag: undefined },
      { version: 7 },
      { recursion: -1 },
      { roundness: 1.01 },
      { viscosity: 0 },
      { specificGravity: -1 },
      { freezeAt: 66 },
      { undercut: 1.01 },
      { uplift: 1.55 },
      { family: 'moon' },
      { gravity: 0 },
      { hour: 25 },
    ]) {
      expect(() => signature({ ...defaults.wind, ...bad })).toThrow()
    }
    expect(signature({ ...defaults.salt, debug: true })).toEqual(defaults.salt)
    expect(signature({ ...defaults.wind, seed: 0 }).seed).toBe(0)
  })
})

const w = new World(defaults.wind)
function sample(t: Tile) {
  const pos = new Float32Array(SIDE * SIDE * 3),
    field = new Float32Array(SIDE * SIDE * 4),
    parent = new Float32Array(SIDE * SIDE * 4)
  sampleTile(w, t, pos, field, parent, new Float64Array((SIDE + 4) ** 2))
  return { pos, field, parent }
}
describe('terrain lattice', () => {
  it('renders samples from collision, with identical data across neighboring tiles', () => {
    const t = { x: -3, z: 2, level: 0, key: '', border: 0 }
    const a = sample(t),
      b = sample({ ...t, x: -2 })
    for (let j = 0; j < SIDE * SIDE; j++) {
      const x = a.pos[j * 3],
        z = a.pos[j * 3 + 2]
      expect(a.pos[j * 3 + 1]).toBe(Math.fround(w.height(x, z)))
      expect(a.field[j * 4 + 2]).toBe(Math.fround(w.bed(x, z)))
    }
    for (let j = 0; j < SIDE; j++) {
      const end = j * SIDE + CELLS,
        start = j * SIDE
      expect(a.pos.slice(end * 3, end * 3 + 3)).toEqual(b.pos.slice(start * 3, start * 3 + 3))
      expect(a.field.slice(end * 4, end * 4 + 4)).toEqual(b.field.slice(start * 4, start * 4 + 4))
    }
  })
  it('maps every morphed vertex to the matching coarse triangle including diagonal midpoints', () => {
    const t = { x: -2, z: 0, level: 0, key: '', border: 1 }
    const a = sample(t),
      b = sample({ ...t, x: -1, level: 1 })
    for (let j = 0; j < SIDE; j++)
      for (let i = 0; i < SIDE; i++) {
        const v = i + j * SIDE
        const m = Math.floor(i / 2) + Math.ceil(j / 2) * SIDE,
          n = Math.ceil(i / 2) + Math.floor(j / 2) * SIDE
        expect(a.parent[v * 4]).toBeCloseTo((b.pos[m * 3 + 1] + b.pos[n * 3 + 1]) / 2, 4)
        expect(a.parent[v * 4 + 2]).toBeCloseTo((b.field[m * 4] + b.field[n * 4]) / 2, 4)
        expect(a.parent[v * 4 + 3]).toBeCloseTo((b.field[m * 4 + 1] + b.field[n * 4 + 1]) / 2, 4)
      }
  })
  it('has no holes, flipped winding or odd-index vertices on a stitched boundary', () => {
    for (let border = 0; border < 16; border++) {
      const a = indices(border)
      let total = 0,
        bad = 0
      for (let j = 0; j < a.length; j += 3) {
        const x = a[j] % SIDE,
          z = Math.floor(a[j] / SIDE)
        const twiceArea =
          (Math.floor(a[j + 1] / SIDE) - z) * ((a[j + 2] % SIDE) - x) -
          ((a[j + 1] % SIDE) - x) * (Math.floor(a[j + 2] / SIDE) - z)
        if (twiceArea < 0) bad++
        total += twiceArea
      }
      for (const index of a) {
        const x = index % SIDE,
          z = Math.floor(index / SIDE)
        if (((x === 0 && border & 1) || (x === CELLS && border & 2)) && z % 2) bad++
        if (((z === 0 && border & 4) || (z === CELLS && border & 8)) && x % 2) bad++
      }
      expect(bad).toBe(0)
      expect(total).toBe(CELLS * CELLS * 2)
    }
  })
  it('covers the same outer footprint with non-overlapping nested rings on either side of zero', () => {
    const rng = random(12)
    for (let i = 0; i < 18; i++) {
      const tiles = layout((rng() - 0.5) * 800, (rng() - 0.5) * 800, 4)
      const slots = new Set<string>()
      for (const t of tiles) {
        const w = 2 ** t.level
        for (let z = 0; z < w; z++)
          for (let x = 0; x < w; x++) {
            const key = t.x * w + x + '/' + (t.z * w + z)
            if (slots.has(key)) throw Error('Overlapping rings')
            slots.add(key)
          }
      }
      expect(slots.size).toBe(64 * 64)
    }
  })
  it('draws all nine border layouts in one batch with distinct aligned storage addresses', () => {
    const m = new MeshBasicNodeMaterial()
    const terrain = new Terrain(w, m)
    const c = new PerspectiveCamera(92, 1, 0.1, 10000)
    c.position.set(0, 5000, 0)
    c.rotation.x = -Math.PI * 0.5
    c.updateMatrixWorld()
    const layoutSize = 440
    const entries = layout(-7.3, 1, levelsFor(layoutSize))
    terrain.update(-7.3, 1, layoutSize)
    terrain.cull(c)
    expect(terrain.root.children).toHaveLength(1)
    const g = (terrain.root.children[0] as Mesh<InstancedBufferGeometry>).geometry
    const tiles = g.getAttribute('tileOrigin')
    expect(g.instanceCount).toBe(entries.length)
    const slots = new Set<number>()
    for (let i = 0; i < entries.length; i++) {
      const packed = tiles.getW(i)
      expect(packed & 15).toBe(entries[i].border)
      const address = packed & ~15
      expect(address % STRIDE).toBe(0)
      expect(address).toBeLessThan(STRIDE * CAPACITY)
      slots.add(address)
    }
    expect(slots.size).toBe(entries.length)
    const v = g.getAttribute('position')
    const flat = g.getIndex()!
    for (const edges of new Set(entries.map((t) => t.border))) {
      const mapped = new Uint16Array(flat.count)
      for (let i = 0; i < flat.count; i++) {
        const id = flat.getX(i)
        const fold = v.getY(id) & edges
        const x = v.getX(id) - Number(!!(fold & 12))
        const z = v.getZ(id) - Number(!!(fold & 3))
        mapped[i] = z * SIDE + x
      }
      expect(mapped).toEqual(indices(edges))
    }
    terrain.dispose()
    m.dispose()
  })
  it('reuses a bounded pool through crossings, revisits, warps and changes in draw distance', () => {
    const material = new MeshBasicNodeMaterial()
    const pool = new Terrain(w, material)
    const expected = 64 + (levelsFor(1250) - 1) * 48
    for (const x of [0, 0.1, BASE * CELLS - 0.001, BASE * CELLS, 200, -50, -260, 30000, -9000, 0]) {
      pool.update(x, 52, 1250)
      expect(pool.allocated).toBe(expected)
      expect(pool.count).toBe(expected)
      pool.update(x, 52, 1250)
      expect(pool.lastGenerated).toBe(0)
    }
    pool.update(0, 52, 440)
    expect(pool.count).toBeLessThan(expected)
    pool.update(-6, 13, 1250)
    expect(pool.allocated).toBe(expected)
    pool.dispose()
    material.dispose()
    expect(pool.allocated).toBe(0)
  })
})
