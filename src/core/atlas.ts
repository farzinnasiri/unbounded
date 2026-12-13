import { type Signature, signature, titles } from './config'
import { iceCover, liquidLevel } from './fluid'
import { clamp, hash, mix, random, smooth } from './math'

// A code samples independent properties of a planet. The map below is a
// deliberately playable range of each field, not a list of world types.
// Keep the sample order stable. A shared JSON stores every derived value.
export function synthesize(code: number): Signature {
  if (!Number.isInteger(code) || code < 0 || code > 0xffffffff)
    throw Error('Expected a 32-bit world code')
  const sample = random(code ^ 0x4c494748)
  const mass = sample(),
    sun = sample(),
    heat = sample(),
    water = sample(),
    salts = sample()
  const mantle = sample(),
    gas = sample(),
    rotation = sample(),
    age = sample(),
    stress = sample()
  const gravity = 4.82 + 8.78 * mass
  const geothermal = smooth(0.56, 0.99, heat)
  const vapor = smooth(0.31, 0.9, geothermal)
  const inventory = clamp(water * 1.14 + 0.14 * (1 - sun))
  const pressure = clamp(0.65 * gas + 0.24 * mass + 0.25 * inventory - 0.16 * sun)
  const density = 0.15 + 3.46 * smooth(0.06, 0.9, pressure)
  const temperature = clamp(-35 + 63 * sun + 11 * pressure + 40 * geothermal, -49, 63)
  const precipitation = clamp((0.078 + 0.93 * inventory + 0.16 * pressure) * (1 - 0.96 * vapor))
  const salinity = clamp(0.024 + 0.79 * salts * (1 - 0.46 * water) + 0.16 * sun) * (1 - 0.91 * vapor)
  const solvent = smooth(-4, 1.3, temperature + 20 * salinity)
  const retained = (16 + 67 * water) * smooth(0.65, 0.94, inventory) * solvent * (1 - vapor)
  // Trace water stays in the salt film and the pore network. Only
  // enough free water to fill a basin forms a separate fluid volume.
  const tide = retained > 5 ? retained : 0
  const wind = 1.48 + rotation * (7.2 + 6 * pressure) + 2.64 * geothermal
  const convection = 1.2 + 8.52 * pressure + 3.8 * sun + 7.86 * geothermal
  const lift = 0.29 + 0.89 * smooth(0.28, 2.4, density)
  const drag = 0.236 + 0.46 * pressure + 0.32 * age
  const hardness = clamp(0.068 + 0.81 * mantle + 0.193 * geothermal - 0.085 * age)
  const erosion = clamp(0.061 + 0.45 * age + 0.21 * inventory + 0.14 * rotation - 0.19 * geothermal)
  const relief = (56 + 103 * stress + 34 * geothermal) * (1 - 0.24 * erosion)
  const wavelength = (222 + 185 * sample()) * (0.96 + 0.13 * stress)
  const basin = clamp(0.15 - 0.35 * hardness - 0.32 * stress + 0.16 * inventory, -0.63, 0.43)
  const haze = clamp(0.35 + 0.56 * pressure + 0.211 * inventory + 0.342 * vapor, 0.28, 1.52)
  const friction = mix(
    0.013,
    0.112,
    clamp(0.18 + 0.58 * hardness + 0.29 * (1 - precipitation) - 0.54 * geothermal),
  )
  const s: Signature = {
    version: 6,
    recursion: 0,
    roundness: 0,
    polarity: 0,
    specificGravity: 1,
    viscosity: 1,
    freezeAt: 0,
    seed: code,
    atlas: code,
    family: density * lift > 1 ? 'wind' : 'salt',
    gravity,
    temperature,
    precipitation,
    salinity,
    geothermal,
    tide,
    density,
    friction,
    wind,
    convection,
    lift,
    drag,
    wavelength,
    relief,
    uplift: 0.31 + 0.65 * stress + 0.31 * geothermal,
    faulting: clamp(0.33 + 0.49 * stress + 0.34 * hardness - 0.25 * erosion),
    undercut:
      smooth(
        0.16,
        0.71,
        erosion * (0.49 + 0.53 * hardness) + 0.016 * wind + 0.14 * salinity - 0.21 * geothermal,
      ) * 0.82,
    warp: 0.245 + 0.874 * sample(),
    erosion,
    basin,
    hardness,
    haze,
    bearing: 360 * sample(),
    hour: 7.08 + 10.51 * sample(),
  }
  // Reserve the low address space for the original geological continuum.
  // Across the upper octants, change the generator itself. The same
  // recurrence can coexist with vacuum, heavy surf or a volatile ocean.
  if (code >= 0xa0000000) {
    const order = sample(),
      curvature = sample(),
      solvent = sample(),
      inertia = sample()
    s.recursion = 0.48 + 0.52 * order
    s.roundness = smooth(0.18, 0.82, curvature)
    s.gravity = 1.94 + 4.23 * mass
    // Weak gravity under intense sunlight lets the atmosphere escape.
    // The remaining gas sustains both lift and the visible currents.
    // At the limit, leaps follow the local potential without a wing.
    const retainedAir = 1 - smooth(0.39, 0.67, sun - 0.68 * mass - 0.38 * gas)
    s.density = (1.32 + 1.93 * pressure) * retainedAir
    s.lift = 0.88 + 0.66 * gas
    s.drag = 0.18 + 0.28 * age
    s.family = s.density * s.lift > 1 ? 'wind' : 'salt'
    s.geothermal *= 0.24
    s.haze = 0.12 + (0.25 + 0.39 * pressure) * retainedAir
    s.relief = 18 + 62 * stress
    s.wind = (3.2 + 11 * rotation) * retainedAir
    s.convection = (8.5 + 13.4 * order) * retainedAir
    s.friction = 0.015 + 0.035 * mantle
    s.hour = 7.16 + 9.84 * sun
    s.precipitation = (0.58 + 0.34 * inventory) * retainedAir
    s.specificGravity = 0.095 + 2.16 * solvent * solvent
    s.viscosity = 0.05 + 1.58 * inertia * inertia
    s.freezeAt = -257 + 282 * sample()
    s.temperature = Math.min(65, s.freezeAt + 5.2 + 27 * heat)
    s.tide = water > 0.62 - 0.38 * s.roundness ? (21 + 48 * water) * smooth(0, 0.55, retainedAir) : 0
    s.basin = 0.08 + 0.36 * (1 - stress)
    const polarity = sample() * 2 - 1
    s.polarity = Math.sign(polarity) * (0.32 + 0.68 * Math.abs(polarity)) * (0.54 + 0.46 * s.roundness)
    s.undercut = 0
  }
  return signature(s)
}

// These are observations used for naming and short UI hints. A cold,
// windy ocean can contain ice, open water and enough lift for flight.
export function region(s: Signature) {
  if (s.recursion > 0) return s.roundness > 0.72 ? 'Orrery' : s.roundness < 0.28 ? 'Lattice' : 'Prism'
  if (iceCover(s) > 0.4) return 'Floes'
  if (liquidLevel(s) > 3.75) return 'Sea'
  if (s.geothermal > 0.658) return 'Caldera'
  if (s.temperature - s.freezeAt + 20 * s.salinity < 0.4 && s.precipitation + 0.22 * s.salinity > 0.44)
    return 'Ice'
  if (s.temperature - s.freezeAt < 1.6 && s.precipitation > 0.42) return 'Snow'
  if (s.density * s.lift > 0.96) return 'Sky'
  if (s.precipitation + 0.22 * s.salinity > 0.46) return 'Salt'
  return 'Mesa'
}
const onset = [
  'A',
  'Se',
  'O',
  'Le',
  'Am',
  'Au',
  'Ve',
  'Ri',
  'Aza',
  'Mio',
  'Ta',
  'Sio',
  'U',
  'No',
  'Koa',
  'Ka',
  'Lo',
  'Re',
  'Za',
  'Fi',
  'Me',
  'Te',
  'Oro',
  'Ne',
  'Yu',
  'Sa',
  'Vi',
  'Ky',
  'Es',
  'I',
  'Is',
  'Ca',
]
const coda = [
  'ra',
  'lo',
  'ri',
  'sa',
  'ki',
  'mi',
  'no',
  'ru',
  'raï',
  'na',
  'ren',
  'va',
  'tea',
  'ten',
  'sen',
  'so',
  'nu',
  'ne',
  'lia',
  'ro',
  'mel',
  'lu',
  'naï',
  'la',
  'ma',
  'shi',
  'lin',
  'ta',
  'va',
  'rin',
  'lis',
  'ra',
]
export function placeName(s: Signature) {
  if (s.atlas === undefined) return titles[s.family]
  const word = hash(s.atlas ^ 0x1354bd)
  return onset[word & 31] + coda[(word >>> 5) & 31]
}
export const chartTitle = (s: Signature) =>
  s.atlas === undefined ? placeName(s) : placeName(s) + ' ' + region(s)
