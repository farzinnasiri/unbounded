import { sin, cos, hypot } from './numeric'
import type { Signature } from './config'
import { add, clamp, dot, mix, set, smooth, type V3 } from './math'
import { DT } from './time'

// Phenomenological phase model. Freezing point, displacement and
// fluid resistance are independent laws, not a lookup by material name.
// Normal brine is the unit reference in old signatures.
export function liquidLevel(s: Signature) {
  const solvent = smooth(-1.85, 1.35, s.temperature - s.freezeAt + 20 * s.salinity)
  const cooling = 1 - smooth(0.34, 0.94, s.geothermal)
  return s.tide * solvent * cooling
}
// Ice forms from the fresh precipitate where saline water can remain
// liquid below it. A hot spring or a frozen-out basin has no free floes.
export function iceCover(s: Signature, level = liquidLevel(s)) {
  return (
    smooth(0.25, -3.6, s.temperature - s.freezeAt) *
    smooth(0.35, 0.84, s.precipitation) *
    smooth(2, 9, level)
  )
}

export function immersed(level: number, y: number) {
  return level > 0 ? smooth(0.045, 1.61, level - y) : 0
}

// The forward pull and the kick run on the same clock as shoulders and
// feet. The harmonics average to one cycle of the former steady thrust.
// Neutral trim never swims on its own and tapping Kick is immediate.
export function strokeLoad(phase: number) {
  const pulse = cos(2 * phase - 2.37)
  return 1 + 0.57 * pulse + 0.213 * cos(phase - 1.11) + 0.144 * (2 * pulse * pulse - 1)
}

// In water the traveler displaces fluid. The trim opens an air pocket
// inside the mantle. A closed pocket sinks slowly, a held kick drives
// the body upward, a neutral, unloaded blade drifts with the current.
export function swim(
  s: Signature,
  wet: number,
  yaw: number,
  tune: number,
  drive: number,
  braking: boolean,
  kick: boolean,
  current: V3,
  v: V3,
  buoyancy: V3,
  stroke: V3,
  resistance: V3,
  phase: number,
) {
  const pitch = clamp((tune - 0.5) * 2.12, -1, 1)
  const trim = Math.sign(pitch) * smooth(0.05, 1, Math.abs(pitch))
  // Saline fluid is denser. Neutral trim is close to neutral buoyancy.
  const relativeDensity = s.specificGravity * (1 + 0.088 * s.salinity)
  const displaced = 0.985 + 0.156 * trim
  set(buoyancy, 0, wet * relativeDensity * displaced * s.gravity, 0)
  const dive = kick ? 0.904 : 0.923 * trim
  const pulse = mix(1, strokeLoad(phase), smooth(0.24, 0.94, wet))
  const power = braking ? 0 : wet * (Math.max(0, drive) * 9.4 * pulse + (kick ? 2.45 : 0))
  const along = power * Math.sqrt(1 - dive * dive)
  set(stroke, along * sin(yaw), power * dive + (braking || !kick ? 0 : wet * 8.1), -along * cos(yaw))
  // Centre pressure drag between the two buoyancy and gravity kicks.
  // With neutral trim and a still current, rest is an exact equilibrium.
  add(v, stroke, DT * 0.5)
  add(v, buoyancy, DT * 0.5)
  const x = v.x - current.x,
    y = v.y - current.y,
    z = v.z - current.z
  const airfoil = 0.052 + 0.018 * (1 - trim * trim) + 0.23 * (braking ? 1 : Math.max(0, -drive))
  const k =
    (airfoil + (0.078 * Math.abs(y)) / Math.max(1, hypot(x, y, z))) *
    relativeDensity *
    s.viscosity *
    wet *
    mix(0.44, 1.56, Math.min(1, s.drag))
  const speed = hypot(x, y, z)
  const drag = (-k * speed) / (1 + DT * k * speed)
  set(resistance, x * drag, y * drag, z * drag)
  add(v, resistance, DT)
  add(v, stroke, DT * 0.5)
  add(v, buoyancy, DT * 0.5)
}

// A shallow approach lets the hem catch the free surface. A steep
// plunge pierces it. There is no collision plane at the waterline.
export function planing(depth: number, tune: number, braking: boolean, v: V3, current: V3, density = 1) {
  if (depth <= 0 || depth >= 0.98 || braking || tune <= 0.15) return 0
  const speed = hypot(v.x - current.x, v.z - current.z)
  const angle = Math.abs(v.y) / Math.max(1, speed)
  return (
    smooth(7, 13, speed * Math.sqrt(density)) *
    smooth(0.15, 0.42, tune) *
    (1 - smooth(0.19, 0.39, angle)) *
    smooth(0, 0.058, depth) *
    (1 - smooth(0.48, 0.98, depth))
  )
}

// The current-relative velocity is rotated toward the free surface and
// into the turn. Lift can redirect the velocity, never increase its norm.
// The damping term arrests a descent without ricocheting above the water.
export function plane(
  s: Signature,
  depth: number,
  contact: number,
  bank: number,
  tune: number,
  current: V3,
  v: V3,
  force: V3,
) {
  const x = v.x - current.x,
    z = v.z - current.z
  const h = hypot(x, z),
    speed = hypot(x, z, v.y)
  const pressure = s.specificGravity * (1 + 0.088 * s.salinity) * h * h
  const target = 0.046 + Math.min(0.25, (4.6 * s.gravity) / (1 + pressure))
  const stiffness = Math.min(390, pressure * 0.68)
  const rise = clamp(
    s.gravity + stiffness * (depth - target) - 1.88 * Math.sqrt(stiffness) * v.y,
    0,
    0.52 * pressure,
  )
  const vertical = Math.min(speed, v.y + DT * rise * contact)
  const theta = DT * (0.46 + 0.86 * tune) * bank * contact
  const sn = sin(theta),
    cs = cos(theta)
  const skid = (0.0016 + 0.001 * bank * bank + 0.0026 * depth) * s.drag * s.viscosity
  const drag = 1 / (1 + DT * speed * skid * contact)
  const tangent = (Math.sqrt(Math.max(0, speed * speed - vertical * vertical)) * drag) / Math.max(1e-6, h)
  const vx = (x * cs - z * sn) * tangent + current.x
  const vz = (z * cs + x * sn) * tangent + current.z
  set(force, (vx - v.x) / DT, (vertical * drag - v.y) / DT, (vz - v.z) / DT)
  set(v, vx, vertical * drag, vz)
}

// A loaded planing edge rolls up a bank like a ski tip. Recover a part
// of the lost normal energy along the uphill tangent only. The across-
// slope speed is untouched. Cliffs, head-on strikes and braking still stop
// the rider. Call after inelastic projection, before correcting position.
export function rideBank(
  v: V3,
  normal: V3,
  inward: number,
  skim: number,
  trim: number,
  depth: number,
  force: V3,
) {
  const ny = normal.y
  if (v.y <= 0 || ny < 0.53 || ny > 0.99999 || inward >= 0) return
  const share =
    0.82 *
    smooth(0.32, 0.93, skim) *
    smooth(0.53, 0.77, ny) *
    smooth(0.19, 0.55, trim) *
    (1 - smooth(0.34, 0.95, depth)) *
    (1 - smooth(0.65, 0.93, -inward / Math.sqrt(dot(v, v) + inward * inward)))
  if (!share) return
  const run = Math.sqrt(1 - ny * ny)
  const along = v.y / run
  const gain = (Math.sqrt(along * along + share * inward * inward) - along) / run
  const dx = -gain * normal.x * ny,
    dy = gain * run * run,
    dz = -gain * normal.z * ny
  v.x += dx
  v.y += dy
  v.z += dz
  force.x += dx / DT
  force.y += dy / DT
  force.z += dz / DT
}
