import type { Signature } from './config'
import { cell, clamp, smooth, type V3 } from './math'
import { cos, sin } from './numeric'

// A stream function in the prevailing wind frame. A contour is an
// unbroken path through the water. Its rotated gradient is tangent
// to the contour and faster where the contours crowd together.
// Keep the phase and the deposits in sync with render/elevation.ts.
function phase(along: number, across: number, phi: number, theta: number) {
  return (
    19.8 * across +
    1.48 * sin(7.21 * along + phi) -
    0.56 * sin(15.71 * along - 5.73 * across + theta) +
    1.11 * sin(6.53 * across + theta) +
    0.47 * sin(3.21 * along + 7.13 * across)
  )
}

export class Reef {
  readonly growth: number
  readonly mineral: number
  private readonly seed: number
  readonly tide: number
  readonly phi: number
  readonly theta: number
  private readonly inv: number

  constructor(
    s: Signature,
    readonly sea: number,
    private readonly axis: V3,
  ) {
    this.seed = s.seed
    this.mineral =
      smooth(16, 29, sea) *
      smooth(9, 53, s.relief) *
      (0.65 + 0.35 * s.hardness) *
      (1 - 0.77 * smooth(0.56, 0.74, s.geothermal))
    this.inv = 1 / s.wavelength
    this.phi = (s.seed & 255) * 0.02454
    this.theta = ((s.seed >>> 8) & 255) * 0.02454
    // A sheltered, flooded shelf accretes in warm water. Frozen or
    // boiling basins and an experiment with zero relief stay bare.
    this.growth =
      smooth(6, 27, sea) *
      smooth(4, 45, s.relief) *
      smooth(0.25, 14, s.temperature) *
      (1 - smooth(34, 49, s.temperature)) *
      (1 - smooth(0.48, 0.61, s.geothermal)) *
      (1 - 0.37 * s.salinity)
    this.tide =
      smooth(3.1, 17, sea) *
      Math.min(12.5, 1.19 * s.wind) *
      (0.73 + 0.46 * s.salinity + 0.17 * clamp(s.density))
  }

  channel(x: number, z: number) {
    const a = this.axis
    const u = (x * a.x + z * a.z) * this.inv
    const v = (z * a.x - x * a.z) * this.inv
    return cos(phase(u, v, this.phi, this.theta))
  }

  private pinnacle(u: number, v: number, flute: number, fine: number) {
    // Mineral chimneys grow through weaknesses in the drowned shelf.
    // The vent and its shorter broken twin taper off inside one cell.
    const a = u * 4.31 + 0.09 * flute
    const b = v * 4.31 + 0.068 * fine
    const i = Math.floor(a),
      j = Math.floor(b)
    const word = cell(this.seed + 267, i, j)
    if ((word & 255) < 82) return 0
    const x = a - i - 0.41 - (0.165 * ((word >>> 8) & 255)) / 255
    const z = b - j - 0.347 - (0.108 * ((word >>> 16) & 255)) / 255
    if (Math.abs(x) > 0.406 || z < -0.34 || z > 0.54) return 0
    const arc = x + 0.31 * z * (word & 1 ? 1 : -1)
    const cap = Math.max(Math.abs(arc) * 0.77, Math.abs(z), 0.61 * (Math.abs(arc) + Math.abs(z))) - 0.176
    const spur = Math.max(Math.abs(arc + 0.086), Math.abs(z - 0.231) * 1.31) - 0.093
    const radius = Math.min(cap, spur + 0.016) + 0.015 * fine
    const weight = (word >>> 24) / 255
    const foot = smooth(0.133, 0.027, radius)
    const column = smooth(0.062, -0.01, radius)
    const high = smooth(-0.009, -0.043, radius)
    const flare = 0.21 * foot + 0.592 * column + 0.197 * high
    return (
      flare *
      (0.62 + 0.38 * weight) *
      (1 - 0.32 * smooth(0.107, 0.252, z)) *
      smooth(0.406, 0.34, Math.abs(x))
    )
  }

  deposit(x: number, z: number, bed: number, flute: number, fine: number, region: number) {
    const depth = this.sea - Math.max(0, bed)
    if (depth <= 3.2) return bed
    // Quiet water grows rings, shelves and broken companion columns.
    // The highest flux scours their middle out to open navigable cuts.
    const flow = this.channel(x, z)
    const lee = 1 - smooth(0.04, 0.78, flow)
    const mass = 0.68 * flute + 0.32 * fine + 0.33 * region - 0.15 * flow
    const base = smooth(-0.61, 0.13, mass)
    const rim = smooth(-0.24, 0.07, mass) * (1 - 0.76 * smooth(0.24, 0.58, mass))
    const cup = smooth(-0.46, 0.48, fine) * smooth(-0.37, 0.15, mass)
    const height = this.growth * smooth(3.2, 9.7, depth) * Math.min(53, depth - 1.83)
    const axis = this.axis
    const tall = this.mineral * smooth(3.2, 13, depth) * Math.min(64, depth - 1.94)
    const chimney =
      tall *
      (0.19 + 0.81 * lee) *
      this.pinnacle(
        (x * axis.x + z * axis.z) * this.inv,
        (z * axis.x - x * axis.z) * this.inv,
        flute,
        fine,
      )
    const crown = height * (0.093 * base + lee * (0.64 * rim + 0.238 * cup))
    const crest = crown + chimney * (1 - crown / Math.max(1, depth - 1.5))
    return bed + crest + Math.max(0, -bed) * smooth(0, 0.42, crest)
  }

  // Add a current below the breaking layer. A thin return flow runs
  // along the back of a bar. Rising rock turns some of the horizontal
  // flow upwards and slows it down. No thrust is applied to the player.
  flow(x: number, z: number, depth: number, altitude: number, dx: number, dz: number, out: V3) {
    if (!this.tide || depth <= 1.55 || altitude < 0.01) return
    const a = this.axis
    const u = (x * a.x + z * a.z) * this.inv
    const v = (z * a.x - x * a.z) * this.inv
    const c = cos(phase(u, v, this.phi, this.theta))
    const main = smooth(0.09, 0.97, c)
    const lee = smooth(-0.41, -0.98, c)
    if (main === lee) return
    const cross = cos(15.71 * u - 5.73 * v + this.theta)
    const long = cos(3.21 * u + 7.13 * v)
    const du = (1.48 * 7.21 * cos(7.21 * u + this.phi) - 0.56 * 15.71 * cross + 0.47 * 3.21 * long) / 19.8
    const dv =
      1 + (0.56 * 5.73 * cross + 1.11 * 6.53 * cos(6.53 * v + this.theta) + 0.47 * 7.13 * long) / 19.8
    const band = smooth(1.55, 6.9, depth) * smooth(0, 3.27, altitude)
    const speed = this.tide * band * (main - 0.39 * lee) * (1 - 0.72 * smooth(22, 74, depth))
    const vx = speed * (a.x * dv + a.z * du)
    const vz = speed * (a.z * dv - a.x * du)
    const up = (vx * dx + vz * dz) / (1 + dx * dx + dz * dz)
    const bank = 1 - smooth(0, 22, altitude)
    out.x += vx - bank * up * dx
    out.z += vz - bank * up * dz
    out.y += up * bank
  }
}
