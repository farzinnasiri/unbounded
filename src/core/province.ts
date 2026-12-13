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
