import { Vector3 } from 'three/webgpu'
import type { Rig } from './rig'
import type { Ink } from './ink'
import { clamp, mix } from '../core/math'

const cuts = Array.from({ length: 41 }, (_, i) => {
  const phi = (2 * Math.PI * i) / 40
  const x = Math.cos(phi),
    z = Math.sin(phi)
  const tip = Math.max(0, -0.85 * x - 0.52 * z) ** 4
  const sweep = 0.396 + 0.131 * tip + 0.021 * z
  return { x: x * sweep, z: z * sweep, lip: 0.054 * tip + 0.012 * Math.sin(3 * phi + 0.22) }
})

// The swept point is longer over the left sleeve. Use the same cut for
// the edge in the drawing and for the right fingers holding it in a gust.
export class Brim {
  private readonly right = new Vector3()
  private readonly up = new Vector3()
  private readonly back = new Vector3()
  private readonly tip = new Vector3()
  readonly grip = new Vector3()

  pose(r: Rig) {
    const slope =
      0.136 + 0.023 * Math.sin(0.71 * r.phase) + 0.33 * r.lean + 0.16 * r.glance - 0.219 * r.look
    const sn = Math.sin(r.glance),
      cs = Math.cos(r.glance)
    const pitch = clamp(Math.atan2(r.chest.z - r.head.z, r.head.y - r.chest.y), 0, 2.38)
    const tilt =
      mix(0.045 + 0.31 * pitch, pitch, 0.64 * r.action.dive + 0.37 * r.action.swim) - 0.164 * r.look
    const cp = Math.cos(tilt),
      sp = Math.sin(tilt)
    const roll = Math.cos(slope),
      lean = Math.sin(slope)
    this.right.set(roll * cs - lean * sp * sn, -lean * cp, roll * sn + lean * sp * cs)
    this.up.set(lean * cs + roll * sp * sn, roll * cp, lean * sn - roll * sp * cs)
    this.back.set(-cp * sn, sp, cp * cs)
    this.grip.copy(this.point(r.head, cuts[34], 1, 0.071))
  }

  private point(center: Vector3, cut: (typeof cuts)[number], radius: number, top: number) {
    return this.tip
      .copy(center)
      .addScaledVector(this.right, cut.x * radius)
      .addScaledVector(this.up, top - radius * cut.lip)
      .addScaledVector(this.back, cut.z * radius)
  }

  draw(b: Ink, r: Rig) {
    b.layer(r.brow)
    b.start()
    for (let j = 0; j <= 4; j++) {
      // The thin ink lip separates a bright cone from its underside.
      const radius = j === 0 || j === 4 ? 0 : j === 3 ? 0.79 : 1
      const top = j === 0 ? 0.078 : j === 4 ? 0.209 : j === 3 ? 0.123 : j === 1 ? 0.071 : 0.086
      for (const cut of cuts) {
        const p = this.point(r.head, cut, radius, top)
        const q = r.project(r.front, p.x, p.y, p.z)
        const shade = cut.x < -0.185 ? 0xf04322 : cut.z < 0 ? 0xaa191f : 0xd8271b
        const tint =
          j < 2 ? 0x321321 : j === 2 ? (cut.x < -0.042 ? 0xfe8128 : 0x771526) : j === 4 ? 0xf54122 : shade
        b.dot(q.x, q.y, tint, 0, -0.52, q.z)
        if (j === 4) r.pin.copy(q)
      }
      b.join(cuts.length)
    }
    b.layer(r.pin, undefined, 0.011)
    b.oval(r.pin.x, r.pin.y, 0.027, 0.026, 0x824536, 8)
    b.oval(r.pin.x - 0.003, r.pin.y + 0.008, 0.018, 0.016, 0xffc767, 6)
  }
}
