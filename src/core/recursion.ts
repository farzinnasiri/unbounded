import { Arch, ArchField, Section } from './arches'
import { TAU, cell, clamp, hash, random, set, smooth, unit, v3, type V3 } from './math'
import { atan2, cos, sin, cube } from './numeric'
import type { World, Launch } from './world'

// A cell is a production rule, not a 3D asset. Subdividing a solid
// across two ternary scales or packing satellites around the preceding
// generation produces a list of occupied volumes. The renderer instances
// these same leaves. Nothing solid is synthesized just for the camera.
const N = 9
const MOONS = 64
const unitHash = (n: number) => hash(n) / 4294967296

// A bit for each occupied storey. Changing the production rule leaves
// a through passage at the centre, with different spans and balconies.
function motif(x: number, y: number, z: number, rule: number) {
  const centre = +(x === 1) + +(y === 1) + +(z === 1)
  if (rule === 1) return centre === 1 || (centre === 0 && y === 0)
  if (rule === 2) return centre <= 1 && (y === 2 || x !== 1)
  return centre <= 1
}
export class Formation extends Arch {
  y = 0
  orbs = false
  pigment = 0
  spin = 1
  inclination = 0
  readonly mask = new Uint16Array(N * N)
  readonly bodies = new Float64Array(4 * MOONS)
  count = 0
  // Orientation of local X and Z in the ground plane.
  xAt(u: number, v: number) {
    return this.x + u * this.ax - v * this.az
  }
  zAt(u: number, v: number) {
    return this.z + u * this.az + v * this.ax
  }
  u(x: number, z: number) {
    return (x - this.x) * this.ax + (z - this.z) * this.az
  }
  v(x: number, z: number) {
    return (z - this.z) * this.ax - (x - this.x) * this.az
  }
  override form(w: World, pitch: number, i: number, j: number) {
    this.i = i
    this.j = j
    const s = w.spec
    const entropy = cell(s.seed ^ 0x53a9b07c, i, j)
    const rng = random(entropy)
    this.orbs = rng() < s.roundness
    this.spin = rng() < 0.5 ? -1 : 1
    this.inclination = (0.25 + 1.02 * rng()) * this.spin
    this.x = (i + 0.46 + 0.08 * rng()) * pitch
    this.z = (j + 0.46 + 0.08 * rng()) * pitch
    const phase = rng() * TAU
    this.ax = cos(phase)
    this.az = sin(phase)
    this.pigment = rng()
    this.active = rng() < 0.6 + 0.4 * s.recursion
    this.count = 0
    this.threshold = undefined
    if (!this.active) return
    const size = pitch * (0.133 + 0.166 * rng()) * (0.65 + 0.35 * s.recursion)
    // Keep an empty band between cells, even after rotating a square.
    this.span = this.orbs ? 0.68 * size : size
    this.spacing = (2 * this.span) / N
    this.reach = this.span * (this.orbs ? 2.08 : Math.SQRT2)
    const base = w.sea + 0.008 * pitch
    this.y = base + size * (0.52 + 1.96 * rng()) + pitch * 0.34 * cube(rng())
    this.height = this.y + this.reach
    this.crown = this.y + this.span
    if (this.orbs) {
      this.moon(this.x, this.y, this.z, this.span)
      this.orbit(0, 0, entropy, s.recursion)
      if (rng() < 0.42) this.passage(w, entropy)
      return
    }
    const root = rng() < 0.64 ? 0 : rng() < 0.5 ? 1 : 2
    const sub = rng() < 0.56 ? 0 : rng() < 0.49 ? 1 : 2
    for (let k = 0; k < N * N; k++) {
      const x = k % N,
        z = (k / N) | 0
      let bits = 0
      for (let y = 0; y < N; ++y) {
        if (!motif((x / 3) | 0, (y / 3) | 0, (z / 3) | 0, root)) continue
        if (motif(x % 3, y % 3, z % 3, sub)) bits |= 1 << y
      }
      this.mask[k] = bits
    }
    // The central void is a real 2R/3-wide tunnel at every scale.
    if (rng() < 0.51 && this.y - this.span * 0.34 > Math.max(w.height(this.x, this.z), w.sea)) {
      const target = hash(entropy ^ 0x58a99aef)
      this.threshold = {
        x: this.x,
        y: this.y,
        z: this.z,
        ax: this.ax,
        az: this.az,
        radius: this.span * 0.293,
        code: s.atlas === target ? (target + 1) >>> 0 : target,
      }
    }
  }
  // Look between the satellites for a pass on the path of the vortex.
  // Leave the entire disc empty, including tilted passages near the bed.
  private passage(w: World, entropy: number) {
    const radius = this.span * 0.236
    if (radius < 6.4) return
    const cs = cos(this.inclination),
      sn = sin(this.inclination)
    const phase = unitHash(entropy + 17) * TAU
    for (let i = 0; i < 18; i++) {
      const t = phase + (i * TAU) / 18
      const u = cos(t),
        v = sin(t)
      const reach = this.span * 1.42
      const x = this.xAt(u * reach, v * cs * reach),
        z = this.zAt(u * reach, v * cs * reach)
      const y = this.y + v * sn * reach
      let clear = true
      for (let j = 0; j < this.count * 4; j += 4) {
        const b = this.bodies
        if (
          (x - b[j]) ** 2 + (y - b[j + 1]) ** 2 + (z - b[j + 2]) ** 2 <
          (radius * 1.19 + b[j + 3] + 2) ** 2
        ) {
          clear = false
          break
        }
      }
      if (!clear || y - radius < Math.max(w.sea, w.height(x, z)) + 3) continue
      const norm = Math.sqrt(v * v + u * u * cs * cs)
      const ax = (u * cs * this.ax - v * this.az) / norm,
        az = (u * cs * this.az + v * this.ax) / norm
      if (
        w.height(x - ax * radius, z - az * radius) > y - radius ||
        w.height(x + ax * radius, z + az * radius) > y - radius
      )
        continue
      const target = hash(entropy ^ 0x58a99aef)
      this.threshold = {
        x,
        y,
        z,
        ax,
        az,
        radius,
        code: w.spec.atlas === target ? (target + 1) >>> 0 : target,
      }
      return
    }
  }
  private moon(x: number, y: number, z: number, r: number) {
    if (this.count >= MOONS) return false
    const b = this.bodies
    for (let l = 0; l < this.count * 4; l += 4) {
      if ((x - b[l]) ** 2 + (y - b[l + 1]) ** 2 + (z - b[l + 2]) ** 2 < (r + b[l + 3] + 2.65) ** 2)
        return false
    }
    const offset = this.count++ * 4
    b[offset] = x
    b[offset + 1] = y
    b[offset + 2] = z
    b[offset + 3] = r
    return true
  }
  private orbit(parent: number, order: number, entropy: number, recursion: number) {
    const b = this.bodies,
      k = parent * 4
    const phase = unitHash(entropy + 17) * TAU
    const tilt = order ? this.inclination + 1.68 : this.inclination
    const n = order ? 5 : 5 + Math.floor(4 * unitHash(entropy + 19))
    const start = this.count
    for (let l = 0; l < n; l++) {
      const phi = phase + (l * TAU) / n
      const r = b[k + 3] * (0.17 + 0.126 * unitHash(entropy + 53 + l)) * (order ? 1.12 : 1)
      if (r < 1.63) continue
      const distance = b[k + 3] + r * (1.71 + 0.31 * recursion)
      const u = cos(phi) * distance,
        v = sin(phi) * distance
      const x = b[k] + u * this.ax - v * cos(tilt) * this.az
      const z = b[k + 2] + u * this.az + v * cos(tilt) * this.ax
      const y = b[k + 1] + v * sin(tilt)
      if ((x - this.x) ** 2 + (y - this.y) ** 2 + (z - this.z) ** 2 < (this.reach - r) ** 2)
        this.moon(x, y, z, r)
    }
    const end = this.count
    if (order === 0)
      for (let child = start; child < end; child++) this.orbit(child, 1, hash(entropy + child), recursion)
  }
}

// A borrowed vertical interval. The reference altitude chooses the
// nearest occupied interval rather than flattening every layer into one.
class Interval extends Section {
  private dx = 0
  private dz = 0
  private sphere = false
  private side = 0
  select(a: Formation, u: number, v: number, floor: number, roof: number) {
    this.arch = a
    this.sphere = a.orbs
    this.center = (roof + floor) * 0.5
    this.radius = (roof - floor) * 0.5
    this.bottom = floor
    this.top = roof
    if (a.orbs) {
      this.dx = u
      this.dz = v
      return this
    }
    const edgeX = Math.abs(u) > Math.abs(v)
    this.side = a.spacing * 0.5 - Math.max(Math.abs(u), Math.abs(v))
    this.dx = edgeX ? Math.sign(u) * a.ax : -Math.sign(v) * a.az
    this.dz = edgeX ? Math.sign(u) * a.az : Math.sign(v) * a.ax
    return this
  }
  override supports(y: number) {
    return this.sphere ? super.supports(y) : y >= this.top - 1e-6
  }
  override normal(y: number, n: V3) {
    if (this.sphere) return unit(set(n, this.dx, y - this.center, this.dz))
    if (this.radius - Math.abs(y - this.center) <= Math.max(1e-6, this.side))
      return set(n, 0, y >= this.center ? 1 : -1, 0)
    return set(n, this.dx, 0, this.dz)
  }
}

export class Recurrence extends ArchField {
  private readonly interval = new Interval()
  private readonly proximity = v3()
  constructor(private readonly planet: World) {
    super(planet, () => new Formation())
  }
  override get(i: number, j: number) {
    return super.get(i, j) as Formation
  }
  private root(x: number, z: number) {
    return this.get(Math.floor(x / this.pitch), Math.floor(z / this.pitch))
  }
  override column(x: number, z: number, at = 0) {
    const a = this.root(x, z)
    if (!a.active || Math.abs(x - a.x) > a.reach || Math.abs(z - a.z) > a.reach) return
    let best = Infinity,
      hit: Interval | undefined
    if (a.orbs) {
      const b = a.bodies
      for (let k = 0; k < 4 * a.count; k += 4) {
        const dx = x - b[k],
          dz = z - b[k + 2],
          h2 = b[k + 3] ** 2 - dx ** 2 - dz ** 2
        if (h2 <= 0) continue
        const height = Math.sqrt(h2),
          center = b[k + 1]
        const d = Math.abs(at - center) - height
        if (d < best) {
          best = d
          hit = this.interval.select(a, dx, dz, center - height, center + height)
        }
      }
      return hit
    }
    const u = a.u(x, z),
      v = a.v(x, z),
      d = a.spacing
    const i = Math.floor(u / d + 4.5),
      j = Math.floor(v / d + 4.5)
    if (i < 0 || j < 0 || i >= N || j >= N) return
    const bits = a.mask[i + N * j]
    if (!bits) return
    for (let t = 0; t < N; t++) {
      if (!(bits & (1 << t))) continue
      const floor = a.y + (t - 4.5) * d
      while (bits & (2 << t)) ++t
      const roof = a.y + (t - 3.5) * d
      const delta = Math.max(floor - at, at - roof)
      if (delta < best) {
        best = delta
        hit = this.interval.select(a, u - (i - 4) * d, v - (j - 4) * d, floor, roof)
      }
    }
    return hit
  }
  override near(x: number, y: number, z: number, radius: number) {
    const a = this.root(x, z)
    if (!a.active || (a.x - x) ** 2 + (a.z - z) ** 2 + (a.y - y) ** 2 > (a.reach * 1.35 + radius) ** 2)
      return
    return this.gap(x, y, z, this.proximity, radius) < radius ? a : undefined
  }
  override gap(x: number, y: number, z: number, out: V3, range = 12) {
    const a = this.root(x, z)
    if (
      !a.active ||
      Math.abs(x - a.x) > a.reach + range ||
      Math.abs(z - a.z) > a.reach + range ||
      Math.abs(y - a.y) > a.reach + range
    )
      return Infinity
    let best = Infinity
    if (a.orbs) {
      const b = a.bodies
      for (let k = 0; k < a.count * 4; k += 4) {
        const dx = x - b[k],
          dy = y - b[k + 1],
          dz = z - b[k + 2]
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) - b[k + 3]
        if (dist < best) {
          best = dist
          set(out, dx, dy, dz)
        }
      }
    } else {
      const u = a.u(x, z),
        v = a.v(x, z),
        d = a.spacing,
        h = y - a.y
      const sx = Math.max(0, Math.floor((u - range) / d + 4.5)),
        ex = Math.min(8, Math.floor((u + range) / d + 4.5))
      const sz = Math.max(0, Math.floor((v - range) / d + 4.5)),
        ez = Math.min(8, Math.floor((v + range) / d + 4.5))
      for (let j = sz; j <= ez; j++)
        for (let i = sx; i <= ex; i++) {
          const bits = a.mask[i + j * N]
          if (!bits) continue
          const dx = u - d * (i - 4),
            dz = v - d * (j - 4)
          const nx = dx - clamp(dx, -d * 0.5, d * 0.5),
            nz = dz - clamp(dz, -d * 0.5, d * 0.5)
          for (let l = 0; l < 9; l++) {
            if (!(bits & (1 << l))) continue
            const dy = h - d * (l - 4),
              ny = dy - clamp(dy, -d * 0.5, d * 0.5)
            const r = nx * nx + ny * ny + nz * nz
            if (r < best) {
              best = r
              set(out, nx * a.ax - nz * a.az, ny, nx * a.az + nz * a.ax)
            }
          }
        }
      best = Math.sqrt(best)
      if (best < 1e-8) {
        const c = this.column(x, z, y)
        if (c) c.normal(y, out)
        return 0
      }
    }
    if (best < Infinity) unit(out)
    return best
  }
  // Local potential per unit mass in addition to the planar g*y.
  // Its negative gradient bends a trajectory toward a positive source
  // and away from a negative one. Both derivatives vanish before the
  // cell boundary, so no distant mass or cached neighbour is needed.
  potential(x: number, y: number, z: number, acceleration?: V3) {
    const s = this.planet.spec
    if (!s.polarity) return 0
    const a = this.root(x, z)
    if (!a.active) return 0
    const dx = x - a.x,
      dy = y - a.y,
      dz = z - a.z
    const r = Math.min(0.453 * this.pitch, a.span * (a.orbs ? 3.9 : 2.71))
    const fall = 1 - (dx * dx + dy * dy + dz * dz) / (r * r)
    if (fall <= 0) return 0
    const force = s.polarity * s.gravity * (0.89 + 0.71 * s.recursion) * fall * fall
    if (acceleration) {
      const k = (-6 * force) / r
      acceleration.x += k * dx
      acceleration.y += k * dy
      acceleration.z += k * dz
    }
    return -force * r * fall
  }

  override flow(x: number, y: number, z: number, wind: V3) {
    const p = this.planet,
      s = p.spec
    if (y < p.sea - 0.1 || !s.convection) return wind
    const a = this.root(x, z)
    if (!a.active) return wind
    const u = a.u(x, z),
      v = a.v(x, z),
      h = y - a.y
    const bound = 1 - smooth(0.35, 0.449, Math.max(Math.abs(x - a.x), Math.abs(z - a.z)) / this.pitch)
    if (bound <= 0) return wind
    const f = bound * s.convection * s.recursion
    if (a.orbs) {
      // A vortex tangential to the orbital plane. The direction reverses
      // on the far side of the same sphere. Its satellites sit in the
      // rising and descending arcs that the traveler can surf.
      const sn = sin(a.inclination),
        cs = cos(a.inclination)
      const along = v * cs + h * sn,
        across = h * cs - v * sn
      const r = Math.sqrt(u * u + along * along)
      const r0 = a.span * 1.42
      const fall = 1 + (11 * ((r - r0) ** 2 + across * across)) / (r0 * r0)
      const spin = (f * 1.57) / (Math.max(r, 0.35 * r0) * fall)
      wind.x += spin * (-along * a.ax - u * cs * a.az)
      wind.z += spin * (-along * a.az + u * cs * a.ax)
      wind.y += spin * u * sn
    } else {
      // The removed centre at both ternary scales vents vertically.
      // Lesser openings taper into the one large pulse above the crown.
      let thrust = 0
      for (let size = a.span; size >= a.span * 0.32; size /= 3) {
        const i = Math.round(u / (size * 2)),
          j = Math.round(v / (size * 2))
        if (Math.max(Math.abs(u), Math.abs(v)) > a.span * 1.34) continue
        const dist = Math.max(Math.abs(u - i * 2 * size), Math.abs(v - j * 2 * size)) / size
        const plume = (1 - smooth(0.22, 0.65, dist)) * (1 - smooth(1.11, 2.4, Math.abs(h) / a.span))
        thrust = Math.max(thrust, plume * (size === a.span ? 1.66 : 0.91))
      }
      wind.y += thrust * f
    }
    return wind
  }
  // Evaluate the same ternary construction on the bed. The continuous
  // bevel lets a rider carry momentum up the crease. The next copy is
  // a third the size, with a shallower lip inside the preceding one.
  bed(x: number, z: number) {
    const w = this.planet,
      s = w.spec
    const u = (x * w.air.x + z * w.air.z) / this.pitch
    const v = (z * w.air.x - x * w.air.z) / this.pitch
    let a = u + 0.12 * s.warp * sin(v * 1.63 + w.waves[2]) + w.waves[6]
    let b = v + 0.12 * s.warp * sin(u * 1.72 + w.waves[14]) + w.waves[10]
    const long = 0.37 * sin(2.07 * a + 0.3 * b) + 0.26 * sin(b * 2.48 - a * 0.31 + w.waves[2])
    let volume = 0,
      amplitude = 0.82
    for (let i = 0; i < 4; i++) {
      const dx = 2 * Math.abs(a - Math.floor(a) - 0.5)
      const dz = 2 * Math.abs(b - Math.floor(b) - 0.5)
      const d = Math.max(dx, dz)
      const metric = d + (Math.sqrt(dx * dx + dz * dz) - d) * s.roundness
      const rim = smooth(0.227, 0.371, metric) * (1 - smooth(0.59, 0.83, metric))
      const face = 1 - smooth(0.11, 0.77, metric)
      volume += amplitude * (0.63 * rim + (0.21 + 0.51 * s.roundness) * face)
      a = 3 * a + 0.071 * s.warp
      b = 3 * b - 0.06 * s.warp
      amplitude *= 0.276 + 0.092 * s.recursion
    }
    const form = volume + 0.66 * long - s.basin - 0.325
    return 0.81 * w.sea + w.heightScale * form
  }
  // Survey actual masses rather than flattening a special spawn cell.
  launch(): Launch {
    const w = this.planet,
      n = v3()
    let best = -Infinity,
      result: Launch | undefined
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) {
        const a = this.get(i, j)
        if (!a.active) continue
        const r = a.span
        for (let k = 0; k < 8; k++) {
          // Look along one of the through-channels, with a sliver of
          // another face visible so that the depth of the cut is legible.
          const side = (k < 4 ? 0.105 : 0.326) * (k % 2 ? 1 : -1)
          const angle = (k % 4) * Math.PI * 0.5 + side
          const reach = r * (a.orbs ? 6.28 : 5.76)
          const x = a.xAt(sin(angle) * reach, cos(angle) * reach),
            z = a.zAt(sin(angle) * reach, cos(angle) * reach)
          const dx = (a.x - x) / reach,
            dz = (a.z - z) / reach
          const floor = w.height(x, z),
            above = Math.max(floor, w.sea)
          const height = a.y - above
          const slope = w.normal(x, z, n).y
          const alignment = dx * w.sun.x + dz * w.sun.z
          const score =
            -Math.abs(height / reach - 0.156) * 10 +
            0.003 * r +
            1.48 * alignment +
            (a.threshold && !a.orbs ? 0.29 : 0) +
            (slope - 1) * 8 -
            (w.sea > 1 && floor < w.sea + 0.28 ? 3.61 : 0) +
            (a.orbs === w.spec.roundness > 0.5 ? 1.05 : 0) -
            Math.max(0, reach - 518) * 0.003
          if (score <= best || Math.abs(this.potential(x, above, z)) > 2.5) continue
          let clear = true
          for (let l = -1; l <= 14; l++) {
            const t = l < 0 ? -10 : l === 1 ? 10 : (reach * l) / 19
            const px = x + t * dx,
              pz = z + t * dz
            const y = above + Math.max(0, (t * height) / reach)
            if (
              w.height(px, pz) > y + (l === 1 ? 1.7 : 0.94) ||
              this.gap(px, y + 3, pz, n, 20) < 12 ||
              this.contains(px, y, pz, 16)
            ) {
              clear = false
              break
            }
          }
          if (!clear) continue
          result = { x, z, y: above, yaw: atan2(dx, -dz) }
          best = score
        }
      }
    return result ?? { x: 0, z: 0, y: Math.max(w.height(0, 0), w.sea), yaw: 0 }
  }
}
