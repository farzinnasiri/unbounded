import { clamp, smooth } from './math'
import type { V3 } from './math'
import type { Pose } from './sim'
import type { Environment } from './world'

// Traversal history lives in simulation time. A replay, a 30 Hz render and
// a 120 Hz screen leave the same track. No object is created on a tick.
export const HISTORY = 211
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
    bank: 0,
    foot: 0,
    wing: 0,
    speed: 0,
    tick: 0,
    path: 0,
    ground: new Float64Array(5),
  }
}
export type Footprint = ReturnType<typeof stamp>
export const span = 1.48
export class Trace {
  private readonly rows = Array.from({ length: HISTORY }, stamp)
  private head = 0
  count = 0
  clear() {
    this.head = this.count = 0
  }
  ago(i: number) {
    return this.rows[(this.head - 1 - i + HISTORY) % HISTORY]
  }
  write(world: Environment, p: Pose, wind: V3, tick: number, path: number) {
    if (tick % 4 !== 0) return
    const s = this.rows[this.head]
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
    s.bank = p.roll
    s.speed = Math.hypot(p.vx, p.vz)
    s.sx = Math.cos(p.yaw)
    s.sz = Math.sin(p.yaw)
    s.dx = s.speed > 1 ? -p.vz / s.speed : s.sx
    s.dz = s.speed > 1 ? p.vx / s.speed : s.sz
    s.foot = p.grounded ? smooth(0.66, 6, s.speed) : 0
    s.wing = smooth(0.08, 0.38, p.airTime) * clamp(p.spread * 1.18)
    if (s.foot > 0)
      for (let k = 0; k < 5; k++) {
        const lateral = (k * 0.5 - 1) * span
        s.ground[k] = k === 2 ? p.y : world.height(p.x + s.dx * lateral, p.z + s.dz * lateral)
      }
    else s.ground.fill(p.y)
  }
}
