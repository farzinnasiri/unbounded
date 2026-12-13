import { Vector3, type PerspectiveCamera } from 'three/webgpu'
import { Brim } from './brim'
import { afloat, breach, Gesture } from './gesture'
import type { Attire } from '../core/config'
import type { World } from '../core/world'
import { clamp, mix, smooth, type V3 } from '../core/math'
import type { Pose } from '../core/sim'
import { plantTime } from '../core/vault'
import { print, setFeet, faceGap, wallFold, strideSpeed } from '../core/stance'

// Positions in the rig are in metres, relative to the rider. X is right,
// Y is up, and Z is aft. Project once per joint to place the brush strokes.
// Keep their distance to the viewing plane for occlusion and reflections.
const legSegment = 0.49
// A slight bend keeps the knee facing forward at full extension.
const legReach = 2 * legSegment - 0.002

class Limb {
  readonly foot = print()
  readonly elbow = new Vector3()
  readonly hand = new Vector3()
  readonly ankle3 = new Vector3()
  readonly hip3 = new Vector3()
  readonly socket3 = new Vector3()
  readonly direction = new Vector3()
  readonly knee3 = new Vector3()
  readonly hand3 = new Vector3()
  readonly elbow3 = new Vector3()
  readonly shoulder3 = new Vector3()
}

// The heightfield and the arch can meet at a narrow cleft. Resolve both
// contacts in figure space, without sampling the world at every cloth vertex.
class ContactPlane {
  private readonly n = new Vector3()
  private readonly tangent = new Vector3()
  offset = Infinity
  set(n: V3, offset: number, cy: number, sy: number) {
    this.n.set(n.x * cy + n.z * sy, n.y, n.z * cy - n.x * sy)
    this.offset = offset
  }
  slide(q: Vector3, margin: number) {
    const blocked = margin - this.offset - this.n.dot(q)
    if (blocked > 0) q.addScaledVector(this.n, blocked)
  }
  uphill() {
    return smooth(0.86, 0.06, this.offset) * smooth(0.08, 0.51, this.n.z)
  }
  // Favour a bend away from nearby stone before applying the hard
  // constraint. The upper and lower joints must both have room.
  guard(pole: Vector3, a: Vector3, b: Vector3, margin: number, side: number) {
    if (this.offset >= 3) return
    const d = this.offset + 0.5 * (this.n.dot(a) + this.n.dot(b)) - margin
    const weight = smooth(0.37, 0.048, d)
    if (weight > 0) {
      if (side) {
        pole.x += side * weight * 0.78 * smooth(1.08, 0.08, Math.abs(this.n.x))
        pole.z -= 1.4 * weight
        // At a head-on pier a crouched knee has two equally short
        // routes around the face. Lead to the outside of its hip before
        // the projected hinge can change sides at the centre.
        const turn = smooth(0.47, 0.88, this.n.z) * smooth(0.42, 0.13, d)
        pole.x += side * 2.45 * turn
      } else {
        pole.addScaledVector(this.n, 0.27 * weight)
        pole.y -= 0.54 * weight
      }
    }
  }
  // A free hand may slide. Keeping both ends of a folded arm fixed
  // would leave two elbow solutions that exchange sides near a wall.
  // Constrain the upper arm on its sphere, then refit the wrist.
  private sweep(q: Vector3, pin: Vector3, margin: number, radius: number, elbow = false) {
    if (this.offset >= 3 || this.offset + this.n.dot(q) >= margin) return false
    const reach = clamp(margin - this.offset - this.n.dot(pin), -radius, radius)
    q.sub(pin)
    const normal = this.n.dot(q)
    if (elbow && normal < -0.13) {
      // If the upper arm points straight into the rock, its projection
      // onto the wall has no stable direction. Carry the elbow down
      // along the wall before it reaches that pole.
      const bend = smooth(0, 0.14, reach - normal) * smooth(0.13, 0.267, -normal)
      q.y -= 0.46 * bend
      q.z += 0.21 * bend
    }
    q.addScaledVector(this.n, -this.n.dot(q))
    if (q.lengthSq() < 1e-10) {
      if (Math.abs(this.n.y) < 0.94) q.set(0, -1, 0).addScaledVector(this.n, this.n.y)
      else q.set(0, 0, 1).addScaledVector(this.n, -this.n.z)
    }
    q.setLength(Math.sqrt(Math.max(0, radius * radius - reach * reach)))
      .add(pin)
      .addScaledVector(this.n, reach)
    return true
  }
  slideLimb(root: Vector3, joint: Vector3, end: Vector3, margin: number, radius: number, elbow = false) {
    if (this.sweep(joint, root, margin, radius, elbow)) {
      end.sub(joint)
      if (end.lengthSq() < 1e-10) end.subVectors(joint, root)
      end.setLength(radius).add(joint)
      this.sweep(end, joint, 0.055, radius)
    }
  }
  // The joint may rotate on the circle perpendicular to the limb axis.
  // Choose the closest feasible angle. Both bones keep their lengths.
  bend(q: Vector3, axis: Vector3, from: Vector3, half: number, margin: number) {
    const blocked = margin - this.offset - this.n.dot(q)
    if (blocked <= 0) return
    const t = this.tangent.copy(this.n).addScaledVector(axis, -axis.dot(this.n))
    const gain = t.length()
    if (gain < 0.0001) return
    t.multiplyScalar(1 / gain)
    q.sub(from).addScaledVector(axis, -half)
    const radius = q.length()
    const old = q.dot(t)
    const normal = Math.min(radius, old + blocked / gain)
    q.addScaledVector(t, -old)
    if (q.lengthSq() < 1e-10) q.crossVectors(t, axis)
    q.setLength(Math.sqrt(Math.max(0, radius * radius - normal * normal)))
      .addScaledVector(t, normal)
      .add(from)
      .addScaledVector(axis, half)
  }
}

export class Rig {
  readonly action = new Gesture()
  readonly brim = new Brim()
  readonly clasp = new Vector3()
  readonly claspAcross = new Vector3()
  readonly claspUp = new Vector3()
  readonly claspFace = new Vector3()
  hold = 0
  look = 0
  readonly limbs = [new Limb(), new Limb()]
  readonly neck = new Vector3()
  readonly brow = new Vector3()
  readonly pin = new Vector3()
  readonly chest = new Vector3()
  readonly front = new Vector3()
  headTilt = 0
  readonly pelvis = new Vector3()
  readonly head = new Vector3()
  readonly eye = new Vector3()
  readonly right = new Vector3()
  readonly up = new Vector3()
  readonly back = new Vector3()
  private readonly rock = new Vector3()
  private readonly bed = new Vector3()
  private readonly floor = new ContactPlane()
  private readonly pier = new ContactPlane()
  private readonly hipSocket = new Vector3()
  nearRock = false
  slide(q: Vector3, margin: number) {
    if (this.floor.offset < 3) this.floor.slide(q, margin + 0.047 * Math.min(1.6, q.x * q.x + q.z * q.z))
    if (this.pier.offset < 3) this.pier.slide(q, margin)
  }
  private readonly ray = new Vector3()
  private readonly delta = new Vector3()
  cy = 1
  sy = 0
  side = 0
  view = 1
  faceSide = 0
  faceView = 1
  blink = 0
  jump = 0
  unwind = 0
  glance = 0
  lean = 0
  glide = 0
  fold = 0
  gust = 0
  fast = 0
  rush = 0
  wall = 0
  wind = 0
  span = 2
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
    // Cloth has a size in metres. Zooming and orbiting cannot change
    // either wingtip or the position where a trail leaves the wrist.
    this.span = style === 'kite' ? 1.25 : style === 'ibis' ? 2.08 : 2.29
    const view = Math.hypot(dx, dz) || 1
    this.side = dx / view
    this.view = dz / view
    const a = this.limbs[0],
      b = this.limbs[1]
    setFeet(world, p, n, a.foot, b.foot)
    const along = (p.vx - w.x) * sy - (p.vz - w.z) * cy
    const cross = (w.x - p.vx) * cy + (w.z - p.vz) * sy
    const velocity = strideSpeed(p, n)
    // The support line can pass beneath the rock while a forward lean
    // puts the head through it. Bow under the soffit or set a shoulder
    // against the wall, leaving the planted feet on their actual marks.
    const facingRock = this.rock.set(0, 0, 0)
    const flank = world.arches?.gap(p.x, p.y + 0.82, p.z, facingRock) ?? Infinity
    this.pier.set(facingRock, flank - 0.808 * facingRock.y, cy, sy)
    // On the shoulder of an arch the support normal belongs to the pier.
    // The true bed may still rise into the arm and hem on the opposite side.
    const under = flank < 3 ? world.normal(p.x, p.z, this.bed) : n
    const space = flank < 3 ? p.y - world.height(p.x, p.z) : p.clearance
    const room = faceGap(world, p, under, space)
    this.floor.set(under, under.y > 0.995 ? Infinity : room + 0.012 * under.y, cy, sy)
    this.nearRock = this.floor.offset < 3 || this.pier.offset < 3
    facingRock.set(0, 0, 0)
    const gap = world.arches?.gap(p.x, p.y + 1.63, p.z, facingRock) ?? Infinity
    // A close fly-by can cover half a metre in a tick. Give the
    // shoulders time to fold before the shoulder plane reaches stone.
    const caution = smooth(2, 56, velocity)
    const pressure = smooth(0.85 + 0.42 * caution, 0.09 * caution, gap)
    const duck = pressure * Math.max(0, -facingRock.y)
    const vault = p.vault ? smooth(0, 0.079, plantTime - p.vault) * smooth(0, 0.17, p.vault) : 0
    const fingerY = p.palmY - p.y
    const press = vault * smooth(-0.24, 0.47, fingerY)
    const vaultKnee = vault * smooth(1.71, 0.35, fingerY)
    const slopeBrace = wallFold(p, under, room) * (1 - 0.76 * vault)
    const cushion = smooth(2, 27, velocity) * Math.max(smooth(0.01, 0.46, room), smooth(14, 32, p.pace))
    const gatherWall = mix(slopeBrace, p.guard, 0.93 * cushion)
    const plant = p.bracing * (1 - vault) * (1 - 0.7 * p.immersion)
    // Keep pushing against the first contact while passing a corner.
    // The true normal still directs the physical kick immediately.
    const follow = smooth(0.13, 0.72, p.bracing)
    const normalX = mix(p.wallX, p.yieldX, follow)
    const normalZ = mix(p.wallZ, p.yieldZ, follow)
    const palmX = normalX * cy + normalZ * sy
    const palmZ = normalZ * cy - normalX * sy
    const wall = (this.wall = Math.max(
      gatherWall,
      mix(pressure, p.guard, caution * 0.91),
      plant,
      p.guard * (1 - vault) * 0.97,
    ))
    const surf = p.skimStance * (1 - 0.52 * wall)
    // A swimmer brushing the seabed is still supported by the water.
    // The lee leg can brace while the other completes its kick.
    const supported = afloat(p)
    const buoyant = supported * (1 - p.planing)
    const flight = Math.max(p.airborneBlend, buoyant) * (1 - p.skimStance)
    // Wing loading limits actual lift. It should not limit how far a
    // person can tuck and pitch into a plunge over deep water.
    const crest = smooth(0.08, 0.51, p.wetness)
    const drop = smooth(1.11, 2.4, p.airTime) * smooth(-0.93, -10, Math.sin(p.pitch) * p.pace)
    const plungeRoom =
      Math.max(drop, crest) *
      smooth(0.4, 1.35, p.airTime) *
      smooth(0.11, 1.6, room) *
      (1 - 0.7 * smooth(0, 0.71, p.touchdown) * smooth(-0.1, -0.38, p.pitch))
    const glide = (this.glide =
      flight *
      (1 - vault) *
      mix(world.wing, 1, Math.max(supported, plungeRoom)) *
      (1 - wall * (0.87 - 0.54 * buoyant)))
    const fast = (this.fast = smooth(2, 14, Math.max(velocity, 0.85 * p.pace)))
    const stride =
      Math.max(p.run, smooth(0.16, 1.58, velocity) * (1 - smooth(2.4, 6.6, velocity))) *
      (1 - flight) *
      (1 - wall)
    const blade = p.skate * (1 - flight) * (1 - wall)
    const transfer = blade * Math.sin(p.stride)
    const step = Math.sin(p.gait) * stride * (1 + 0.43 * p.run) + 0.79 * transfer
    const swim = glide * supported
    // Resolve the moving body along the current-relative velocity, so a
    // plunge and a kick read differently even looking down on the wake.
    const slope = clamp(Math.atan2(p.vy - w.y, Math.max(3, along)), -1.02, 1.14)
    const sprint = fast * (1 - flight) * (1 - 0.55 * p.run) * (1 - 0.28 * surf)
    const sit = Math.abs(p.carveLoad) + surf * 0.25 * Math.abs(p.turn)
    const wind = (this.wind = p.cloth)
    const gust = (this.gust = smooth(0, 10, Math.hypot(w.x, w.y, w.z)))
    this.phase = p.flutter
    this.rush = smooth(-1, 23, along)
    const grip = (1 - smooth(0.5, 2, velocity)) * (1 - world.wing) * (p.tune - 0.38)
    const lean = (this.lean = clamp(
      mix(
        mix(
          p.roll * 0.61 + p.lateral * 0.082 + p.carveLoad * 0.27 + 0.143 * transfer,
          0.38 * p.turn + 0.21 * p.roll,
          surf,
        ),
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
    const ibis = 1 - runner - kite
    // Cloth follows through a landing. The soles have to hit the marks
    // on contact, including when a rising slope catches a level glide.
    const closing = -(p.vx * under.x + p.vy * under.y + p.vz * under.z)
    // Against steep banks the guard already controls the fold. Use
    // vertical speed to gather the legs so that a changing face angle
    // cannot snap a fully extended line back into a crouch.
    const arrival = mix(-p.vy, closing, smooth(0.34, 0.88, under.y))
    const edgeSpeed =
      smooth(5, 16, Math.max(Math.hypot(p.vx, p.vz), 0.87 * p.pace)) * smooth(-0.79, -0.23, p.pitch)
    // A bridge deck has its own support surface. Use the smaller of
    // the space to the bed and the actual clearance above the arch.
    const shoeGap = Math.min(room, p.clearance)
    const free = mix(
      smooth(0, 0.15, shoeGap / Math.max(1.8, arrival)),
      smooth(0, 1, p.legRoom),
      edgeSpeed,
    )
    const act = this.action
    act.update(p, style, free, glide, slope, closing, edgeSpeed)
    const { push, reach, dive, recovery, run, skim } = act
    // Pass the leading knee across the flight line as gravity takes
    // the jump. A loaded wing, a shallow skim or a flare opens it again.
    const untilApex = p.vy / world.spec.gravity
    const jump = (this.jump =
      (1 - glide) *
      (1 - vault) *
      (1 - wall) *
      (1 - surf) *
      (1 - p.immersion) *
      smooth(0.033, 0.237, p.airTime) *
      free *
      smooth(0.91, 0.065, p.touchdown))
    const unwind = (this.unwind = smooth(0.342 - 0.116 * ibis, -0.281 - 0.126 * ibis, untilApex))
    const spreadHands = jump * (0.19 + 0.246 * ibis + 0.24 * kite + 0.51 * unwind)
    const tuckOver =
      crest *
      plungeRoom *
      (1 - p.flare) *
      (1 - p.immersion) *
      (1 - p.planing) *
      (1 - dive) *
      smooth(0.18, 2.52, p.y - world.sea) *
      smooth(0.75, 0.31, p.spread) *
      smooth(-0.49, 0.21, untilApex) *
      smooth(1.67, 1.03, untilApex) *
      (1 - wall)
    const tuck = (act.tuck = Math.max(act.tuck, tuckOver * (0.39 + 0.29 * runner + 0.4 * kite)))
    const emerge = (act.emerge = breach(p, world.sea) * (1 - wall))
    const toss = emerge * (1 - 0.63 * ibis)
    const depth = world.sea - p.y
    const surface =
      smooth(1.69, 1.06, depth) *
      smooth(-0.13, 0.38, depth) *
      smooth(4.5, 1.35, Math.abs(p.vy)) *
      swim *
      (1 - wall)
    const { crawl, scull, coil, stroke } = act
    const cycle = Math.sin(stroke)
    // Current-relative velocity can reverse in a single contact. Near
    // stone, let the shoulders follow the inertial pitch before committing
    // to the new streamline. Keep the chin raised above the seabed.
    const swingRoom = smooth(0.07, 0.87, p.legRoom)
    const swimSlope = mix(
      slope,
      clamp(p.pitch, -1.02, 1.14),
      Math.max(1 - swingRoom, smooth(0.06, 0.58, p.guard)),
    )
    const longAxis = 1.51 - 0.91 * mix(Math.max(-0.1, swimSlope), swimSlope, swingRoom)
    const swimTip = mix(
      longAxis - 0.26 * act.pull * (1 - crawl) - (0.67 - 0.4 * surface) * skim + 0.234 * coil * cycle,
      0.25 + 0.098 * cycle,
      scull,
    )
    const trailing = Math.max(free * (1 - 0.66 * wall * wall), buoyant * (1 - wall)) * glide
    const loaded = (1 - p.flare * 0.86) * smooth(0.012, 0.27, p.clearance / Math.max(3, -p.vy))
    const stretch = loaded * clamp(0.27 + 0.38 * streaming + 0.111 * runner - 0.102 * ibis)
    // Commit the spine and both feet to the line of a dive. The head
    // leads the shoulders below the hips, then lifts out first on flare.
    const race = act.race * (1 - p.guard) * (1 - run)
    const cup = act.cup
    const divePitch = 1.67 + 0.71 * clamp(-slope) - 0.118 * ibis + 0.115 * kite
    const flightTip = mix(
      0.31 +
        0.87 * stretch -
        0.109 * ibis +
        0.068 * runner -
        (0.49 + 0.14 * runner) * act.climb -
        0.235 * cup +
        0.337 * act.sweepWing,
      divePitch,
      dive,
    )
    const rise =
      mix(0.21 + 0.64 * stretch - 0.391 * act.climb + 0.461 * act.sweepWing, divePitch, dive) +
      act.sweepBack
    const pulse = 0.035 * Math.sin(p.flutter * 0.57 + 0.77)
    const hipSet = 0.052 * kite - 0.096 * runner + 0.044 * ibis
    const spread = smooth(0.09, 0.82, p.spread)
    const sail =
      glide * mix((0.083 + 0.917 * spread) * (1 - 0.48 * dive), 0.23 + 0.14 * act.sweep, supported)
    const balance = (0.205 * ibis + 0.077 * kite) * (sit + 0.22 * sprint)
    const width = (this.fold = clamp(
      sail * (1 - 0.31 * toss) +
        balance +
        spreadHands * (0.153 + 0.16 * ibis + 0.081 * kite) +
        (1 - flight) * world.wing * p.tune * (0.162 + 0.102 * gust) +
        surf * (0.277 + 0.289 * ibis + 0.16 * p.tune),
    ))
    const bend = Math.sin(lean)
    const turning = Math.abs(bend)
    const rest = (1 - fast) * (1 - stride) * (1 - flight)
    // Watch the air before committing. The wrist leads the head, then
    // remains at the fastening through the weight shift. Every beat comes
    // from recorded simulation time, including on an instantaneous seek.
    const beat = (time + 0.31 * Math.sin(time * 0.49) + 0.44 * Math.sin(time * 0.17) + 0.18 * gust) % 12.7
    const ready = smooth(0, 1, p.settled) * (1 - wall) * (1 - vault) * (1 - flight)
    const hold = (this.hold = ready * smooth(1.81, 2.52, beat) * smooth(4.62, 3.98, beat))
    const look = (this.look = ready * smooth(2.42, 2.98, beat) * smooth(4.09, 3.66, beat))
    const listen = kite * look
    const gaze = 0.3 * Math.sin(time * 0.69 + 1.4 * runner) + 0.145 * Math.sin(time * 1.43) + 0.17 * wind
    const glance = (this.glance =
      rest * gaze +
      0.37 * p.turn +
      0.095 * p.carveLoad +
      look * (0.235 * runner + 0.44 * ibis - 0.37 * kite - 0.27 * wind))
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
    const bank =
      lean * mix(0.32 + 0.34 * sprint + 0.67 * glide, 0.78 - 0.39 * ibis, surf) + 0.49 * crawl * cycle
    // In a narrow cut the downhill normal can point straight into the
    // opposite bank. Keep the wing folded but mind the room for the lean.
    const recoil =
      slopeBrace > 0
        ? Math.min(gatherWall, slopeBrace) *
          smooth(1.45, 0.12, world.height(p.x + 0.54 * under.x, p.z + 0.54 * under.z) - p.y)
        : 0
    const carried = Math.max(smooth(2, 25, p.pace), p.bracing)
    const repelX = mix(recoil * under.x + pressure * facingRock.x, p.yieldX, carried)
    const repelZ = mix(recoil * under.z + pressure * facingRock.z, p.yieldZ, carried)
    const braceX = repelX * cy + repelZ * sy,
      braceZ = repelZ * cy - repelX * sy
    // Give the loaded knee room between its hip and the face
    // before contact. Keep the sole pinned against the same stone.
    const give = 0.183 + 0.268 * smooth(0.21, 0.89, p.brace) * (1 - swim) * (1 - vault)
    const hx =
      -0.084 * press +
      0.139 * bend +
      surf * (0.226 * p.turn + 0.082 * ibis - 0.113 * runner) +
      (0.121 + 0.057 * runner) * p.carveLoad -
      (0.044 + 0.025 * runner - 0.029 * kite) * rest -
      (0.39 - 0.143 * kite) * glide * bend -
      0.071 * runner * dive +
      sway +
      look * (0.121 * runner - 0.068 * ibis + 0.048 * kite) +
      give * braceX
    const hz =
      -0.131 * press + 0.009 + 0.1 * sprint + 0.106 * sit + 0.137 * glide + give * braceZ - 0.058 * run
    const breath = 0.009 * Math.sin(time * 2.35) + (0.023 + 0.037 * run) * stride * -Math.cos(2 * p.gait)
    let hy =
      1.048 +
      breath -
      0.036 * listen -
      (0.135 - hipSet * 0.52) * sprint -
      (0.133 - hipSet) * sit -
      0.14 * turning -
      (0.226 + 0.046 * runner - 0.04 * kite) * recovery -
      (0.096 + 0.064 * runner - 0.028 * ibis) * reach -
      race * (0.112 + 0.125 * runner + 0.062 * kite) -
      act.sink -
      0.057 * run -
      0.09 * push +
      0.077 * tuck -
      jump * (0.045 * kite + 0.125 * runner) * unwind -
      blade * (0.037 + 0.041 * Math.cos(p.stride * 2)) -
      0.085 * grip -
      0.117 * wall -
      0.21 * duck -
      0.047 * glide -
      surf * (0.087 + 0.091 * runner - 0.09 * ibis)
    // Set the hips under the free surface as the shoulders roll
    // through it. On a kick the same motion carries out of the water.
    // The aft boot folds over the working leg. Ibis draws a line
    // from the single pressure point to the brim. Sirocco sits low
    // over a driving knee, while Kite leads with a high bent knee.
    const edgeDepth = clamp(depth, 0.027, 0.194)
    const edgeHeight = 1.169 - 0.54 * runner - 0.24 * kite - (0.122 + 0.085 * runner) * turning
    hy = mix(hy, edgeHeight + edgeDepth, surf)
    hy = mix(hy, clamp(depth - 0.203 - 0.318 * scull + 0.036 * cycle, 0.38, 0.993), surface)
    // Keep room for the knees when landing into a rising face. A deep
    // squat with the soles pinned would force one knee to turn backwards.
    if (this.nearRock || p.guard > 0.04) {
      const steep = Math.max(
        this.floor.uphill() * (1 - 0.59 * caution),
        this.pier.uphill(),
        smooth(0.04, 0.71, p.guard),
        0.84 * smooth(0.14, 0.66, p.brace),
      )
      const longLeg = smooth(0.52, 0.96, Math.max(p.guard, p.brace))
      hy += Math.max(0, 0.965 + 0.11 * longLeg - hy) * steep * (1 - duck)
    }
    // A hand vault rolls the pelvis over the pivot, with the free
    // leg coming through first. Reach and compression follow the
    // measured corner, so high and low banks have different timing.
    hy = mix(hy, 0.864 - 0.187 * vaultKnee + 0.04 * ibis, vault)
    let lowestSeat = -Infinity,
      highestSeat = Infinity
    for (let k = 0; k < 2; k++) {
      const l = this.limbs[k],
        sign = k * 2 - 1
      const x = l.foot.x - p.x,
        z = l.foot.z - p.z
      const trail =
        rise +
        sign *
          ((pulse + 0.137 * runner - 0.068 * p.roll) * loaded * (1 - dive) +
            dive * (-0.084 * runner + 0.185 * kite))
      const leg =
        0.954 -
        (sign > 0 ? 0.12 * runner + 0.089 * kite : 0.01) * (1 - dive) -
        dive * (sign > 0 ? 0.139 * runner : 0.364 * kite)
      const twist = (0.73 - 0.32 * swim) * lean
      const flick = sign * Math.sin(stroke * 2 + 0.48)
      const axis =
        mix(trail, swimTip, supported) +
        0.315 * crawl * flick +
        0.44 * scull * sign * cycle -
        0.49 * coil * Math.sin(stroke + 0.88)
      const draw = mix(0.44 * act.kick + 0.037, 0.087 - 0.056 * flick, crawl)
      const length = leg - swim * mix(draw, 0.318 + 0.092 * sign * cycle, scull)
      const cross =
        (0.032 - 0.074 * ibis + dive * (0.092 * runner + 0.078 * kite) + 0.13 * p.flare) * loaded
      const arc = length * Math.cos(axis)
      const trailX = hx + sign * (cross + 0.16 * swim * act.kick) - Math.sin(twist) * arc - 0.19 * bend
      const trailY = hy - arc * Math.cos(twist) - 0.04 - sign * 0.054 * swim * act.kick
      const trailZ = hz + length * Math.sin(axis) + sign * (0.056 + 0.036 * kite) * (1 - dive)
      const lead = k ? 1 : 0
      const gather = tuck * (1 - 0.24 * wall)
      const jumpX = sign * (0.091 + 0.072 * runner) * gather
      const jumpZ =
        gather * (lead ? -0.37 - 0.19 * runner + 0.17 * kite : 0.32 + 0.25 * kite + 0.11 * runner) +
        reach * free * (lead ? -0.105 : 0.098) +
        push * 0.13
      const jumpY =
        jump *
          (0.183 * kite * lead - 0.116 * runner * (1 - lead) + 0.14 * ibis * (1 - lead)) *
          (1 - unwind) +
        gather * (lead ? 0.565 + 0.14 * runner + 0.093 * kite : 0.135 + 0.22 * kite + 0.036 * runner) +
        reach * free * (lead ? 0.038 : 0.241)
      const swing = trailing * (1 - lead * (1 - free) * buoyant * (0.39 + 0.61 * act.kick))
      const fx = mix(x * cy + z * sy, trailX, swing) + jumpX
      const fz = mix(z * cy - x * sy, trailZ, swing) + jumpZ
      const fy =
        mix(l.foot.y - p.y + 0.04, trailY, swing) +
        jumpY +
        free * p.airborneBlend * wall * (0.059 + 0.028 * sign)
      const shoe = surf * mix(smooth(0, 0.614, p.clearance), smooth(0.14, 1, p.legRoom), edgeSpeed)
      if (shoe > 0) {
        const heel = k ? 0.172 - 0.152 * runner - 0.046 * kite : 0.401 - 0.237 * runner + 0.162 * kite
        const reach = k ? -0.024 - 0.31 * runner - 0.123 * kite : 0.442 + 0.33 * runner - 0.39 * kite
        const aside = k ? -0.025 + 0.18 * runner + 0.061 * kite : 0.041 - 0.39 * runner - 0.294 * kite
        l.ankle3.set(
          mix(fx, aside - 0.122 * p.turn * (1 - 0.5 * runner), shoe),
          mix(fy, edgeDepth + heel, shoe),
          mix(fz, reach, shoe),
        )
      } else l.ankle3.set(fx, fy, fz)
      if (emerge > 0) {
        // The opposite knee drives forward while the released foot
        // trails clear of the surface.
        const a = l.ankle3
        a.x = mix(a.x, sign * (0.051 + 0.12 * kite), emerge)
        a.y = mix(a.y, k ? 0.34 + 0.19 * kite + 0.07 * runner : 0.058, emerge)
        a.z = mix(a.z, k ? -0.26 + 0.23 * ibis : 0.41, emerge)
      }
      // Let the outside leg swing through. The planted sole stays
      // close to the surface and under the opposite pressing hand.
      if (plant > 0.0001 && !p.grounded) {
        const a = l.ankle3
        // On a descending wall, lower the free sole as the rock
        // bends into a slope that can support both feet.
        const lower = smooth(0.18, 0.44, under.y) * smooth(0.24, 0.02, space)
        const pinch =
          plant *
          (1 - lower) *
          smooth(0.27, 0.86, p.airborneBlend) *
          smooth(-0.2, 0.25, sign * (palmX + 0.12))
        a.x = mix(a.x, 0.115 * sign + 0.02 * palmX, pinch)
        a.z = mix(a.z, 0.062 * palmZ, pinch)
        a.y = mix(a.y, 0.415, pinch)
      }
      if (vault) {
        const a = l.ankle3
        a.x = mix(a.x, sign * (0.116 + 0.198 * vaultKnee), vault)
        a.y = mix(a.y, k ? 0.04 + 0.207 * vaultKnee : 0.16 + 0.418 * vaultKnee, vault)
        a.z = mix(a.z, k ? 0.331 + 0.133 * runner : 0.168 - 0.537 * vaultKnee, vault)
        if (this.nearRock) this.slide(a, 0.06)
      }
      const span = (hx + sign * 0.083 - l.ankle3.x) ** 2 + (hz - sign * 0.019 - l.ankle3.z) ** 2
      // A planted foot limits hip height. In flight the pelvis leads,
      // and the free ankle can follow without pulling the spine down.
      const support = l.ankle3.y + 0.058 - 0.035 * bend * sign
      lowestSeat = Math.max(lowestSeat, support + 0.456)
      const ceiling = support + Math.sqrt(Math.max(0, legReach ** 2 - span))
      highestSeat = Math.min(highestSeat, ceiling)
      hy = Math.min(hy, mix(ceiling, hy, Math.max(trailing, vault)))
    }
    // Compress into a landing without folding a shin above the hips
    // when the uphill foot is planted higher than the downhill foot.
    const absorb = p.landing * (1 - flight) * (1 - vault) * (1 - surf)
    hy += Math.max(0, Math.min(lowestSeat, highestSeat) - hy) * absorb
    const pelvis = this.pelvis.set(hx, hy, hz)
    // The spine rotates about the hips. Its length stays constant through
    // both edge changes and the release of a loaded turn.
    const looseTip =
      0.024 +
      look * (0.121 * kite - 0.065 * ibis - 0.081 * runner) +
      (0.263 - hipSet) * sprint +
      0.15 * sit +
      0.137 * blade +
      0.24 * recovery +
      race * (0.286 + 0.218 * runner + 0.096 * kite) +
      0.23 * run +
      0.33 * tuck +
      jump * (0.176 * runner - 0.139 * ibis - 0.228 * unwind) +
      (0.14 + 0.126 * runner - 0.054 * ibis) * reach +
      act.drop -
      0.24 * emerge +
      flightTip * glide * (1 - supported) +
      swimTip * swim
    const tip = mix(
      mix(looseTip, 0.053 + 0.563 * runner + 0.149 * kite + 0.045 * turning, surf),
      0.751 + 0.496 * vaultKnee + 0.062 * runner - 0.059 * ibis - 0.54 * (vault - press),
      vault,
    )
    const spine = this.delta
      .set(
        mix(0.6 + 0.14 * runner - 0.19 * ibis, 0.73 + 0.27 * runner, surf) * bend +
          0.043 * surf * ibis +
          act.windup +
          0.39 * braceX +
          0.038 * rest +
          look * (0.273 * kite - 0.1 * runner + 0.048 * ibis),
        Math.cos(lean) * Math.cos(tip),
        -Math.sin(tip) + 0.43 * braceZ * (1 - vault),
      )
      .normalize()
      .multiplyScalar(0.584)
    const neck = this.chest.copy(pelvis).add(spine)
    this.project(this.neck, neck.x, neck.y, neck.z)
    // The gaze follows the dive, but a change of heading must not
    // lengthen the joint between the shoulder line and the brow.
    this.head.copy(spine).multiplyScalar(0.175)
    this.head.y +=
      0.073 +
      0.086 * stretch * glide * (1 - dive) +
      0.057 * swim +
      0.058 * race +
      0.092 * ibis * dive -
      0.026 * runner * dive
    this.head.z -= 0.043 + 0.045 * fast + 0.033 * runner * hold - 0.046 * ibis * look
    this.head.x += 0.075 * Math.sin(glance + 0.23 * emerge)
    this.head.y -= 0.029 * Math.abs(sn) + 0.018 * runner * rest
    this.head.setLength(0.184).add(neck)
    this.project(this.brow, this.head.x, this.head.y, this.head.z)
    // Cock the head in a turn and turn the portrait with the dive.
    // The projected bearing matters more here than the world pitch.
    this.headTilt =
      clamp((this.neck.x - this.brow.x) * (1.55 + 2.7 * glide) - 0.102 * lean * this.view, -0.97, 0.97) +
      0.054 * rest * Math.sin(time * 1.1 + kite) +
      0.081 * look * this.view
    if (ibis) this.brim.pose(this)
    // Set the right shoulder first. The left arm can then reach it.
    for (let k = 1; k >= 0; k--) {
      const l = this.limbs[k],
        side = k * 2 - 1
      const hipX = hx + side * 0.083,
        hipY = hy + 0.035 * bend * side,
        hipZ = hz - 0.019 * side
      const a = l.ankle3
      const axis = this.delta.set(a.x - hipX, a.y + 0.058 - hipY, a.z - hipZ)
      let length = axis.length()
      const limit = legReach - 0.013 * trailing
      if (length > limit) {
        axis.multiplyScalar(limit / length)
        length = limit
        a.set(hipX + axis.x, hipY + axis.y - 0.058, hipZ + axis.z)
      }
      const legPitch = mix(rise, swimTip, supported) * (1 - emerge)
      l.hip3.set(hipX, hipY, hipZ)
      l.socket3.set(a.x, a.y + 0.058, a.z)
      // Two bone knee with a forward, slightly outward bending plane.
      axis.multiplyScalar(1 / Math.max(0.001, length))
      const shinSin = Math.sin(legPitch * trailing),
        shinCos = Math.cos(legPitch * trailing)
      const splay =
        side * (0.33 + 0.36 * sprint) * (1 - 0.86 * trailing) * (1 - surf * (0.23 + 0.72 * ibis)) +
        0.22 * bend +
        side * plant * smooth(0.59, 0.96, p.airborneBlend) * 2.34
      const arcOffset =
        (splay * axis.x - shinSin * axis.y - shinCos * axis.z) /
        Math.max(0.001, 1 - shinCos * axis.y + shinSin * axis.z)
      const hinge = l.knee3.set(
        splay - arcOffset * axis.x,
        -shinSin - arcOffset * (axis.y - shinCos),
        -shinCos - arcOffset * (axis.z + shinSin),
      )
      if (this.nearRock) {
        this.floor.guard(hinge, l.hip3, l.socket3, 0.071, side)
        this.pier.guard(hinge, l.hip3, l.socket3, 0.071, side)
      }
      hinge.addScaledVector(axis, -hinge.dot(axis)).normalize()
      hinge.multiplyScalar(Math.sqrt(legSegment ** 2 - 0.25 * length * length))
      const knee = hinge
      knee.x += (hipX + a.x) * 0.5
      knee.y += (hipY + a.y + 0.058) * 0.5
      knee.z += (hipZ + a.z) * 0.5
      if (this.nearRock) {
        const socket = this.hipSocket.set(hipX, hipY, hipZ)
        if (!p.grounded && p.airborneBlend > 0.9) {
          this.floor.slideLimb(socket, knee, l.socket3, 0.071, legSegment)
          this.pier.slideLimb(socket, knee, l.socket3, 0.071, legSegment)
          a.copy(l.socket3)
          a.y -= 0.058
        } else {
          this.floor.bend(knee, axis, socket, length * 0.5, 0.071)
          this.pier.bend(knee, axis, socket, length * 0.5, 0.071)
        }
      }
      // A planted shoe follows the heading. In the air the toes
      // point along the actual shin, even when the knee folds sharply.
      const pointed = clamp(0.79 * tuck + trailing + 0.86 * run * smooth(0.029, 0.312, l.foot.lift))
      // Roll from the contact tangent onto a pointed toe. A high knee
      // draws the heel back. The two feet never borrow the lens bearing.
      const toeOut = side * (0.28 + 0.095 * rest) - 0.14 * p.carveLoad
      const nx = cy * n.x + sy * n.z,
        nz = cy * n.z - sy * n.x
      const tilt = (nx * toeOut - nz) / (1 + n.y)
      const flex = l.direction.set(toeOut - nx * tilt, nz - nx * toeOut, -1 - nz * tilt)
      const point = this.delta.subVectors(l.socket3, knee).normalize()
      flex.normalize().lerp(point, pointed).normalize()
      if (surf > 0) {
        if (k) point.set(0.026 * p.turn, -0.81 + 0.77 * runner + 0.29 * kite, -0.49 - 0.49 * runner)
        else point.set(0.18 * runner, -0.83 + 0.45 * runner, 0.36 + 0.57 * runner)
        flex.lerp(point.normalize(), surf).normalize()
      }

      const clavicle = 0.208 + 0.042 * runner - 0.032 * ibis - 0.065 * kite
      const shoulder = l.shoulder3.set(
        neck.x + side * clavicle * Math.cos(bank),
        neck.y - 0.068 - side * (0.202 * Math.sin(bank) + rest * (0.024 + 0.012 * runner - 0.02 * kite)),
        neck.z +
          side *
            (0.091 * step +
              0.076 * sprint +
              0.052 * wind +
              0.049 * rest +
              hold * (0.09 * runner - 0.07 * ibis) +
              0.018 * sn +
              0.15 * tuck -
              jump * (0.253 * runner + 0.115 * ibis) * (1 - unwind) +
              race * (0.096 * ibis - 0.207 * runner) -
              0.14 * p.carveLoad -
              act.windup),
      )
      if (this.nearRock) this.slide(shoulder, 0.076)
      if (k && runner) {
        // A tiny local frame for the fastening, shared by the silk,
        // metal and reaching fingertips. It turns with the ribcage.
        const up = this.claspUp.subVectors(neck, pelvis).normalize()
        const across = this.claspAcross.set(
          Math.cos(bank),
          -Math.sin(bank),
          0.27 + 1.23 * (shoulder.z - neck.z),
        )
        const front = this.claspFace.crossVectors(up, across).normalize()
        across.crossVectors(front, up).normalize()
        this.clasp
          .copy(neck)
          .lerp(shoulder, 0.578)
          .addScaledVector(up, -0.052 - 0.023 * look)
          .addScaledVector(across, -0.026 - 0.031 * look)
          .addScaledVector(front, 0.216 + 0.055 * hold)
      }
      const inside = Math.max(0, side * p.carveLoad),
        outside = Math.max(0, -side * p.carveLoad)
      const spread = clamp(width * 1.12 + 0.13 * (1 - width) * p.spread + 0.32 * ibis * sit)
      // Sirocco hooks one thumb into the sash. Ibis lets the wide
      // sleeves fall. Kite keeps both wrists under the flared hem.
      const tucked = rest * (k ? 0.65 * kite : 0.79 * runner + 0.43 + 0.25 * kite)
      const arm =
        0.085 +
        (0.223 + 0.137 * ibis) * sprint -
        0.149 * blade +
        (0.329 + 0.162 * runner) * outside +
        (0.367 + 0.148 * ibis - 0.17 * runner) * reach +
        0.156 * tuck +
        0.067 * inside -
        0.103 * tucked +
        0.033 * runner * rest
      const low =
        0.651 -
        0.157 * sprint +
        0.13 * runner * sprint -
        (0.47 + 0.357 * runner) * outside -
        0.32 * run -
        (k ? 0.89 : 0.04) * tuck +
        0.142 * inside -
        0.271 * reach -
        0.153 * tucked -
        0.049 * runner * rest -
        0.084 * stride
      const reachX = neck.x + side * (0.924 - 0.016 * runner) * Math.cos(bank)
      const reachY =
        neck.y +
        0.041 -
        0.91 * side * Math.sin(bank) +
        0.042 * ibis * (side + Math.sin(p.flutter * 0.44)) +
        0.08 * p.flare +
        0.016 * kite +
        0.027 * runner +
        0.025 * side * Math.sin(p.flutter - 0.2 * side)
      const hand = l.hand3.set(
        mix(shoulder.x + side * arm + 0.19 * braceX, reachX, spread),
        mix(shoulder.y - low + 0.183 * wall - 0.025 * side * Math.sin(p.flutter), reachY, spread),
        mix(
          shoulder.z +
            side * 0.43 * step -
            side * 0.45 * tuck -
            0.133 * run -
            0.017 +
            0.221 * sprint +
            0.171 * outside -
            0.298 * inside -
            0.126 * tucked -
            0.062 * rest,
          neck.z + 0.063 + 0.116 * stretch - 0.19 * p.flare + 0.46 * dive,
          spread,
        ),
      )
      // Drive the forearm opposite the knee. The elbow stays low on
      // the forward beat. The hand passes the hip on the return.
      if (run > 0) {
        const beat = -side * Math.sin(p.gait - 0.198)
        const lead = smooth(-0.21, 0.97, beat)
        const pump = run * (1 - wall)
        hand.x = mix(
          hand.x,
          shoulder.x + side * (0.097 - (0.183 - 0.18 * kite) * lead + 0.074 * ibis),
          pump,
        )
        hand.y = mix(
          hand.y,
          shoulder.y -
            0.433 -
            0.139 * ibis +
            0.104 * runner +
            (0.445 + 0.066 * runner) * lead -
            0.237 * kite,
          pump,
        )
        hand.z = mix(hand.z, shoulder.z - 0.069 - (0.427 + 0.066 * ibis - 0.146 * kite) * beat, pump)
      }
      // In thin air the arms describe the passage over the apex. A
      // sprinter's counter-swing opens into a split reach, Ibis draws a
      // slow arc with the free wrist and Kite loads the folded corners.
      if (jump > 0) {
        const outward = 0.141 + 0.321 * ibis + 0.118 * kite
        const reach = outward + unwind * (0.432 - 0.26 * ibis - 0.219 * kite)
        const lunge = runner * (1 - k)
        const high = ibis * k
        const along = side * (0.56 - 0.162 * runner - 0.144 * kite) - 0.076 * high
        const sweep = mix(along, 0.184 * side + 0.124, unwind)
        const lift = 0.108 - 0.416 * kite + high * 0.268 + (lunge - k) * 0.147 - 0.056 * lunge
        const release = -0.092 + 0.197 * side - 0.274 * kite + 0.125 * runner
        hand.x = mix(hand.x, shoulder.x + side * reach, jump)
        hand.y = mix(hand.y, shoulder.y + mix(lift, release, unwind), jump)
        hand.z = mix(hand.z, shoulder.z + sweep, jump)
      }
      // Sirocco drives a leading shoulder through the air. Ibis
      // extends a balancing sleeve; Kite gathers both cuffs behind.
      if (race > 0) {
        const hook = runner * k
        hand.x = mix(
          hand.x,
          shoulder.x + side * (0.167 + 0.25 * ibis - 0.16 * hook + 0.144 * ibis * k),
          race,
        )
        hand.y = mix(hand.y, shoulder.y - 0.23 - 0.322 * hook + 0.263 * ibis * k + 0.187 * kite, race)
        hand.z = mix(hand.z, shoulder.z + 0.68 - 0.93 * hook - 0.21 * ibis * k, race)
      }
      hand.z += (0.24 * act.sweepWing - 0.29 * cup) * (1 - 0.18 * ibis)
      hand.y += cup * (0.261 + 0.07 * runner + 0.056 * side * ibis) - 0.086 * act.sweepWing
      // Tuck the arms along the slipstream instead of dangling
      // below the head. Palms turn out first to flare on recovery.
      const streamline = dive * (1 - swim)
      hand.x = mix(hand.x, shoulder.x + side * (0.13 + 0.062 * kite), streamline)
      hand.y = mix(hand.y, shoulder.y - 0.67 * Math.cos(tip), streamline)
      hand.z = mix(hand.z, shoulder.z + 0.67 * Math.sin(tip), streamline)
      // Each dive keeps its own line of action. Ibis shuts the sail
      // along the back, Sirocco leads with one arm and Kite gathers up.
      if (streamline > 0) {
        const hook = streamline * ((k ? 0 : runner) + kite * 0.56)
        hand.x += side * (0.247 * hook + 0.053 * ibis * streamline)
        hand.y -= (0.36 + 0.237 * runner) * hook
        hand.z -= (0.85 + 0.419 * runner) * hook
        hand.y += side * 0.085 * streamline * ibis
      }
      if (swim > 0) {
        const extension = 0.694 - 1.26 * act.pull
        // The hand passes outside the shoulder on recovery. A straight
        // interpolation from the hip to overhead collapses the arm to
        // zero length halfway through and flips the elbow.
        const recover = 1 - smooth(0.02, 0.552, Math.abs(extension))
        const reach = 0.061 + 0.56 * act.sweep + 0.14 * act.pull + 0.284 * recover
        hand.x = mix(hand.x, neck.x + side * reach, swim)
        hand.y = mix(hand.y, shoulder.y + extension * Math.cos(swimTip) - 0.23 * act.sweep, swim)
        hand.z = mix(hand.z, shoulder.z - extension * Math.sin(swimTip), swim)
        if (crawl > 0) {
          const forward = side * Math.cos(stroke)
          const arc = -side * cycle
          const long = 0.69 * forward
          const high = arc * (0.468 - 0.15 * Math.max(0, arc))
          hand.x = mix(hand.x, shoulder.x + side * (0.233 - 0.159 * forward + 0.134 * arc), crawl)
          hand.y = mix(hand.y, shoulder.y + long * Math.cos(tip) + high * Math.sin(tip), crawl)
          hand.z = mix(hand.z, shoulder.z - long * Math.sin(tip) + high * Math.cos(tip), crawl)
        }
        if (scull > 0) {
          hand.x = mix(hand.x, shoulder.x + side * (0.478 + 0.164 * cycle), scull)
          hand.y = mix(hand.y, shoulder.y - 0.323 + 0.108 * cycle, scull)
          hand.z = mix(hand.z, shoulder.z - 0.149 + 0.343 * Math.cos(stroke), scull)
        }
      }
      // A low plant and opposite shoulder lead the cut. In a hard
      // stop both palms come forward to catch the falling body.
      if (inside && runner) {
        const press = inside * (1 - glide)
        hand.y = mix(hand.y, 0.036, press)
        hand.z = mix(hand.z, shoulder.z - 0.09, press)
        hand.x = mix(hand.x, shoulder.x + side * 0.058, press)
      }
      if (emerge > 0) {
        const reach = k ? -0.371 : 0.63
        hand.x = mix(hand.x, shoulder.x + side * (0.275 + 0.24 * ibis + 0.09 * kite), emerge)
        hand.y = mix(hand.y, shoulder.y + reach * (1 - 0.42 * ibis), emerge)
        hand.z = mix(hand.z, shoulder.z + (k ? 0.39 : -0.18), emerge)
      }
      if (surf > 0) {
        const edge = smooth(-0.3, 0.77, side * (p.turn - 0.237 * runner))
        const inward = runner * edge
        const reach = 0.68 - 0.424 * inward - 0.133 * kite
        const raise = mix(
          0.026 + 0.017 * side + 0.19 * runner - 0.24 * kite,
          -0.055 - 0.675 * runner - 0.31 * kite,
          edge,
        )
        const sweep = 0.097 + 0.253 * runner - 0.436 * inward + 0.124 * side - 0.12 * kite
        hand.x = mix(hand.x, shoulder.x + side * reach, surf)
        hand.y = mix(hand.y, shoulder.y + raise, surf)
        hand.z = mix(hand.z, shoulder.z + sweep, surf)
      }
      // The outside arm stays high while the forward shoulder absorbs
      // the drop. Keep the second hand trailing through the first edge.
      hand.z -= 0.092 * recovery
      if (reach > 0) {
        const anticipate = reach * (1 - wall)
        hand.z += anticipate * (side * (0.35 + 0.197 * runner) - 0.054)
        hand.y += anticipate * (0.134 * ibis + side * (0.177 + 0.135 * runner))
      }
      // A swimmer against a shelf opens the palms before contact,
      // with the elbows free of the rock on either side of the chest.
      if (swim > 0 && wall > 0) {
        const stop = smooth(0.04, 0.44, swim) * wall
        hand.x = mix(hand.x, shoulder.x + side * 0.37, stop)
        hand.y = mix(hand.y, shoulder.y + 0.14, stop)
        hand.z = mix(hand.z, shoulder.z - 0.345, stop)
      }
      if (plant > 0.0001) {
        const press =
          smooth(0, 1, plant) *
          smooth(-0.49, 0.38, -side * (palmX + 0.12)) *
          smooth(-0.69, 0.14, palmZ) *
          smooth(0, 0.64, palmX * palmX + palmZ * palmZ)
        // Reach along the wall with a bent arm. The hand passes in
        // front of the shoulder as the body pushes back into space.
        const sweep = 4 * press * (1 - press)
        hand.x = mix(hand.x, side * 0.326 * clamp(palmZ), press)
        hand.z = mix(hand.z, -0.33 * palmX * palmX, press) - 0.14 * sweep
        hand.y = mix(hand.y, shoulder.y + 0.245, press)
      }
      // Keep the wrist pin inside arm's reach even at full extension.
      // Bend two equal bones into a plane behind the upper arm. Bias the
      // elbow down as the sail takes tension, and out to brace on landing.
      // Blending a folded and an extended reach can pass the wrist
      // right through its own shoulder. Take the short outward arc
      // around the joint before solving the elbow, also on a fast
      // transition from surface flight to a swimming stroke.
      const dy = hand.y - shoulder.y,
        dz = hand.z - shoulder.z
      const space = smooth(0.41 * 0.41, 0.16 * 0.16, dy * dy + dz * dz)
      if (space > 0) {
        const outward = (hand.x - shoulder.x) * side
        const reach = (0.291 + 0.051 * runner) * space
        const pad = smooth(0.046, -0.036, outward - reach)
        hand.x += side * pad * Math.max(0, reach - outward) * space * (1 - vault) * (1 - hold)
      }
      if (this.nearRock) this.slide(hand, 0.055)
      if (vault) {
        if (k) {
          const px = p.palmX - p.x,
            pz = p.palmZ - p.z
          hand.x = mix(hand.x, px * cy + pz * sy, press)
          hand.y = mix(hand.y, fingerY + 0.039, press)
          hand.z = mix(hand.z, pz * cy - px * sy, press)
        } else {
          hand.x = mix(hand.x, shoulder.x - 0.475, vault)
          hand.y = mix(hand.y, shoulder.y + 0.24 + 0.14 * ibis + 0.161 * vaultKnee, vault)
          hand.z = mix(hand.z, shoulder.z + 0.349 - 0.841 * vaultKnee, vault)
        }
      }
      // Raise the brim with the fingers. Sirocco pulls the knot on the
      // opposite shoulder tight. Kite spreads one folded corner to feel
      // the breeze through the lining.
      const hat = ibis * k * hold
      const tie = runner * (1 - k) * hold
      const fan = kite * k * hold
      if (hat) {
        const edge = this.brim.grip
        hand.x = mix(hand.x, edge.x, hat)
        hand.y = mix(hand.y, edge.y, hat)
        hand.z = mix(hand.z, edge.z, hat)
      } else if (tie) {
        const knot = this.clasp
        hand.x = mix(hand.x, knot.x, tie)
        hand.y = mix(hand.y, knot.y, tie)
        hand.z = mix(hand.z, knot.z - 0.026, tie)
      } else if (fan) {
        hand.x = mix(hand.x, shoulder.x + 0.433, fan)
        hand.y = mix(hand.y, shoulder.y - 0.43 + 0.119 * look, fan)
        hand.z = mix(hand.z, shoulder.z - 0.142, fan)
      }
      axis.subVectors(hand, shoulder)
      const reach3 = Math.max(0.001, axis.length())
      // A fingertip contact extends the lower segment to the finger pads
      // for the solve. Pull the wrist back along that solution afterwards.
      const palm = 0.081 * (tie + hat)
      const extension = Math.min(0.707 + palm, reach3)
      const elbowDistance = clamp(0.5 * (extension - (palm * (0.712 + palm)) / extension), -0.356, 0.356)
      axis.multiplyScalar(1 / reach3)
      if (reach3 > extension) hand.copy(shoulder).addScaledVector(axis, extension)
      // Transport a bend direction from a relaxed, outward-down arm
      // onto the wrist axis. Projecting one fixed pole fails when the
      // arm passes through it. The elbow would turn through 180 degrees
      // between two ticks of a swimming stroke.
      const outward = side * axis.x
      let roll =
        0.36 +
        0.77 * axis.z -
        0.36 * outward -
        0.19 * axis.y -
        0.67 * spread +
        0.28 * tucked +
        0.29 * p.landing -
        0.32 * run
      roll = mix(roll, -0.24, plant)
      roll = mix(roll, 1.35 + 0.26 * axis.z - wall * 1.65, swim)
      roll = mix(roll, 1.87, tie)
      roll = mix(roll, -1.59, hat)
      const lateralRoll = Math.sin(roll),
        backRoll = Math.cos(roll)
      const scale =
        (lateralRoll * (0.8 * outward + 0.6 * axis.y) + backRoll * axis.z) /
        Math.max(0.001, 1 + 0.6 * outward - 0.8 * axis.y)
      const elbow = l.elbow3.set(
        side * 0.8 * lateralRoll - scale * (axis.x + 0.6 * side),
        0.6 * lateralRoll - scale * (axis.y - 0.8),
        backRoll - scale * axis.z,
      )
      if (this.nearRock) {
        this.floor.guard(elbow, shoulder, hand, 0.109, 0)
        this.pier.guard(elbow, shoulder, hand, 0.061, 0)
      }
      elbow
        .addScaledVector(axis, -elbow.dot(axis))
        .normalize()
        .multiplyScalar(Math.sqrt(Math.max(0, 0.356 ** 2 - elbowDistance * elbowDistance)))
        .add(shoulder)
        .addScaledVector(axis, elbowDistance)
      if (palm > 0) hand.lerp(elbow, palm / (0.356 + palm))
      if (this.nearRock) {
        if (palm > 0 || vault > 0) {
          this.floor.bend(elbow, axis, shoulder, elbowDistance, 0.109)
          this.pier.bend(elbow, axis, shoulder, elbowDistance, 0.061)
        } else {
          this.floor.slideLimb(shoulder, elbow, hand, 0.109, 0.356, true)
          this.pier.slideLimb(shoulder, elbow, hand, 0.061, 0.356, true)
        }
      }
      this.project(l.hand, hand.x, hand.y, hand.z)
      this.project(l.elbow, elbow.x, elbow.y, elbow.z)
    }
    this.wind = clamp(wind + 0.215 * Math.tanh(cross * 0.082), -1, 1)
  }
}
