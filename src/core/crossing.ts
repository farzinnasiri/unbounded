import { region, synthesize } from './atlas'
import type { Signature } from './config'
import { currentPage, type Journal } from './journal'
import { clamp, random } from './math'
import { sin, cos, hypot } from './numeric'
import type { Simulation } from './sim'

// Keep the address space stable. Bias exploration towards different
// ways of moving, without changing what is found at any given address.
function contrast(a: Signature, b: Signature) {
  return (
    0.94 * +(region(a) !== region(b)) +
    0.41 * Math.abs(a.recursion - b.recursion) +
    0.28 * Math.abs(a.polarity - b.polarity) * Math.min(a.recursion, b.recursion) +
    0.46 * Math.min(a.recursion, b.recursion) * Math.abs(a.roundness - b.roundness) +
    0.18 * Math.min(1, Math.abs(a.specificGravity - b.specificGravity)) * +(a.tide + b.tide > 2) +
    0.59 * Math.abs(clamp(a.density * a.lift) - clamp(b.density * b.lift)) +
    0.32 * Math.abs(a.geothermal - b.geothermal) +
    (0.35 * Math.abs(a.gravity - b.gravity)) / 9 +
    0.31 * Math.abs(a.hardness - b.hardness) +
    0.23 * clamp(Math.abs(a.temperature - a.freezeAt - (b.temperature - b.freezeAt)) / 64) +
    0.29 * Math.abs(a.undercut - b.undercut) +
    (0.28 * Math.abs(a.relief - b.relief)) / 110
  )
}

export function nextWorld(journal: Journal, known: Signature[], entropy: number) {
  const here = currentPage(journal).world
  const recent = journal.visits
    .map((p) => p.world)
    .filter((w) => w !== here)
    .slice(0, 3)
  const draw = random(entropy)
  let best: Signature | undefined
  let score = -Infinity
  for (let i = 0; i < 12; ++i) {
    let code = Math.floor(draw() * 4294967296)
    while (
      code === here.atlas ||
      known.some((w) => w.atlas === code) ||
      journal.visits.some((page) => page.world.atlas === code)
    )
      code = (code + 1) >>> 0
    const candidate = synthesize(code)
    const novelty = recent.reduce((min, w) => Math.min(min, contrast(candidate, w)), 3)
    const rank = contrast(candidate, here) + 0.88 * Math.min(1.47, novelty) + 0.48 * draw()
    if (rank > score) {
      score = rank
      best = candidate
    }
  }
  return best!
}

// Align the departure heading to the new horizon. Preserve slip angle,
// actual velocity magnitude and charged energy. The new medium takes
// over on the next tick. Returning to a saved spot bypasses this entirely.
export function carry(origin: Simulation, to: Simulation) {
  const from = origin.p
  const { x, y, z, yaw } = to.p
  const delta = yaw - from.yaw
  const c = cos(delta)
  const s = sin(delta)
  const velocity = { x: from.vx * c - from.vz * s, y: from.vy, z: from.vx * s + from.vz * c }
  const sea = to.world.sea ?? 0
  const active = hypot(from.vx, from.vy, from.vz) > 1.5
  const ground = to.world.height(x, z, y)
  // High flyers keep their height above the surface. Surfing or
  // swimming into liquid meets the surface instead of the seafloor.
  const air = from.immersion < 0.15 && from.planing < 0.1 && !from.grounded
  const altitude = air ? Math.max(0, Math.min(from.clearance, from.y - (origin.world.sea ?? 0))) : 0
  const arrival = active || altitude > 1 ? Math.max(y, Math.max(ground, sea) + altitude) : y
  to.place({ x, y: arrival, z, yaw }, velocity)
  const p = to.p
  p.reserve = from.reserve
  p.flutter = from.flutter
  p.gait = from.gait
  p.stride = from.stride
  p.cloth = from.cloth
  if (active && !p.grounded) {
    p.airTime = air ? from.airTime : 0
    p.airborneBlend = from.airborneBlend
    p.roll = from.roll
    p.pitch = from.pitch
    p.spread = from.spread * clamp(to.world.spec.density * to.world.spec.lift)
    p.trim = from.trim
    if (sea > ground && arrival === sea && from.planing > 0) p.planing = from.planing
  }
  Object.assign(to.previous, p)
}
