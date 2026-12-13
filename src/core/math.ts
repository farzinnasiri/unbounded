import { exp } from './numeric'
export const PI = Math.PI
export const TAU = 2 * PI
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
export const mix = (a: number, b: number, u: number) => a + u * (b - a)
export function smooth(a: number, b: number, v: number) {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const angle = (a: number) => {
  if (a >= -PI && a <= PI) return a
  const rest = a % TAU
  return rest > PI ? rest - TAU : rest < -PI ? rest + TAU : rest
}
export const approach = (a: number, b: number, rate: number, dt: number) =>
  a + (b - a) * (1 - exp(-rate * dt))

export type V3 = { x: number; y: number; z: number }
export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z })
export function set(v: V3, x: number, y: number, z: number) {
  v.x = x
  v.y = y
  v.z = z
  return v
}
export const length = (v: V3) => Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z)
export const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z
export const scale = (a: V3, m: number) => set(a, a.x * m, a.y * m, a.z * m)
export const add = (a: V3, b: V3, m = 1) => set(a, a.x + b.x * m, a.y + b.y * m, a.z + b.z * m)
export const unit = (v: V3) => scale(v, 1 / (length(v) || 1))
export function hash(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return (n ^ (n >>> 16)) >>> 0
}
export const random = (seed: number) => () => hash((seed = (seed + 0x9e3779b9) | 0)) / 4294967296
export const cell = (seed: number, x: number, z: number) =>
  hash(seed ^ Math.imul(x, 0x1635d1b3) ^ Math.imul(z, 0xd8163841))
