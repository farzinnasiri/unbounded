import { cell, smooth, mix } from './math'
// Neighbouring groups of mountains share a deeper structure. An
// eroded fold raises a scarp; increasing heat and strain collapse its
// interior and leave a broken rim. A warped, compact support and C1
// edges prevent steps at the boundary of the coarse sampling grid.
export function uplift(
  x: number,
  z: number,
  stress: number,
  heat: number,
  seed: number,
  flute: number,
  age: number,
) {
  const u = 0.246 * x + 0.107 * z
  const v = 0.246 * z - 0.107 * x
  const i = Math.floor(u),
    j = Math.floor(v)
  const h = cell(seed + 53, i, j)
  const X = u - i,
    Z = v - j
  const fx = X - 0.31 - (0.38 * (h & 255)) / 255
  const fz = Z - 0.31 - (0.38 * ((h >>> 8) & 255)) / 255
  if (fx * fx + fz * fz > 0.34) return 0
  const shape = ((h >>> 16) & 63) / 63
  const offset = ((h >>> 22) & 31) / 31
  const tilt = (h >>> 27) / 31
  const dx = fx + 0.6 * (tilt - 0.5) * fz
  const dz = fz * (0.933 + shape * 0.839)
  const r = Math.sqrt(dx * dx + dz * dz) + 0.017 * flute * (1 - age)
  const size = 0.201 + 0.17 * offset
  const c = r / size
  if (c >= 1.13) return 0
  const edge = smooth(0, 0.134, Math.min(X, 1 - X, Z, 1 - Z))
  const outer = smooth(1.13, 0.342, c)
  const crater = smooth(0.568, 0.076, c)
  const collapse = smooth(0.33, 0.9, shape + 0.6 * heat)
  const breakage = smooth(0.07, 0.94, 0.39 + 0.54 * tilt - 1.42 * dx + 0.64 * flute)
  const head = 1.44 * outer * (0.37 + 0.63 * breakage) - crater * (0.29 + 1.91 * collapse)
  const dip = smooth(1.02, 0.58, c) * (0.59 + 0.34 * flute)
  return stress * edge * mix(-dip, head, smooth(0.043, 0.39, tilt + 0.23 * heat))
}

// A tilted, resistant bed breaks across strike. Use a distance to the
// exposed scarp to grade the talus, two weaker seams and the hard cap.
// Subsidence at a crossing fracture can leave a deep passage between
// the two pieces. A warped outer envelope masks every cell boundary.
export function faultBlock(
  u: number,
  v: number,
  seed: number,
  stress: number,
  hardness: number,
  age: number,
  flute: number,
  grain: number,
  base: number,
  datum: number,
) {
  if (stress <= 0 || base <= datum) return base
  const x = 0.566 * u + 0.237 * v
  const z = 0.566 * v - 0.237 * u
  const i = Math.floor(x),
    j = Math.floor(z)
  const h = cell(seed + 197, i, j)
  const yieldAt = (h & 255) / 255
  // Hard beds under compression resist planing. They can shear
  // into several narrow stacks above the more erodible basin.
  const slip = (h >>> 24) / 255
  const stack = smooth(0.46, 0.79, hardness) * smooth(0.63, 0.29, age) * smooth(0.12, 0.39, slip)
  const exposed = 0.73 + 0.236 * stack
  if (yieldAt > exposed) return base
  const rate = ((h >>> 8) & 255) / 255
  const angle = ((h >>> 16) & 255) / 255 - 0.5
  const dx = x - i - 0.5,
    dz = z - j - 0.5
  const edge = Math.max(Math.abs(dx), Math.abs(dz))
  if (edge > 0.477) return base
  const long = dx + 0.76 * angle * dz
  const cross = dz - 0.76 * angle * dx
  const a = h & 1 ? long : cross
  const b = h & 1 ? cross : -long
  const along = a - 0.09 * angle
  const fracture = b + 0.037 * flute - 0.093 * angle + 0.018 * grain * (1 - age)
  const width = 0.043 + 0.129 * slip + stack * (0.024 + 0.026 * flute)
  const extent = 0.245 + 0.123 * rate + 0.032 * stack
  const end = Math.abs(along) - extent
  const side = Math.abs(fracture) - width
  const plane = Math.max(end, side, 0.68 * (end + side + 0.052))
  const joint = Math.abs(b - 0.52 * a + 0.21 * angle + 0.018 * grain - 0.094)
  const distance = Math.max(plane, -0.162 + stack * (0.12 + 0.079 * rate) - joint)
  if (distance >= 0.157) return base
  const crossing = Math.abs(a + 0.48 * b - 0.223 * angle - 0.015 * flute)
  const notch = smooth(0.008 + 0.036 * rate, 0.049 + 0.045 * rate, crossing)
  const split = smooth(0.11, 0.61, slip + 0.37 * hardness) * (1 - notch)
  const retreat = age * 0.037
  const skirt = smooth(0.157, 0.013, distance)
  const stair = smooth(0.081 + retreat, 0.038, distance + 0.013 * grain)
  const cap = smooth(0.024 + retreat, -0.009, distance)
  const upper = smooth(-0.015, -0.029, distance + 0.014 * flute)
  const layer = 0.16 * skirt + 0.19 * stair + 0.54 * cap + 0.11 * upper
  const pitch = 0.87 * along * (rate - 0.45) + 0.11 * b
  const displacement = stack * (0.6 + 0.89 * slip + 0.37 * angle)
  const lift =
    (0.41 + rate * 0.87 + 0.28 * hardness + displacement + pitch + 0.029 * flute + 0.007 * grain) * layer
  const root = stress * smooth(exposed, exposed - 0.32, yieldAt) * smooth(0.477, 0.35, edge)
  // Move the entire section, including its submerged foot. A fault
  // meeting a pre-existing summit cannot erode that summit away.
  const rock = lift * (1 - 0.98 * split)
  const blend =
    root * skirt * (1 - 0.64 * split) * smooth(0, 0.104 + 0.17 * age - 0.07 * stack, base - datum)
  return mix(base, Math.max(base, rock), blend)
}
