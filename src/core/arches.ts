import { sin, cos, cube, fourth } from './numeric'
import { cell, clamp, hash, mix, set, smooth, unit, type V3 } from './math'
import { threshold, type Threshold } from './threshold'
import type { World } from './world'

// A resistant bed over a more soluble one. Wind opens a window across
// the weaker layer. Adjacent sections have the same aspect ratio, so
// joining rings with ruled faces is equivalent to interpolating all three
// parameters of a section. One description serves the mesh and contact.
export const SECTIONS = 80
const cacheSide = 13
const random = (h: number, k: number) => hash(h + Math.imul(k, 0x9e3779b9)) / 4294967296
export class Arch {
  i = Infinity
  j = Infinity
  active = false
  x = 0
  z = 0
  // Axis across the prevailing current. Its perpendicular is downwind.
  ax = 0
  az = 0
  span = 0
  ratio = 1
  table = false
  threshold?: Threshold
  crown = 0
  height = 0
  reach = 0
  spacing = 1
  // Local offsets along the flow, axis heights and vertical radii.
  readonly sections = new Float32Array((SECTIONS + 1) * 3)
  form(w: World, pitch: number, i: number, j: number) {
    this.i = i
    this.j = j
    this.active = false
    this.threshold = undefined
    const s = w.spec
    const h = cell(s.seed + 1879, i, j)
    if (random(h, 0) > s.undercut) return
    this.x = (i + 0.308 + 0.384 * random(h, 1)) * pitch
    this.z = (j + 0.308 + 0.384 * random(h, 2)) * pitch
    const a = (random(h, 3) - 0.5) * (0.6 + 1.09 * s.hardness)
    const cs = cos(a),
      sn = sin(a)
    this.ax = w.air.z * cs + w.air.x * sn
    this.az = -w.air.x * cs + w.air.z * sn
    this.span = pitch * (0.119 + 0.123 * random(h, 4))
    this.spacing = (2 * this.span) / SECTIONS
    const y = w.height(this.x, this.z)
    const strength = clamp(0.24 + s.hardness * 0.34 + 0.56 * random(h, 5))
    const rise = Math.min(
      0.214 * pitch,
      w.heightScale * (0.18 + 0.71 * strength) * (0.71 + 0.46 * random(h, 11)),
    )
    if (rise < 9 || y > 1.16 * w.heightScale) return
    const centre = y + rise
    const along = 0.18 * this.span
    const a0 = w.height(this.x - this.az * along, this.z + this.ax * along)
    const a1 = w.height(this.x + this.az * along, this.z - this.ax * along)
    // An opening needs a valley on both sides. A grown-in recess
    // should not masquerade as an open tunnel from the launch.
    if (Math.max(a0, a1) > centre - 0.44 * rise) return
    this.crown = centre
    this.ratio = 0.88 + 0.85 * random(h, 6) + 0.28 * w.shear
    const thickness = Math.min(this.span * 0.204, rise * (0.122 + 0.247 * random(h, 7)))
    const tilt = (random(h, 8) - 0.5) * 0.76
    const fold = 2 * Math.PI * random(h, 9)
    // A friable seam hollows out a broad, flat-topped span. A more
    // resistant bank leaves a heavy pier on one side of the opening.
    const shoulder = clamp(0.18 + 1.24 * random(h, 10) - 0.37 * s.erosion, 0.02, 1.38)
    const bank = (2 * random(h, 12) - 1) * (0.44 + 0.67 * s.hardness)
    const ledge = random(h, 13) * (1 - 0.52 * s.erosion)
    // Strong cap rock leaves a table with broad shoulders. The
    // softer arches keep the circular section of a wind-scoured bank.
    this.table = s.hardness + 0.31 * random(h, 14) - 0.18 * s.erosion > 0.56
    const capRock = this.table ? 0.56 + 0.41 * random(h, 15) : 0
    const seam = 0.48 + 0.39 * random(h, 16)
    const foot = thickness * (2.65 + Math.abs(bank)) + 3.1
    // Keep every ring within its source cell, including the tilted bases.
    const lateralLimit = Math.sqrt((0.303 * pitch) ** 2 - this.span ** 2)
    let peak = 0
    this.reach = 0
    for (let k = 0; k <= SECTIONS; k++) {
      const u = (2 * k) / SECTIONS - 1
      const u2 = u * u
      const t = u + tilt * (1 - u2)
      const q = t * t
      const curve = 1 - q * (shoulder + (1 - shoulder) * q ** 2)
      const abutment = smooth(seam - 0.16, 1, Math.abs(t))
      const lobe = mix(curve, 1 - abutment * 0.91 - 0.09 * q, capRock)
      const grain =
        0.56 * sin(7.7 * t + fold) + 0.27 * cos(17.3 * t - 1.42 * fold) + 0.17 * sin(29.3 * t + fold)
      const strata = grain * (1 - s.erosion * 0.43)
      const shelf = ledge * smooth(-0.25, 0.36, sin(9.8 * t + fold + grain))
      const cut = (0.05 * sin(5.2 * u + fold) + 0.026 * strata + 0.084 * tilt * u) * this.span
      const block = smooth(0.26, 0.64, sin(7.6 * t + fold + 0.57 * grain))
      const width = mix(
        0.773 + 0.19 * strata + 0.21 * sin(6.7 * u + fold) + 0.38 * shelf + 1.24 * q + bank * t,
        0.82 + 0.21 * block + 0.066 * grain + 1.36 * smooth(0.28, 0.92, Math.abs(t)) + 0.46 * bank * t,
        capRock,
      )
      const radius = Math.min(
        (lateralLimit - Math.abs(cut)) / this.ratio,
        thickness * Math.max(0.39, width),
      )
      const top =
        capRock *
        thickness *
        (0.19 * block + 0.25 * shelf - 0.055 * strata - 0.72 * (width - 1)) *
        (1 - q)
      const mid =
        top -
        foot +
        (centre + foot) * lobe +
        rise * (0.069 * strata + 0.085 * shelf + 0.118 * tilt * u) * (1 - q)
      const o = k * 3
      this.sections[o] = cut
      this.sections[o + 1] = mid
      this.sections[o + 2] = radius
      peak = Math.max(peak, mid + radius)
      this.reach = Math.max(this.reach, Math.abs(cut) + radius * this.ratio)
    }
    this.height = peak
    this.active = true
    this.threshold = threshold(w, this, hash(h + 0x9ca5c3a9))
  }
  // Returns an axial section for a point ahead of or behind the
  // opening as well as inside the rock. Useful for the pressure field.
  sample(x: number, z: number, c: Section) {
    const dx = x - this.x,
      dz = z - this.z
    const t = dx * this.ax + dz * this.az
    if (Math.abs(t) >= this.span) return false
    const f = (t + this.span) / this.spacing
    const k = Math.min(SECTIONS - 1, Math.floor(f)),
      u = f - k
    const a = this.sections,
      o = k * 3
    c.arch = this
    c.axis = t / this.span
    c.depth = dz * this.ax - dx * this.az - mix(a[o], a[o + 3], u)
    c.center = mix(a[o + 1], a[o + 4], u)
    c.radius = mix(a[o + 2], a[o + 5], u)
    c.width = c.radius * this.ratio
    c.segment = k
    return true
  }
}
export class Section {
  arch!: Arch
  center = 0
  radius = 0
  width = 0
  depth = 0
  axis = 0
  segment = 0
  top = 0
  bottom = 0
  private readonly slope = { x: 0, y: 1, z: 0 }
  // An overhang is solid, but the upper intersection of its column
  // is not always reachable on foot. Only step up onto a roof with
  // enough upward reaction. Otherwise let the swept body meet the pier.
  supports(y: number) {
    if (y >= this.top - 1e-6) return true
    if (y < this.center || y < this.top - 1) return false
    return this.normal(this.top, this.slope).y > 0.45
  }
  normal(y: number, n: V3) {
    return unit(this.gradient(y, n))
  }
  gradient(y: number, n: V3) {
    const a = this.arch,
      o = this.segment * 3,
      s = a.sections
    // The implicit section is q^k + v^k = r^k. Divide the
    // gradient by k. k=4 gives chamfered corners on a table.
    const q = this.depth / a.ratio
    const v = y - this.center
    const vertical = a.table ? cube(v) : v
    const forward = (a.table ? cube(q) : q) / a.ratio
    const radial = a.table ? cube(this.radius) : this.radius
    const cross =
      -(forward * (s[o + 3] - s[o]) + vertical * (s[o + 4] - s[o + 1]) + radial * (s[o + 5] - s[o + 2])) /
      a.spacing
    return set(n, cross * a.ax - forward * a.az, vertical, cross * a.az + forward * a.ax)
  }
}

export class ArchField {
  readonly pitch: number
  private readonly cache: Arch[]
  private readonly sample = new Section()
  constructor(
    private readonly world: World,
    create: () => Arch = () => new Arch(),
  ) {
    this.cache = Array.from({ length: cacheSide * cacheSide }, create)
    this.pitch = clamp(world.spec.wavelength * 1.38, 305, 618)
  }
  get(i: number, j: number) {
    const row = ((j % cacheSide) + cacheSide) % cacheSide,
      col = ((i % cacheSide) + cacheSide) % cacheSide
    const a = this.cache[row * cacheSide + col]
    if (a.i !== i || a.j !== j) a.form(this.world, this.pitch, i, j)
    return a
  }
  private locate(x: number, z: number) {
    const a = this.get(Math.floor(x / this.pitch), Math.floor(z / this.pitch))
    return a.active && a.sample(x, z, this.sample)
  }
  near(x: number, y: number, z: number, radius: number) {
    const a = this.get(Math.floor(x / this.pitch), Math.floor(z / this.pitch))
    if (!a.active || y > a.height + radius) return
    const xx = x - a.x,
      zz = z - a.z
    const t = xx * a.ax + zz * a.az
    if (Math.abs(t) > a.span + radius || Math.abs(zz * a.ax - xx * a.az) > a.reach + radius) return
    // Include both ends of each ruled section the sphere can touch.
    // Traveling well under a high span shouldn't affect the chase lens.
    const start = Math.max(0, Math.floor((t - radius + a.span) / a.spacing))
    const end = Math.min(SECTIONS, Math.ceil((t + radius + a.span) / a.spacing))
    let floor = Infinity,
      ceiling = -Infinity
    for (let k = start * 3; k <= end * 3; k += 3) {
      floor = Math.min(floor, a.sections[k + 1] - a.sections[k + 2])
      ceiling = Math.max(ceiling, a.sections[k + 1] + a.sections[k + 2])
    }
    if (floor <= y + radius && ceiling >= y - radius) return a
  }
  // Borrowed until the next query. At a given horizontal address the
  // channel is empty below the lower face and solid up to the crown.
  column(x: number, z: number, _at?: number) {
    if (!this.locate(x, z)) return
    const c = this.sample
    if (Math.abs(c.depth) >= c.width) return
    const q = c.depth / c.width
    const y = c.radius * (c.arch.table ? Math.sqrt(Math.sqrt(1 - fourth(q))) : Math.sqrt(1 - q * q))
    c.top = c.center + y
    c.bottom = c.center - y
    if (c.top <= 0) return
    return c
  }
  contains(x: number, y: number, z: number, body = 0) {
    const c = this.column(x, z, y + body * 0.5)
    return !!c && y < c.top - 1e-6 && y + body > c.bottom + 1e-6
  }
  // Local signed distance to the tangent plane of either section.
  // Used for the shoulder and head response, including just outside the
  // section where a vertical column has no real roots.
  gap(x: number, y: number, z: number, out: V3) {
    if (!this.locate(x, z)) return Infinity
    const c = this.sample
    if (Math.abs(c.depth) > c.width + 18 || Math.abs(y - c.center) > c.radius + 18) return Infinity
    const q = c.depth / c.arch.ratio
    const d = y - c.center
    c.gradient(y, out)
    const length = Math.sqrt(out.x ** 2 + out.y ** 2 + out.z ** 2)
    if (length < 1e-8) return Infinity
    unit(out)
    if (c.arch.table) return (fourth(q) + fourth(d) - fourth(c.radius)) / (4 * length)
    return (q * q + d * d - c.radius * c.radius) / (2 * length)
  }
  flow(x: number, y: number, z: number, wind: V3) {
    if (!this.locate(x, z)) return wind
    const c = this.sample,
      a = c.arch
    const d = c.depth / c.width
    const h = (y - c.center) / c.radius
    if (Math.abs(d) > 3 || Math.abs(h) > 5) return wind
    const fall =
      smooth(3, 1, Math.abs(d)) * smooth(5, 1.21, Math.abs(h)) * smooth(1, 0.68, Math.abs(c.axis))
    const through = wind.z * a.ax - wind.x * a.az
    const bend = -d * through * fall * 0.27 * clamp(h, -1, 1)
    const jet =
      through * fall * (0.43 * smooth(0.28, 1.42, Math.abs(h)) - 0.49 * smooth(0.96, 0.04, Math.abs(h)))
    wind.x -= a.az * jet
    wind.z += a.ax * jet
    wind.y += bend
    return wind
  }
}
