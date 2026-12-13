import { Vector3 } from 'three/webgpu'
import type { Ink } from './ink'
import type { Rig } from './rig'

const ember = 0xe52e14,
  red = 0xcc1f18,
  sun = 0xff5921,
  wine = 0x9e1725,
  plum = 0x67142a
const coin = Array.from({ length: 21 }, (_, i) => ({
  x: Math.cos((i * Math.PI) / 10),
  y: Math.sin((i * Math.PI) / 10),
}))
const gilt = 0xffc15e,
  flax = 0xffe6a3,
  hollow = 0x120f20

// One pointed hood, folded from a single sheet. The edge of the opening
// actually turns away from the viewer. Shrinking both eyes towards a dot
// in profile used to make the face look pasted onto the outside.
export class Hood {
  private readonly right = new Vector3()
  private readonly up = new Vector3()
  private readonly front = new Vector3()
  private readonly points = Array.from({ length: 28 }, () => new Vector3())
  private readonly temp = new Vector3()
  private place(r: Rig, dest: Vector3, x: number, y: number, z: number) {
    const p = this.temp
      .copy(r.head)
      .addScaledVector(this.right, x)
      .addScaledVector(this.up, y)
      .addScaledVector(this.front, z)
    return r.project(dest, p.x, p.y, p.z)
  }
  private mark(r: Rig, index: number, x: number, y: number, z: number) {
    return this.place(r, this.points[index], x, y, z)
  }
  private dot(b: Ink, i: number, color: number) {
    const p = this.points[i]
    b.dot(p.x, p.y, color, 0, -0.52, p.z)
  }
  private fold(b: Ink, a: number, c: number, d: number, e: number, color: number, light = color) {
    b.start()
    this.dot(b, a, color)
    this.dot(b, c, color)
    this.dot(b, e, light)
    this.dot(b, d, light)
    b.join()
  }
  draw(b: Ink, r: Rig) {
    const head = r.glance + 0.094 * Math.sin(0.63 * r.phase)
    const pitch =
      0.69 * Math.atan2(r.pelvis.z - r.chest.z, r.chest.y - r.pelvis.y) -
      0.116 +
      0.09 * Math.sin(r.phase * 0.51)
    const roll = 0.53 * r.lean + 0.12 * Math.sin(r.phase * 0.48 + 0.37) - 0.08 * r.wind + 0.477 * r.look
    const sn = Math.sin(head),
      cs = Math.cos(head),
      ca = Math.cos(pitch),
      sa = Math.sin(pitch)
    this.front.set(sn * ca, -sa, -cs * ca)
    this.right.set(cs, 0, sn).multiplyScalar(Math.cos(roll))
    this.up.set(sn * sa, ca, -cs * sa)
    this.right.addScaledVector(this.up, -Math.sin(roll))
    this.up.crossVectors(this.right, this.front)

    // Aperture and the tucked, darker return on the inside.
    this.mark(r, 0, -0.143, 0.106, 0.133)
    this.mark(r, 1, 0.127, 0.065, 0.123)
    this.mark(r, 2, 0.119, -0.062, 0.129)
    this.mark(r, 3, 0.016, -0.177, 0.153)
    this.mark(r, 4, -0.127, 0.087, 0.134)
    this.mark(r, 5, 0.113, 0.053, 0.124)
    this.mark(r, 6, 0.102, -0.056, 0.13)
    this.mark(r, 7, 0.013, -0.156, 0.155)
    this.mark(r, 8, -0.157, 0.055, 0.008)
    this.mark(r, 9, 0.154, 0.031, -0.018)
    this.mark(r, 10, -0.087, 0.165, -0.062)
    this.mark(r, 11, 0.037, 0.089, -0.159)
    this.mark(r, 12, -0.132, -0.102, -0.055)
    this.mark(r, 13, 0.131, -0.127, -0.043)
    this.mark(r, 14, -0.046, -0.158, -0.123)
    this.mark(r, 15, 0.041, -0.189, 0.028)
    const wave = Math.sin(r.phase * 0.99)
    const dx = -0.312 + 0.079 * r.wind - 0.053 * r.look
    const dy = 0.298 + 0.064 * r.look + 0.046 * wave - 0.047 * r.rush
    const dz = 0.19 - 0.087 * r.rush + 0.021 * wave
    this.mark(r, 16, dx, dy, dz)
    this.mark(r, 17, 0.018, 0.14, 0.052)
    this.mark(r, 18, -0.087, 0.116, 0.106)
    this.mark(r, 19, 0.062, 0.015, -0.17)
    this.mark(r, 20, -0.111, -0.002, -0.131)

    // The long point has a pale lip over a warm underside. The crease
    // sweeping across the back closes against the dark turn at the nape.
    this.fold(b, 8, 0, 3, 12, red, wine)
    this.fold(b, 9, 13, 2, 1, wine, ember)
    this.fold(b, 3, 2, 13, 15, wine, plum)
    this.fold(b, 12, 3, 15, 14, plum)
    this.fold(b, 13, 14, 15, 15, plum)
    this.fold(b, 12, 14, 20, 8, wine, red)
    this.fold(b, 14, 13, 19, 20, wine, red)
    this.fold(b, 13, 9, 11, 19, red, ember)
    this.fold(b, 8, 20, 10, 10, wine, red)
    this.fold(b, 20, 19, 11, 10, ember, sun)
    this.fold(b, 10, 11, 9, 17, red, ember)
    this.fold(b, 17, 9, 1, 1, sun, red)
    this.fold(b, 8, 10, 16, 0, red, ember)
    this.fold(b, 16, 10, 17, 17, sun, ember)
    this.fold(b, 16, 17, 1, 18, ember, red)
    this.fold(b, 0, 16, 18, 1, gilt, wine)
    this.fold(b, 0, 1, 5, 4, gilt, flax)
    this.fold(b, 1, 2, 6, 5, gilt)
    this.fold(b, 2, 3, 7, 6, gilt, flax)
    this.fold(b, 3, 0, 4, 7, gilt, flax)
    this.fold(b, 4, 5, 6, 7, hollow, 0x21142b)
    for (let k = 0; k < 2; k++) {
      const x = k ? 0.044 : -0.047,
        y = k ? -0.009 : 0.014
      const w = k ? 0.019 : 0.015,
        h = (1 - 0.79 * r.blink + 0.244 * r.look) * (k ? 0.036 : 0.021)
      const z = k ? 0.15 : 0.146
      this.mark(r, 21, x - w, y, z)
      this.mark(r, 22, x - 0.005, y + h, z)
      this.mark(r, 23, x + w, y, z)
      this.mark(r, 24, x + 0.006, y - h, z)
      this.fold(b, 21, 22, 23, 24, 0xfff4cf, gilt)
    }
    const pin = this.mark(r, 25, dx - 0.081, dy + 0.009 + 0.022 * Math.sin(1.43 * r.phase), dz + 0.026)
    b.layer(pin)
    const cant = 0.17 * r.faceSide + 0.1 * r.wind - 0.24 * r.lean
    const bob = 0.018 + 0.004 * Math.sin(r.phase * 1.72)
    b.start()
    for (const { x, y } of coin) {
      b.dot(pin.x + 0.057 * x, pin.y + 0.057 * cant * x + bob * y, y < 0 ? 0xc36123 : 0x9e461a)
      b.dot(pin.x + 0.038 * x, pin.y + 0.038 * cant * x + (bob - 0.008) * y, flax)
      b.join()
    }
  }
}
