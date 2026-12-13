import { footfall } from './stance'
import { sin } from './numeric'
import { HZ } from './time'
import { clamp, smooth } from './math'
import type { Footprint } from './trace'
import type { Pose } from './sim'

// Two independently loaded edges. Store only deposited strokes, so
// standing still does not erase the last few seconds of history.
// Coordinates are world metres and birth times are simulation ticks.
export const MARKS = 1280
export class Marks {
  readonly segments = new Float32Array(MARKS * 4)
  readonly ink = new Float32Array(MARKS * 4)
  private readonly last = new Int32Array(2)
  private readonly stepping = new Int32Array(2)
  private cursor = 0
  revision = 0
  count = 0
  expires = 0
  constructor() {
    this.clear()
  }
  clear() {
    this.last.fill(-1)
    this.stepping.fill(-1)
    this.cursor = this.count = this.expires = 0
    this.revision++
  }
  write(p: Pose, current: Footprint, previous?: Footprint) {
    const s = current
    if (!p.grounded || s.swim > 0.5 || s.speed < 0.085) {
      this.last.fill(-1)
      return
    }
    const dry = 1 - s.wet
    const walking = s.speed < 4.1 || p.run > 0.31
    const cut = smooth(2.4, 6.1, s.speed)
    const impact = s.shock
    const life = 0.42 * s.wet + 16 * s.powder + 7 * s.ice + 1.23 * s.melt + 2.35 * s.rock
    const a = this.segments,
      m = this.ink
    for (let i = 0; i < 2; i++) {
      const sign = 2 * i - 1
      const foot = i ? s.b : s.a
      const phase = Math.floor(footfall(p) + 0.5 * i)
      const load = clamp(
        0.51 +
          0.22 * s.load -
          0.35 * sign * s.edge +
          0.39 * impact +
          sign * 0.33 * p.skate * sin(p.stride),
      )
      const opacity = clamp(
        0.093 + load * (0.21 * s.rock + 0.71 * s.powder + 0.75 * s.ice + 0.76 * s.melt + 0.44 * s.wet),
      )
      const half =
        0.037 + 0.047 * s.powder + 0.043 * load + 0.024 * s.melt + 0.022 * impact - 0.014 * s.ice
      let ax, bx, az, bz
      if (walking) {
        // Strike once on each plant. Never bridge the swinging leg.
        this.last[i] = -1
        if (foot.lift > 0.008 || this.stepping[i] === phase) continue
        this.stepping[i] = phase
        ax = foot.x - 0.067 * s.sz
        az = foot.z + 0.067 * s.sx
        bx = foot.x + 0.133 * s.sz
        bz = foot.z - 0.133 * s.sx
      } else {
        const prev = i ? previous?.b : previous?.a
        if (
          !prev ||
          !previous?.foot ||
          previous.roof !== s.roof ||
          prev.lift > 0.03 ||
          foot.lift > 0.03 ||
          s.foot < 0.02 ||
          previous.speed < 2.9 ||
          dry < 0.018 ||
          s.dx * previous.dx + s.dz * previous.dz < 0.45
        ) {
          this.last[i] = -1
          continue
        }
        ax = prev.x
        az = prev.z
        bx = foot.x
        bz = foot.z
        const dist = (bx - ax) ** 2 + (bz - az) ** 2
        if (dist > 1.8 ** 2 || dist < 0.00003) {
          this.last[i] = -1
          continue
        }
        // Join short, nearly straight segments. A corner always starts
        // a new stroke. Turning back cannot drag a whole line with it.
        const j = this.last[i]
        if (j >= 0) {
          const dx = bx - a[j],
            dz = bz - a[j + 1]
          if (
            dx * dx + dz * dz < 0.44 ** 2 &&
            Math.abs(dx * (az - a[j + 1]) - dz * (ax - a[j])) < 0.005 &&
            s.tick - m[j] < 15 &&
            Math.abs(m[j + 3] - life) < 0.5
          ) {
            a[j + 2] = bx
            a[j + 3] = bz
            m[j] = s.tick
            this.revision++
            this.expires = Math.max(this.expires, s.tick + life * HZ)
            continue
          }
        }
      }
      const j = this.cursor * 4
      a[j] = ax
      a[j + 1] = az
      a[j + 2] = bx
      a[j + 3] = bz
      m[j] = s.tick
      m[j + 1] = walking ? 0.082 : half
      // The sign selects the receiver. A scratch on the crown must
      // not transfer to the lower bed at the same map coordinates.
      m[j + 2] = (s.roof ? -1 : 1) * (walking ? opacity : opacity * dry * (0.48 + 0.52 * cut))
      m[j + 3] = life
      this.last[i] = walking ? -1 : j
      this.cursor = (this.cursor + 1) % MARKS
      this.count = Math.min(this.count + 1, MARKS)
      this.expires = Math.max(this.expires, s.tick + life * HZ)
      this.revision++
    }
  }
}
