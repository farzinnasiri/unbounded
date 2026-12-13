import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three/webgpu'
import { cell, clamp, mix, random } from '../core/math'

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
// The fourth channel is a dry flat brush. Stamp broken, tapering
// parallelograms at three sizes. A cut in the bristles follows the
// length of the stroke. Wrapping the stamps makes the plate seamless.
function paint(data: Uint8Array) {
  const rand = random(7315)
  for (let k = 0; k < 730; k++) {
    const large = k < 115,
      small = k >= 418
    const width = (large ? 11 : small ? 1 : 4) + (large ? 22 : small ? 3 : 8) * rand()
    const length = width * (1.16 + 1.94 * rand())
    const x = rand() * size,
      y = rand() * size
    const tilt = (rand() - 0.5) * 0.81 + 0.12
    const lean = (rand() - 0.5) * 1.01
    const bristle = (rand() - 0.5) * 0.68
    const tone = 21 + 213 * rand()
    const alpha = (large ? 0.88 : small ? 0.43 : 0.69) * (0.38 + 0.62 * rand())
    const bend = (rand() - 0.5) * 0.32
    for (let i = 0; i < length; i++) {
      const t = i / length
      const w = width * (0.32 + 0.68 * Math.min(1, 2.1 * (1 - t)))
      const centre = x + i * tilt + width * bend * t * t
      const scuff = rand() - 0.5
      for (let j = Math.ceil(centre - w * 0.5 + scuff); j <= centre + w * 0.5; j++) {
        const d = (j - centre) / w
        const local = t + (d * lean * width) / length
        if (local > 0.97 || local < 0.03 || (Math.abs(d - bristle) < 0.019 && local > 0.41)) continue
        const row = Math.floor(y + i)
        const o = 4 * ((row & 255) * size + (j & 255)) + 3
        const dry = data[o] / 255
        data[o] = mix(data[o], tone, alpha * (0.8 + 0.2 * dry))
      }
    }
  }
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
      data[k++] = 116 + 23 * g
    }
  paint(data)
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
