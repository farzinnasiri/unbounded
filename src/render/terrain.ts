import { BufferAttribute, BufferGeometry, Group, type Material, Mesh, Sphere } from 'three/webgpu'
import type { World } from '../core/world'

// Eight tiles across. Every ring is snapped by TWO tiles so its boundary
// aligns exactly to full cells of the next ring, even west/south of zero.
export const CELLS = 24
export const SIDE = CELLS + 1
export const BASE = 0.625
const HALO = SIDE + 4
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

class Patch {
  readonly geometry = new BufferGeometry()
  readonly pos = new Float32Array(SIDE * SIDE * 3)
  readonly field = new Float32Array(SIDE * SIDE * 4)
  readonly parent = new Float32Array(SIDE * SIDE * 4)
  readonly mesh: Mesh
  constructor(material: Material) {
    // The WebGPU backend submits DynamicDrawUsage buffers on every draw,
    // including the reflection. Only upload these when a patch changes.
    this.geometry.setAttribute('position', new BufferAttribute(this.pos, 3))
    this.geometry.setAttribute('field', new BufferAttribute(this.field, 4))
    this.geometry.setAttribute('coarse', new BufferAttribute(this.parent, 4))
    this.geometry.boundingSphere = new Sphere()
    this.mesh = new Mesh(this.geometry, material)
    this.mesh.visible = false
  }
  fill(world: World, t: Tile, scratch: Float64Array) {
    const bounds = sampleTile(world, t, this.pos, this.field, this.parent, scratch)
    for (const a of Object.values(this.geometry.attributes)) a.needsUpdate = true
    const w = CELLS * BASE * 2 ** t.level
    const sphere = this.geometry.boundingSphere!
    sphere.center.set((t.x + 0.5) * w, (bounds.hi + bounds.lo) * 0.5, (t.z + 0.5) * w)
    sphere.radius = Math.hypot(w * 0.71, (bounds.hi - bounds.lo) * 0.5) + 0.1
    this.mesh.visible = true
  }
}

export class Terrain {
  readonly root = new Group()
  private readonly lookup = new Map<string, Patch>()
  private readonly pool: Patch[] = []
  private readonly scratch = new Float64Array(HALO * HALO)
  private readonly triangles = Array.from({ length: 16 }, (_, i) => new BufferAttribute(indices(i), 1))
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
  ) {
    this.material = material
  }
  setMaterial(m: Material) {
    if (m === this.material) return
    this.material = m
    for (const patch of this.lookup.values()) patch.mesh.material = m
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
    const target = layout(x, z, levels)
    const keys = new Set(target.map((t) => t.key))
    for (const [key, patch] of this.lookup) {
      if (keys.has(key)) continue
      this.lookup.delete(key)
      this.pool.push(patch)
      patch.mesh.visible = false
    }
    for (const tile of target) {
      let patch = this.lookup.get(tile.key)
      if (!patch) {
        patch = this.pool.pop()
        if (!patch) {
          patch = new Patch(this.material)
          this.root.add(patch.mesh)
        }
        patch.mesh.material = this.material
        patch.fill(this.world, tile, this.scratch)
        this.lookup.set(tile.key, patch)
        this.lastGenerated++
      }
      patch.geometry.setIndex(this.triangles[tile.border])
    }
  }
  dispose() {
    for (const p of this.lookup.values()) p.geometry.dispose()
    for (const p of this.pool) p.geometry.dispose()
    this.root.clear()
    this.pool.length = 0
    this.lookup.clear()
  }
}
