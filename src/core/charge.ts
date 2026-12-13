import { sin, cos, hypot } from './numeric'
import { add, approach, clamp, dot, mix, set, smooth, unit, type V3 } from './math'
import type { Pose } from './sim'
import { DT } from './time'

// The mantle stores a finite reserve of the traveler's home physics.
// Work and storage are per unit rider mass, in J/kg. Discharge pushes
// in the tangent of an edge, along a current, or down the flight path.
// Climb still requires a pitched trajectory and a real lifting medium.
export const capacity = 4050

export function releaseCharge(
  p: Pose,
  v: V3,
  n: V3,
  wet: number,
  wing: number,
  skim: number,
  engaged: boolean,
  force: V3,
) {
  set(force, 0, 0, 0)
  const ground = p.grounded ? smooth(0.39, 0.78, n.y) : 0
  const support = mix(Math.max(ground, wing * smooth(0.033, 0.36, p.spread), skim), 0.69, wet)
  const motor = engaged && p.reserve > 0 && support > 0.01
  p.burst = approach(p.burst, motor ? 1 : 0, motor ? 17 : 8, DT)
  if (!motor) return
  const x = sin(p.yaw),
    z = -cos(p.yaw)
  const horizontal = hypot(v.x, v.z)
  const aim = ground
    ? -(x * n.x + z * n.z) / n.y
    : mix(clamp(v.y / Math.max(4, horizontal), -1.6, 1.18), (p.tune - 0.5) * 1.3, wet) * (1 - p.planing)
  unit(set(force, x, aim, z))
  const forward = Math.max(0, dot(force, v))
  // Pressure falls away at speed. The final partial tick can never
  // spend more than is left after drag and the turn of the sail.
  const dv =
    DT *
    support *
    p.burst *
    (34 - 9 * wet) *
    (1 - smooth(68, 109, forward)) *
    (ground ? 1 - smooth(0.68, 0.94, force.y) : 1)
  const effort = 14 + forward
  const budget = capacity * p.reserve
  const pulse = Math.min(dv, (2 * budget) / (Math.sqrt(effort * effort + 2 * budget) + effort))
  const work = pulse * (effort + 0.5 * pulse)
  p.reserve = work >= budget - 1e-8 ? 0 : (budget - work) / capacity
  const accel = pulse / DT
  set(force, force.x * accel, force.y * accel, force.z * accel)
  add(v, force, DT)
}

// A stream recharges the mantle only when the swimmer actually rides
// with it. Fighting upstream, treading water or brushing the free surface
// gives nothing. Use velocity in world space for this alignment test.
export function draft(p: Pose, wind: V3) {
  if (p.immersion < 0.67) return 0
  const flow = hypot(wind.x, wind.z)
  const speed = hypot(p.vx, p.vz)
  const travel = (p.vx * wind.x + p.vz * wind.z) / Math.max(0.001, flow * speed)
  return (
    smooth(0.67, 1, p.immersion) *
    smooth(2.67, 9.43, flow) *
    smooth(2.43, 8, speed) *
    smooth(0.46, 0.93, travel)
  )
}

// Recovery is a play rule, like stamina. It never directly changes the
// rider's velocity and can't feed the same burst while the button is down.
export function recoverCharge(p: Pose, wind: V3, speed: number, wing: number) {
  if (p.reserve >= 1) return
  const flow = smooth(4, 17, speed)
  const cut = p.grounded ? Math.abs(p.carveLoad) : 0
  const dive = (1 - +p.grounded) * smooth(4, 17, -p.vy) * smooth(0.12, 0.83, p.trim)
  const column = smooth(1.6, 9, wind.y) * wing * p.spread
  const restore = Math.max(
    0.234 * draft(p, wind),
    0.28 * column,
    flow * (0.044 + 0.21 * cut + 0.13 * p.planing + 0.149 * dive),
  )
  p.reserve = clamp(p.reserve + restore * DT)
}
