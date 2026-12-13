export type Family = 'salt' | 'wind'
export const titles = { salt: 'Salt Print', wind: 'Wind Loom' } as const
// A version 1 address carries the geometry and air laws. When read, its
// preset supplies the missing surface laws. Addresses before version 3
// keep their original height field by disabling regional uplift.
// Version 4 added undercuts, 5 fault blocks and 6 independent geometry
// and solvent properties. Old signatures keep their water and bed.
const dimensions = {
  recursion: [0, 1],
  roundness: [0, 1],
  polarity: [-1, 1],
  specificGravity: [0.06, 2.6],
  viscosity: [0.035, 3.5],
  freezeAt: [-265, 65],
} as const
const terrestrial = {
  recursion: 0,
  roundness: 0,
  polarity: 0,
  specificGravity: 1,
  viscosity: 1,
  freezeAt: 0,
}
const surfaceLaws = {
  temperature: [-270, 65],
  precipitation: [0, 1],
  salinity: [0, 1],
  geothermal: [0, 1],
  tide: [0, 280],
} as const
// SI units. Wind bearing is the direction air moves toward, clockwise from -Z.
export const ranges = {
  gravity: [1, 26],
  friction: [0, 0.9],
  density: [0, 5],
  wind: [0, 32],
  bearing: [0, 360],
  convection: [0, 24],
  lift: [0, 2],
  drag: [0, 2],
  wavelength: [100, 640],
  relief: [0, 235],
  warp: [0, 1.6],
  erosion: [0, 1],
  basin: [-0.9, 0.8],
  hardness: [0, 1],
  haze: [0.1, 2.5],
  hour: [0, 24],
  uplift: [0, 1.4],
  faulting: [0, 1],
  undercut: [0, 1],
  ...surfaceLaws,
  ...dimensions,
} as const
export type Law = keyof typeof ranges
// Atlas addresses describe a generated set of laws. The terrain seed may
// be edited independently in the lab. Neither label controls simulation.
export type Signature = { version: 6; family: Family; seed: number; atlas?: number } & Record<Law, number>
export const defaults: Record<Family, Signature> = {
  salt: {
    version: 6,
    ...terrestrial,
    family: 'salt',
    seed: 421,
    gravity: 10.2,
    friction: 0.018,
    density: 0.38,
    wind: 3.2,
    bearing: 245,
    convection: 1,
    lift: 0.32,
    drag: 0.27,
    wavelength: 259,
    relief: 73,
    uplift: 0.82,
    faulting: 0.74,
    undercut: 0.61,
    warp: 0.81,
    erosion: 0.44,
    basin: -0.07,
    hardness: 0.12,
    haze: 0.76,
    hour: 10,
    temperature: -3.4,
    precipitation: 0.88,
    salinity: 0.81,
    geothermal: 0,
    tide: 0,
  },
  wind: {
    version: 6,
    ...terrestrial,
    family: 'wind',
    seed: 136,
    gravity: 8.35,
    friction: 0.19,
    density: 2.7,
    wind: 8,
    bearing: 212,
    convection: 14.5,
    lift: 1.05,
    drag: 0.74,
    wavelength: 349,
    relief: 133,
    uplift: 0.87,
    faulting: 0.94,
    undercut: 0.67,
    warp: 1.08,
    erosion: 0.29,
    basin: -0.39,
    hardness: 0.79,
    haze: 1.12,
    hour: 16.25,
    temperature: 23,
    precipitation: 0.16,
    salinity: 0.04,
    geothermal: 0,
    tide: 0,
  },
}
export function signature(value: unknown): Signature {
  if (!value || typeof value !== 'object') throw new Error('Expected a world object')
  const s = value as Omit<Signature, 'version'> & { version: number }
  if (
    (s.version !== 1 &&
      s.version !== 2 &&
      s.version !== 3 &&
      s.version !== 4 &&
      s.version !== 5 &&
      s.version !== 6) ||
    (s.family !== 'salt' && s.family !== 'wind')
  )
    throw new Error('Unknown world or version')
  if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff)
    throw new Error('Seed must be an unsigned 32-bit integer')
  const result: Signature = { ...defaults[s.family], seed: s.seed }
  if (s.atlas !== undefined) {
    if (!Number.isInteger(s.atlas) || s.atlas < 0 || s.atlas > 0xffffffff)
      throw new Error('Invalid atlas address')
    result.atlas = s.atlas
  }
  for (const name of Object.keys(ranges) as Law[]) {
    if (s.version < 6 && Object.hasOwn(dimensions, name)) continue
    if (s.version < 5 && name === 'faulting') {
      result.faulting = 0
      continue
    }
    if (s.version < 4 && name === 'undercut') {
      result.undercut = 0
      continue
    }
    if (s.version < 3 && name === 'uplift') {
      result.uplift = 0
      continue
    }
    if (s.version === 1 && Object.hasOwn(surfaceLaws, name)) continue
    const [min, max] = ranges[name]
    if (!Number.isFinite(s[name]) || s[name] < min || s[name] > max)
      throw new Error(name + ' must be between ' + min + ' and ' + max)
    result[name] = s[name]
  }
  return result
}
export const travelers = { sirocco: 'Sirocco', ibis: 'Ibis', kite: 'Kite' } as const
export type Attire = keyof typeof travelers
export type Quality = 'eco' | 'balanced' | 'ultra'
export type Options = {
  traveler: Attire
  volume: number
  haptics: boolean
  sensitivity: number
  follow: number
  fov: number
  bank: number
  distance: number
  quality: Quality
  resolution: number
  adaptive: boolean
  reducedMotion: boolean
}
export const preferences: Options = {
  traveler: 'ibis',
  volume: 0.78,
  haptics: true,
  sensitivity: 1,
  follow: 1,
  fov: 63,
  bank: 1,
  distance: 1250,
  quality: 'ultra',
  resolution: 1,
  adaptive: true,
  reducedMotion: false,
}
export const debugFlags = {
  collision: false,
  normals: false,
  wind: false,
  motion: false,
  chunks: false,
  lod: false,
}
export type DebugFlags = typeof debugFlags
