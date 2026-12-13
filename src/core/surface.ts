import type { Signature } from './config'
import { cell, clamp, dot, mix, smooth, type V3 } from './math'

// A contact is a mixture. The name is only for diagnostics. Steering,
// drag, footsteps and pigment all use the continuous amounts.
export function surface() {
  return { temperature: 0, brine: 0, ice: 0, powder: 0, melt: 0, stone: 1, grip: 0, bite: 1, plough: 0 }
}
export type Surface = ReturnType<typeof surface>
export function substance(m: Surface) {
  if (m.brine > 0.5) return 'Brine'
  if (m.ice > 0.5) return 'Ice'
  if (m.powder > 0.5) return 'Powder'
  if (m.melt > 0.5) return 'Lava'
  return 'Rock'
}

// Linear interpolation over a skew triangular lattice keeps the sharp
// changes of direction where fractures cross. Two wavelengths give
// broad runs of melt and the subsidiary cracks between pieces of crust.
// Mirror in render/caldera.ts for the height kernel and fragment shader.
function stress(seed: number, u: number, v: number) {
  const x = Math.floor(u),
    z = Math.floor(v)
  const a = u - x,
    b = v - z
  const side = a > b ? cell(seed, x + 1, z) : cell(seed, x, z + 1)
  return (
    (cell(seed, x, z) * (1 - Math.max(a, b)) +
      side * Math.abs(a - b) +
      cell(seed, x + 1, z + 1) * Math.min(a, b)) /
      2147483648 -
    1
  )
}
export function fissure(x: number, z: number, seed: number) {
  const u = 0.0097 * x + 0.0053 * z
  const v = 0.0141 * z - 0.0043 * x
  const seam = stress(seed + 83, u, v)
  const chip = stress(seed + 84, 0.0223 * x - 0.019 * z, 0.0281 * z + 0.0218 * x)
  const cut = Math.abs(seam + 0.184 * chip)
  const branch = 1.47 * Math.abs(chip) + 0.089 + 0.156 * Math.abs(seam)
  return Math.min(cut, branch)
}

// Salt depresses the freezing point in the basin. Upland snow is
// deposited from fresh precipitation. It sticks in sheltered hollows
// and is scoured from exposed slopes. Wind points downwind.
// These coefficients also appear in surfacePhase in the terrain shader.
export function classify(
  s: Signature,
  bed: number,
  n: V3,
  sun: V3,
  axis: V3,
  out: Surface,
  pack = 0,
  level = 0,
  x = 0,
  z = 0,
) {
  const alt = Math.max(0, bed)
  const temp = s.temperature - 0.053 * alt + 2.8 * dot(n, sun) - 1.4
  const heat = smooth(0.34, 0.94, s.geothermal)
  const pool = (1 - smooth(0, 0.38, bed)) * smooth(0.21, 0.76, s.precipitation + 0.22 * s.salinity)
  const magma = heat * (1 - smooth(-0.84, 1.52, bed))
  const frozen = 1 - smooth(-1.85, 1.35, temp - s.freezeAt + 20 * s.salinity)
  const wet = pool * (1 - magma)
  const drift = dot(n, axis) * Math.min(1, s.wind * 0.14)
  const hold = smooth(0.68, 0.977, n.y + 0.18 * drift)
  const snow =
    smooth(0.18, 0.83, s.precipitation) * (1 - smooth(-2.2, 1.8, temp - s.freezeAt)) * (1 - heat)
  out.temperature = temp
  out.melt = magma > 0 ? magma * (1 - 0.61 * smooth(0.061, 0.4, fissure(x, z, s.seed))) : 0
  out.brine = wet * (1 - frozen)
  out.powder = (1 - pool) * snow * hold * smooth(0.036, 1.25, alt)
  out.ice = wet * frozen + (1 - pool) * snow * (1 - hold) * smooth(0.37, 0.68, n.y) * 0.86
  if (pack > 0) {
    // Freshwater ice is exposed on the lids and lips. The wind-
    // sheltered upper shelves retain a cap of resisting powder.
    const cap = pack * smooth(-0.7, 0.28, bed - level) * (1 - smooth(1.51, 2.4, bed - level))
    out.ice = mix(out.ice, 1, cap)
    out.powder *= 1 - cap
  }
  out.stone = clamp(1 - out.brine - out.powder - out.ice - out.melt)
  // Powder resists displacement, but lets the edge bite. Glassy ice
  // has weak lateral purchase. A hot viscous film damps sideways skid.
  const rock = 1 + (1 - s.hardness) * 3.65 + 0.68 * (1 - n.y)
  out.grip =
    s.friction * (out.stone * rock + out.brine + 0.244 * out.ice + 3.1 * out.powder + 4.4 * out.melt)
  out.bite = 1 - 0.63 * out.ice + 0.22 * out.powder + 0.12 * out.stone + 0.31 * out.melt
  out.plough = smooth(0, 0.019, s.friction) * (0.0046 * out.powder + 0.009 * out.melt)
  return out
}

export function edgeResponse(m: Surface, edge: number, speed: number) {
  return mix(1, m.bite + 0.37 * m.ice * edge, smooth(1.7, 9, speed))
}
