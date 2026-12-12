import { type PerspectiveCamera, Vector3 } from 'three/webgpu'
import type { World } from '../core/world'
import { clamp, mix, smooth, type V3 } from '../core/math'
import { speed, STRIDE_LENGTH, type Pose } from '../core/sim'
import { type Pigments } from './materials'
import { Ink } from './ink'
import { skateLead, skateOffset } from '../core/trace'

const black = 0x091b30,
  navy = 0x103451,
  slate = 0x225472,
  sea = 0x55acae
const chili = 0xff4122,
  ox = 0x9f1022,
  scar = 0xdb2020,
  plum = 0x47172a,
  flame = 0xff7540
const ochre = 0xffbf5b,
  lemon = 0xffefb5,
  hand = 0xd78960
const up = new Vector3()
const right = new Vector3()
const forward = new Vector3()
const delta = new Vector3()

// Sample the cut of the mantle once across its width. The scallops and
// bias of the hem are fixed. The two waves travelling across these samples
// are shared by all 29 rows.
const cols = 43,
  rows = 28
const mantle = Array.from({ length: cols }, (_, i) => {
  const u = (i / (cols - 1)) * 2 - 1,
    e = Math.abs(u)
  return {
    u,
    e,
    e2: e * e,
    flank: 0.033 * Math.sin(11 * u + 1) + 0.022 * Math.sin(u * 19) + 0.047 * e,
    bias: 0.167 * u + 0.132 * (1 - smooth(0, 0.59, Math.abs(u - 0.13))),
    arch: 0.063 * Math.sin(3.14 * e),
    neck: 0.23 * (1 - smooth(0.015, 0.46, e)),
  }
})

// The traveler is drawn in a plane normal to the chase lens. Project the
// foot contacts from the actual slope into this plane, then articulate the
// drawing from that stance. All layers share a single draw. The camera, contact probes and the
// foreground pass keep the boots visible when the bank curves up.
export class Traveler {
  private readonly brush: Ink
  private readonly twist = new Float64Array(cols)
  private readonly curl = new Float64Array(cols)
  readonly mesh: Ink['mesh']
  private readonly boots = [new Vector3(), new Vector3()]
  readonly tips = [new Vector3(), new Vector3()]
  constructor(
    readonly world: World,
    readonly palette: Pigments,
  ) {
    this.brush = new Ink(palette)
    this.mesh = this.brush.mesh
  }

  private leg(
    x: number,
    y: number,
    footX: number,
    footY: number,
    side: number,
    bend: number,
    glide: number,
    contact: number,
    heelExposure: number,
  ) {
    const b = this.brush
    // A flat-out glide has one loaded knee and one long, trailing
    // leg. Work in the projected boot frame so the leading knee
    // compresses further when that foot is already high on a bank.
    const load = smooth(0.94, 0.45, y - footY) * bend
    const thigh = Math.sqrt(Math.max(0, 0.957 ** 2 - (footX - x) ** 2 - (footY + 0.105 - y) ** 2)) * 0.5
    const kx = mix(x, footX, 0.486) + side * (0.018 + thigh * (0.34 * load + 0.18 * bend) - 0.014 * glide)
    const ky = mix(y, footY + 0.105, 0.5) + 0.185 * thigh * load
    const front = side > 0
    const drop = front ? 0.012 : -0.017
    const ankleY = footY + 0.125
    const toe = footX + side * (0.094 - 0.072 * glide + 0.024 * bend)
    const start = b.mark()
    if (contact) {
      b.oval(footX, footY + 0.003, 0.092, 0.014, this.world.spec.family === 'salt' ? 0x115076 : 0x776a58)
      if (contact === 2)
        b.leaf(
          footX - 0.17,
          footY + 0.003,
          footX - 0.06,
          footY - 0.019,
          footX + 0.03,
          footY + 0.032,
          footX + 0.16,
          footY + 0.01,
          0xd4fafa,
        )
    }
    b.line(x, y + 0.057, kx - 0.1 * side, ky + 0.171, kx, ky, 0.128, 0.145, 0.108, black)
    b.line(
      x + 0.028 * side,
      y + 0.04,
      kx,
      ky + 0.15,
      kx + 0.019 * side,
      ky + 0.025,
      0.095,
      0.123,
      0.092,
      front ? slate : navy,
    )
    b.leaf(
      x - 0.114 * side,
      y + 0.013,
      kx - 0.18 * side,
      ky + 0.136,
      kx + 0.146 * side,
      ky + 0.054,
      kx + 0.015 * side,
      ky - 0.04,
      black,
    )
    b.leaf(
      kx - 0.093 * side,
      ky + 0.111,
      kx + 0.1 * side,
      ky + 0.159,
      kx - 0.06 * side,
      ky + 0.038,
      kx + 0.105 * side,
      ky + 0.062,
      front ? sea : slate,
    )
    // Block-print a wide trouser cuff and two sharp folds over the boot.
    b.leaf(
      x - 0.102 * side,
      y + 0.005,
      kx - 0.088 * side,
      ky + 0.065,
      kx + 0.124 * side,
      ky + 0.143,
      kx + 0.123 * side,
      ky + 0.021,
      front ? navy : black,
    )
    b.leaf(
      x - 0.036 * side,
      y + 0.018,
      kx - 0.096 * side,
      ky + 0.068,
      kx - 0.05 * side,
      ky + 0.069,
      kx + 0.128 * side,
      ky + 0.098,
      front ? 0x418592 : slate,
    )
    b.leaf(
      kx - 0.096 * side,
      ky + 0.027,
      kx + 0.051 * side,
      ky + 0.073,
      kx + 0.084 * side,
      ky - 0.008,
      kx + 0.104 * side,
      ky + 0.101,
      slate,
    )
    b.line(kx, ky + 0.015, kx + 0.027 * side, ky - 0.08, footX, ankleY, 0.1, 0.078, 0.054, black)
    b.line(
      kx + 0.016 * side,
      ky,
      kx + 0.056 * side,
      ky - 0.09,
      footX + 0.026 * side,
      ankleY,
      0.072,
      0.054,
      0.03,
      front ? navy : 0x14293b,
    )
    b.line(
      kx - 0.103,
      ky + 0.033,
      kx + 0.003,
      ky - 0.016,
      kx + 0.106,
      ky + 0.057,
      0.01,
      0.038,
      0.009,
      black,
    )
    for (let i = 0; i < 4; i++) {
      const u = 0.18 + i * 0.181
      const ax = mix(kx, footX, u) + side * 0.012,
        ay = mix(ky, ankleY, u)
      const w = 0.08 - 0.022 * u
      b.line(
        ax - w,
        ay + 0.021,
        ax,
        ay - 0.021,
        ax + w,
        ay + 0.016,
        0.001,
        0.012,
        0.003,
        i === 0 ? 0xc88954 : slate,
        4,
      )
    }
    b.line(
      footX,
      ankleY + 0.04,
      footX + 0.017 * side,
      footY + 0.085,
      toe,
      footY + 0.052 + drop,
      0.067,
      0.088,
      0.048,
      black,
    )
    b.oval(footX, footY + 0.076, 0.077, 0.068, black)
    b.leaf(
      footX - 0.061 * side,
      ankleY + 0.022,
      footX + 0.017 * side,
      footY + 0.114,
      footX - 0.095 * side,
      footY + 0.006,
      toe,
      footY + 0.059,
      navy,
    )
    b.line(
      footX - 0.05 * side,
      footY + 0.029,
      footX + 0.043 * side,
      footY + 0.017,
      toe + 0.04 * side,
      footY + 0.02,
      0.003,
      0.012,
      0.001,
      slate,
      4,
    )
    b.line(
      footX - 0.067,
      ankleY + 0.027,
      footX,
      ankleY + 0.001,
      footX + 0.069,
      ankleY + 0.021,
      0.002,
      0.011,
      0.002,
      0xb87943,
      4,
    )
    // The heels point toward the lens as the body lies out in the air.
    if (heelExposure) {
      const t = heelExposure
      const heel = footY + 0.044 - t * 0.041
      const nose = footX - 0.048 * side - 0.015
      b.line(
        footX,
        ankleY - 0.026,
        footX,
        heel,
        nose,
        heel - 0.081 * t,
        0.066 * t,
        0.074 * t,
        0.045 * t,
        black,
        6,
      )
      b.line(
        footX + 0.008,
        ankleY - 0.035,
        footX + 0.005,
        heel,
        nose + 0.006,
        heel - 0.077 * t,
        0.042 * t,
        0.054 * t,
        0.029 * t,
        0x71412f,
        6,
      )
      b.leaf(
        footX - 0.046 * t,
        ankleY - 0.039,
        footX - 0.019,
        heel - 0.051,
        footX - 0.064 * t,
        heel,
        nose - 0.006,
        heel - 0.099 * t,
        0xca8251,
        6,
      )
      b.line(
        footX - 0.045 * t,
        heel + 0.018,
        footX,
        heel + 0.045,
        footX + 0.054 * t,
        heel + 0.016,
        0.001,
        0.012 * t,
        0.001,
        black,
        5,
      )
    }
    b.fit(start, footX, footY, 0.86, 1)
  }
  private arm(
    x: number,
    y: number,
    side: number,
    turn: number,
    carve: number,
    swing: number,
    glide: number,
    reach: number,
  ) {
    const b = this.brush
    const outer = side * turn
    // Pivot two fixed length segments instead of stretching the outside
    // hand. In a turn the loaded shoulder drops and the other arm counters.
    const raise = 0.19 + 0.84 * carve - 0.28 * outer + 0.84 * glide - 0.15 * swing - 0.336 * reach
    const forearm = raise - 0.29 * carve - 0.11 + 0.18 * glide - 0.13 * outer + 0.31 * reach
    const elbowX = x + side * 0.322 * Math.sin(raise)
    const elbowY = y - 0.322 * Math.cos(raise) + 0.036 * swing
    const wx = elbowX + side * 0.289 * Math.sin(forearm)
    const wy = elbowY - 0.289 * Math.cos(forearm) + 0.018 * swing
    const armStart = b.mark()
    b.line(x, y, elbowX, elbowY + 0.091, elbowX, elbowY, 0.102, 0.107, 0.079, black)
    b.line(
      x,
      y + 0.025,
      elbowX - 0.014 * side,
      elbowY + 0.105,
      elbowX + 0.016 * side,
      elbowY + 0.043,
      0.095,
      0.091,
      0.073,
      ox,
    )
    b.leaf(
      x - 0.062 * side,
      y + 0.044,
      elbowX + 0.148 * side,
      elbowY + 0.257,
      x + 0.003 * side,
      elbowY + 0.115,
      elbowX + 0.071 * side,
      elbowY + 0.039,
      chili,
    )
    b.line(
      elbowX,
      elbowY + 0.038,
      elbowX + (wx - elbowX) * 0.53,
      elbowY - 0.096,
      wx,
      wy,
      0.066,
      0.059,
      0.038,
      black,
    )
    b.line(
      elbowX + 0.02 * side,
      elbowY + 0.028,
      elbowX + (wx - elbowX) * 0.5,
      elbowY - 0.047,
      wx + 0.018 * side,
      wy,
      0.048,
      0.045,
      0.02,
      hand,
    )
    b.line(
      wx,
      wy + 0.118,
      wx - 0.026 * side,
      wy + 0.06,
      wx + 0.017 * side,
      wy - 0.018,
      0.049,
      0.048,
      0.043,
      black,
    )
    b.leaf(
      elbowX + 0.043 * side,
      elbowY + 0.006,
      elbowX + (wx - elbowX) * 0.53,
      elbowY - 0.063,
      elbowX + (wx - elbowX) * 0.62,
      elbowY - 0.047,
      wx + 0.024 * side,
      wy + 0.082,
      0xffc190,
    )
    b.leaf(
      x - 0.038 * side,
      y + 0.055,
      elbowX + 0.12 * side,
      elbowY + 0.244,
      elbowX - 0.051 * side,
      elbowY + 0.203,
      elbowX + 0.055 * side,
      elbowY + 0.097,
      0xff6532,
    )
    b.line(wx - 0.046, wy + 0.044, wx, wy + 0.025, wx + 0.048, wy + 0.044, 0.003, 0.012, 0.003, ochre, 4)
    b.fit(armStart, x, y, 0.97, 1)
    const palm = b.mark()
    const palmX = wx + side * 0.041,
      palmY = wy - 0.042
    if (side === 1) {
      const ring = b.mark()
      b.halo(palmX, palmY - 0.098, 0.105, 0.032, plum)
      b.halo(palmX, palmY - 0.098, 0.099, 0.022, ochre)
      b.line(
        palmX + 0.044,
        palmY - 0.023,
        palmX + 0.098,
        palmY - 0.061,
        palmX + 0.087,
        palmY - 0.133,
        0.002,
        0.009,
        0.001,
        lemon,
      )
      // Roll the ring up alongside the wrist at the lowest point of a cut.
      b.fit(ring, palmX, palmY, 1, 1 - 0.68 * reach)
    }
    b.line(wx, wy + 0.013, palmX, palmY + 0.028, palmX, palmY - 0.046, 0.043, 0.039, 0.023, hand)
    for (let j = 0; j < 3; j++)
      b.line(
        palmX + j * 0.014 * side - 0.01,
        palmY,
        palmX + side * 0.011,
        palmY - 0.04,
        palmX + side * (0.03 + j * 0.017),
        palmY - 0.086 + 0.008 * j,
        0.011,
        0.012,
        0.004,
        j === 0 ? plum : hand,
        4,
      )
    b.fit(palm, wx, wy, 0.84)
  }

  private head(x: number, y: number, side: number, time: number, rush: number) {
    const b = this.brush
    // Warm faces, cool ink shadows and flyaway locks of different lengths.
    b.oval(x + side * 0.025, y + 0.076, 0.129, 0.143, hand)
    b.leaf(
      x + side * 0.085,
      y + 0.096,
      x + side * 0.15,
      y + 0.031,
      x + side * 0.091,
      y - 0.027,
      x + side * 0.171,
      y + 0.04,
      hand,
    )
    b.oval(x - side * 0.018, y + 0.12, 0.167, 0.16, black, 17)
    b.leaf(
      x - 0.135,
      y + 0.115,
      x - 0.127,
      y + 0.366,
      x + 0.074,
      y + 0.026,
      x + 0.135,
      y + 0.203,
      0x11253a,
    )
    b.leaf(x + 0.027, y + 0.178, x + 0.137, y + 0.209, x + 0.247, y + 0.126, x + 0.106, y + 0.026, black)
    for (let j = 0; j < 15; j++) {
      const a = j / 14
      const sy = y + 0.028 + 0.22 * a
      const endX =
        x - side * (0.159 + 0.071 * Math.sin(j * 3.94) + 0.124 * rush + 0.025 * Math.sin(j + time * 3))
      const endY = sy + 0.012 + 0.043 * Math.cos(j * 0.85 + time * (2 + 0.1 * j)) + 0.069 * rush
      const roll = 0.071 * Math.cos(j * 2.7 + 0.26 * time)
      b.line(
        x + side * 0.04,
        sy,
        x - side * 0.139,
        sy + roll,
        endX,
        endY,
        0.039,
        0.031 - 0.01 * a,
        0.001,
        j % 4 === 0 ? 0x152b40 : black,
      )
      if (j % 3 === 0)
        b.leaf(
          x + side * 0.024,
          sy + 0.015,
          x - side * 0.158,
          sy + 0.033 + roll,
          x - side * 0.165,
          sy + 0.011 + roll,
          endX,
          endY,
          j % 2 ? 0x355771 : 0x74433e,
        )
    }
    // Irregular curls interrupt the round silhouette even in still air.
    for (let i = 0; i < 6; i++) {
      const u = i / 5,
        jitter = Math.sin(1.7 * time + i * 2.9)
      const px = x - 0.118 + u * 0.247
      const py = y + 0.207 + 0.065 * Math.sin(Math.PI * u) + 0.014 * Math.cos(i * 3.86)
      const end = px - side * (0.068 + rush * 0.115) + 0.016 * jitter
      const crest = py + 0.066 + 0.023 * jitter
      b.line(
        px + 0.039,
        py - 0.035,
        px + 0.022,
        crest,
        end,
        py + 0.016 + rush * 0.056,
        0.03,
        0.021,
        0.001,
        black,
      )
      b.line(
        px + 0.024,
        py - 0.008,
        px + 0.011,
        crest - 0.006,
        end,
        py + 0.008 + rush * 0.053,
        0.001,
        0.005,
        0.001,
        i % 3 === 0 ? 0x985938 : 0x26415a,
      )
      b.leaf(
        px - 0.021,
        py - 0.074,
        px + 0.051,
        py + 0.015,
        px + 0.027,
        py + 0.011,
        end - 0.026 * side,
        py + 0.011,
        i % 2 ? 0x132940 : black,
      )
    }
    b.line(x - 0.025, y + 0.209, x + 0.131, y + 0.36, x + 0.167, y + 0.086, 0.002, 0.023, 0.004, black)
    b.line(x + 0.037, y + 0.272, x + 0.111, y + 0.326, x + 0.168, y + 0.16, 0.001, 0.006, 0.001, 0xc57844)
    b.line(
      x - 0.057,
      y + 0.182,
      x - 0.015,
      y + 0.103,
      x - 0.233 * side,
      y + 0.19 + 0.048 * rush,
      0.002,
      0.009,
      0.001,
      0x254058,
    )
    b.leaf(x + 0.044, y + 0.23, x + 0.111, y + 0.24, x + 0.069, y + 0.061, x + 0.114, y - 0.027, black)
    b.oval(x + 0.12 * side, y + 0.011, 0.013, 0.024, ochre, 6)
  }
  update(p: Pose, wind: V3, normal: V3, time: number, cam: PerspectiveCamera) {
    const vel = speed(p),
      sy = Math.sin(p.yaw),
      cy = Math.cos(p.yaw)
    const cross = (wind.x - p.vx) * cy + (wind.z - p.vz) * sy
    const airspeed = (p.vx - wind.x) * sy - (p.vz - wind.z) * cy
    const rush = smooth(1, 21, Math.max(0, airspeed))
    // On a very steep bank brace and skid, even if the horizontal
    // component of velocity is small. A walking cycle reads as climbing.
    const steep = smooth(0.81, 0.37, normal.y) * (1 - p.airborneBlend)
    const fast = Math.max(smooth(2, 12, vel), steep * 0.86)
    const flight = p.airborneBlend
    const soaring = smooth(0.18, 1.4, this.world.spec.density * this.world.spec.lift)
    const glide = flight * mix(0.18, 1, soaring)
    // Tuck while clear of the salt, then reach for the ground before
    // the body absorbs the impact. A loaded wing streams both boots aft.
    const hop = flight * (1 - soaring)
    const tuck =
      hop * smooth(0.068, 0.39, p.airTime) * smooth(0.062, 0.36, p.clearance / Math.max(3, -p.vy))
    const dive = glide * smooth(0.14, 0.92, 0.42 * p.trim - 0.81 * p.pitch) * (1 - p.flare)
    // Show what a change of trim will do before takeoff. The loose
    // mantle catches more of a gust in dense air. On a slippery surface
    // a tighter edge spreads the feet and softens the knees.
    const still = (1 - fast) * (1 - flight)
    const edgeSet = (p.tune - 0.38) * (1 - soaring) * still
    const weight = smooth(10.2, 26, this.world.spec.gravity) * still
    const breeze = smooth(0, 8, Math.hypot(wind.x, wind.y, wind.z))
    const filling = (1 - flight) * soaring * p.tune * (0.068 + 0.19 * breeze) * (1 - 0.32 * fast)
    const wing = clamp(p.spread * 1.15) * flight + filling
    const lean = clamp(mix(0.71 * p.roll + 0.115 * p.lateral, p.roll * 0.84, glide), -0.86, 0.86)
    const curve = clamp(fast * (0.78 + 0.19 * Math.abs(lean)) + 0.19 * p.landing) * (1 - glide)
    const gait = p.gait,
      walk = smooth(0.05, 1.25, vel) * (1 - fast) * (1 - flight)
    const breath = 0.011 * Math.sin(3.2 * time) + 0.022 * walk * Math.cos(2 * gait)
    const side = 2 * smooth(-0.49, 0.055, lean - cross * 0.012) - 1
    // Keep the right foot in front through edge changes. Lift the heels
    // in the slipstream and move weight onto the loaded foot on the ground.
    const carve = p.carveLoad * (1 - flight)
    const sit = Math.abs(carve)
    const bias = 0.073 * curve
    const layback = glide * clamp(0.14 + 0.48 * lean + 0.006 * cross, -0.42, 0.63)
    const rest = (1 - smooth(0.09, 1.63, vel)) * (1 - flight) * (1 - steep)
    const upright = (1 - glide) * (1 - curve)
    const hipX =
      bias +
      0.131 * lean +
      0.06 * carve +
      0.16 * Math.min(0, carve) -
      0.36 * layback -
      0.041 * Math.cos(gait) * walk -
      0.081 * glide * lean -
      0.058 * rest +
      0.01 * rest * Math.sin(1.37 * time)
    let hipY =
      1.012 -
      0.189 * curve +
      breath -
      0.066 * Math.abs(lean) -
      0.119 * sit -
      0.091 * edgeSet -
      0.132 * weight -
      0.212 * p.landing * (1 - 0.76 * sit) -
      0.031 * clamp(p.load - 1) -
      0.064 * glide
    const b = this.brush
    this.mesh.quaternion.copy(cam.quaternion)
    this.mesh.position.set(p.x, p.y + 0.012, p.z)
    up.setFromMatrixColumn(cam.matrixWorld, 1)
    right.setFromMatrixColumn(cam.matrixWorld, 0)
    forward.setFromMatrixColumn(cam.matrixWorld, 2)
    const d = delta.subVectors(cam.position, this.mesh.position).dot(forward)
    const anchorX = delta.dot(right),
      anchorY = delta.dot(up)
    b.eye.value.set(anchorX, anchorY, d)
    // On a steep bank bring the trailing foot in, so both boots
    // can reach the ground without dragging one knee up to the chest.
    const narrow = smooth(0.968, 0.546, normal.y) * (1 - flight)
    for (let k = 0; k < 2; k++) {
      const sign = k === 0 ? -1 : 1
      // In support the sole retreats at ground speed. During the swing
      // the heel rises, the knee passes through and the toe settles.
      const stride = (gait / (2 * Math.PI) + 0.5 * k) % 1
      const swing = clamp(2 * (stride - 0.25))
      const plant = stride < 0.25 ? stride : stride > 0.75 ? stride - 1 : 0.25 - 0.5 * smooth(0, 1, swing)
      const step = STRIDE_LENGTH * plant * walk
      const sx =
        sign *
          (0.127 +
            (0.168 - 0.047 * narrow) * curve +
            skateOffset(sign, carve) +
            0.092 * edgeSet +
            0.055 * weight) +
        0.012 * rest -
        bias * 0.28
      const sz =
        (step - sign * (skateLead(curve, carve) + 0.085 * rest) + 0.042 * curve) * (1 - 0.886 * narrow)
      let tx = cy * sx - sy * sz,
        tz = sy * sx + cy * sz
      let ground = 0
      if (flight < 1) {
        // Rotate the sole offsets from the horizontal onto the contact
        // plane. Their length stays finite as the wall approaches vertical.
        const tilt = (tx * normal.x + tz * normal.z) / (1 + normal.y)
        tx -= normal.x * tilt
        tz -= normal.z * tilt
        ground =
          (1 - flight) * clamp(this.world.height(p.x + tx, p.z + tz) - p.y + p.clearance, -0.413, 0.413)
      }
      const lift =
        (0.123 + 0.025 * Math.sin(2 * Math.PI * swing)) * Math.sin(Math.PI * swing) * walk +
        0.053 * (1 - glide) * flight +
        tuck * (0.245 + 0.076 * sign + 0.064 * Math.sin(p.pitch * 2))
      this.palette.soles[k].value.set(p.x + tx, p.z + tz, p.y + ground + lift)
      delta.set(tx, ground + lift, tz)
      const perspective = d / Math.max(0.24, d - delta.dot(forward))
      const footX = mix(
        anchorX + (delta.dot(right) - anchorX) * perspective,
        sign * (0.094 + 0.012 * Math.sin(p.flutter * 0.63)) -
          layback -
          0.076 * rush +
          0.037 * Math.cos(p.flutter * 0.71),
        glide,
      )
      const footY = mix(
        anchorY + (delta.dot(up) - anchorY) * perspective,
        0.054 +
          0.035 * sign +
          0.02 * Math.cos(p.flutter * 0.72 + sign) +
          0.243 * dive -
          0.082 * Math.sin(p.pitch),
        glide,
      )
      // Preserve hip-to-sole reach even when the rear boot is farther
      // down the slope. The knees take compression, never the spine.
      const hx = hipX + 0.094 * sign - footX
      hipY = Math.min(hipY, footY + Math.sqrt(Math.max(0.26, 1.055 ** 2 - hx * hx)))
      this.boots[k].set(footX, footY, +(p.grounded && lift < 0.041))
      b.feet.value.setComponent(k * 2, footX)
      b.feet.value.setComponent(k * 2 + 1, (1 - glide) * delta.dot(forward))
    }
    const angle = clamp(lean + 0.359 * carve + 0.078 * curve * (1 - sit) + 0.097 * rest, -1.03, 1.03)
    const x = hipX + 0.591 * Math.sin(angle)
    const y = hipY + 0.591 * Math.cos(angle)
    // Only three details change the stroke list. Each boot can have
    // no mark, a contact oval, or an oval and spray. The heel accents
    // appear on both boots as they turn towards the camera.
    const mark = fast > 0.18 ? 2 : 1
    const left = this.boots[0].z * mark,
      rightContact = this.boots[1].z * mark
    const heels = smooth(0.07, 0.82, glide)
    b.begin(left + 3 * rightContact + (heels ? 9 : 0))
    b.atFeet = true
    for (let k = 0; k < 2; k++) {
      const sign = k === 0 ? -1 : 1,
        boot = this.boots[k]
      this.leg(
        hipX + 0.094 * sign,
        hipY,
        boot.x,
        boot.y,
        sign,
        curve,
        glide,
        k ? rightContact : left,
        heels,
      )
    }
    b.atFeet = false
    const shirt = b.mark()
    b.line(hipX, hipY - 0.069, hipX, hipY + 0.24, x, y, 0.245, 0.164, 0.213, black)
    b.leaf(
      hipX - 0.206,
      hipY - 0.145,
      hipX - 0.19,
      hipY + 0.046,
      x + 0.372,
      hipY + 0.183,
      x + 0.21,
      y + 0.004,
      navy,
    )
    b.line(
      hipX - 0.197,
      hipY + 0.016,
      hipX,
      hipY - 0.025,
      hipX + 0.211,
      hipY + 0.012,
      0.04,
      0.055,
      0.041,
      plum,
    )
    b.line(
      hipX - 0.206,
      hipY + 0.043,
      hipX,
      hipY + 0.008,
      hipX + 0.207,
      hipY + 0.037,
      0.004,
      0.008,
      0.003,
      ochre,
    )
    b.fit(shirt, hipX, hipY, 0.86, 1)
    for (let s = -1; s <= 1; s += 2)
      this.arm(
        x + 0.181 * Math.cos(angle) * s,
        y - 0.035 - 0.181 * s * Math.sin(angle),
        s,
        lean,
        curve + 0.45 * tuck + 0.41 * p.landing,
        -Math.sin(gait - 0.35) * s * walk + 0.16 * s * rest,
        glide + 0.52 * filling + 0.22 * edgeSet,
        Math.max(0, s * carve),
      )
    const pull = 1.092 * p.cloth - 0.115 * rush - 0.14 * upright
    const clock = p.flutter
    const swell = clamp(wind.y, -4, 7) * 0.026
    const tension = clamp(0.37 * p.load)
    const length =
      1.017 -
      0.27 * rush -
      0.151 * curve -
      0.066 * upright -
      0.16 * steep -
      0.215 * sit -
      0.171 * p.landing
    for (let i = 0; i < cols; i++) {
      const { u, e2 } = mantle[i]
      this.twist[i] = 0.21 * Math.cos(4.1 * u + clock * 0.34) * e2
      this.curl[i] = swell + 0.082 * Math.cos(4 * u - 0.55 * clock)
    }
    this.palette.fabric.value.set(wing, clock * 0.56)
    b.start()
    for (let j = 0; j <= rows; j++) {
      const t = j / rows,
        t2 = t * t
      const arc = Math.sin(t * Math.PI)
      // Until the wing is loaded, keep the neckline attached to the
      // shoulders. A gust first widens the loose lower half of the cape.
      const clothLift = wing - filling * (0.94 - 0.98 * smooth(0, 0.66, t))
      const sweep = t * (0.084 + 0.092 * rush) * Math.sin(4.8 * t - clock * 0.75)
      const width =
        0.245 + t * (0.222 + 0.162 * rush) + 0.069 * arc - upright * (0.043 + 0.072 * t + 0.051 * arc)
      const drape = length * t
      const curlX = Math.sin(8 * t - clock)
      const fan = (2.12 - 0.55 * t + 0.104 * Math.sin(t * 4.8)) * (1 - 0.25 * dive + 0.043 * p.flare)
      const billow = Math.sin(6.6 * t - clock * 0.97) * 0.103 * t
      for (let i = 0; i < cols; i++) {
        const { u, e, e2, flank, bias, arch, neck } = mantle[i]
        const ripple = Math.sin(6 * u - t * 6 + clock * 0.81) * 0.046 * t
        const coastX = width * u + pull * (0.21 * t + 0.79 * t2) + sweep
        const coastY =
          -drape -
          0.136 * e -
          0.21 * u * lean +
          (billow + ripple + swell - flank) * t +
          0.125 * rush * arc +
          0.18 * tuck * t +
          upright * bias * t2
        const wingX = fan * u - 0.13 * lean - 0.39 * layback * t + 0.023 * e * curlX
        const wingY =
          -0.1 * e -
          (1.01 - 0.17 * dive) * t * (1 - 0.22 * e2) +
          0.17 * e2 +
          (0.34 * p.flare + 0.24 * tension - 0.65 * dive) * e2 -
          arch +
          this.twist[i] +
          this.curl[i] * (e + arc * 0.39) -
          fan * u * lean * (0.57 - 0.29 * t) +
          neck * t +
          0.09 * arc +
          billow * 0.54 -
          flank * t
        const px = x + mix(coastX, wingX, clothLift),
          py = y + 0.015 + mix(coastY, wingY, clothLift) + filling * 0.38 * e2 * t
        if (j === 0 && (i === 0 || i === cols - 1)) {
          this.tips[i === 0 ? 0 : 1]
            .set(px, py, 0)
            .applyQuaternion(cam.quaternion)
            .add(this.mesh.position)
        }
        b.dot(px, py, chili, u, t)
      }
      b.join(cols)
    }
    // Long split ends move on a slower phase than the body of the mantle.
    for (let i = -1; i <= 1; i += 2) {
      const ext = 1.03 - 0.58 * wing
      const tx =
        x +
        pull * ext +
        i * (0.51 + 0.16 * rush - 0.225 * upright) +
        (0.24 - 0.104 * upright) * Math.sin(clock * 0.54 + i)
      const ty =
        y -
        1.11 +
        0.32 * rush +
        0.162 * curve +
        0.15 * sit +
        0.16 * wing +
        0.16 * tuck +
        0.163 * Math.cos(clock * 0.8 + i) +
        swell +
        0.181 * upright * i
      const ax = x + 0.167 * i,
        ay = y + 0.022
      const cx = x + 0.21 * i + pull * 0.43,
        cy = y - 0.64 + 0.31 * rush + 0.06 * Math.sin(clock)
      b.line(ax, ay, cx, cy, tx, ty, 0.035, 0.038, 0.002, ox, 12)
      b.leaf(ax, ay, cx - 0.057, cy, cx + 0.015, cy + 0.031, tx, ty, i === 1 ? chili : scar, 11)
    }
    const hx = x + 0.068 * lean + 0.019 * rest,
      hy = y + 0.049 + 0.027 * upright
    b.line(x, y - 0.05, x, y + 0.071, hx, hy + 0.038, 0.076, 0.073, 0.064, black)
    const head = b.mark()
    this.head(hx, hy, side, time, rush)
    b.fit(head, hx, hy, 0.732, 0.791)
    const collar = b.mark()
    // Cowl and brooch sit over the wing roots.
    b.line(x - 0.306, y - 0.123, x - 0.04, y + 0.141, x + 0.294, y - 0.088, 0.026, 0.13, 0.04, ox)
    b.leaf(x - 0.323, y - 0.101, x - 0.09, y + 0.257, x + 0.04, y - 0.078, x + 0.286, y + 0.005, chili)
    b.leaf(x - 0.251, y + 0.038, x - 0.028, y - 0.208, x + 0.057, y - 0.062, x + 0.252, y + 0.024, plum)
    b.leaf(x - 0.26, y - 0.026, x - 0.08, y - 0.17, x + 0.021, y + 0.052, x + 0.191, y + 0.032, scar)
    b.line(x - 0.21, y + 0.038, x - 0.073, y + 0.157, x + 0.216, y + 0.053, 0.002, 0.023, 0.002, flame)
    b.leaf(x - 0.25, y + 0.031, x - 0.165, y + 0.097, x - 0.099, y + 0.007, x + 0.15, y + 0.038, 0xff5d2f)
    b.leaf(x - 0.23, y - 0.036, x - 0.18, y - 0.17, x - 0.049, y - 0.049, x + 0.151, y + 0.004, 0x591028)
    b.line(
      x - 0.292,
      y - 0.099,
      x - 0.036,
      y - 0.085,
      x + 0.167,
      y - 0.002,
      0.001,
      0.007,
      0.002,
      0xf39744,
    )
    b.halo(x + 0.193, y - 0.044, 0.038, 0.012, ochre)
    b.leaf(x + 0.175, y - 0.061, x + 0.201, y - 0.1, x + 0.22, y - 0.118, x + 0.186, y - 0.169, ochre)
    b.fit(collar, x, y, 0.862, 0.847)
    b.finish()
  }
  dispose() {
    this.brush.dispose()
  }
}
