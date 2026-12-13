import type { Attire } from '../core/config'
import { clamp, mix, smooth } from '../core/math'
import type { Pose } from '../core/sim'

// The legs can float long before the whole body displaces its weight.
// Let the stroke take over at waist depth. Planing has its own stance.
export function afloat(p: Pose) {
  // A fast passage through the waterline already changes the displaced
  // fraction rapidly. Keep the legs aligned through the pierce.
  const buoyed = Math.max(0, smooth(0.046, 0.61, p.immersion) - p.immersion)
  return (
    p.immersion + buoyed * smooth(0.69, 0.14, Math.abs(p.pitch)) * smooth(16, 8.5, Math.hypot(p.vx, p.vz))
  )
}

// When the feet break the surface, lead with a single arm and let the
// shoulders clear first. Hand control back to the wing over a few metres.
export function breach(p: Pose, level = 0) {
  if (level <= 0 || p.vy <= 1.65) return 0
  const above = p.y - level
  return (
    // A pop from the skim has dry shoulders. Only a swimmer throws a
    // high hand and knee out of the pool.
    smooth(0.046, 0.43, p.wetness) *
    smooth(1.65, 5.9, p.vy) *
    smooth(-1.07, -0.08, above) *
    (1 - smooth(0.35, 2.82 + 0.12 * Math.min(p.vy, 12), above)) *
    smooth(0.32, 1.35, p.clearance - above) *
    (1 - p.planing)
  )
}

// Overlapping beats. A force can change immediately while the body
// finishes the previous gesture. No animation clock or frame history:
// a one-frame replay and a moving camera see exactly the same performance.
export class Gesture {
  race = 0
  climb = 0
  cup = 0
  sweepWing = 0
  push = 0
  tuck = 0
  reach = 0
  fall = 0
  dive = 0
  swim = 0
  scull = 0
  crawl = 0
  coil = 0
  stroke = 0
  emerge = 0
  pull = 0
  sweep = 0
  kick = 0
  recovery = 0
  run = 0
  skim = 0
  windup = 0
  sweepBack = 0
  sink = 0
  drop = 0
  update(
    p: Pose,
    style: Attire,
    free: number,
    glide: number,
    slope: number,
    closing: number,
    edgeSpeed: number,
  ) {
    const kite = +(style === 'kite')
    const runner = +(style === 'sirocco')
    const land =
      (1 - edgeSpeed) * smooth(0, 0.34, p.clearance / Math.max(2, closing)) +
      edgeSpeed * Math.min(1, p.legRoom * 1.53)
    const swimming = afloat(p)
    const flying = glide * (1 - swimming)
    const open = flying * smooth(0.06, 0.68, p.spread)
    const loose = free * (1 - open) * (1 - p.immersion) * (1 - p.skimStance)
    const time = p.airTime
    this.push = smooth(0.24, 0.41, p.kick) * smooth(0, 0.062, Math.min(time, 0.45 - p.kick))
    this.tuck =
      loose *
      (1 - glide) *
      (1 - p.guard) *
      smooth(0.026, 0.191 - 0.056 * runner - 0.027 * kite, time) *
      (1 - smooth(0.49, 1.17 + 0.15 * kite, time) * 0.65) *
      land
    this.reach = p.touchdown * (1 - 0.7 * open)
    this.fall = free * (1 - p.immersion) * smooth(1, -8, p.vy)
    // Pressing ahead in a fast climb feathers the sail. Preserve
    // the upturned chest and the trailing toes until the path really
    // tips downward. A low-speed jump goes over its apex much sooner.
    const committed = mix(1, smooth(0.02, -0.52, p.pitch), smooth(14, 32, p.pace))
    this.dive =
      flying *
      smooth(0.025, 1, 0.927 * p.trim - 0.152 * slope - 0.228 * p.pitch) *
      (1 - p.flare) *
      land *
      committed
    // Speed changes the line of action even after the walking cycle
    // has ended. The grounded compression gives way to a swept wing.
    // On a loaded pullout the wrists lead the rising tips.
    const speed = p.pace
    const pressure = clamp(0.55 * p.burst * smooth(0, 7, speed) + 0.57 * smooth(18, 54, speed))
    this.race =
      pressure *
      (1 - p.airborneBlend) *
      (1 - p.planing) *
      (1 - p.immersion) *
      (1 - 0.8 * Math.abs(p.carveLoad)) *
      (1 - p.brace) *
      (1 - 0.85 * p.landing) *
      (1 - smooth(0.02, 0.15, 0.45 - p.kick) * smooth(0.19, 0.36, p.kick))
    const carried = flying * (1 - this.dive) * (1 - p.planing) * smooth(0.14, 0.66, time) * land
    this.climb = carried * smooth(0.018, 0.86, slope) * smooth(5, 21, speed)
    this.cup = carried * Math.max(p.flare, smooth(1.43, 3.38, p.load) * smooth(-0.02, -0.48, p.trim))
    this.sweepWing = pressure * carried * (1 - this.cup)
    // Opposing hip and shoulder diagonals. The cut of each costume
    // follows the pose, so the turn has to read from either side.
    const edge = p.carveLoad
    const ibis = 1 - runner - kite
    this.windup =
      (0.112 * runner - 0.036 * ibis) * edge +
      (0.18 * runner - 0.097 * kite) * this.dive -
      0.109 * kite * p.roll * glide
    this.sweepBack = this.dive * (0.047 * runner - 0.34 * kite - 0.065 * ibis)
    this.sink = (0.126 * runner + 0.042 * kite - 0.028 * ibis) * Math.abs(edge)
    this.drop = (0.31 * runner - 0.188 * ibis) * Math.abs(edge)
    this.run = p.run * (1 - p.airborneBlend)
    this.recovery = p.landing * (1 + 0.19 * runner - 0.2 * kite)
    // A swift outsweep to the hips, recovery under the torso, then a
    // long glide. The whip of the feet trails the hands by one beat.
    this.swim = swimming * glide
    // Wrists trace the same loop in the shoulders' plane even when
    // swimming straight up. Scull in place. Sirocco crawls, Kite
    // rolls a wave down the spine, Ibis extends the glide.
    this.scull = this.swim * (1 - smooth(0.64, 3.75, speed))
    const swimmingForward =
      (this.swim - this.scull) *
      smooth(1.13, 0.18, Math.abs(p.pitch)) *
      smooth(15, 7, Math.abs(Math.sin(p.pitch) * p.pace))
    this.crawl = runner * swimmingForward
    this.coil = kite * swimmingForward
    this.stroke = p.flutter + 0.272
    const t = (p.flutter / (2 * Math.PI)) % 1
    this.pull = smooth(0.03, 0.34, t) * smooth(0.71, 0.38, t)
    this.sweep = smooth(0, 0.18, t) * smooth(0.41, 0.19, t)
    this.kick = smooth(0.22, 0.49, t) * smooth(0.68, 0.51, t)
    this.skim = clamp(4 * p.immersion * (1 - p.immersion)) * smooth(3, 10, Math.hypot(p.vx, p.vz))
  }
}
