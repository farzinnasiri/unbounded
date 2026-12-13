import type { Signature } from './config'
import { smooth } from './math'

// Four bounded design coefficients. They reuse the mass transport
// parameters of the bed and atmosphere. They drive an illustrated
// palette and approximate light loss along a submerged path.
export function optics(s: Signature) {
  const loose = s.erosion * (1 - s.hardness)
  const frost = smooth(-3.5, -18, s.temperature) * (1 - 0.61 * smooth(0.71, 3.5, s.density))
  const dust =
    smooth(0.06, 0.29, (loose * (1 - s.precipitation) * s.wind) / 9) *
    smooth(-3, 12, s.temperature) *
    (1 - smooth(0.25, 0.9, s.geothermal))
  const runoff = loose * s.precipitation * (0.63 + 0.055 * s.wind)
  // The slow water under a cold cap lets suspended sediment settle.
  const silt =
    smooth(0.119, 0.48, runoff + 0.42 * s.geothermal) * (0.17 + 0.83 * smooth(-3, 10, s.temperature))
  const minerals = smooth(0.23, 0.535, s.salinity) * (1 - 0.88 * silt)
  return { frost, dust, silt, minerals }
}
