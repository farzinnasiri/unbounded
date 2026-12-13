import { Vector3, type PerspectiveCamera } from 'three/webgpu'
import type { Attire } from '../core/config'
import type { World } from '../core/world'
import { clamp, mix, smooth, type V3 } from '../core/math'
import { speed, type Pose } from '../core/sim'
import { print, setFeet, wallFold } from '../core/stance'

// Positions in the rig are in metres, relative to the rider. X is right,
// Y is up, and Z is aft. Project once per joint to place the brush strokes.
// Keep their distance to the viewing plane for occlusion and reflections.
export const brimRadius = 0.421
const legSegment = 0.49
// A slight bend keeps the knee facing forward at full extension.
const legReach = 2 * legSegment - 0.002

class Limb {
  readonly foot = print()
  readonly ankle = new Vector3()
  readonly toe = new Vector3()
  readonly hip = new Vector3()
  readonly knee = new Vector3()
  readonly shoulder = new Vector3()
  readonly elbow = new Vector3()
  readonly hand = new Vector3()
  readonly ankle3 = new Vector3()
  readonly knee3 = new Vector3()
  readonly hand3 = new Vector3()
  readonly elbow3 = new Vector3()
  readonly shoulder3 = new Vector3()
}

export class Rig {
  readonly limbs = [new Limb(), new Limb()]
  readonly hip = new Vector3()
  readonly neck = new Vector3()
  readonly brow = new Vector3()
  readonly pin = new Vector3()
  readonly chest = new Vector3()
  readonly pelvis = new Vector3()
  readonly head = new Vector3()
  readonly eye = new Vector3()
  readonly right = new Vector3()
  readonly up = new Vector3()
  readonly back = new Vector3()
  private readonly rock = new Vector3()
  private readonly ray = new Vector3()
  private readonly delta = new Vector3()
  cy = 1
  sy = 0
  side = 0
  view = 1
  faceSide = 0
  faceView = 1
  brim = 0
  blink = 0
  glance = 0
  backView = 1
  lean = 0
  glide = 0
  fold = 0
  gust = 0
  fast = 0
  rush = 0
  wall = 0
  wind = 0
  span = 2
  visible = 2
  phase = 0
  // Convert a physical joint into local coordinates on the camera plane.
  project(o: Vector3, x: number, y: number, z: number) {
    const a = this.right,
      b = this.up,
      c = this.back
    const px = x * a.x + y * a.y + z * a.z,
      py = x * b.x + y * b.y + z * b.z,
      depth = x * c.x + y * c.y + z * c.z
    const eye = this.eye
    const k = eye.z / Math.max(0.35, eye.z - depth)
    return o.set(eye.x + (px - eye.x) * k, eye.y + (py - eye.y) * k, depth)
  }
  worldPoint(o: Vector3, p: Pose, x: number, y: number, z: number) {
    return o.set(p.x + x * this.cy - z * this.sy, p.y + y + 0.012, p.z + x * this.sy + z * this.cy)
  }
  private basis(o: Vector3, cam: PerspectiveCamera, i: number) {
    const d = this.delta.setFromMatrixColumn(cam.matrixWorld, i)
    return o.set(this.cy * d.x + this.sy * d.z, d.y, -this.sy * d.x + this.cy * d.z)
  }
  pose(world: World, p: Pose, w: V3, n: V3, time: number, cam: PerspectiveCamera, style: Attire) {
    const cy = (this.cy = Math.cos(p.yaw)),
      sy = (this.sy = Math.sin(p.yaw))
    this.basis(this.right, cam, 0)
    this.basis(this.up, cam, 1)
    this.basis(this.back, cam, 2)
    const v = this.ray.subVectors(cam.position, this.delta.set(p.x, p.y + 0.012, p.z))
    const dx = v.x * cy + v.z * sy,
      dz = -v.x * sy + v.z * cy
    v.set(dx, v.y, dz)
    this.eye.set(v.dot(this.right), v.dot(this.up), v.dot(this.back))
    this.visible = this.eye.z / cam.projectionMatrix.elements[0]
    this.span = Math.min(2.34, this.visible * 0.83)
    const view = Math.hypot(dx, dz) || 1
    this.side = dx / view
    this.view = dz / view
    const a = this.limbs[0],
      b = this.limbs[1]
    setFeet(world, p, n, a.foot, b.foot)
    const along = (p.vx - w.x) * sy - (p.vz - w.z) * cy
    const cross = (w.x - p.vx) * cy + (w.z - p.vz) * sy
    const velocity = speed(p)
    // The support line can pass beneath the rock while a forward lean
    // puts the head through it. Bow under the soffit or set a shoulder
    // against the wall, leaving the planted feet on their actual marks.
    const facingRock = this.rock.set(0, 0, 0)
    const gap = world.arches?.gap(p.x, p.y + 1.63, p.z, facingRock) ?? Infinity
    const pressure = smooth(0.85, 0, gap)
    const duck = pressure * Math.max(0, -facingRock.y)
    const slopeBrace = wallFold(p, n)
    const wall = (this.wall = Math.max(slopeBrace, pressure))
    const flight = p.airborneBlend
    const glide = (this.glide = flight * mix(world.wing, 1, p.immersion) * (1 - wall * 0.87))
    const fast = (this.fast = smooth(2, 14, velocity))
    const stride =
      smooth(0.16, 1.58, velocity) * (1 - smooth(2.4, 6.6, velocity)) * (1 - flight) * (1 - wall)
    const blade = p.skate * (1 - flight) * (1 - wall)
    const transfer = blade * Math.sin(p.stride)
    const step = Math.sin(p.gait) * stride + 0.79 * transfer
    const swim = glide * p.immersion
    // Resolve the moving body along the current-relative velocity, so a
    // plunge and a kick read differently even looking down on the wake.
    const slope = clamp(Math.atan2(p.vy - w.y, Math.max(3, along)), -1.02, 1.14)
    const swimTip = 1.27 - 0.92 * slope
    const beat = p.flutter * 1.37
    const sweep = 0.5 + 0.5 * Math.sin(beat)
    const reach =
      (1 - p.immersion) *
      flight *
      (1 - world.wing) *
      smooth(0.06, 0.32, p.airTime) *
      smooth(0.052, 0.37, p.clearance / Math.max(3, -p.vy))
    const sprint = fast * (1 - flight)
    const sit = Math.abs(p.carveLoad)
    const wind = (this.wind = p.cloth)
    const gust = (this.gust = smooth(0, 10, Math.hypot(w.x, w.y, w.z)))
    this.phase = p.flutter
    this.rush = smooth(-1, 23, along)
    const grip = (1 - smooth(0.5, 2, velocity)) * (1 - world.wing) * (p.tune - 0.38)
    const lean = (this.lean = clamp(
      mix(
        p.roll * 0.61 + p.lateral * 0.082 + p.carveLoad * 0.27 + 0.143 * transfer,
        p.roll * 0.89,
        glide,
      ),
      -0.99,
      0.99,
    ))
    const runner = +(style === 'sirocco'),
      kite = +(style === 'kite')
    // Trail the legs as the air begins to carry weight. A dive draws the
    // feet aft. Flaring or skimming a ridge brings both ankles back under
    // the hips before impact. One knee stays a little higher in the stream.
    const streaming = smooth(2.2, 19, along) * smooth(0.1, 0.62, p.airTime)
    const plunge = smooth(0.08, 0.84, 0.35 * p.trim - 0.77 * p.pitch - 0.16 * slope)
    const clear = smooth(0.035, 0.39, p.clearance / Math.max(3, -p.vy))
    // Cloth follows through a landing. The soles have to hit the marks
    // on contact, including when a rising slope catches a level glide.
    const closing = -(p.vx * n.x + p.vy * n.y + p.vz * n.z)
    const free = smooth(0, 0.18, (p.clearance * n.y) / Math.max(1.8, closing))
    const trailing = free * glide
    const loaded = (1 - p.flare * 0.91) * clear
    const stretch =
      loaded * clamp(0.14 + 0.48 * streaming + 0.51 * plunge + 0.044 * runner - 0.066 * kite)
    const flightTip = 0.28 + 0.96 * stretch
    const rise = 0.247 + 1.01 * stretch
    const pulse = 0.068 * Math.sin(p.flutter * 0.57 + 0.77)
    const hipSet = 0.037 * kite - 0.065 * runner
    const width = (this.fold = clamp(
      glide * clamp(0.24 + 1.01 * p.spread) + (1 - flight) * world.wing * p.tune * (0.162 + 0.102 * gust),
    ))
    const bend = Math.sin(lean)
    const turning = Math.abs(bend)
    const rest = (1 - fast) * (1 - stride) * (1 - flight)
    // A held edge leads with the gaze. At rest the head turns a little
    // into the wind while the weight stays on the planted foot.
    const gaze = 0.3 * Math.sin(time * 0.69 + 1.4 * runner) + 0.145 * Math.sin(time * 1.43) + 0.17 * wind
    const glance = (this.glance = rest * gaze + 0.41 * p.turn + 0.102 * p.carveLoad)
    const sn = Math.sin(glance),
      cs = Math.cos(glance)
    this.faceSide = this.side * cs + this.view * sn
    this.faceView = this.view * cs - this.side * sn
    this.blink = smooth(0.093, 0.016, Math.abs(((time + 1.23) % 4.8) - 2.4))
    const sway =
      0.013 * Math.sin(1.73 * time) +
      0.041 * step +
      0.064 * transfer +
      rest * 0.011 * Math.sin(time * 0.77 + runner)
    const bank = lean * (0.32 + 0.34 * sprint + 0.47 * glide)
    // In a narrow cut the downhill normal can point straight into the
    // opposite bank. Keep the wing folded but mind the room for the lean.
    const recoil =
      slopeBrace > 0
        ? slopeBrace * smooth(1.45, 0.12, world.height(p.x + 0.54 * n.x, p.z + 0.54 * n.z) - p.y)
        : 0
    const repelX = recoil * n.x + pressure * facingRock.x
    const repelZ = recoil * n.z + pressure * facingRock.z
    const braceX = repelX * cy + repelZ * sy,
      braceZ = repelZ * cy - repelX * sy
    const hx =
      0.139 * bend +
      0.121 * p.carveLoad -
      (0.044 + 0.025 * runner - 0.029 * kite) * rest -
      0.14 * glide * bend +
      sway +
      0.183 * braceX
    const hz = 0.009 + 0.108 * sprint + 0.112 * sit + 0.137 * glide + 0.183 * braceZ
    const breath = 0.009 * Math.sin(time * 2.35) + 0.022 * stride * Math.cos(2 * p.gait)
    let hy =
      1.048 +
      breath -
      (0.135 - hipSet * 0.52) * sprint -
      (0.133 - hipSet) * sit -
      0.14 * turning -
      0.218 * p.landing -
      blade * (0.037 + 0.041 * Math.cos(p.stride * 2)) -
      0.085 * grip -
      0.117 * wall -
      0.21 * duck -
      0.047 * glide
    for (let k = 0; k < 2; k++) {
      const l = this.limbs[k],
        sign = k * 2 - 1
      const x = l.foot.x - p.x,
        z = l.foot.z - p.z
      const trail = rise + sign * (pulse + 0.109 + 0.101 * runner - 0.09 * p.roll) * loaded
      const leg = 0.886 - sign * (0.052 + 0.026 * runner + 0.051 * kite) * loaded
      const fx = mix(
        x * cy + z * sy,
        hx +
          sign * (0.086 - stretch * 0.041 + 0.011 * Math.sin(time * 3.1)) -
          0.19 * bend +
          0.034 * wind * loaded,
        trailing,
      )
      const fz = mix(
        z * cy - x * sy,
        mix(
          hz + leg * Math.sin(trail) + 0.043 * sign,
          hz + 0.786 * Math.sin(swimTip) + 0.11 * sign * Math.cos(beat * 2),
          p.immersion,
        ),
        trailing,
      )
      const fy =
        mix(
          l.foot.y - p.y + 0.04,
          mix(
            Math.max(0.083, 0.953 - leg * Math.cos(trail) + 0.018 * Math.sin(p.flutter * 0.81 + sign)),
            0.936 - 0.793 * Math.cos(swimTip) + 0.142 * sign * Math.sin(beat * 2),
            p.immersion,
          ),
          trailing,
        ) +
        reach * (0.186 - 0.115 * sign) +
        free * wall * (0.078 + 0.047 * sign)
      l.ankle3.set(fx, fy, fz)
      const span = (hx + sign * 0.083 - fx) ** 2 + (hz - sign * 0.019 - fz) ** 2
      // A planted foot limits hip height. In flight the pelvis leads,
      // and the free ankle can follow without pulling the spine down.
      const support = fy + 0.058 - 0.035 * bend * sign
      const ceiling = support + Math.sqrt(Math.max(0, legReach ** 2 - span))
      hy = Math.min(hy, mix(ceiling, hy, trailing))
    }
    const pelvis = this.pelvis.set(hx, hy, hz)
    this.project(this.hip, hx, hy, hz)
    // The spine rotates about the hips. Its length stays constant through
    // both edge changes and the release of a loaded turn.
    const tip =
      0.024 +
      (0.263 - hipSet) * sprint +
      0.15 * sit +
      0.137 * blade +
      0.11 * p.landing +
      flightTip * glide * (1 - p.immersion) +
      swimTip * swim
    const spine = this.delta
      .set(
        0.6 * bend + 0.39 * braceX + 0.038 * rest,
        Math.max(0.32 - swim, Math.cos(lean) * Math.cos(tip)),
        -Math.sin(tip) + 0.43 * braceZ,
      )
      .normalize()
      .multiplyScalar(0.584)
    // The painter's order follows the back of the torso even in a dive.
    // Looking from underneath should put the body in front of the mantle.
    const facing = (spine.y * dz - spine.z * v.y) / Math.max(0.0001, 0.584 * v.length())
    this.backView = mix(this.view, facing, glide)
    const neck = this.chest.copy(pelvis).add(spine)
    this.project(this.neck, neck.x, neck.y, neck.z)
    // The gaze follows the dive, but a change of heading must not
    // lengthen the joint between the shoulder line and the brow.
    this.head.copy(spine).multiplyScalar(0.175)
    this.head.y += 0.073 + 0.117 * stretch * glide + 0.045 * swim
    this.head.z -= 0.043 + 0.045 * fast
    this.head.x += 0.075 * sn
    this.head.y -= 0.029 * Math.abs(sn) + 0.018 * runner * rest
    this.head.setLength(0.184).add(neck)
    this.project(this.brow, this.head.x, this.head.y, this.head.z)
    // The streamer starts at the same projected finial as the painted
    // brim, including the view from above in a dive.
    this.brim = clamp(
      (this.back.y - 0.055 + 0.111 * this.faceView + 0.07 * this.rush) * 0.357,
      -0.23,
      0.294,
    )
    this.pin.copy(this.brow)
    this.pin.y += 0.087 + 0.123 * Math.sqrt(1 - (this.brim / brimRadius) ** 2)
    for (let k = 0; k < 2; k++) {
      const l = this.limbs[k],
        side = k * 2 - 1
      const hipX = hx + side * 0.083,
        hipY = hy + 0.035 * bend * side,
        hipZ = hz - 0.019 * side
      const a = l.ankle3
      const axis = this.delta.set(a.x - hipX, a.y + 0.058 - hipY, a.z - hipZ)
      let length = axis.length()
      if (length > legReach) {
        axis.multiplyScalar(legReach / length)
        length = legReach
        a.set(hipX + axis.x, hipY + axis.y - 0.058, hipZ + axis.z)
      }
      this.project(l.ankle, a.x, a.y, a.z)
      this.project(
        l.toe,
        a.x + side * (0.054 - 0.04 * trailing),
        a.y - 0.015 - (0.115 - 0.073 * stretch) * trailing,
        a.z - 0.146 + (0.206 + 0.093 * stretch) * trailing,
      )
      this.project(l.hip, hipX, hipY, hipZ)
      // Two bone knee with a forward, slightly outward bending plane.
      axis.multiplyScalar(1 / Math.max(0.001, length))
      const hinge = l.knee3.set(side * (0.33 + 0.36 * sprint) + 0.22 * bend, 0.02, -1)
      hinge.addScaledVector(axis, -hinge.dot(axis)).normalize()
      hinge.multiplyScalar(Math.sqrt(legSegment ** 2 - 0.25 * length * length))
      const knee = hinge
      knee.x += (hipX + a.x) * 0.5
      knee.y += (hipY + a.y + 0.058) * 0.5
      knee.z += (hipZ + a.z) * 0.5
      this.project(l.knee, knee.x, knee.y, knee.z)
      const shoulder = l.shoulder3.set(
        neck.x + side * 0.208 * Math.cos(bank),
        neck.y - 0.068 - side * (0.202 * Math.sin(bank) + rest * (0.024 + 0.012 * runner - 0.02 * kite)),
        neck.z + side * (0.103 * step + 0.108 * sprint + 0.068 * wind + 0.049 * rest + 0.018 * sn),
      )
      this.project(l.shoulder, shoulder.x, shoulder.y, shoulder.z)
      const inside = Math.max(0, side * p.carveLoad),
        outside = Math.max(0, -side * p.carveLoad)
      const spread = width * 0.98 + 0.13 * (1 - width) * p.spread
      // Sirocco hooks one thumb into the sash. Ibis lets the wide
      // sleeves fall. Kite keeps both wrists under the flared hem.
      const tucked = rest * (k ? 0.65 * kite : 0.79 * runner + 0.43 + 0.25 * kite)
      const arm =
        0.085 +
        0.263 * sprint -
        0.149 * blade +
        0.228 * outside +
        0.11 * reach +
        0.067 * inside -
        0.103 * tucked +
        0.033 * runner * rest
      const low =
        0.657 -
        0.174 * sprint -
        0.282 * outside +
        0.142 * inside -
        0.271 * reach -
        0.153 * tucked -
        0.049 * runner * rest -
        0.084 * stride
      const reachX =
        neck.x + side * (0.91 - 0.054 * runner - swim * (0.07 + 0.33 * sweep)) * Math.cos(bank)
      const reachY =
        neck.y +
        0.058 -
        0.91 * side * Math.sin(bank) +
        swim * (0.26 * Math.sin(beat - 0.91) + 0.13 * slope) +
        0.08 * p.flare +
        0.093 * kite -
        0.032 * runner +
        0.036 * side * Math.sin(p.flutter - 0.2 * side)
      const hand = l.hand3.set(
        mix(shoulder.x + side * arm + 0.19 * braceX, reachX, spread),
        mix(shoulder.y - low + 0.183 * wall - 0.025 * side * Math.sin(p.flutter), reachY, spread),
        mix(
          shoulder.z +
            side * 0.39 * step -
            0.017 +
            0.221 * sprint +
            0.171 * outside -
            0.298 * inside -
            0.126 * tucked -
            0.062 * rest,
          neck.z + 0.074 + 0.173 * stretch + swim * (0.091 - 0.685 * sweep),
          spread,
        ),
      )
      // Keep the wrist pin inside arm's reach even at full extension.
      // Bend two equal bones into a plane behind the upper arm. Bias the
      // elbow down as the sail takes tension, and out to brace on landing.
      axis.subVectors(hand, shoulder)
      const reach3 = Math.max(0.001, axis.length())
      const extension = Math.min(0.707, reach3)
      axis.multiplyScalar(1 / reach3)
      if (reach3 > extension) hand.copy(shoulder).addScaledVector(axis, extension)
      const elbow = l.elbow3.set(
        side * (0.33 + 0.59 * tucked + 0.32 * p.landing),
        -0.19 - 0.92 * spread - 0.22 * outside,
        0.87 - 0.32 * spread,
      )
      elbow
        .addScaledVector(axis, -elbow.dot(axis))
        .normalize()
        .multiplyScalar(Math.sqrt(0.356 ** 2 - 0.25 * extension * extension))
        .addScaledVector(shoulder, 0.5)
        .addScaledVector(hand, 0.5)
      this.project(l.hand, hand.x, hand.y, hand.z)
      this.project(l.elbow, elbow.x, elbow.y, elbow.z)
    }
    this.wind = clamp(wind + 0.215 * Math.tanh(cross * 0.082), -1, 1)
  }
}
