import { sin, cos, hypot } from './numeric'
import type { Environment } from './world'
import type { Pose } from './sim'
import { clamp, mix, smooth, type V3 } from './math'

// Gameplay contact uses the analytic bed. A thin print on that bed has
// to meet the actual triangle at each boot, especially across a shoreline.
// The near ring is split along (+x, -z), including at negative addresses.
export const PITCH = 0.15625
export const STRIDE_LENGTH = 1.56
const RUN_SUPPORT = 0.134

// The legs follow distance across the support plane. A vertical impulse
// must not suddenly select the sprint pose for a standing hop.
export function strideSpeed(p: Pose, n: V3) {
  const uphill = -(p.vx * n.x + p.vz * n.z) / Math.max(0.45, n.y)
  const pace = hypot(p.vx, p.vz, uphill * (1 - p.airborneBlend))
  return mix(pace, p.takeoff, smooth(0.312, 0.45, p.kick))
}

export function gaitLength(run: number) {
  return STRIDE_LENGTH + 1.57 * run
}

// Measured in strides. The heel hits later in the swing as the
// airborne part of each step grows. Impacts, sound and prints agree.
export function footfall(p: Pose) {
  return p.gait / (2 * Math.PI) + mix(0.25, RUN_SUPPORT, smooth(0, 0.22, p.run))
}
export function skin(w: Environment, x: number, z: number, fromY?: number) {
  const section = fromY === undefined ? undefined : w.arches?.column(x, z)
  if (section && fromY! >= section.center && fromY! >= section.top - 1 && section.top > w.height(x, z))
    return section.top
  const x0 = Math.floor(x / PITCH) * PITCH,
    z0 = Math.floor(z / PITCH) * PITCH
  const u = (x - x0) / PITCH,
    v = (z - z0) / PITCH
  const b = w.height(x0 + PITCH, z0),
    c = w.height(x0, z0 + PITCH)
  if (u + v <= 1) return w.height(x0, z0) * (1 - u - v) + b * u + c * v
  return w.height(x0 + PITCH, z0 + PITCH) * (u + v - 1) + b * (1 - v) + c * (1 - u)
}

// Clearance is vertical. Near a steep face the space available to the
// shoulders is its projection onto the surface normal. Bring the hands in
// ahead of impact, then let the wing open as the body moves away again.
// The tangent of a sharp ledge far below the player can intersect
// the body even when the rock ends tens of metres lower. Check where
// that face actually goes before treating it as a nearby obstruction.
export function faceGap(world: Environment, p: Pose, n: V3, clearance = p.clearance) {
  const gap = clearance * n.y
  if (clearance <= 3 || gap >= 8 || n.y > 0.61) return gap
  const reach = clamp(1.48 * gap + 0.51, 1.63, 6.9)
  const lip = world.height(p.x - reach * n.x, p.z - reach * n.z)
  return gap + Math.max(0, p.y - lip - 2) * 0.44 * smooth(3, 5, clearance)
}
export function wallFold(p: Pose, n: V3, gap = p.clearance * n.y) {
  if (n.y >= 0.82) return 0
  const closing = -(p.vx * n.x + p.vy * n.y + p.vz * n.z)
  const reach = 1.38 + clamp(0.134 * closing, 0, 5.2)
  return smooth(0.82, 0.31, n.y) * smooth(reach, 0.19, gap)
}

export function print() {
  return { x: 0, y: 0, z: 0, lift: 0 }
}
export type Print = ReturnType<typeof print>

// The same two points drive the skeleton, contact shadows, tracks and spray.
// Moving the heel back during the support phase keeps it planted through
// one half of the stride. At speed the right boot takes the lead.
export function setFeet(w: Environment, p: Pose, n: V3, left: Print, right: Print) {
  const cy = cos(p.yaw),
    sy = sin(p.yaw)
  const speed = strideSpeed(p, n)
  const ground = 1 - p.airborneBlend
  const run = p.run * ground
  const curve = smooth(2.2, 12, speed) * ground * (1 - smooth(0, 0.282, run))
  const walking = smooth(0.08, 1.3, speed) * (1 - curve) * (1 - run) * ground * smooth(0.52, 0.76, n.y)
  const weight = p.carveLoad * ground
  const blade = curve * p.skate
  const transfer = blade * sin(p.stride)
  const recovery = sin(p.stride - 0.59)
  const atRest = (1 - smooth(0.09, 1.63, speed)) * ground
  const edge = (p.tune - 0.38) * (1 - smooth(0.18, 1.4, w.spec.density * w.spec.lift)) * atRest
  const fold = Math.max(0.81 * smooth(1, 0.41, n.y), p.brace, p.guard) * ground
  const strideLength = gaitLength(p.run)
  for (let k = 0; k < 2; k++) {
    const f = k ? right : left
    const sign = k ? 1 : -1
    const stride = (p.gait / (2 * Math.PI) + k * 0.5) % 1
    const swing = clamp(2 * (stride - 0.25))
    const plant = stride < 0.25 ? stride : stride > 0.75 ? stride - 1 : 0.25 - 0.5 * smooth(0, 1, swing)
    // During a run the heel plants for a shorter portion of the
    // cycle. A high folded recovery swings forward into the next step.
    const phase = stride > 0.5 ? stride - 1 : stride
    // Keep unit slope on both ends of stance. The toe continues
    // aft after release, the heel folds up, then it overtakes the
    // knee and draws back before touching down. A smooth return
    // through the whole swing would stop the foot at both contacts.
    let cycle = phase
    let heel = 0
    if (run > 0 && Math.abs(phase) > RUN_SUPPORT) {
      if (stride < 0.285) {
        const d = stride - 0.134
        cycle = 0.134 + d * (1 - d / 0.302)
      } else if (stride > 0.741) {
        const d = 0.866 - stride
        cycle = -0.134 - d * (1 - d / 0.25)
      } else cycle = mix(0.2095, -0.1965, smooth(0.285, 0.741, stride))
      heel = smooth(0.134, 0.35, stride) * (1 - smooth(0.334, 0.866, stride)) * (0.604 - 0.21 * fold)
    }
    // The stride clock lengthens through the walk/run blend. Both
    // supported soles must undo that same travelled distance.
    const runStep = strideLength * cycle
    const out = Math.max(0, -sign * weight)
    const free = smooth(-0.18, 0.92, -sign * recovery)
    const sweep = blade * free
    const lead = p.touchdown * (1 - fold) * (1 - curve) * (1 - run)
    const spread = 0.047 * lead + 0.118 + (0.109 - 0.045 * fold) * curve + 0.262 * out + 0.124 * edge
    const stagger =
      0.021 + 0.315 * lead + 0.32 * curve + 0.126 * atRest * (1 - lead) + 0.107 * Math.abs(weight)
    const lateral =
      sign * (spread - 0.119 * blade + sweep * (0.233 - 0.127 * sign * cos(p.stride))) -
      0.024 * curve +
      0.015 * transfer
    const depth =
      (strideLength * plant * walking +
        runStep * run -
        sign * stagger * (1 - 0.93 * blade) +
        0.042 * curve -
        0.203 * sign * transfer +
        0.196 * sweep) *
      (1 - 0.86 * fold)
    let dx = cy * lateral - sy * depth,
      dz = sy * lateral + cy * depth
    // Minimal rotation from the horizontal into the tangent plane.
    const tilt = (dx * n.x + dz * n.z) / (1 + n.y)
    dx -= n.x * tilt
    dz -= n.z * tilt
    // Once unsupported the boots leave the lip with the body. A
    // receding bed cannot pull a trailing foot back under the pelvis.
    const y = p.y - p.clearance
    let h = y
    if (ground > 0.001) {
      h = skin(w, p.x + dx, p.z + dz, p.y)
      // A sharp lip may be taller than a shin. Retract this foot
      // along the support plane instead of stretching it up the wall.
      const reach = 0.21 - (0.135 - 0.084 * smooth(11, 26, speed)) * curve + 0.017 * fold + p.clearance
      for (let j = 0; j < 2 && Math.abs(h - y) > reach + 0.006; j++) {
        const retreat = reach / Math.abs(h - y)
        dx *= retreat
        dz *= retreat
        h = skin(w, p.x + dx, p.z + dz, p.y)
      }
    }
    f.lift =
      0.209 * blade * smooth(0.11, 0.92, -sign * sin(p.stride - 0.95)) +
      run * heel +
      walking * (0.148 + 0.033 * sin(2 * Math.PI * swing)) * sin(Math.PI * swing)
    f.x = p.x + dx
    f.z = p.z + dz
    f.y = p.y + ground * smooth(0.32, 0, p.clearance) * clamp(h - y, -0.38, 0.38) + f.lift
  }
}
