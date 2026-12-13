import { clamp, type V3 } from './math'
import { HZ, type Input, type Pose, type Simulation } from './sim'

// Keep normalized controls only. Never record the screen, touch positions,
// keyboard events, audio, or an identifier. No disk writes or network sends.
const capacity = 30 * HZ
type Frame = {
  tick: number
  pose: Pose
  distance: number
  impactTick: number
  impactSpeed: number
  impactPosition: V3
}
// Durations in ticks, steering (with sensitivity applied), drive, trim, button mask (brake, jump, burst).
type Run = [number, number, number, number, number]
export type Recording = { version: 1; start: Frame; runs: Run[]; ticks: number }

export class RideRecorder {
  private readonly data = new Float64Array(4 * capacity)
  private readonly starts = new Array<Frame>(capacity / HZ)
  private length = 0
  clear() {
    this.length = 0
  }
  write(s: Simulation, input: Input, sensitivity: number) {
    const index = this.length++ % capacity
    if (index % HZ === 0) {
      this.starts[index / HZ] = {
        tick: s.tick,
        pose: { ...s.p },
        distance: s.distance,
        impactTick: s.impactTick,
        impactSpeed: s.impactSpeed,
        impactPosition: { ...s.impactPosition },
      }
    }
    const i = index * 4
    this.data[i] = clamp(input.steer * sensitivity, -1, 1)
    this.data[i + 1] = input.drive
    this.data[i + 2] = input.tune
    this.data[i + 3] = +input.brake + (input.jump ? 2 : 0) + (input.burst ? 4 : 0)
  }
  // Serialize only on an explicit copy, while paused. The oldest intact
  // whole-second checkpoint leaves between 29 and 30 s once the ring fills.
  export(): Recording | undefined {
    if (!this.length) return
    const begin = Math.max(0, Math.ceil((this.length - capacity) / HZ) * HZ)
    const start = this.starts[(begin % capacity) / HZ]
    const runs: Run[] = []
    const a = this.data
    for (let t = begin; t < this.length; t++) {
      const i = 4 * (t % capacity)
      const prev = runs[runs.length - 1]
      if (
        prev &&
        prev[1] === a[i] &&
        prev[2] === a[i + 1] &&
        prev[3] === a[i + 2] &&
        prev[4] === a[i + 3]
      )
        prev[0]++
      else runs.push([1, a[i], a[i + 1], a[i + 2], a[i + 3]])
    }
    return { version: 1, start, runs, ticks: this.length - begin }
  }
}
