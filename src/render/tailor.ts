import { Vector3 } from 'three/webgpu'
import type { Attire } from '../core/config'
import { clamp } from '../core/math'
import type { Ink } from './ink'
import type { Rig } from './rig'

// Wrapping a painted stroke around a limb keeps both its edges and
// the seam attached through a turn. A row is a cut across the stroke.
// The only stored data is the cut, in the coordinates of the two joints.
// Projection, depth and the reflection use the same path as the sail.
const cuts = Array.from({ length: 13 }, (_, i) => {
  const phi = ((i % 12) * Math.PI) / 6
  return {
    x: Math.cos(phi),
    z: Math.sin(phi),
    u: i / 12,
    bias: Math.sin(3 * phi + 0.9) * 0.47 + Math.sin(5 * phi - 0.37) * 0.53,
    twist: Math.cos(4 * phi + 0.38),
    tooth: Math.sin(7 * phi + 0.57),
  }
})

const ink = 0x221b2c,
  cord = 0x52313a,
  chestnut = 0x834038

export class Tailor {
  private readonly origin = new Vector3()
  private readonly axis = new Vector3()
  private readonly side = new Vector3()
  private readonly depth = new Vector3()
  private readonly point = new Vector3()
  private readonly end = new Vector3()
  private scale = 1
  private seam = 0

  constructor(
    private readonly brush: Ink,
    private readonly rig: Rig,
  ) {}

  private begin(a: Vector3, c: Vector3, turn = 0, lean = 0, stitch = false) {
    this.origin.copy(a)
    const axis = this.axis.subVectors(c, a)
    this.scale = axis.length()
    axis.multiplyScalar(1 / Math.max(0.001, this.scale))
    const side = this.side.set(1, lean, turn)
    side.addScaledVector(axis, -axis.dot(side))
    if (side.lengthSq() < 0.0025) side.set(0, 1, 0).addScaledVector(axis, -axis.y)
    side.normalize()
    this.depth.crossVectors(axis, side)
    if (!stitch) {
      this.seam = 0
      this.brush.start()
    }
  }
  // t is measured along the seam. r and w are physical half-widths.
  // Skew cuts an oblique cuff. Pleats both break its hem and pull the
  // adjacent vertices in, leaving a changing plane of light as it turns.
  private row(t: number, r: number, w: number, dye: number, across = 0, aft = 0, pleat = 0, skew = 0) {
    const a = this.origin,
      v = this.axis,
      b = this.brush,
      lateral = this.side,
      back = this.depth
    const warp = -2 - this.seam++ / 8
    for (let i = 0; i < cuts.length; i++) {
      const cut = cuts[i]
      const x = across + cut.x * (r + pleat * cut.bias)
      const z = aft + cut.z * (w + pleat * cut.twist)
      const h = t * this.scale + skew * cut.x + pleat * cut.tooth
      const point = this.rig.project(
        this.point,
        a.x + v.x * h + lateral.x * x + back.x * z,
        a.y + v.y * h + lateral.y * x + back.y * z,
        a.z + v.z * h + lateral.z * x + back.z * z,
      )
      b.dot(point.x, point.y, dye, cut.u, warp, point.z)
    }
    b.join(cuts.length)
  }

  leg(k: number, style: Attire) {
    const r = this.rig,
      l = r.limbs[k],
      sign = k * 2 - 1
    const runner = style === 'sirocco',
      kite = style === 'kite'
    const flow = r.glide
    // A wide, long indigo fold for Ibis. Sirocco gathers the trousers
    // behind the knee. Kite is all long windblown lines and pointed toes.
    const pal = runner ? 0x4e3b57 : kite ? 0x523536 : 0x35293e
    const shade = runner ? 0x332944 : kite ? 0x33212a : 0x251d31
    const light = runner ? 0x6a5067 : kite ? 0x744138 : 0x4f3e4c
    const tuck = clamp(r.action.tuck + Math.abs(r.lean))
    const slip = clamp(0.65 * flow + 0.21 * tuck)
    const toss = 0.008 * Math.sin(1.47 * r.phase + sign) * r.rush
    const breadth = (runner ? 0.15 : kite ? 0.087 : 0.153) * (1 - 0.18 * slip)
    const bias = sign * (kite ? 0.001 : 0.023) + toss
    const fold = kite ? 0.005 : 0.028 - 0.008 * slip
    this.begin(l.hip3, l.knee3, 0.08 * sign)
    this.row(-0.11, 0.066, 0.094, shade)
    this.row(0.02, 0.104, 0.133, pal, 0, 0.014, fold * 0.26)
    this.row(0.29, breadth * 0.86, breadth + 0.017, pal, bias * 0.69, 0.027, fold * 0.63, -sign * 0.02)
    this.row(
      0.62,
      breadth * 0.96,
      breadth + 0.012,
      light,
      bias,
      0.024 + flow * 0.019,
      fold * 0.85,
      sign * 0.066,
    )
    this.row(0.855, breadth, breadth + 0.012, pal, bias, 0.014, fold, -sign * 0.017)
    this.row(0.989, breadth * 0.99, breadth * 0.95, pal, bias * 0.77, 0.011, fold * 0.89, sign * 0.017)

    // One uninterrupted panel. The bias follows the outside of the
    // folded knee, gathering into a slanted hem on the back of the shin.
    this.begin(l.knee3, l.socket3, 0.13 * sign, 0, true)
    const bag = (kite ? 0.045 : runner ? 0.118 : 0.26) * (1 - 0.61 * tuck)
    const rib = runner ? 0.068 : kite ? 0.054 : 0.059
    const boots = kite ? 0x38212a : runner ? chestnut : 0x693832
    this.row(
      bag * 0.57 + 0.043,
      breadth * 0.96,
      breadth * 0.95,
      pal,
      bias * 0.62,
      0.018,
      fold * 0.91,
      0.026 * sign,
    )
    this.row(
      bag + 0.073,
      breadth * 0.68,
      breadth * 0.64,
      shade,
      -bias * 0.37,
      0.02,
      fold * 0.47,
      -0.052 * sign,
    )
    this.row(bag + 0.114, rib, rib, ink, 0, 0.003, 0, -0.038 * sign)
    this.row(bag + 0.145, rib, rib, boots, 0, 0.003)
    this.row(0.48, rib, rib + 0.012, boots, 0.005 * sign, 0.014, 0, 0.019 * sign)
    this.row(0.72, 0.047, 0.053, boots, -0.004 * sign, 0.01)
    this.row(0.88, 0.04, 0.043, cord, -0.007 * sign)
    this.row(1.14, 0.043, 0.039, boots)
    if (runner) {
      // The spiral linen binding lives on the calf. Opposite slants
      // taper with the ankle instead of swapping on a rear view.
      for (let j = 0; j < 3; j++) {
        this.begin(l.knee3, l.socket3, 0.13 * sign)
        const q = 0.43 + j * 0.185
        const s = (j % 2 ? -0.048 : 0.04) * sign
        const w = 0.074 - j * 0.012
        this.row(q - 0.014, w, w + 0.008, cord, 0, 0.014 - j * 0.003, 0, s)
        this.row(q, w, w + 0.009, 0xe2a870, 0, 0.014 - j * 0.003, 0, s)
        this.row(q + 0.059, w - 0.004, w + 0.005, 0xb47351, 0, 0.013 - j * 0.003, 0, s * 0.78)
      }
    }
    const size = runner ? 1.13 : kite ? 0.9 : 1
    const ankle = l.ankle3
    // Sweep from the back of the heel past the ball. A flat contact
    // plane underneath, upturned stitch and an angled tapered toe.
    const tip = this.end.copy(ankle).addScaledVector(l.direction, 0.21 * size)
    this.begin(ankle, tip, 0.21 * sign)
    this.row(-0.324, 0.003, 0.003, ink, 0, 0.004)
    this.row(-0.257, 0.038 * size, 0.047, ink)
    this.row(-0.108, 0.049 * size, 0.075, boots, 0, -0.021)
    this.row(0.11, 0.052 * size, 0.079, boots, 0, -0.024)
    this.row(0.34, 0.051 * size, 0.053, ink, 0, -0.003)
    this.row(0.47, 0.055 * size, 0.046, boots, 0, 0.004)
    this.row(0.71, 0.057 * size, 0.041, boots, 0.006 * sign, 0.011)
    this.row(0.926, 0.039 * size, 0.024, cord, 0.012 * sign, 0.012)
    this.row(1.05, 0.002, 0.003, ink, 0.017 * sign, -0.005)
  }
  tunic(style: Attire) {
    const r = this.rig,
      shoulders = r.limbs
    const a = shoulders[0].shoulder3,
      c = shoulders[1].shoulder3
    const width = Math.max(0.157, c.x - a.x)
    const runner = style === 'sirocco',
      kite = style === 'kite'
    const shoulder = runner ? 0.247 : kite ? 0.157 : 0.196
    const waist = runner ? 0.157 : kite ? 0.13 : 0.158
    const cloth = runner ? 0xffdda2 : kite ? 0x503035 : 0x413145
    const upper = runner ? 0xc57946 : kite ? 0x65262b : 0x2d2336
    const shadow = runner ? 0x9e4935 : kite ? 0x412532 : 0x251d31
    this.begin(r.chest, r.pelvis, (c.z - a.z) / width, (c.y - a.y) / width)
    this.row(-0.038, 0.077, 0.081, shadow)
    this.row(0.08, shoulder * 0.81, 0.096, upper, 0, 0.009, 0.012, 0.018)
    this.row(0.17, shoulder, 0.14, cloth, 0.003, -0.014, 0.011, -0.029)
    this.row(0.34, shoulder * 0.966, 0.147, cloth, 0.019, -0.012, 0.013, -0.009)
    this.row(0.574, (shoulder + waist) * 0.48, 0.126, cloth, 0.007, -0.009, 0.019, 0.016)
    this.row(0.669, waist + 0.015, 0.117, upper, 0.004, 0, 0.017, 0.031)
    this.row(0.799, waist + 0.027, 0.138, cloth, -0.004, 0, 0.022, -0.025)
    this.row(0.861, waist, 0.119, shadow, 0, 0, 0.011, -0.016)
    // The overlap of the two ends of the sash turns the shoulder
    // diagonal back across the waist and conceals the socket seam.
    this.row(0.869, waist + 0.013, 0.142, runner ? 0x5d3340 : 0xa01e2a, 0, 0, 0.006, -0.013)
    this.row(0.93, waist + 0.011, 0.143, runner ? 0x432637 : 0x6a172b, 0, 0, 0.003, 0.022)
    this.row(0.958, waist + 0.016, 0.149, runner ? 0x673039 : 0xb5242a, 0, 0, 0.006, 0.02)
    this.row(1.02, waist + 0.019, 0.151, runner ? 0x372330 : 0x641f29, 0, 0, 0.004, 0.014)
    this.row(1.03, waist + 0.009, 0.152, ink, 0, 0, 0.006, 0.012)
    this.row(1.16, waist + 0.023, 0.131, ink, -0.006, 0.011, 0.016, -0.016)
    this.row(1.21, 0.008, 0.002, ink)
  }

  arm(k: number, style: Attire) {
    const r = this.rig,
      l = r.limbs[k],
      sign = k * 2 - 1
    const runner = style === 'sirocco',
      kite = style === 'kite'
    const shoulder = l.shoulder3,
      elbow = l.elbow3,
      hand = l.hand3
    // The elbow's hinge defines the seam in both halves, including
    // when the forearm points directly at the camera.
    this.begin(shoulder, elbow)
    this.end.subVectors(hand, elbow)
    this.side.crossVectors(this.axis, this.end).normalize().multiplyScalar(sign)
    this.depth.crossVectors(this.axis, this.side)
    const cloth = runner ? 0xffe6a4 : kite ? 0xdd2d18 : 0x393042
    const inside = runner ? 0xa64f36 : kite ? 0x91202b : 0x281e31
    const skin = kite ? 0x47222c : runner ? 0xdf7e40 : 0xb35b37
    this.row(-0.215, 0.008, 0.012, inside)
    this.row(-0.098, 0.091, 0.092, inside)
    if (runner) {
      this.row(0.034, 0.12, 0.125, cloth, 0, 0, 0.009, 0.013)
      this.row(0.246, 0.108, 0.107, 0xd78c5d, 0, 0, 0.013, 0.043)
      this.row(0.317, 0.128, 0.116, cloth, 0, 0, 0.018, 0.036)
      this.row(0.371, 0.115, 0.121, 0xd79860, 0, 0, 0.017, 0.032)
      this.row(0.373, 0.073, 0.071, inside, 0, 0, 0.003, 0.019)
      this.row(0.62, 0.073, 0.077, skin, 0, -0.013, 0.003)
      this.row(0.916, 0.049, 0.061, skin, 0, 0.004)
      this.row(1.006, 0.049, 0.057, 0xc96a39)
    } else {
      const bell = (kite ? 0.043 : 0.079) * (1 - 0.67 * r.glide)
      const reach = 0.8 + 0.24 * (1 - r.fold)
      this.row(0.097, 0.109, 0.113, cloth, 0, -0.002, 0.007)
      this.row(0.511, 0.104, 0.096, inside, -0.003, 0.014, 0.014)
      this.row(0.803, 0.096 + 0.39 * bell, 0.103 + 0.47 * bell, cloth, 0, 0.021, 0.017, -0.027)
      this.row(reach, 0.082 + bell, 0.076 + bell, inside, 0, 0.047, 0.017, -0.041)
      this.row(reach + 0.061, 0.063 + bell, 0.062 + bell, cloth, 0, 0.042, 0.011, -0.036)
      this.row(reach + 0.069, 0.054, 0.064, inside)
    }
    const layer = this.end.copy(this.side)
    this.begin(elbow, hand, 0, 0, true)
    this.side.copy(layer)
    this.depth.crossVectors(this.axis, this.side)
    this.row(0.046, 0.054, 0.057, skin)
    this.row(0.203, 0.056, 0.061, skin, 0, 0.003)
    this.row(0.38, 0.049, 0.055, skin, 0, 0.003, 0, 0.011)
    this.row(0.741, 0.031, 0.034, skin, 0, -0.004, 0, 0.008)
    this.row(0.768, 0.04, 0.039, 0x803322, 0, -0.004, 0, 0.006)
    this.row(0.817, 0.039, 0.037, 0xffcb71, 0, -0.004, 0, 0.005)
    this.row(0.85, 0.034, 0.032, 0xbd5e39, 0, -0.004)
    this.row(0.91, 0.033, 0.031, skin)
    this.row(1.032, 0.039, 0.024, skin)
    this.row(1.08, 0.016, 0.018, skin)
  }
}
