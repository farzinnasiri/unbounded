import { cos, sin, exp, positivePower } from './numeric'
import { Reef } from './reef'
import { optics } from './optics'
import { ArchField } from './arches'
import { Recurrence } from './recursion'
import { uplift, faultBlock } from './province'
import { iceCover, liquidLevel } from './fluid'
import { classify, fissure, surface, type Surface } from './surface'
import { type Signature, signature } from './config'
import { PI, TAU, type V3, cell, clamp, mix, random, set, smooth, unit, v3 } from './math'

// A seeded, continuous field. No permutation table and no chunk-local coordinate wrap.
function noise(x: number, z: number, seed: number) {
  const i = Math.floor(x),
    j = Math.floor(z)
  const a = x - i,
    b = z - j
  const u = a * a * a * (a * (a * 6 - 15) + 10),
    v = b * b * b * (b * (b * 6 - 15) + 10)
  const lo = mix(cell(seed, i, j), cell(seed, i + 1, j), u)
  const hi = mix(cell(seed, i, j + 1), cell(seed, i + 1, j + 1), u)
  return mix(lo, hi, v) / 2147483648 - 1
}
export type Launch = { x: number; y: number; z: number; yaw: number }
export interface Environment {
  readonly spec: Signature
  readonly sea?: number
  readonly arches?: ArchField
  readonly recurrence?: Recurrence
  height(x: number, z: number, fromY?: number): number
  normal(x: number, z: number, out: V3, fromY?: number): V3
  grip(x: number, z: number, n: V3): number
  surfaceAt?(x: number, z: number, n: V3, out: Surface, fromY?: number): Surface
  windAt(x: number, y: number, z: number, out: V3): V3
}

// Hardness is the fraction of resistant cap rock. Dissolution leaves a salt
// pan at the local datum. Gravity compresses loose relief more than hard stone.
export class World implements Environment {
  readonly spec: Signature
  readonly arches?: ArchField
  readonly recurrence?: Recurrence
  readonly optics: ReturnType<typeof optics>
  readonly sun = v3()
  readonly air = v3()
  readonly daylight: number
  readonly wing: number
  readonly glacial: number
  readonly pack: number
  readonly mirror: boolean
  readonly sea: number
  readonly reef: Reef
  readonly streams: boolean
  readonly grass: number
  private readonly ground = surface()
  readonly heightScale: number
  readonly waves = new Float64Array(24)
  private readonly inv: number
  readonly shear: number
  readonly remnants: number
  readonly faultLine: number
  readonly stress: number
  private readonly heating: number
  private readonly blocking: number
  private readonly ridgeSpan: number
  private readonly ridgeGain: number

  constructor(input: Signature) {
    const s = (this.spec = signature(input))
    this.optics = optics(s)
    const rng = random(s.seed)
    const theta = (s.bearing * PI) / 180
    set(this.air, sin(theta), 0, -cos(theta))
    const t = ((s.hour - 6) * TAU) / 24
    unit(set(this.sun, cos(t), sin(t) * (0.84 - 0.58 * s.recursion), -0.52))
    this.daylight = smooth(-0.2, 0.29, this.sun.y)
    // The paint, reflection pass and streamlines follow physical fields,
    // so a dense glacial world can have both mirrors and rising currents.
    this.glacial = smooth(
      0.18,
      0.86,
      s.salinity * 0.94 + (1 - smooth(-7, 9, s.temperature - s.freezeAt)) * 0.74 + 0.28 * s.precipitation,
    )
    this.sea = liquidLevel(s)
    if (s.recursion > 0) this.arches = this.recurrence = new Recurrence(this)
    else if (s.undercut > 0 && s.relief > 8) this.arches = new ArchField(this)
    this.reef = new Reef(s, this.sea, this.air)
    this.pack = iceCover(s, this.sea)
    this.mirror =
      s.recursion > 0 ||
      this.pack > 0.27 ||
      (this.sea <= 0.01 && s.precipitation + 0.22 * s.salinity > 0.25 && s.geothermal < 0.83)
    this.streams = s.density * s.lift > 0.48 && s.wind + s.convection > 1
    // Warmth, moisture and atmospheric shelter let grasses colonise
    // exposed dry sediment. The same envelope colours distant swales.
    this.grass =
      (1 - smooth(0, 0.42, s.recursion)) *
      smooth(0.82, 2.45, s.density) *
      smooth(-1, 16, s.temperature) *
      (1 - smooth(0.12, 0.79, s.geothermal)) *
      (1 - this.glacial) *
      smooth(0, 0.13, s.precipitation)
    this.heating = s.convection * (0.15 + 0.85 * smooth(-0.12, 0.65, this.sun.y))
    this.wing = smooth(0.25, 1.65, s.density * s.lift)
    this.inv = 1 / s.wavelength
    this.heightScale =
      s.relief * positivePower(9.81 / s.gravity, 0.29 - 0.18 * s.hardness) * (1.12 - 0.36 * s.erosion)
    // A thick, wet sediment cover buries faults. As the bed rises
    // above the waterline it exposes the displaced rock again.
    this.faultLine = (this.sea > 0 ? this.sea + 2.4 : 0) / Math.max(1, this.heightScale)
    this.stress = s.faulting * (0.72 + 0.28 * s.hardness) * (1 - 0.32 * s.erosion)
    this.ridgeSpan = 0.34 * s.wavelength
    this.blocking =
      smooth(1.2, 2.4, s.density) *
      smooth(0.42, 3.2, s.wind) *
      smooth(0.06, 0.26, this.heightScale * this.inv)
    this.ridgeGain = 1.68 - 0.8 * (1 - clamp(this.heating / Math.max(0.1, s.wind)))
    this.remnants = (1 - smooth(0.22, 0.72, s.hardness)) * smooth(0.08, 0.43, s.erosion)
    this.shear = clamp(s.wind * s.density * 0.012, 0, 0.38)
    let frequency = 1,
      amplitude = 0.46
    for (let i = 0; i < 6; i++) {
      const dir = rng() * TAU
      const k = (2.1 + rng() * 1.25) * frequency
      this.waves.set([cos(dir) * k, sin(dir) * k, rng() * TAU, amplitude], i * 4)
      frequency *= 1.57
      amplitude *= 0.64
    }
  }

  // Wind cuts an elongated skirt around resistant fragments of the
  // dissolved crust. Evaluate the distance to the block and its broken
  // companion in a single cell. Both vanish before any border.
  private remnant(u: number, v: number, raw: number, fluting: number, fine: number, bed: number) {
    if (!this.remnants || raw <= -0.54 || raw >= 0.56) return bed
    const a = this.air
    const along = (u * a.x + v * a.z) * 2.43 + 0.037 * fluting
    const across = (v * a.x - u * a.z) * 2.43 + 0.033 * fluting
    const i = Math.floor(along),
      j = Math.floor(across)
    const word = cell(this.spec.seed + 9, i, j)
    if ((word & 255) > 134) return bed
    const dx = along - i - 0.4 - (0.122 * ((word >>> 8) & 255)) / 255 + 0.012 * fine
    const dz = across - j - 0.356 - (0.186 * ((word >>> 16) & 255)) / 255
    const strength = ((word >>> 24) & 127) / 127
    const width = 0.063 + 0.05 * strength
    const y = dz * (word >>> 31 ? 1 : -1)
    const broad = Math.max(
      Math.abs(dx) - 0.099,
      Math.abs(y) - width,
      (Math.abs(dx) + Math.abs(y) - width - 0.153) * 0.71,
    )
    const broken = Math.max(Math.abs(dx + 0.041) - 0.067, Math.abs(y - 0.183) - 0.045)
    const d = Math.min(broad, broken + 0.019)
    const lee = Math.max(0, dx) * 0.46
    const ridge =
      0.2 * smooth(0.157 + lee, 0.002, d) +
      0.64 * smooth(0.043, -0.004, d) +
      0.16 * smooth(-0.006, -0.028, d)
    const cap = (0.205 + 0.362 * strength) * ridge * (1 - 0.35 * smooth(0.102, 0.183, y))
    const fade = smooth(0, 0.089, Math.min(along - i, i + 1 - along, across - j, j + 1 - across))
    const rock = fade * this.remnants * smooth(-0.54, -0.13, raw) * (1 - smooth(0.11, 0.56, raw))
    return bed + rock * (Math.max(0, cap - Math.max(0, bed)) + 0.037 * ridge)
  }

  // Wind shears a broken layer of compacted snow over a saline basin.
  // Take the union of chipped, variably tilted plates. A plate falls off
  // completely before it can leave the 3x3 neighbourhood. The field flares
  // underwater to form sloping launch ramps between the steeper break faces.
  private shelf(x: number, z: number, bed: number, flute: number, fine: number, region: number) {
    if (bed < 0 && this.spec.geothermal > 0.61) {
      // As the top congeals the broken crust lifts out of the fluid.
      // Keep the deep channel bed between plates for heat transfer.
      const depth = -bed
      const skin = fissure(x, z, this.spec.seed)
      const cool = smooth(0.61, 0.93, this.spec.geothermal) * smooth(0, 3.8, depth)
      const ledge = 0.76 + 3.68 * smooth(-0.59, 0.48, flute + 0.23 * fine + 0.23 * region)
      const lift = depth * smooth(0.031, 0.28, skin) + ledge * smooth(0.223, 0.51, skin)
      return bed + cool * lift
    }
    if (this.reef.growth || this.reef.mineral) bed = this.reef.deposit(x, z, bed, flute, fine, region)
    const pack = this.pack
    if (!pack || bed >= this.sea + 6) return bed
    const a = this.air
    const scale = 43 + this.spec.wavelength * 0.076
    const u = ((x * a.x + z * a.z) * 0.89) / scale + 0.094 * flute + 0.067 * fine
    const v = ((z * a.x - x * a.z) * 1.21) / scale + 0.24 * region - 0.058 * fine
    const i = Math.floor(u),
      j = Math.floor(v)
    let side = -10
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const h = cell(this.spec.seed + 173, i + dx, j + dz)
        const px = u - i - dx - 0.245 - (0.51 * (h & 255)) / 255
        const pz = v - j - dz - 0.245 - (0.51 * ((h >>> 8) & 255)) / 255
        const axis = ((h >>> 16) & 255) / 255 - 0.5
        const radius = 0.145 + (0.419 * (h >>> 24)) / 255
        const ax = Math.abs(px + 0.63 * axis * pz),
          az = Math.abs(pz - 0.63 * axis * px)
        const cut = Math.max(ax, az, 0.69 * (ax + az), Math.abs(0.87 * px - 0.58 * pz) - 0.055)
        side = Math.max(side, radius - cut)
      }
    const edge =
      (side -
        0.187 * (1 - pack) -
        0.76 * (1 - smooth(0, 0.35, pack)) +
        0.051 * flute +
        0.087 * region +
        0.008 * fine) *
      scale
    if (edge <= -6.1) return bed
    const lip = smooth(-0.59, 0.66, flute + 0.46 * fine)
    const cap = (0.33 + 1.1 * lip + 0.068 * fine + 0.083 * region) * (0.4 + 0.6 * pack)
    const face = smooth(-1.59 + 0.99 * lip, 1.53 - 0.94 * lip, edge)
    const base = smooth(-6.1, -0.53, edge)
    const heel = 1 - smooth(-0.53, 1.69, edge)
    const height = face * cap - 0.74 * heel
    // A pressure ridge piles up where pack meets stone. Blend the
    // two profiles before taking their derivatives. Keep the outside
    // edges of floes and the submerged heel unchanged.
    const delta = this.sea + height - bed
    const width = 0.68 + 0.77 * pack
    const pressure = Math.max(0, width - Math.abs(delta))
    return bed + base * (Math.max(0, delta) + pressure * pressure * (0.25 / width))
  }

  private raise(u: number, v: number, raw: number, flute: number, fine: number, base: number) {
    const s = this.spec
    const bed = this.remnant(u, v, raw, flute, fine, base)
    return (
      this.heightScale *
      faultBlock(u, v, s.seed, this.stress, s.hardness, s.erosion, flute, fine, bed, this.faultLine)
    )
  }

  // Signed bed elevation also feeds salinity and wetness in the material.
  bed(x: number, z: number) {
    if (this.recurrence) return this.recurrence.bed(x, z)
    const s = this.spec,
      w = this.waves
    let u = x * this.inv,
      v = z * this.inv
    const down = this.shear * (u * this.air.x + v * this.air.z)
    u -= down * this.air.x
    v -= down * this.air.z
    const a = u + s.warp * (0.19 * noise(u * 1.65, v * 1.65, s.seed + 2) + 0.085 * sin(v * 4.3 + w[2]))
    const b = v + s.warp * (0.17 * noise(v * 1.88, -u * 1.88, s.seed + 3) + 0.077 * sin(u * 4.9 + w[6]))
    let p = 0
    for (let i = 0; i < 24; i += 4) p += sin(a * w[i] + b * w[i + 1] + w[i + 2]) * w[i + 3]
    const long = noise(u * 0.77, v * 0.77, s.seed + 4)
    const fluting = noise(a * 5.2, b * 5.2, s.seed + 5)
    const fine = noise(a * 14.3, b * 14.3, s.seed + 6)
    // Interference creates broad pans, curling lips, and terraces of
    // resistant material. Warp the fracture band before depositing the cap.
    const rough = (1 - s.erosion) * (0.137 * fluting + 0.047 * fine)
    const province = s.uplift === 0 ? 0 : uplift(a, b, s.uplift, s.geothermal, s.seed, fluting, s.erosion)
    const raw = p + 0.42 * long - s.basin + rough + province
    if (raw <= 0)
      return this.shelf(x, z, this.raise(u, v, raw, fluting, fine, raw * 0.45), fluting, fine, long)
    const bank = (raw * raw) / (0.44 + raw)
    const stratum = smooth(0.17, 0.57, raw)
    // Alternating beds of soluble sediment and resistant limestone. A
    // tilted fracture plane breaks the upper bed into fluted headlands.
    const fault = noise(a * 3.1 + v * 0.46, b * 2.7, s.seed + 7) + 0.21 * fluting + 0.07 * fine
    const cap = smooth(0.35, 0.78, raw + 0.08 * fluting)
    const weather = 1 - s.erosion
    const weak = weather * (0.24 * fluting + 0.09 * fine + 0.17 * long)
    const crag =
      cap *
      (smooth(0.19, 0.53, fault) * 0.47 + smooth(0.48, 0.57, fault) * 0.18) *
      (0.42 + weather) *
      (0.32 + 0.83 * s.hardness)
    const shelf =
      stratum * (0.53 + 0.15 * long) +
      0.14 * bank +
      0.29 * smooth(0.38, 0.48, raw + 0.025 * fine) +
      0.09 * smooth(0.55, 0.604, raw + 0.026 * fluting) +
      0.12 * smooth(0.83, 1.12, raw)
    const strata = mix(bank, shelf, s.hardness) + cap * weak + crag
    // Exposed peaks abrade fastest. A resistant surface wears toward
    // a broad table with a gently undulating cap above fluted walls.
    const tip = Math.max(0, strata - 1.12)
    const bed = this.raise(u, v, raw, fluting, fine, strata - (s.hardness * tip * tip) / (0.18 + tip))
    return this.shelf(x, z, bed, fluting, fine, long)
  }

  // With no reference altitude this is the continuous bed sampled by
  // the terrain atlas. A foot or probe high enough to stand on a roof
  // sees the upper surface instead. The tunnel below remains navigable.
  height(x: number, z: number, fromY?: number) {
    const bed = Math.max(0, this.bed(x, z))
    const c = fromY === undefined ? undefined : this.arches?.column(x, z, fromY)
    return c && c.supports(fromY!) ? Math.max(bed, c.top) : bed
  }
  normal(x: number, z: number, out: V3, fromY?: number) {
    const c = fromY === undefined ? undefined : this.arches?.column(x, z, fromY)
    if (c && c.supports(fromY!) && c.top > this.height(x, z)) return c.normal(c.top, out)
    const d = 0.32
    return unit(
      set(
        out,
        this.height(x - d, z) - this.height(x + d, z),
        2 * d,
        this.height(x, z - d) - this.height(x, z + d),
      ),
    )
  }
  surfaceAt(x: number, z: number, n: V3, out: Surface, fromY?: number) {
    const c = fromY === undefined ? undefined : this.arches?.column(x, z, fromY)
    let bed = this.bed(x, z)
    if (c && c.supports(fromY!)) bed = Math.max(bed, c.top)
    return classify(this.spec, bed, n, this.sun, this.air, out, this.pack, this.sea, x, z)
  }
  grip(x: number, z: number, n: V3) {
    return this.surfaceAt(x, z, n, this.ground).grip
  }
  // Buoyant cores seeded by local heating. Each core tilts with the
  // prevailing wind. A wider annulus returns cooler air toward the valley.
  thermal(x: number, z: number, y: number) {
    const s = this.spec
    const span = 0.56 * s.wavelength
    const lean = y * 0.022 * s.wind
    const u = (x - lean * this.air.x) / span,
      v = (z - lean * this.air.z) / span
    const i = Math.floor(u),
      j = Math.floor(v)
    let up = 0
    for (let m = i - 1; m <= i + 1; m++)
      for (let n = j - 1; n <= j + 1; n++) {
        const h = cell(s.seed + 17, m, n)
        const dx = u - m - 0.18 - ((h & 1023) / 1024) * 0.64,
          dz = v - n - 0.18 - (((h >>> 10) & 1023) / 1024) * 0.64
        const q = dx * dx + dz * dz
        if (q > 0.65) continue
        const r = q * (10 + ((h >>> 20) & 63) * 0.21)
        up += (0.66 + (h >>> 26) / 120) * (exp(-r) - 0.255 * exp(-0.32 * r)) * smooth(0.65, 0.39, q)
      }
    return up * this.heating
  }
  windAt(x: number, y: number, z: number, out: V3) {
    const a = this.air,
      s = this.spec
    if (s.wind === 0 && this.heating === 0) return set(out, 0, 0, 0)
    const u = x * this.inv,
      v = z * this.inv
    const altitude = Math.max(0, y - this.height(x, z))
    const wave = sin(6.7 * u + 3.1 * v + 0.009 * y + this.waves[2])
    const cross = sin(9.2 * v - 4.1 * u + 0.014 * y + this.waves[6])
    const h = 9 + altitude * 0.16
    const dx = (this.height(x + h, z) - this.height(x - h, z)) / (2 * h)
    const dz = (this.height(x, z + h) - this.height(x, z - h)) / (2 * h)
    // Split horizontal wind at a ridge between deflection and orographic lift.
    const reach = 1 / (1 + altitude / 65)
    const flow = s.wind * (1 + 0.19 * wave + 0.12 * cross) * (1 - 0.17 * reach)
    const curl = s.wind * (0.32 * cross - 0.11 * wave)
    let wx = a.x * flow - a.z * curl,
      wz = a.z * flow + a.x * curl
    const climb = (dx * wx + dz * wz) / (1 + dx * dx + dz * dz)
    wx -= 0.77 * reach * dx * climb
    wz -= 0.77 * reach * dz * climb
    // Tilted convective cores feed into long standing waves aloft.
    // The hills set their spacing. A crosswind bends the crest and
    // the ascending branch slows the mean flow. Follow a crest along
    // its length to climb or cross it to dive through its lee.
    // Most plumes disperse in the lower layer. Only the hottest part
    // of a core punches through into the stronger wind above it.
    const buoyancy = this.thermal(x, z, y)
    const core = this.wing * smooth(0.18, 0.57, buoyancy / Math.max(0.1, this.heating))
    const thermal = buoyancy * (1 - smooth(105, 330 + 311 * core, altitude))
    const upper = this.blocking * smooth(155, 337, altitude)
    let swell = 0
    if (upper > 0) {
      const along = u * a.x + v * a.z
      const across = u * a.z - v * a.x
      const high = (y - this.sea) * this.inv
      const front = 4.77 * along + this.waves[2] + 1.11 * sin(2.6 * across + this.waves[6])
      const strength = (upper * s.wind) / (1 + 0.051 * high * high)
      swell = strength * (1.07 * sin(front + 1.45 * high) + 0.18 * cross)
      wx -= a.x * swell * 0.304
      wz -= a.z * swell * 0.304
    }
    // Heat over exposed melt bends the same columns that carry the
    // ribbons and move the wing. Advection tilts their roots downwind.
    let vent = 0
    if (s.geothermal > 0.34) {
      const lee = altitude * 0.024 * s.wind
      const bed = this.bed(x - a.x * lee, z - a.z * lee)
      vent =
        smooth(0.34, 0.94, s.geothermal) *
        (1 - smooth(-0.84, 1.52, bed)) *
        (0.36 + 0.64 * clamp(-bed * 0.077))
      if (vent > 0) {
        const fault = fissure(x - a.x * lee, z - a.z * lee, s.seed)
        vent *= Math.min(14, s.convection) * reach * (1.35 - 0.63 * smooth(0.085, 0.39, fault))
      }
    }
    const vertical = vent + thermal + swell + 1.65 * climb * reach + 0.093 * wave * s.wind
    // Momentum transfers through the interface and decays with depth.
    // Deflection at the seabed lifts a current just as wind follows a ridge.
    if (this.sea > 0 && y < this.sea + 0.31) {
      const depth = this.sea - y
      const part = smooth(-0.31, 1.15, depth)
      const transfer = 0.31 / (1 + Math.max(0, depth) * 0.036)
      wx *= mix(1, transfer, part)
      wz *= mix(1, transfer, part)
      set(
        out,
        wx,
        mix(vertical, transfer * (0.87 * climb * reach + 0.37 * thermal + 0.057 * wave * s.wind), part),
        wz,
      )
      this.reef.flow(x, z, depth, altitude, dx, dz, out)
    } else set(out, wx, vertical, wz)
    this.arches?.flow(x, y, z, out)
    // A tangent at the foot of a cliff cannot see the pressure building
    // ahead of it. Sample the obstruction angle over two longer fetches.
    // Redirect the incident current uphill and leave a weaker descending
    // wake behind the crest. Heating strengthens the rising sheet.
    if (this.blocking > 0 && (!this.sea || y > this.sea)) {
      const along = this.ridgeSpan
      const near = this.height(x + a.x * 0.41 * along, z + a.z * 0.41 * along) - y
      const ridge = this.height(x + a.x * along, z + a.z * along) - y
      const rear = this.height(x - a.x * 0.77 * along, z - a.z * 0.77 * along) - y
      const angle = Math.max(near * 1.78, ridge) / along
      const contact = this.sea ? this.blocking * smooth(0, 3, y - this.sea) : this.blocking
      const uphill = contact * smooth(0, 0.97, angle)
      const lee = contact * smooth(0, 0.98, rear / along)
      const turn = uphill - 0.1 * lee * (1 - uphill)
      const into = out.x * a.x + out.z * a.z
      const loss = into * (0.43 + 0.06 * this.ridgeGain) * uphill
      out.x -= a.x * loss
      out.z -= a.z * loss
      out.y = out.y * (1 - 0.27 * uphill) + s.wind * turn * this.ridgeGain
      // A hollow shelters a pocket of warm air only when there
      // is a substantial lip both upwind and downwind. The feeding
      // stream accelerates up the throat and spills out at rim height.
      // Use the same three fetch samples as the ridge deflection.
      const shelter = (Math.min(near, ridge, rear) + altitude) / along
      if (shelter > 0.18 && this.heating > 0) {
        const throat =
          contact * smooth(0.18, 0.48, shelter) * smooth(-0.24, 0.17, Math.min(ridge, rear) / along)
        const plume = throat * Math.min(0.78 * this.heating, 1.12 * s.wind)
        const baffle = 1 - 0.31 * throat * smooth(0, 3, this.heating)
        out.x *= baffle
        out.z *= baffle
        out.y += plume * (1 - 0.38 * smooth(0, 14, out.y))
      }
    }
    return out
  }

  // Find an undisturbed shoreline or meadow on the sedimentary bed
  // first. Changing fault strength elsewhere must not shuffle every
  // launch candidate. Reject the site if the rock has displaced the
  // footing, obscured the approach or moved an arch over it.
  launch(): Launch {
    if (this.recurrence) return this.recurrence.launch()
    if (this.stress > 0) {
      const bed = new World({ ...this.spec, faulting: 0 })
      const site = bed.survey()
      const { x, z, y, yaw } = site
      const fx = sin(yaw),
        fz = -cos(yaw)
      let clear = !this.arches?.contains(x, y, z, 4)
      for (let d = -9; clear && d <= 49; d += 3) {
        const a = x + d * fx,
          b = z + d * fz
        const rise = this.height(a, b) - bed.height(a, b)
        clear = rise < (d === 0 ? 0.001 : 0.048 + 0.019 * Math.abs(d))
      }
      if (clear) return site
    }
    return this.survey()
  }

  // Select a view on the actual field. Nothing here changes the landscape.
  private survey(): Launch {
    const rng = random(this.spec.seed ^ 0xbadc0de)
    const n = v3(),
      wind = v3()
    let best = -Infinity,
      result = { x: 0, y: this.height(0, 0), z: 0, yaw: 0 }
    const sky = v3()
    const air = this.wing > 0.5
    const pack = this.pack > 0.4
    const submerged = this.sea > 4 && !pack
    // A cold mountain above a still-liquid pan offers a better
    // introduction to powder than the ice that may lie below it.
    const powder =
      !submerged &&
      !air &&
      this.spec.temperature < 1.6 &&
      this.spec.precipitation > 0.42 &&
      this.spec.temperature + 20 * this.spec.salinity >= 0.4 &&
      this.spec.salinity < 0.76
    const frozen =
      !air &&
      !submerged &&
      !powder &&
      classify(this.spec, -2, v3(0, 1, 0), this.sun, this.air, this.ground).ice > 0.39
    for (let i = 0; i < 380; i++) {
      const x = Math.round((rng() - 0.5) * 1400),
        z = Math.round((rng() - 0.5) * 1400)
      const y = this.height(x, z)
      if (
        pack
          ? y < this.sea + 0.26 || y > this.sea + 1.8
          : submerged
            ? this.sea - y < 3.75
            : !air && !powder && y > 1
      )
        continue
      this.normal(x, z, n)
      const minUp = pack ? 0.995 : submerged ? 0.59 : powder ? 0.959 : air ? 0.984 : 0.972
      if (n.y < minUp) continue
      if (this.arches?.contains(x, y, z, 4)) continue
      if (submerged || (air && !pack))
        this.windAt(x, submerged ? this.sea - Math.min(11.25, (this.sea - y) * 0.57) : y + 3, z, wind)
      if (submerged && air) this.windAt(x, this.sea + 11, z, sky)
      if (powder || frozen) this.surfaceAt(x, z, n, this.ground)
      // Reject a view only if even the best possible remaining terms
      // cannot win. Draw all headings in their original order so a
      // quicker search never changes an address or the next candidate.
      for (let j = 0; j < 10; j++) {
        const yaw = ((j + rng() * 0.4) * TAU) / 10
        const fx = sin(yaw),
          fz = -cos(yaw)
        const sample = (d: number, q = 0) => this.height(x + d * fx - q * fz, z + d * fz + q * fx)
        let score = 0
        if (pack) {
          // Favour a dry run into a channel, open water in the sun,
          // and distant walls. This ranks spawn points, never routes.
          const h = this.sea
          const light =
            (fx * this.sun.x + fz * this.sun.z) / Math.max(0.001, Math.sqrt(1 - this.sun.y * this.sun.y))
          const sunshine = light > 0.85 && this.sun.y > 0
          const upper = 152 * light + (sunshine ? 51 : 0) + 96 * 0.31 + 18 + 20 + 26 + 9
          if (upper < best - 1e-8) continue
          let sky = 1
          // Keep the sun in the view rather than just aiming its way.
          // Trace only promising candidates and stop at the first blocker.
          if (sunshine) {
            for (let d = 19; d < 403; d *= 1.43) {
              if (this.height(x + d * this.sun.x, z + d * this.sun.z) > y + d * this.sun.y + 1) {
                sky = 0
                break
              }
            }
          } else sky = 0
          const h48 = sample(48)
          const corridor = Math.min(h - sample(35), h - h48, h - sample(64))
          const opening = Math.min(h - sample(27), h - sample(54))
          const mountains = Math.max(sample(180, -68), sample(180, 68), sample(105, -63), sample(105, 63))
          const front = sample(125)
          const walls = Math.max(sample(77), h48, sample(38), sample(22), sample(110))
          const narrow = Math.max(sample(47, -18), sample(47, 18))
          const first = Math.min(sample(6), sample(12), sample(19))
          score =
            152 * light +
            51 * sky +
            Math.min(96, mountains - h) * 0.31 -
            3 * Math.max(0, walls - h - 4) -
            7 * Math.max(0, sample(-8) - y) -
            4 * Math.max(0, front - h - 19) -
            0.54 * Math.max(0, sample(240) - h - 56) +
            18 * smooth(-0.5, 2, corridor) +
            20 * smooth(-0.5, 3, opening) +
            26 * smooth(-1, 0.11, first - h) +
            9 * smooth(-1, 0.11, narrow - h) -
            5 * Math.abs(y - h - 0.66) -
            4 * Math.max(0, sample(13) - y - 1)
        } else if (submerged) {
          // Start inside a current, with room for a diving stroke and
          // an unobstructed ascent. Reward underwater headlands nearby.
          const level = this.sea
          const depth = level - y
          const waterline = level - 12
          const rising = this.wing * 1.7 * Math.max(0, sky.y - 3.7)
          const current =
            (3.8 - this.wing * 3.38) * (wind.x * fx + wind.z * fz) +
            5 * (fx * this.sun.x + fz * this.sun.z) +
            rising -
            0.45 * Math.abs(wind.y)
          const upper = 1.7 * 22 + 1.48 * 24 - 2.92 * Math.abs(depth - 16) + current
          if (upper < best - 1e-8) continue
          const clearing = Math.min(level - sample(12), level - sample(24), level - sample(43))
          const ridge = Math.max(sample(27, -16), sample(27, 16))
          const shelf = Math.max(sample(7, -6), sample(7, 6))
          const rise = Math.max(sample(-6), sample(-11))
          score =
            1.7 * Math.min(22, clearing) -
            2.92 * Math.abs(depth - 16) -
            3.17 * Math.max(0, rise - waterline) -
            0.55 * Math.abs(ridge - level) -
            0.96 * Math.abs(shelf - waterline + 4) +
            1.48 * Math.min(24, level - sample(54)) +
            current
        } else if (powder) {
          const quality = this.ground.powder
          if (quality * 135 + 0.34 * y + 0.18 * 120 < best - 1e-8) continue
          const left = sample(105, -63),
            right = sample(105, 63),
            front = sample(125)
          const dip1 = y - sample(16),
            dip2 = y - sample(42),
            dip3 = y - sample(84)
          // Look for a downhill shoulder. An immediate cliff would
          // bypass contact and hide how snow builds up under the edges.
          score =
            quality * 135 +
            0.34 * y -
            4.1 * Math.abs(dip1 - 5.3) -
            2.4 * Math.abs(dip2 - 17) -
            0.75 * Math.abs(dip3 - 34) +
            0.18 * Math.min(120, left + right) -
            Math.max(0, front - y) -
            6 * Math.max(0, sample(-8) - y - 2)
        } else if (air) {
          const left = sample(105, -63),
            right = sample(105, 63),
            front = sample(125)
          const ridge = Math.max(0, sample(4) - y, sample(9) - y, sample(16) - y, sample(30) - y)
          const channel = Math.min(left, right) * 0.42 + Math.max(left, right) * 0.17
          const tail = wind.x * fx + wind.z * fz
          const upper =
            0.05 * y +
            0.84 * Math.min(128, y) +
            0.44 * Math.min(122, y - front) +
            channel -
            22 * ridge +
            0.74 * Math.min(45, y) +
            wind.y * 2.4 -
            9 * Math.abs(tail - 2.8) +
            132 * 0.28
          if (upper < best - 1e-8) continue
          score =
            0.05 * y +
            0.84 * Math.min(128, y - sample(60)) +
            0.44 * Math.min(122, y - front) +
            channel -
            22 * ridge
          score +=
            0.74 * Math.min(45, y - sample(27)) +
            wind.y * 2.4 -
            9 * Math.abs(tail - 2.8) +
            Math.min(sample(245), 132) * 0.28
          score -= Math.max(0, sample(-6) - y - 1) * 11 + 3 * Math.max(0, y - sample(8) - 1.9)
        } else if (frozen) {
          // Gliding on blades needs space to push and recover. Seek a broad
          // patch of actual ice with contrasting banks. A ramp straight
          // ahead, desirable in slush, would end the first stride here.
          const left = sample(105, -63),
            right = sample(105, 63),
            front = sample(125)
          const upper =
            82 * this.ground.ice +
            0.54 * Math.min(77, Math.max(left, right)) +
            0.31 * Math.min(79, Math.abs(left - right)) +
            0.29 * 112 +
            0.14 * 85 -
            21 * Math.min(12, front)
          if (upper < best - 1e-8) continue
          const ledge = Math.max(
            sample(-9),
            sample(14),
            sample(29),
            sample(44),
            sample(59),
            sample(74),
            sample(89),
          )
          const ridge = Math.max(sample(106), front, sample(143), sample(161), sample(179), sample(197))
          const elbow = Math.max(
            sample(45, -18),
            sample(45, 18),
            sample(86, -23),
            sample(86, 23),
            sample(137, -25),
            sample(137, 25),
          )
          const valley = Math.max(left, right)
          score =
            82 * this.ground.ice +
            0.54 * Math.min(valley, 77) +
            0.31 * Math.min(79, Math.abs(left - right)) +
            0.29 * Math.min(112, Math.max(sample(222, -65), sample(222, 65))) +
            0.14 * Math.min(85, sample(261)) -
            58 * Math.min(10, ledge) -
            21 * Math.min(12, ridge) -
            3 * Math.min(21, elbow)
        } else {
          // Prefer an open pan with one bank, a convex shoulder and a
          // visible landing. Only the initial viewpoint is selected.
          const near = sample(27)
          const upper = 14 + 0.6 * 32 + 0.32 * 72 + 6 * 5 - 15 * y - 7 * near
          if (upper < best - 1e-8) continue
          const b = sample(54),
            c = sample(72),
            d = sample(90),
            e = sample(110),
            f = sample(139)
          const rise = Math.max(0, c - (b + d) * 0.5, d - (c + e) * 0.5, e - (d + f) * 0.5)
          const penalty = 2 * Math.abs(12 - Math.max(c, d, e)) + 2 * f + 6 * (5 - Math.min(5, rise))
          if (upper - penalty < best - 1e-8) continue
          score =
            Math.min(14, Math.max(sample(65, -14), sample(65, 14))) +
            0.6 * Math.min(32, Math.abs(sample(110, 25) - sample(110, -25))) +
            0.32 * Math.min(72, Math.max(sample(176, -47), sample(176, 47))) +
            6 * Math.min(5, rise) -
            2 * Math.abs(12 - Math.max(c, d, e)) -
            2 * f -
            15 * y -
            7 * near -
            2 * sample(38)
        }
        if (score > best) {
          best = score
          result = { x, y: submerged ? this.sea - Math.min(11.25, (this.sea - y) * 0.57) : y, z, yaw }
        }
      }
    }
    return result
  }
}
