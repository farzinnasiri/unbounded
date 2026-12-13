import {
  Box3,
  BufferAttribute,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  type Material,
  Matrix4,
  Mesh,
  type PerspectiveCamera,
  type WebGPURenderer,
} from 'three/webgpu'
import { CAPACITY, CELLS, HALO, SIDE, STRIDE, HeightAtlas } from './elevation'
export { CELLS, SIDE } from './elevation'
import type { World } from '../core/world'

// Eight tiles across. Every ring is snapped by TWO tiles so its boundary
// aligns exactly to full cells of the next ring, even west/south of zero.
import { PITCH } from '../core/stance'
export const BASE = PITCH
export const levelsFor = (meters: number) =>
  Math.max(1, Math.ceil(Math.log2(meters / (3 * CELLS * BASE))) + 1)
export interface Tile {
  level: number
  x: number
  z: number
  border: number
  key: string
}

export function layout(x: number, z: number, levels: number): Tile[] {
  const result: Tile[] = []
  let hx = 0,
    hz = 0
  for (let level = 0; level < levels; level++) {
    const width = BASE * CELLS * 2 ** level
    const sx = 2 * Math.round(x / (2 * width)) - 4,
      sz = 2 * Math.round(z / (2 * width)) - 4
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        const tx = sx + i,
          tz = sz + j
        if (level && tx >= hx && tz >= hz && tx < hx + 4 && tz < hz + 4) continue
        const border = (i === 0 ? 1 : i === 7 ? 2 : 0) | (j === 0 ? 4 : j === 7 ? 8 : 0)
        result.push({ level, x: tx, z: tz, border, key: level + '/' + tx + '/' + tz })
      }
    hx = sx / 2
    hz = sz / 2
  }
  return result
}

// Collapse odd perimeter vertices onto an even neighbor, without skirts
// or T-junctions. Inside the transition the child triangles converge on
// precisely the parent's diagonal, including its material attributes.
export function indices(border: number) {
  function index(x: number, z: number) {
    if (((x === 0 && border & 1) || (x === CELLS && border & 2)) && z % 2) z--
    if (((z === 0 && border & 4) || (z === CELLS && border & 8)) && x % 2) x--
    return x + SIDE * z
  }
  const arr = new Uint16Array(CELLS * CELLS * 6)
  let k = 0
  for (let z = 0; z < CELLS; z++)
    for (let x = 0; x < CELLS; x++) {
      const a = index(x, z),
        b = index(x + 1, z),
        c = index(x, z + 1),
        d = index(x + 1, z + 1)
      arr[k++] = a
      arr[k++] = c
      arr[k++] = b
      arr[k++] = b
      arr[k++] = c
      arr[k++] = d
    }
  return arr
}

export function sampleTile(
  world: World,
  t: Tile,
  pos: Float32Array,
  field: Float32Array,
  parent: Float32Array,
  scratch: Float64Array,
) {
  const step = BASE * 2 ** t.level
  const x = t.x * CELLS * step,
    z = t.z * CELLS * step
  const h = (i: number) => Math.max(0, scratch[i])
  for (let j = 0, k = 0; j < HALO; j++)
    for (let i = 0; i < HALO; i++) {
      scratch[k++] = world.bed(x + (i - 2) * step, z + (j - 2) * step)
    }
  let lo = Infinity,
    hi = -Infinity
  for (let v = 0, k = 0; v < SIDE; v++)
    for (let u = 0; u < SIDE; u++, k++) {
      const index = u + 2 + (v + 2) * HALO
      const y = h(index)
      pos[k * 3] = x + u * step
      pos[k * 3 + 1] = y
      pos[k * 3 + 2] = z + v * step
      field[k * 4] = (h(index - 1) - h(index + 1)) / (2 * step)
      field[k * 4 + 1] = (h(index - HALO) - h(index + HALO)) / (2 * step)
      field[k * 4 + 2] = scratch[index]
      field[k * 4 + 3] = step
      // Interpolate on the edge bisecting this vertex in the parent mesh.
      const delta = (u & 1) - (v & 1) * HALO
      const a = index - delta,
        b = index + delta
      parent[k * 4] = 0.5 * (h(a) + h(b))
      parent[k * 4 + 1] = 0.5 * (scratch[a] + scratch[b])
      parent[k * 4 + 2] = (h(a - 2) + h(b - 2) - h(a + 2) - h(b + 2)) / (8 * step)
      parent[k * 4 + 3] =
        (h(a - 2 * HALO) + h(b - 2 * HALO) - h(a + 2 * HALO) - h(b + 2 * HALO)) / (8 * step)
      lo = Math.min(lo, y, parent[k * 4])
      hi = Math.max(hi, y, parent[k * 4])
    }
  return { lo, hi }
}

// A tile address is the origin in metres, grid spacing, and the first
// element of the corresponding block in the GPU elevation buffer.
type Patch = { slot: number; x: number; z: number; step: number; border: number }
const borders = [0, 1, 2, 4, 5, 6, 8, 9, 10]
class Batch {
  readonly geometry = new InstancedBufferGeometry()
  readonly tiles = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4)
  readonly mesh: Mesh
  count = 0
  constructor(border: number, material: Material) {
    const positions = new Float32Array(SIDE * SIDE * 3)
    let k = 0
    for (let z = 0; z < SIDE; z++)
      for (let x = 0; x < SIDE; x++) {
        positions[k++] = x
        positions[k++] = x + 2 + (z + 2) * HALO
        positions[k++] = z
      }
    this.geometry.setAttribute('position', new BufferAttribute(positions, 3))
    this.geometry.setAttribute('tileOrigin', this.tiles)
    this.geometry.setIndex(new BufferAttribute(indices(border), 1))
    this.mesh = new Mesh(this.geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
  }
  push(p: Patch) {
    const k = this.count++ * 4,
      a = this.tiles.array
    a[k] = p.x
    a[k + 1] = p.z
    a[k + 2] = p.step
    a[k + 3] = p.slot * STRIDE
  }
  end() {
    this.geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
    if (this.count) this.tiles.needsUpdate = true
    this.count = 0
  }
}
export class Terrain {
  readonly root = new Group()
  private readonly lookup = new Map<string, Patch>()
  private readonly pool: Patch[] = []
  private readonly batches: Batch[] = []
  private readonly frustum = new Frustum()
  private readonly view = new Matrix4()
  private readonly bounds = new Box3()
  private lastX = Infinity
  private lastZ = Infinity
  private levels = 0
  private material: Material
  lastGenerated = 0
  get count() {
    return this.lookup.size
  }
  get allocated() {
    return this.lookup.size + this.pool.length
  }
  constructor(
    readonly world: World,
    material: Material,
    readonly atlas = new HeightAtlas(world),
  ) {
    this.material = material
    for (const mask of borders) {
      const b = (this.batches[mask] = new Batch(mask, material))
      this.root.add(b.mesh)
    }
  }
  setMaterial(m: Material) {
    if (m === this.material) return
    this.material = m
    for (const mask of borders) this.batches[mask].mesh.material = m
  }
  update(x: number, z: number, distance: number) {
    const sx = Math.floor(x / (BASE * CELLS)),
      sz = Math.floor(z / (BASE * CELLS))
    const levels = levelsFor(distance)
    this.lastGenerated = 0
    if (sx === this.lastX && sz === this.lastZ && this.levels === levels) return
    this.lastX = sx
    this.lastZ = sz
    this.levels = levels
    this.atlas.reset()
    const target = layout(x, z, levels)
    if (target.length > CAPACITY) throw Error('Draw distance exceeds terrain storage')
    const keys = new Set(target.map((t) => t.key))
    for (const [key, p] of this.lookup) {
      if (keys.has(key)) continue
      this.lookup.delete(key)
      this.pool.push(p)
    }
    for (const tile of target) {
      let p = this.lookup.get(tile.key)
      if (!p) {
        p = this.pool.pop() ?? { slot: this.allocated, x: 0, z: 0, step: 0, border: 0 }
        p.step = BASE * 2 ** tile.level
        p.x = tile.x * CELLS * p.step
        p.z = tile.z * CELLS * p.step
        this.lookup.set(tile.key, p)
        this.atlas.fill(p.x, p.z, p.step, p.slot)
        this.lastGenerated++
      }
      p.border = tile.border
    }
  }
  cull(camera: PerspectiveCamera) {
    const box = this.bounds
    this.frustum.setFromProjectionMatrix(
      this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
    )
    // Include the mirrored frustum as well. A conservative vertical bound
    // avoids a GPU readback in the frame loop and never clips a new peak.
    const high = this.world.heightScale * 3.4 + 1
    const low = this.world.spec.family === 'salt' ? -high : 0
    for (const p of this.lookup.values()) {
      const w = p.step * CELLS
      box.min.set(p.x, low, p.z)
      box.max.set(p.x + w, high, p.z + w)
      if (this.frustum.intersectsBox(box)) this.batches[p.border].push(p)
    }
    for (const mask of borders) this.batches[mask].end()
  }
  async compare(renderer: WebGPURenderer, spacing = 5) {
    const heights = await this.atlas.read(renderer)
    let count = 0,
      max = 0,
      error = 0,
      near = 0,
      wet = 0
    for (const p of this.lookup.values()) {
      for (let j = 0; j < SIDE; j += spacing)
        for (let i = 0; i < SIDE; i += spacing) {
          const index = p.slot * STRIDE + i + 2 + (j + 2) * HALO
          const computed = heights[index]
          const target = this.world.bed(p.x + i * p.step, p.z + j * p.step)
          const gap = Math.abs(computed - target)
          if (computed <= 0) wet++
          if (p.step === BASE) near = Math.max(near, gap)
          max = Math.max(max, gap)
          error += gap
          count++
        }
    }
    return { count, wet, near, max, mean: error / count }
  }
  dispose() {
    for (const mask of borders) this.batches[mask].geometry.dispose()
    this.atlas.dispose()
    this.root.clear()
    this.pool.length = 0
    this.lookup.clear()
  }
}
