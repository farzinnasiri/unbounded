import { sin, cos, hypot } from './numeric'
import { Marks } from './marks'
import { DT } from './time'
import { clamp, mix, smooth } from './math'
import type { V3 } from './math'
import type { Surface } from './surface'
import type { Pose } from './sim'
import type { Environment } from './world'
import { print, setFeet, skin, wallFold, faceGap } from './stance'

// Traversal history lives in simulation time. A replay, a 30 Hz render and
// a 120 Hz screen leave the same track. No object is created on a tick.
export const HISTORY = 53
export const TRACE_TICKS = 2
function stamp() {
  return {
    x: 0,
    y: 0,
    z: 0,
    dx: 0,
    dz: 0,
    sx: 0,
    sz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    turn: 0,
    wet: 0,
    skim: 0,
    wake: 0,
    powder: 0,
    ice: 0,
    melt: 0,
    swim: 0,
    wetness: 0,
    vy: 0,
    rock: 0,
    shock: 0,
    load: 0,
    edge: 0,
    tune: 0,
    retune: 0,
    fabric: 0,
    folded: 0,
    left: 0,
    right: 0,
    lead: 0,
    bank: 0,
    foot: 0,
    roof: false,
    wing: 0,
    speed: 0,
    tick: 0,
    path: 0,
    a: print(),
    b: print(),
    ground: new Float64Array(5),
    strength: new Float64Array(5),
  }
}
export type Footprint = ReturnType<typeof stamp>
export const span = 1.17
export class Trace {
  // Unlike the short trail of footprints the last water displacement
  // outlives the wake. Track the instant the sole pierces the interface.
  readonly splash = { time: -Infinity, x: 0, z: 0, vx: 0, vz: 0, vy: 0 }
  readonly marks = new Marks()
  private readonly rows = Array.from({ length: HISTORY }, stamp)
  private head = 0
  count = 0
  clear() {
    this.splash.time = -Infinity
    this.marks.clear()
    this.head = this.count = 0
  }
  ago(i: number) {
    return this.rows[(this.head - 1 - i + HISTORY) % HISTORY]
  }
  waterline(sea: number, prev: Pose, p: Pose, tick: number) {
    if (sea <= 0 || (prev.grounded && p.grounded) || p.y < sea === prev.y < sea) return
    const a = clamp((sea - prev.y) / (p.y - prev.y))
    const vy = mix(prev.vy, p.vy, a)
    if (Math.abs(vy) < 0.6) return
    const hit = this.splash
    hit.time = (tick - 1 + a) * DT
    hit.x = mix(prev.x, p.x, a)
    hit.z = mix(prev.z, p.z, a)
    hit.vx = mix(prev.vx, p.vx, a)
    hit.vz = mix(prev.vz, p.vz, a)
    hit.vy = vy
  }
  write(world: Environment, p: Pose, wind: V3, tick: number, path: number, normal: V3, contact: Surface) {
    if (tick % TRACE_TICKS !== 0) return
    const s = this.rows[this.head]
    const before = this.count ? this.ago(0).tune : p.tune
    s.tune = p.tune
    s.retune = smooth(0.0007, 0.021, Math.abs(p.tune - before))
    s.folded = Math.max(p.guard, wallFold(p, normal, faceGap(world, p, normal)))
    const unfurled = 1 - s.folded
    s.fabric = p.airborneBlend * p.spread * unfurled
    this.head = (this.head + 1) % HISTORY
    this.count = Math.min(this.count + 1, HISTORY)
    s.x = p.x
    s.y = p.y
    s.z = p.z
    s.wx = wind.x
    s.wy = wind.y
    s.wz = wind.z
    s.tick = tick
    s.path = path
    s.turn = p.turn
    s.shock = p.grounded ? p.landing : 0
    s.load = p.load
    s.edge = clamp(p.lateral / 1.45, -1, 1)
    s.swim = p.immersion
    s.wetness = p.wetness
    s.skim = p.grounded ? 0 : p.planing * (1 - smooth(0.02, 0.39, p.y - (world.sea ?? 0)))
    s.vy = p.vy
    const cap = p.grounded && world.arches?.column(p.x, p.z, p.y)
    s.roof = !!cap && Math.abs(p.y - cap.top) < 0.001 && cap.top > world.height(p.x, p.z)
    s.wet = s.roof ? 0 : contact.brine * (1 - s.swim)
    s.powder = contact.powder
    s.ice = contact.ice
    s.melt = contact.melt
    s.rock = contact.stone
    s.bank = p.roll
    s.speed = hypot(p.vx, p.vz)
    // A swimmer's shoulders displace surface water too. Fade the
    // narrower wake into the broad planing fan without a dry frame.
    const depth = (world.sea ?? 0) - s.y
    const breakwater =
      (world.sea ?? 0) > 0
        ? smooth(0, 0.35, depth) * smooth(1.81, 0.95, depth) * smooth(0.67, 6, s.speed)
        : 0
    s.wake = Math.max(s.skim, 0.71 * breakwater)
    s.sx = cos(p.yaw)
    s.sz = sin(p.yaw)
    s.dx = s.speed > 1 ? -p.vz / s.speed : s.sx
    s.dz = s.speed > 1 ? p.vx / s.speed : s.sz
    if (p.grounded) setFeet(world, p, normal, s.a, s.b)
    else {
      s.a.x = s.b.x = p.x
      s.a.y = s.b.y = p.y
      s.a.z = s.b.z = p.z
      s.a.lift = s.b.lift = 0
    }
    // Project the exact lateral separation and lead into the plane
    // perpendicular to travel, even when skidding sideways.
    s.left = (s.a.x - p.x) * s.dx + (s.a.z - p.z) * s.dz
    s.right = (s.b.x - p.x) * s.dx + (s.b.z - p.z) * s.dz
    s.lead = 0.5 * ((s.b.x - s.a.x) * s.dz - (s.b.z - s.a.z) * s.dx)
    s.foot =
      p.grounded && p.immersion < 0.5 ? smooth(1.7, 7.5, s.speed) * smooth(0.57, 0.84, normal.y) : 0
    s.wing =
      unfurled *
      (1 - s.skim) *
      (1 - s.swim) *
      p.airborneBlend *
      clamp(p.spread * 1.18) *
      smooth(5, 19, s.speed) *
      (0.6 * smooth(1.31, 2.45, p.load) + 0.4 * smooth(0.36, 1.04, Math.abs(p.lateral)))
    this.marks.write(p, s, this.count > 1 ? this.ago(1) : undefined)
    if (s.foot > 0 && s.wet > 0.004)
      for (let k = 0; k < 5; k++) {
        const lateral = (k * 0.5 - 1) * span
        const h = skin(world, p.x + s.dx * lateral, p.z + s.dz * lateral)
        // Water always stays on the pan. A single bank sample must never
        // draw a vertical sheet between the trace and the top of a rock.
        const delta = h - p.y
        const reach = 0.067 + Math.abs(lateral) * 0.62
        const max = reach * (1 - s.wet)
        s.strength[k] =
          (1 - smooth(0.45 * reach, reach, Math.abs(delta))) * (1 - s.wet * smooth(0.008, 0.1, h))
        s.ground[k] = p.y + clamp(delta, -max, max)
      }
    else {
      s.ground.fill(p.y)
      s.strength.fill(0)
    }
  }
}
