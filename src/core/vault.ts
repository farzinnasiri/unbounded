import type { Pose } from './sim'
import type { Environment } from './world'
import { add, clamp, set, smooth, type V3 } from './math'
import { sin, cos, hypot } from './numeric'
import { DT } from './time'

// Kick is also the clock for a hand plant. The arm is a short pivot
// during the upward stroke. It releases before the feet touch down.
export const plantTime = 0.45

// The HUD can look for a seat without performing a jump. Test the
// identical geometry again on the input tick, even if a frame was late.
export function findLedge(
  world: Environment,
  sea: number,
  p: Pose,
  wet: number,
  drive: number,
  brake: boolean,
  skim: number,
) {
  if (p.kick || drive <= 0.23 || brake || skim >= 0.28 || (!p.grounded && p.plant <= 0 && wet <= 0.022))
    return
  const x = sin(p.yaw),
    z = -cos(p.yaw)
  const approach = x * p.vx + z * p.vz
  const side = z * p.vx - x * p.vz
  if (approach < -1.6 || approach > 14.5 || Math.abs(side) > 5.5 || p.vy < -4.5 || p.vy > 5.3) return
  if (sea > 0 && sea - p.y > 1.41) return
  for (let i = 0; i < 6; ++i) {
    const d = 0.39 + 0.207 * i
    const px = p.x + x * d,
      pz = p.z + z * d
    const top = world.height(px, pz)
    const rise = top - p.y
    if (rise > 2.15) return
    if (rise < 0.61 || (wet > 0.09 && top < sea + 0.075)) continue
    const next = world.height(px + 0.46 * x, pz + 0.46 * z)
    // An angled shelf can be ridden up, but a hand needs a seat.
    if (Math.abs(next - top) > 0.29 || Math.abs(world.height(px + 0.88 * x, pz + 0.88 * z) - top) > 0.49)
      continue
    if (world.arches?.contains(px, top, pz, 2.4)) continue
    const g = world.spec.gravity
    // One finite push. Aim for the top plus a little room to fold
    // the front knee. Approach energy that cannot clear the corner is
    // shed by bracing. No adjustment of position or gravity.
    const up = Math.min(9.8, Math.sqrt(2 * g * (rise + 0.64)) + 0.53 * wet + 0.29)
    if (up * up < 2 * g * (rise + 0.08)) continue
    return { x, z, px, pz, d, top, up, approach, side }
  }
}

export function vault(
  world: Environment,
  p: Pose,
  v: V3,
  seat: NonNullable<ReturnType<typeof findLedge>>,
  impulse: V3,
) {
  const { x, z, px, pz, d, top, up, approach, side } = seat
  const g = world.spec.gravity
  let along = Math.max(approach, 2.35)
  // Sample the face itself, as it can begin well before the ledge.
  for (let k = 1; k <= 6; k++) {
    const gap = (d * k) / 6
    const h = world.height(p.x + gap * x, p.z + gap * z) - p.y
    if (h <= 0.045) continue
    const limit = (gap * (up + Math.sqrt(Math.max(0, up * up - 2 * g * h)))) / (2 * h)
    along = Math.min(along, limit * 0.88)
  }
  const tangent = side * 0.57
  set(
    impulse,
    (along * x + tangent * z - v.x) / DT,
    (up - v.y) / DT,
    (along * z - tangent * x - v.z) / DT,
  )
  add(v, impulse, DT)
  p.palmX = px
  p.palmY = top
  p.palmZ = pz
  p.vault = plantTime
  p.kick = plantTime
  p.grounded = false
  p.buffer = p.plant = p.grace = 0
}

// As the arm straightens, exchange vertical speed for forward speed
// through the pivot. Rotate only the two components in the plane of
// the plant. The lateral component and total kinetic energy survive.
export function swingOver(p: Pose, v: V3, reaction: V3) {
  if (v.y <= 0.1) return
  const x = p.palmX - p.x,
    z = p.palmZ - p.z,
    h = p.palmY - p.y
  const distance = hypot(x, z)
  if (distance < 0.09 || distance > 1.43) return
  const along = (x * v.x + z * v.z) / distance
  if (along < -0.36 || along >= 4.2) return
  const weight = smooth(0.68, 0.21, h) * smooth(-0.42, -0.01, h) * smooth(0.04, 0.19, p.vault)
  if (!weight) return
  const arc = Math.min(
    DT * weight * 7.9,
    v.y / Math.max(0.01, Math.abs(along)),
    clamp((4.2 - along) / v.y),
  )
  const a = cos(arc) - 1,
    b = sin(arc)
  const impulse = (a * along + b * v.y) / (distance * DT)
  set(reaction, x * impulse, (a * v.y - b * along) / DT, z * impulse)
  add(v, reaction, DT)
}
