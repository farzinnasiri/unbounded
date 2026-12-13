import { angle, clamp, smooth, v3 } from '../core/math'
import type { Environment } from '../core/world'
import type { ArchField } from '../core/arches'
import type { Pose } from '../core/sim'

// At a bearing each column of stone excludes an interval of camera
// elevations. Aim over the cap, below the arch, or around a buttress.
// The radius stays constant so the traveler never jumps in scale.
export class ArchCamera {
  yaw = 0
  elevation = 0
  private score = Infinity
  private wantYaw = 0
  private wantRise = 0
  private tracking = false
  private candidateYaw = 0
  private candidateRise = 0
  private preview = false
  private readonly ground = v3()
  private clearance = 0
  reset() {
    this.tracking = false
  }
  fit(
    world: Environment,
    p: Pose,
    anchor: number,
    yaw: number,
    rise: number,
    length: number,
    dt: number,
    held: boolean,
    turn: number,
  ) {
    const field = world.arches
    const near = !!field?.near(p.x, anchor, p.z, length + 7)
    if ((!this.tracking && !near) || !field || dt < 0) {
      this.yaw = yaw
      this.elevation = rise
      if (!field || !near) {
        this.tracking = false
        return
      }
    }

    // Steer gently towards a clear sight line ahead of a moving player.
    // Probe with the incoming velocity and the angular velocity of the
    // normal chase camera. The forecast never overrides the current ray.
    let goalYaw = yaw,
      goalRise = rise
    if (near && dt > 0 && !held) {
      const look = Math.min(0.32, 6.1 / Math.max(1, Math.hypot(p.vx, p.vy, p.vz)))
      const x = p.x + p.vx * look,
        z = p.z + p.vz * look
      const y = Math.max(world.height(x, z) + 1, anchor + p.vy * look)
      if (!field.contains(x, y, z)) {
        const shift = clamp(turn, -2.1, 2.1) * look
        this.preview = true
        this.solve(world, field, x, y, z, length, yaw + shift, rise)
        if (this.tracking || this.score > 0) {
          goalYaw = this.candidateYaw
          goalRise = this.candidateRise
        }
      }
    }
    const last = dt >= 0 && (this.tracking || goalYaw !== yaw || goalRise !== rise)
    const error = Math.hypot(angle(goalYaw - this.yaw), goalRise - this.elevation)
    const alpha = last
      ? Math.min(
          1 - Math.exp(-dt * (held ? 16 : 6.7)),
          (dt * (held ? 6.0 : 2.55)) / Math.max(0.001, error),
        )
      : 1
    const bearing = this.yaw + angle(goalYaw - this.yaw) * alpha
    const pitch = this.elevation + (goalRise - this.elevation) * alpha
    this.preview = false
    this.solve(world, field, p.x, anchor, p.z, length, bearing, pitch)
    this.yaw = this.candidateYaw
    this.elevation = this.candidateRise
    this.tracking = Math.abs(angle(this.yaw - yaw)) + Math.abs(this.elevation - rise) > 0.001
  }
  private solve(
    w: Environment,
    field: ArchField,
    x: number,
    y: number,
    z: number,
    length: number,
    yaw: number,
    rise: number,
  ) {
    // Where a pier meets a bank, even a clear ray to the ankles can
    // graze the foreground and obscure a hand or the hem of the sail.
    const altitude = y - w.height(x, z)
    this.clearance = 0
    if (altitude < 2.8) {
      const n = w.normal(x, z, this.ground)
      this.clearance = smooth(2.8, 1, altitude) * smooth(0.86, 0.47, n.y) * Math.min(0.29, 0.78 * n.y)
    }
    this.wantYaw = yaw
    this.wantRise = rise
    this.score = Infinity
    this.consider(w, field, x, y, z, length, yaw)
    if (this.score > 0.00001) {
      if (!this.preview) this.consider(w, field, x, y, z, length, this.yaw)
      for (let offset = this.preview ? 0.21 : 0.056; offset < Math.PI; offset *= 1.77) {
        if (offset * offset * 0.69 > this.score) break
        this.consider(w, field, x, y, z, length, yaw + offset)
        this.consider(w, field, x, y, z, length, yaw - offset)
      }
      const step = Math.max(0.018, Math.abs(angle(this.candidateYaw - yaw)) * 0.33)
      for (let i = 0; i < (this.preview ? 1 : 4); i++) {
        const d = step / (1 << i),
          base = this.candidateYaw
        this.consider(w, field, x, y, z, length, base + d)
        this.consider(w, field, x, y, z, length, base - d)
      }
    }
    if (!Number.isFinite(this.score)) {
      this.candidateYaw = yaw
      this.candidateRise = rise
    }
  }
  private consider(
    world: Environment,
    field: ArchField,
    px: number,
    y: number,
    pz: number,
    length: number,
    yaw: number,
  ) {
    const lateral = angle(yaw - this.wantYaw) ** 2
    if (lateral >= this.score) return
    const x = -Math.sin(yaw),
      z = Math.cos(yaw)
    let top = -Infinity,
      base = Infinity
    const step = this.preview ? 0.28 : 0.12
    // Close to the eye a small change in horizontal distance spans a
    // large angle. Probe more densely there. Include the boom endpoint.
    for (let r = 0.04; ; r = Math.min(length, r + Math.min(step, 0.025 + 0.046 * r))) {
      const rock = field.column(px + x * r, pz + z * r, y)
      if (rock) {
        const pad = Math.min(this.preview ? 0.63 : 0.36, 0.1 + 0.22 * r)
        const floor = rock.bottom - y - pad,
          cap = rock.top - y + pad
        const reach = Math.sqrt(Math.max(0, length * length - r * r)) + 0.22
        if (floor < reach && cap > -reach) {
          top = Math.max(top, cap / r)
          base = Math.min(base, floor / r)
        }
      }
      if (r >= length) break
    }
    const low = Math.max(-1.531, Math.atan(top)),
      high = Math.min(1.54, Math.atan(base))
    let floor = -1.531
    if (!this.preview) {
      if (
        lateral +
          Math.min(Math.max(0, low - this.wantRise) ** 2, Math.max(0, this.wantRise - high) ** 2) >=
        this.score
      )
        return
      const n = Math.ceil(length * 3.4)
      // A solved bearing can cross a new ridge. Check the same bed
      // as the chase lens before accepting a candidate rotation.
      const shin = clamp(y - world.height(px, pz) - 0.63, 0, 0.42)
      let slope = -Infinity
      for (let i = 1; i <= n; i++) {
        const r = (length * i) / n
        slope = Math.max(
          slope,
          (world.height(px + x * r, pz + z * r) - y + 0.42 + shin * (1 - i / n)) / r,
        )
      }
      floor = Math.max(floor, Math.atan(slope))
    } else floor = clamp((world.height(px, pz) - y) / length, -1.45, 0.9)
    if (this.clearance > 0) {
      const n = this.ground
      const across = n.x * x + n.z * z
      const guard = Math.asin(this.clearance / Math.hypot(n.y, across)) - Math.atan2(across, n.y)
      if (guard < high || low < 1.54) floor = Math.max(floor, guard)
    }
    const over = Math.max(floor, low, this.wantRise)
    const under = clamp(this.wantRise, floor, high)
    const upper = over <= 1.54 ? (over - this.wantRise) ** 2 : Infinity
    const lower = floor <= high ? (under - this.wantRise) ** 2 : Infinity
    const cost = lateral + Math.min(upper, lower)
    if (cost < this.score) {
      this.score = cost
      this.candidateRise = upper < lower ? over : under
      this.candidateYaw = yaw
    }
  }
}
