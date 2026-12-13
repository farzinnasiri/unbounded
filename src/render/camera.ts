import { breach } from './gesture'
import { ArchCamera } from './boom'
import { PerspectiveCamera, Vector3 } from 'three/webgpu'
import { angle, approach, clamp, mix, smooth, type V3 } from '../core/math'
import { type Pose, speed } from '../core/sim'
import type { Environment } from '../core/world'
import type { Options } from '../core/config'

export interface Viewpoint {
  eye: V3
  target: V3
  fov?: number
}
export class ChaseCamera {
  readonly lens = new PerspectiveCamera(63, 1, 0.09, 5000)
  readonly target = new Vector3()
  private yaw = 0
  private held = false
  private orbitYaw = 0
  private orbitPitch = 0
  private delay = 0
  private pitch = 0
  private rise = 0
  private roll = 0
  private lift = 0
  private boom = 0
  private sidelong = 0
  private edge = 0
  private readonly archCamera = new ArchCamera()
  private dive = 0
  private crest = 0
  private jumpLag = 0
  private readonly ground = { x: 0, y: 1, z: 0 }
  private fresh = true
  manual: Viewpoint | null = null
  reset() {
    this.fresh = true
    this.manual = null
    this.held = false
    this.orbitYaw = this.orbitPitch = this.delay = 0
    this.lift = this.sidelong = this.edge = 0
    this.archCamera.reset()
  }
  look(yaw: number, pitch: number, held: boolean) {
    this.held = held
    this.delay = 0.69
    this.orbitYaw = angle(this.orbitYaw + yaw)
    this.orbitPitch = clamp(this.orbitPitch + pitch, -1.11, 1.1)
  }
  // A full-speed approach into a tall face can fill the portrait with
  // rock. Let the cross-slope part of the actual flight pick the open
  // side. This changes only the lens, never steering or velocity.
  private alongFace(world: Environment, p: Pose, heading: number, desired: number) {
    const pace = Math.hypot(p.vx, p.vz)
    if (pace < 5 || p.airTime < 0.25 || p.immersion > 0.1) return 0
    const fx = p.vx / pace,
      fz = p.vz / pace
    let low = 0,
      high = Math.min(35, pace * 1.55)
    if (world.height(p.x + high * fx, p.z + high * fz) < p.y + 3.2) return 0
    for (let i = 0; i < 4; i++) {
      const t = (low + high) * 0.5
      if (world.height(p.x + fx * t, p.z + fz * t) > p.y + 1.2) high = t
      else low = t
    }
    const n = world.normal(p.x + high * fx, p.z + high * fz, this.ground)
    const inward = -(fx * n.x + fz * n.z)
    const cross = fx * n.z - fz * n.x
    const weight =
      smooth(0.52, 0.24, n.y) *
      smooth(0.19, 0.66, inward) *
      smooth(0.06, 0.315, Math.abs(cross)) *
      smooth(1.55, 0.42, high / pace)
    const contour = heading + Math.sign(cross) * Math.atan2(inward, Math.abs(cross))
    return weight * clamp(angle(contour - desired), -1.34, 1.34)
  }
  update(world: Environment, p: Pose, o: Options, dt: number, aspect: number) {
    const c = this.lens
    const follow = (a: number, b: number, k: number) => (this.fresh || dt < 0 ? b : approach(a, b, k, dt))
    c.aspect = aspect
    const skyHeight = Math.max(0, (this.manual?.eye.y ?? p.y) - 205)
    c.far = Math.max(2200, o.distance * 2.7, 2130 + 1.48 * skyHeight)
    if (this.manual) {
      c.position.copy(this.manual.eye)
      this.target.copy(this.manual.target)
      c.fov = this.manual.fov ?? o.fov
      c.up.set(0, 1, 0)
      c.lookAt(this.target)
      c.updateProjectionMatrix()
      c.updateMatrixWorld()
      return
    }
    const velocity = speed(p),
      fast = smooth(2, 31, velocity),
      highSpeed = o.reducedMotion ? 0 : smooth(23, 86, velocity),
      flight =
        Math.max(
          0.83 * p.immersion,
          smooth(0.18, 1.4, world.spec.density * world.spec.lift) * p.airborneBlend,
        ) *
        (1 - p.planing),
      wing = mix(p.spread * 0.25, 1, flight),
      reduced = o.reducedMotion
    // Look into the trough without losing the skyline. A relaxed brake
    // changes the canopy, not the camera's distance to the traveler.
    const drop = clamp(-1.5 * p.pitch + 0.16 * p.trim, -1, 1) * flight
    this.dive = follow(this.dive, reduced ? 0 : drop, 6.8)
    // A tangent chase would look straight through the ankles toward
    // the head. Rise above the flight line on a committed plunge, then
    // unfold behind the shoulders as the canopy catches. Close to a
    // racing surface keep the longer view needed to read the next lip.
    // A forward stick can be an approach to a distant opening while
    // still climbing. Tip a little on intent, then use the trajectory
    // itself to clear the ankles once altitude is actually being lost.
    const descending = smooth(0.015, -0.46, p.pitch)
    const tip =
      smooth(0.15, 0.78, p.trim) *
      mix(
        smooth(0.56, 0.015, p.pitch),
        0.17 * smooth(0.31, -0.08, p.pitch) + 0.83 * descending,
        smooth(14, 32, p.pace),
      )
    const free = smooth(0.19, 1.09, p.clearance / Math.max(6, -p.vy))
    const plunge = flight * (1 - p.immersion) * tip * free
    const swim = p.immersion * (1 - p.planing)
    this.crest = follow(this.crest, reduced ? 0 : plunge, 5.2)
    const rush = reduced ? 0 : clamp(p.surge, -1, 1)
    const heading = Math.atan2(p.vx, -p.vz)
    const drift = clamp(angle(heading - p.yaw), -0.8, 0.8) * smooth(1, 10, Math.hypot(p.vx, p.vz))
    const glide = reduced ? 0 : flight * fast * (1 - swim) * (1 - smooth(0.18, 0.75, Math.abs(p.turn)))
    const trailYaw = p.yaw + drift * mix(mix(0.48, 0.25, wing), 0.78, glide)
    let aheadYaw =
      !reduced && !this.held && flight > 0.63 ? this.alongFace(world, p, heading, trailYaw) : 0
    // At a skimming angle keep the lens slightly outside the wall.
    // A tangent sightline through the shoulder leaves the whole
    // foreground at the mercy of the next wrinkle in the cliff.
    const n = p.clearance < 5 ? world.normal(p.x, p.z, this.ground) : undefined
    let margin = 0,
      exposure = 0
    if (!reduced && !this.held && n && n.y < 0.76) {
      const cross = Math.abs(p.vx * n.z - p.vz * n.x)
      const glide = smooth(0.41, 0.78, cross / Math.max(1, Math.hypot(p.vx, p.vz)))
      const off = angle(Math.atan2(-n.x, n.z) - trailYaw)
      const side = Math.abs(off)
      margin =
        smooth(5, 0.54, p.clearance) *
        smooth(0.76, 0.42, n.y) *
        smooth(0.32, 0.68, side) *
        smooth(2.42, 1.94, side) *
        smooth(1.1, 4.7, cross) *
        glide
      exposure = margin * Math.sign(off)
      aheadYaw = mix(aheadYaw, Math.sign(off) * clamp(side - 1.53, -0.89, 0.43), margin)
    }
    this.edge = follow(this.edge, exposure, 4.7)
    // Keep looking past the impact while the body redirects itself.
    this.sidelong = follow(
      this.sidelong,
      aheadYaw,
      Math.abs(aheadYaw) > Math.abs(this.sidelong) ? 8.5 : 1.65,
    )
    // A breach is nearly vertical. Hold a low three-quarter view over
    // the pool, otherwise the ankles cross the face twice in one arc.
    // Yield to forward speed, shallow bottoms and the player's orbit.
    const level = world.sea ?? 0
    const above = p.y - level
    const pool =
      level > 0 && !reduced
        ? smooth(1.7, 6.1, p.clearance - above) *
          smooth(-3.1, -0.38, above) *
          (1 - smooth(13, 28, above)) *
          (1 - smooth(6.6, 14, Math.hypot(p.vx, p.vz))) *
          smooth(0.74, 4.2, Math.max(above, Math.abs(p.vy))) *
          (1 - p.planing) *
          p.airborneBlend
        : 0
    const shoulder = reduced
      ? 0
      : mix(swim * 0.331 + this.crest * (0.293 - 0.101 * highSpeed), 0.68, pool)
    const desired = trailYaw + this.sidelong + shoulder
    const orbit = follow(0, angle(desired - this.yaw), mix(7.8, 5.8, fast))
    const limit = this.fresh || dt < 0 ? Math.PI : dt * (1.42 + 1.54 * Math.abs(p.turn))
    const advance = clamp(orbit, -limit, limit)
    this.yaw = angle(this.yaw + advance)
    // An orbit holds a world bearing, even as the rider banks below
    // it. Keep the chosen view at rest. Recentre gently on departure.
    const elapsed = Math.max(0, dt)
    if (this.held) this.orbitYaw = angle(this.orbitYaw - advance)
    else if ((this.delay -= elapsed) <= 0) {
      const rate = Math.max(smooth(0.06, 2.4, speed(p)), smooth(0.12, 0.65, Math.abs(p.turn)))
      const step = elapsed * rate * (reduced ? 1.3 : 2.45)
      this.orbitYaw -= clamp(this.orbitYaw * 4 * rate * elapsed, -step, step)
      this.orbitPitch = approach(this.orbitPitch, 0, rate * 2.8, elapsed)
    }
    const bearing = this.yaw + this.orbitYaw
    const looking = smooth(0.01, 0.89, Math.abs(this.orbitYaw) + Math.abs(this.orbitPitch) * 2.8)
    let fx = Math.sin(bearing),
      fz = -Math.cos(bearing)
    this.boom = follow(
      this.boom,
      -0.395 * fast +
        0.69 * highSpeed +
        2.63 * wing +
        0.4 * rush +
        0.22 * Math.max(0, this.dive) -
        2.555 * this.crest -
        2.93 * swim -
        1.27 * pool * (1 - swim),
      7.2,
    )
    const reach = (7.57 + this.boom) * o.follow
    const ahead = world.height(p.x + fx * reach * 1.45, p.z + fz * reach * 1.45)
    const horizon = world.spec.recursion * (1 - 0.62 * wing) * (1 - swim)
    const path = Math.atan2(Math.max(ahead, horizon > 0 ? (world.sea ?? 0) : 0) - p.y, reach * 1.45)
    // Close to a slope, lead along its tangent. In free flight, follow
    // the path through the air so a pullout brings the horizon back down.
    const tilt =
      clamp(path, -0.45, 0.56) * mix(0.48, 0.073, wing) +
      clamp(p.pitch, -0.88, 0.8) * mix(0.32, 0.54, flight)
    this.pitch = follow(this.pitch, tilt, 3.8)
    const trail = reduced ? 0 : (0.046 * fast + 0.028 * highSpeed) * (1 - wing)
    // Cresting a wave opens up the land below. Keep a little horizon
    // on screen while the climb is steep, and yield fully to free look.
    const overlook = smooth(194, 876, p.clearance) * (1 - 0.78 * this.crest) * (reduced ? 0.29 : 0.56)
    this.rise = follow(
      this.rise,
      0.285 -
        0.106 * horizon -
        trail +
        wing * 0.058 +
        overlook +
        0.578 * this.crest * (1 - pool) -
        this.pitch * (1 - 0.18 * Math.max(0, this.dive) - 0.62 * pool),
      5,
    )
    const rise = clamp(mix(this.rise, 0.285, looking) + this.orbitPitch, -0.83, 1.42)
    const high = reach * Math.sin(rise)
    const back = reach * Math.cos(rise)
    // Keep every sample on the segment from the shoulders to the eye
    // clear. Rise immediately on contact, settle gradually behind a ridge.
    // Let a jump move through the frame by lowering the aim point.
    // Collision still traces from the shoulders. Lowering its anchor
    // would let the far lip of a narrow arch block the real sightline.
    const float = (1 - flight) * smooth(0, 0.15, p.airTime) * smooth(0.1, 1.92, p.clearance)
    this.jumpLag = follow(this.jumpLag, reduced ? 0 : 0.77 * float + 0.58 * breach(p, world.sea), 14)
    const anchor = p.y + 1.02 - (reduced ? 0 : 0.185 * p.landing)
    let extra = 0,
      forecast = 0
    // Resolve narrow lips along the boom. A one-sided look ahead on
    // descent can miss the wall behind a camera panning across a ridge.
    // Probe its swept arc 230 ms ahead as well. This second ray steers
    // the spring but never forces an abrupt change of the hard limit.
    const probes = Math.max(16, Math.ceil(back * 2.7))
    // A clear ray to the collar can still bury both legs in the near
    // bank. Trace the loaded shin as the lower edge of the view cone.
    // Keep the eye pad small at the far end of that same cone.
    const shin = Math.max(0, anchor - p.y - 0.61) * (1 - smooth(0.11, 0.97, p.clearance))
    let previousHeight = p.y - p.clearance
    for (let i = 1; i <= probes; i++) {
      const t = i / probes
      const h = world.height(p.x - fx * back * t, p.z - fz * back * t)
      const deltaHeight = Math.abs(h - previousHeight)
      if (deltaHeight > 0.33 || Math.max(h, previousHeight) > anchor + t * high - 0.39 - shin * (1 - t)) {
        for (let k = 1; k <= 2; k++) {
          const u = (i - k / 3) / probes
          const sub = world.height(p.x - fx * back * u, p.z - fz * back * u)
          extra = Math.max(extra, (sub + 0.46 + shin * (1 - u) - anchor) / u - high)
        }
      }
      previousHeight = h
      extra = Math.max(extra, (h + 0.46 + shin * (1 - t) - anchor) / t - high)
    }
    const aheadTime = 0.23
    const futureYaw =
      bearing + clamp(advance / Math.max(0.008, dt), -2.6, 2.6) * aheadTime * (1 - looking)
    const rx = -Math.sin(futureYaw) * back,
      rz = Math.cos(futureYaw) * back
    const nextX = p.x + p.vx * aheadTime,
      nextZ = p.z + p.vz * aheadTime
    const lifted = anchor + p.vy * aheadTime
    for (let i = 1; i <= 11; i++) {
      const t = i / 11
      const h = world.height(nextX + rx * t, nextZ + rz * t)
      forecast = Math.max(forecast, (h + 0.51 - lifted) / t - high)
    }
    // A cliff can require tens of metres of clearance at the intended
    // horizontal distance. Slide inward on the same clear ray, keeping
    // the boom length and the character's apparent size stable. Damp the
    // angle so a very tall cliff doesn't leave the camera stuck overhead.
    // On a steep face anticipate the approaching wall to either side
    // before passive downhill alignment turns the boom into the slope.
    let brace = 0
    if (n) {
      const ny = n.y
      const ascent = -(this.ground.x * fx + this.ground.z * fz)
      const ease =
        (1 - 0.89 * smooth(0.05, 0.81, ascent) * smooth(2, 14, p.vy)) *
        (1 - 0.82 * margin * smooth(-0.32, 0.08, ascent))
      brace = Math.acos(clamp(ny)) * 0.82 * smooth(0.77, 0.24, ny) * smooth(5, 0, p.clearance) * ease
    }
    // A ridge normal can reverse across one step. Ease the anticipatory
    // tilt independently from the hard sight-line constraint. Only actual
    // occlusion may lift the lens immediately.
    const delta = Math.max(0, brace * (1 - looking) - rise, Math.atan2(high + forecast, back) - rise)
    const limitTilt = this.fresh || dt < 0 ? Math.PI : dt * (delta > this.lift ? 1.79 : 1.36)
    this.lift = clamp(
      follow(this.lift, delta, delta > this.lift ? 14 : 6),
      this.lift - limitTilt,
      this.lift + limitTilt,
    )
    this.lift = Math.max(Math.atan2(high + extra, back) - rise, Math.min(1.54 - rise, this.lift))
    this.archCamera.fit(
      world,
      p,
      anchor,
      bearing,
      rise + this.lift,
      reach,
      this.fresh ? -1 : dt,
      this.held,
      advance / Math.max(dt, 0.008),
    )
    const elevation = this.archCamera.elevation
    fx = Math.sin(this.archCamera.yaw)
    fz = -Math.cos(this.archCamera.yaw)
    const cos = Math.cos(elevation),
      sin = Math.sin(elevation)
    c.position.set(p.x - fx * reach * cos, anchor + reach * sin, p.z - fz * reach * cos)
    // At steep angles a horizontal lead would put the feet behind the
    // thumb controls. Measure it in the view plane as the camera rises.
    const cliff = Math.max(looking, smooth(0.58, 1.15, elevation))
    const led = reach * 0.35
    const lead = mix(led, reach * 0.148 * sin, cliff)
    const aim =
      (reduced ? 0.16 : 0.22) +
      0.04 * wing +
      0.71 * horizon +
      this.pitch * led +
      reach * (0.079 * this.dive + 0.026 * fast * (1 - wing)) -
      (reduced ? 0 : 0.072 * p.landing)
    const anticipate =
      (1 - looking) *
      (p.turn * (reduced ? 0.1 : 0.31 - 0.062 * flight) - 0.102 * this.edge * reach * (1 - cliff))
    this.target.set(
      p.x + fx * lead - fz * anticipate,
      anchor + mix(aim - 1.24 * this.jumpLag, (reach * 0.148 - this.jumpLag) * cos, cliff),
      p.z + fz * lead + fx * anticipate,
    )
    c.up.set(0, 1, 0)
    c.lookAt(this.target)
    this.roll = follow(
      this.roll,
      reduced ? 0 : -(1 - looking) * p.roll * (0.075 + 0.057 * flight) * o.bank,
      5.2,
    )
    c.rotateZ(this.roll)
    const widen =
      fast * 9.5 +
      6.1 * highSpeed +
      2.4 * p.burst +
      3.6 * Math.max(0, this.dive) +
      rush * 1.85 -
      1.6 * p.landing
    c.fov = follow(c.fov, o.fov + (reduced ? 0 : widen), 5.5)
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    this.fresh = false
  }
}
