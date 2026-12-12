import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three/webgpu'
import { cell, clamp, mix } from '../core/math'

// Build four seamless plates once, then use GPU filtering for distant
// marks. This retains fine tooth near the feet without flickering across
// the horizon or evaluating dozens of noise octaves per shaded pixel.
const size = 256
let plate: Uint8Array | undefined

function value(u: number, v: number, scale: number, key: number) {
  const x = u * scale,
    y = v * scale,
    i = Math.floor(x),
    j = Math.floor(y)
  const a = x - i,
    b = y - j
  const p = a * a * (3 - 2 * a),
    q = b * b * (3 - 2 * b)
  const mask = scale - 1
  const n = cell(key, i & mask, j & mask)
  const e = cell(key, (i + 1) & mask, j & mask)
  const s = cell(key, i & mask, (j + 1) & mask)
  const se = cell(key, (i + 1) & mask, (j + 1) & mask)
  return mix(mix(n, e, p), mix(s, se, p), q) * 2.3283064365386963e-10
}
function makePlate() {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0, k = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size
      const a = value(u, v, 4, 16215)
      const b = value(u, v, 8, 521)
      const c = value(u, v, 16, 92)
      const d = value(u, v, 32, 14)
      const e = value(u, v, 64, 713)
      const f = value(u, v, 128, 157)
      const g = cell(711, x, y) * 2.3283064365386963e-10
      data[k++] = clamp(0.42 * a + 0.23 * b + 0.15 * c + 0.1 * d + 0.06 * e + 0.03 * f + 0.01 * g) * 255
      data[k++] = clamp(0.57 * c + 0.23 * d + 0.11 * e + 0.09 * g) * 255
      data[k++] = clamp(0.48 * e + 0.32 * f + 0.2 * g) * 255
      data[k++] = 255 * g
    }
  return data
}
export function paper() {
  const map = new DataTexture((plate ??= makePlate()), size, size)
  map.wrapS = map.wrapT = RepeatWrapping
  map.generateMipmaps = true
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}
