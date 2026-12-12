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
  private pitch = 0
  private rise = 0
  private roll = 0
  private lift = 0
  private fresh = true
  manual: Viewpoint | null = null
  reset() {
    this.fresh = true
    this.manual = null
  }
  update(world: Environment, p: Pose, o: Options, dt: number, aspect: number) {
    const c = this.lens
    const follow = (a: number, b: number, k: number) => (this.fresh || dt < 0 ? b : approach(a, b, k, dt))
    c.aspect = aspect
    c.far = Math.max(2200, o.distance * 2.7)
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
    const fast = smooth(2, 34, speed(p)),
      wing = p.spread,
      reduced = o.reducedMotion
    const heading = Math.atan2(p.vx, -p.vz)
    const drift = clamp(angle(heading - p.yaw), -0.8, 0.8) * smooth(1, 10, Math.hypot(p.vx, p.vz))
    const desired = p.yaw + drift * mix(0.48, 0.25, wing)
    this.yaw = angle(this.yaw + follow(0, angle(desired - this.yaw), mix(7.5, 5.6, fast)))
    const fx = Math.sin(this.yaw),
      fz = -Math.cos(this.yaw)
    const reach = (6.14 + fast * 0.04 + wing * 2.63) * o.follow
    const ahead = world.height(p.x + fx * reach * 1.45, p.z + fz * reach * 1.45)
    const path = Math.atan2(ahead - p.y, reach * 1.45)
    const tilt = clamp(path, -0.45, 0.56) * mix(0.48, 0.24, wing) + clamp(p.pitch, -0.7, 0.67) * 0.32
    this.pitch = follow(this.pitch, tilt, 3.8)
    this.rise = follow(this.rise, 0.303 + fast * 0.047 + wing * 0.146 - this.pitch, 5)
    const high = reach * Math.sin(this.rise)
    const back = reach * Math.cos(this.rise)
    // Keep every sample on the segment from the shoulders to the eye
    // clear. Rise immediately on contact, settle gradually behind a ridge.
    const anchor = p.y + 1.02
    let extra = 0
    for (let i = 1; i <= 13; i++) {
      const t = i / 13
      const h = world.height(p.x - fx * back * t, p.z - fz * back * t)
      extra = Math.max(extra, (h + 0.46 - anchor) / t - high)
    }
    this.lift = Math.max(extra, follow(this.lift, extra, 5.2))
    c.position.set(p.x - fx * back, anchor + high + this.lift, p.z - fz * back)
    const lead = reach * 0.35
    const anticipate = p.turn * (reduced ? 0.14 : 0.43)
    this.target.set(
      p.x + fx * lead - fz * anticipate,
      anchor + (reduced ? 0.16 : 0.22) + 0.04 * wing + this.pitch * lead + this.lift * 0.035,
      p.z + fz * lead + fx * anticipate,
    )
    c.up.set(0, 1, 0)
    c.lookAt(this.target)
    this.roll = follow(this.roll, reduced ? 0 : -p.roll * 0.054 * o.bank, 4)
    c.rotateZ(this.roll)
    c.fov = follow(c.fov, o.fov + (reduced ? 0 : fast * 7.4), 3.7)
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    this.fresh = false
  }
}
